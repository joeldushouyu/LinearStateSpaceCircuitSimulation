"""Fixed-step state-space simulation of switched linear circuits.

The circuit is turned into one linear state-space model per switch/diode
combination ("topology").  Each step of length h = 1/iteration_frequency:

1. external switches take their PWM value for the step,
2. diodes are toggled from the predicted diode current/voltage,
3. the state is reset into the new topology (x+ = J x + K u; conserves
   charge and flux, see util.apply_inductance_capactiance_to_state_matrix),
4. the outputs are evaluated at x+ and the state is advanced:
   x[k+1] = A_d x+ + B_d u.

All per-topology products are precomputed, so a step is two matrix-vector
products, the same layout the C++/NPU code reads from the .h5 file:

    C1_DSW                  (3*n_diode, n_x + n_u)  diode decision rows
    A_B_C_D_nonimp_C_D_imp  (n_x + 2*n_y, n_x + n_u) next state and outputs
"""
from __future__ import annotations

import json
import math
from dataclasses import dataclass
from functools import total_ordering

import numpy as np
import numpy.typing as npt
import sympy as sp

from Element import Diode, ExternalSwitch, VoltageCurrentSource, Voltmeter
from FormNetworkMatrix import NetworkMatrix, system_realization
from SimulationMessage import (
    Message,
    MessageManager,
    OversamplingMessage,
    SwitchMessage,
    SystemTimeMessage,
    VoltageCurrentMessage,
)
from util import (
    bool_list_to_uint32,
    discretize,
    int_to_binary_list,
    is_rise_edge,
    retrieveSystemMatrix,
    update_system_matrix_to_reflect_dependency,
)


@total_ordering
class SimulationModule:
    def __init__(self):
        self.cur_system_time = None
        self.message_level_dependent = 0

    def __eq__(self, other):
        return self.message_level_dependent == other.message_level_dependent

    def __lt__(self, other):
        return self.message_level_dependent < other.message_level_dependent

    def update(self, message):
        pass

    def publish(self):
        pass


class SystemClockSimulationModule:
    def __init__(self, systen_clock_frequency: float, system_clock_message: SystemTimeMessage):
        self.system_clock_frequency = systen_clock_frequency
        self.system_clock_message = system_clock_message
        self.module_level_depend_map: dict[int, list[SimulationModule]] = {}

    def update_list_of_node_module(self, list_of_node_modules: list[SimulationModule]):
        for mod in sorted(list_of_node_modules):
            self.module_level_depend_map.setdefault(mod.message_level_dependent, []).append(mod)

    def start_simuation(self, end_simulation_time: float, show_progress: bool = True) -> int:
        n_steps = int(math.ceil(end_simulation_time * self.system_clock_frequency))
        bar = None
        if show_progress:
            from progress.bar import Bar
            bar = Bar("Processing", max=n_steps)
        try:
            for step in range(n_steps):
                self.system_clock_message.set_time(step / self.system_clock_frequency)
                for level, modules in self.module_level_depend_map.items():
                    self.system_clock_message.message_manager.publish_message(level)
                    for mod in modules:
                        mod.publish()
                if bar is not None:
                    bar.next()
        finally:
            if bar is not None:
                bar.finish()
        return n_steps


class VoltageCurrentSimulationModule(SimulationModule):
    def __init__(self, source: VoltageCurrentSource, voltage_current_source_message: VoltageCurrentMessage):
        super().__init__()
        self.source = source
        self.voltage_current_source_message = voltage_current_source_message
        self.cur_source_value = 0.0
        self.message_level_dependent = 1

    def sinewave_at_time_t(self, time_t: float) -> float:
        """Source value at time_t: amplitude*sin(2*pi*f*t), or a constant when f == 0."""
        if self.source.frequency > 0:
            return self.source.amplitude * math.sin(2 * math.pi * self.source.frequency * time_t)
        return self.source.amplitude

    def update(self, message):
        assert isinstance(message, SystemTimeMessage)
        self.cur_system_time = message.get_time()
        self.cur_source_value = self.sinewave_at_time_t(self.cur_system_time)

    def publish(self):
        label = self.source.element_voltage_name if self.source.is_voltage_source else self.source.element_current_name
        self.voltage_current_source_message.set_value(self.cur_source_value, label, self.cur_system_time)


class SwitchSimulationModule(SimulationModule):
    def __init__(self, switch: ExternalSwitch, switch_message: SwitchMessage, system_clock_frequency: float):
        super().__init__()
        self.switch: ExternalSwitch = switch
        assert 0.0 <= self.switch.duty_cycle <= 1.0
        self.cur_switch_status = switch.initial_switch_state
        self.switch_message = switch_message
        self.message_level_dependent = 1
        self.sampling_frequency = system_clock_frequency

    def pwm_at_time_t(self, time_t: float, delay: float = 0.0) -> bool:
        """PWM value used for the step that starts at time_t.

        The step [t, t+h) is ON when its midpoint lies in the ON part of the
        period.  When the period is an integer number N of steps and D*N is an
        integer, exactly D*N of every N steps are ON (otherwise ceil(D*N - 1/2)),
        the same in every period and independent of floating-point rounding
        (the previous end-of-step test gave e.g. 53 % instead of 50 % at x30).
        """
        if self.switch.duty_cycle == 0.0:
            on = False
        elif self.switch.duty_cycle == 1.0:
            on = True
        else:
            step = round((time_t - delay) * self.sampling_frequency)       # integer step index
            steps_per_period = self.sampling_frequency / self.switch.switch_frequency
            frac = ((step + 0.5) / steps_per_period) % 1.0                  # midpoint, in periods
            on = frac < self.switch.duty_cycle - 1e-9
        return on if self.switch.pwm_value_at_each_new_cycle else not on

    def update(self, message):
        assert isinstance(message, SystemTimeMessage)
        self.cur_system_time = message.get_time()

    def publish(self):
        if self.cur_system_time == 0:
            self.cur_switch_status = self.switch.initial_switch_state
        else:
            self.cur_switch_status = self.pwm_at_time_t(self.cur_system_time, self.switch.time_delay)
        self.switch_message.set_switch_status(self.cur_switch_status, self.switch.element_voltage_name, self.cur_system_time)


class SwitchOversampleModule(SimulationModule):
    """Collects the external switch states and forwards them once per simulation step."""

    def __init__(self, sample_frequency: float, network_matrix: NetworkMatrix, oversample_message: OversamplingMessage):
        super().__init__()
        self.message_level_dependent = 2
        self.oversample_message = oversample_message
        self.sample_frequency = sample_frequency
        self.network_matrix = network_matrix

        # switch voltage label -> index into switch_states_receive
        self.switch_state_dict: dict[str, int] = {}
        self.switch_states_receive: list[bool | None] = [None] * len(self.network_matrix.external_switch_labels)
        for i in range(len(self.network_matrix.external_switch_labels)):
            s_ele = self.network_matrix.m_column_labels_to_obj_map[self.network_matrix.s_labels[i]]
            self.switch_state_dict[s_ele.element_voltage_name] = i

    def _on_step(self) -> bool:
        return self.cur_system_time == 0 or is_rise_edge(self.sample_frequency, self.cur_system_time)

    def update(self, message: Message):
        if isinstance(message, SystemTimeMessage):
            self.cur_system_time = message.get_time()
        elif isinstance(message, SwitchMessage):
            assert self.cur_system_time == message.system_time
            if self._on_step():
                self.switch_states_receive[self.switch_state_dict[message.switch_voltage_label]] = message.is_switch_on()

    def publish(self):
        if self._on_step():
            self.oversample_message.notify_result(self.switch_state_dict, self.switch_states_receive.copy(), self.cur_system_time)


class TopologyError(RuntimeError):
    """Building the matrices of one switch/diode state failed."""


@dataclass
class TopologyMatrices:
    """Everything precomputed for one switch/diode state.

    Only C1_DSW and A_B_C_D_nonimp_C_D_imp are needed to step the simulation
    (and are all that is stored in / loaded from the .h5 file); the rest is
    kept for inspection and tests when the topology was built in this run.
    """
    C1_DSW: npt.NDArray
    A_B_C_D_nonimp_C_D_imp: npt.NDArray
    J: npt.NDArray | None = None              # state reset x+ = J x + K u
    K: npt.NDArray | None = None
    A: npt.NDArray | None = None              # reduced continuous dynamics x' = A x + B u
    B: npt.NDArray | None = None
    A_d: npt.NDArray | None = None            # discretised A, B
    B_d: npt.NDArray | None = None
    C: npt.NDArray | None = None              # y = C x + D u (derivative part included)
    D: npt.NDArray | None = None
    independent_state_labels: list[str] | None = None
    dependent_state_labels: list[str] | None = None
    diode_y_index: dict[int, int] | None = None


class StateSpaceSimulationModule(SimulationModule):
    def __init__(self, network_matrix: NetworkMatrix, iteration_frequency: float, integration_method: str = "zoh"):
        """
        integration_method: see util.INTEGRATION_METHODS. "zoh" (exact zero-order
        hold, the default) is exact for piecewise-constant inputs and inherits
        the circuit's stability; "pade03" reproduces the thesis' choice.
        """
        super().__init__()
        self.network_matrix = network_matrix
        self.iteration_frequency = iteration_frequency
        self.integration_method = integration_method
        self.message_level_dependent = 3

        n_x = len(self.network_matrix.x_labels)
        n_u = len(self.network_matrix.u_labels)
        n_y = self.network_matrix.y_label_size
        self.u_label_map = {lab: i for i, lab in enumerate(self.network_matrix.u_labels)}
        self.u = np.zeros((n_u, 1))
        self.x = np.zeros((n_x, 1))          # state at the start of the current step
        self.y_cur = np.zeros((n_y, 1))

        # switch/diode bookkeeping, indexed like network_matrix.s_labels
        self.switch_label_index_map: dict[str, int] = {}
        self.switch_index_label_map: dict[int, tuple[str, str]] = {}   # idx -> (voltage label, current label)
        self.diode_index: list[int] = []
        self.external_switch_index: list[int] = []
        self.switch_state: list[bool | None] = []
        self.switch_triggered: list[bool] = []

        self.M_cache: dict[str, TopologyMatrices] = {}
        self.cur: TopologyMatrices | None = None
        self.cache_file: str | None = None

        # recorded results
        self.time_t: list[float] = []
        self.y_output: list[list[float]] = []
        self.x_output: list[list[float]] = []       # state after the reset (x+) at each step
        self.u_record: dict[str, list[float]] = {}
        self.switch_record: dict[str, list[bool]] = {}
        self.switch_diode_status_record: dict[str, list[int]] = {}

        self.initialize_data()

    # ------------------------------------------------------------------ sizes
    def diode_number(self):
        return len(self.diode_index)

    def state_number(self):
        return self.network_matrix.x_label_size

    def output_number(self):
        return self.network_matrix.y_label_size

    def input_number(self):
        return self.network_matrix.u_label_size

    # -------------------------------------------------------------- topology
    @staticmethod
    def generate_M_cache_key(key_list: list[bool | int]) -> str:
        return "".join("T" if state else "F" for state in key_list)

    def initialize_data(self):
        s_size = len(self.network_matrix.s_labels)
        self.switch_state = [False] * s_size
        self.switch_triggered = [False] * s_size
        for i, s_lab in enumerate(self.network_matrix.s_labels):
            ele = self.network_matrix.m_column_labels_to_obj_map[s_lab]
            self.switch_label_index_map[ele.element_current_name] = i
            self.switch_label_index_map[ele.element_voltage_name] = i
            self.switch_index_label_map[i] = (ele.element_voltage_name, ele.element_current_name)
            if isinstance(ele, Diode):
                self.switch_state[i] = ele.initial_switch_state
                self.diode_index.append(i)
            else:
                assert isinstance(ele, ExternalSwitch)
                self.switch_state[i] = None      # set by the first switch message at t = 0
                self.external_switch_index.append(i)
        self.swap_col_and_update([])

    def swap_difference(self, bool_states: list[bool]):
        """Move the network to the given switch/diode states."""
        list_to_swap = []
        for idx, cur_state in enumerate(self.switch_state):
            if cur_state != bool_states[idx]:
                self.switch_state[idx] = bool_states[idx]
                list_to_swap.append(self.switch_index_label_map[idx][0])
        self.swap_col_and_update(list_to_swap)
        for idx, state in enumerate(self.switch_state):
            assert bool_states[idx] == state
            expected = self.switch_index_label_map[idx][1 if state else 0]
            assert expected == self.network_matrix.s_labels[idx]

    def describe_switch_states(self, bool_states: list[bool]) -> str:
        """E.g. "S1 on, D1 off", in s_labels order."""
        net = self.network_matrix
        names = [net.m_column_labels_to_obj_map[self.switch_index_label_map[i][0]].name for i in range(len(bool_states))]
        return ", ".join(f"{n} {'on' if on else 'off'}" for n, on in zip(names, bool_states))

    def iterative_all_possible_switch_scenarion(self, progress=None):
        """Precompute every topology (or load them from cache_file).

        progress(done, total) is called after each topology.  A failure is
        re-raised as TopologyError naming the switch/diode states.
        """
        current_switch_states = self.switch_state.copy()
        if self.cache_file is None:
            n = self.network_matrix.s_labels_size
            for case in range(2 ** n):
                bool_states, _ = int_to_binary_list(case, n)
                try:
                    self.swap_difference(bool_states)
                except Exception as e:
                    raise TopologyError(f"{self.describe_switch_states(bool_states) or 'the circuit'}: "
                                        f"{type(e).__name__}: {e}") from e
                if progress is not None:
                    progress(case + 1, 2 ** n)
        else:
            self._load_M_cache_from_file(self.cache_file)
        self.swap_difference(current_switch_states)

    def build_all_topologies(self, progress=None):
        """Precompute every topology without running the simulation.

        The external switches are first put in their netlist state, which is
        what the switch message at t = 0 does in a run (each switch column of
        the network matrix starts in that form).
        """
        for i in self.external_switch_index:
            ele = self.network_matrix.m_column_labels_to_obj_map[self.switch_index_label_map[i][0]]
            self.switch_state[i] = bool(ele.initial_switch_state)
        self.iterative_all_possible_switch_scenarion(progress)

    def set_step(self, iteration_frequency: float, integration_method: str | None = None):
        """Change the time step (and optionally the method) of the topologies
        already built, without deriving them again.

        Only the discretised A_d, B_d (the state rows of the folded step) and
        the one-step-ahead diode rows of C1_DSW depend on h; the reset, the
        outputs and the impulse rows do not.  The result equals a fresh build
        at the new step.  Topologies loaded from an .h5 file lack the
        continuous matrices and cannot be changed.
        """
        self.iteration_frequency = iteration_frequency
        if integration_method is not None:
            self.integration_method = integration_method
        h = 1.0 / iteration_frequency
        n_x, d = self.state_number(), self.diode_number()
        for key, t in self.M_cache.items():
            if t.A is None:
                raise ValueError(f"topology {key!r} was loaded from a file; build it again to change the step")
            t.A_d, t.B_d = discretize(t.A, t.B, h, self.integration_method)
            t.A_B_C_D_nonimp_C_D_imp[:n_x, :n_x] = t.A_d @ t.J
            t.A_B_C_D_nonimp_C_D_imp[:n_x, n_x:] = t.A_d @ t.K + t.B_d
            if d and t.diode_y_index is not None:
                rows = [t.diode_y_index[k] for k in range(d)]
                t.C1_DSW[2 * d:] = self._ahead_rows(t.C[rows, :], t.D[rows, :], t.A, t.B, t.J, t.K, h)

    def swap_col_and_update(self, label_to_Swap: list[str], assert_no_cache=False):
        for lab in label_to_Swap:
            self.network_matrix.swap_M_matrix_columns(lab)
        key = "" if None in self.switch_state else self.generate_M_cache_key(self.switch_state)
        if key not in self.M_cache:
            assert not assert_no_cache, f"topology {key} was not precomputed"
            self.M_cache[key] = self._build_topology()
        self.cur = self.M_cache[key]

    def _num(self, m) -> npt.NDArray:
        """sympy (possibly symbolic) -> float64 ndarray."""
        if isinstance(m, np.ndarray):
            return m.astype(np.float64)
        return sp.matrix2numpy(sp.Matrix(m).subs(self.network_matrix.symbolic_to_value_map), dtype=np.float64)

    def _build_topology(self) -> TopologyMatrices:
        net = self.network_matrix
        net.rref_update()
        Q, C1, C, D, M0, A, B, y_dep_labels, M_offset_info = retrieveSystemMatrix(
            M=net.M, m_pivots=net.M_pivots, m_labels=net.m_column_labels,
            s_labels_size=net.s_labels_size, y_labels_size=net.y_label_size,
            x_hat_labels_size=net.x_hat_label_size, x_labels_size=net.x_label_size,
            y_zero_labels_size=net.y_zero_label_size, s_zero_labels_size=net.s_zero_label_size,
            capacitor_size=net.capacitor_size, inductor_size=net.inductor_size,
            voltage_source_size=net.voltage_source_size, current_source_size=net.current_source_Size,
            redundant_offset=net.redundant_size,
        )
        (_, A_red, B_red, C_full, D_full, J, K, C_imp, C_nonimp, D_imp, D_nonimp,
         ind_labels, dep_labels, C1_final) = update_system_matrix_to_reflect_dependency(
            M0=M0.copy(), Q=Q.copy(), C1=C1.copy(), A=A.copy(), B=B.copy(), C=C.copy(), D=D.copy(),
            m_pivots=net.M_pivots, u_labels=net.u_labels, y_labels=net.y_labels,
            y_dependent_labels=y_dep_labels, x_hat_labels=net.x_hat_labels,
            x_hat_col_offset_in_m_pivots=M_offset_info["x_hat_col_offset"],
            x_hat_label_to_obj_map=net.m_column_labels_to_obj_map,
            symbol_to_value_map=net.symbolic_to_value_map,
            element_name_to_obj_map=net.element_name_obj_map,
        )
        A_red, B_red = self._num(A_red), self._num(B_red)
        C_full, D_full = self._num(C_full), self._num(D_full)
        C_imp, D_imp, C_nonimp, D_nonimp = map(self._num, (C_imp, D_imp, C_nonimp, D_nonimp))
        C1_final = self._num(C1_final)
        J, K = self._num(J), self._num(K)

        h = 1.0 / self.iteration_frequency
        A_d, B_d = discretize(A_red, B_red, h, self.integration_method)
        diode_y_index = self.diode_interest_index_in_y_labels()

        return TopologyMatrices(
            C1_DSW=self._form_C1_DSW(diode_y_index, C1_final, C_full, D_full, A_red, B_red, J, K, h),
            A_B_C_D_nonimp_C_D_imp=self._form_ABCD(A_d, B_d, C_nonimp, D_nonimp, C_imp, D_imp, J, K),
            J=J, K=K, A=A_red, B=B_red, A_d=A_d, B_d=B_d, C=C_full, D=D_full,
            independent_state_labels=list(ind_labels), dependent_state_labels=list(dep_labels),
            diode_y_index=diode_y_index,
        )

    def diode_interest_index_in_y_labels(self) -> dict[int, int]:
        """For each diode: the y row of its ammeter when ON, of its voltmeter when OFF."""
        net = self.network_matrix
        out: dict[int, int] = {}
        for k, i in enumerate(self.diode_index):
            on = self.switch_state[i]
            ele: Diode = net.m_column_labels_to_obj_map[self.switch_index_label_map[i][1 if on else 0]]
            assert isinstance(ele, Diode)
            if on:
                meter = net.element_name_obj_map[ele.diode_ammeter_name]
                out[k] = net.y_labels.index(meter.element_current_name)
            else:
                meter = net.element_name_obj_map[ele.diode_voltmeter_name]
                out[k] = net.y_labels.index(meter.element_voltage_name)
        return out

    def _form_C1_DSW(self, diode_y_index, C1_final, C_full, D_full, A_red, B_red, J, K, h) -> npt.NDArray:
        """Diode decision rows, applied to [x; u] (x = state before the reset).

        rows 0..d-1   : area of the impulse in the diode quantity caused by the
                        reset, C1 (x+ - x) = C1 (J - I) x + C1 K u
        rows d..2d-1  : diode quantity at x+,             C x+ + D u
        rows 2d..3d-1 : forward-Euler prediction one step ahead,
                        (C + h C A) x+ + (D + h C B) u
        """
        d, n_x, n_u = self.diode_number(), self.state_number(), self.input_number()
        rows = [diode_y_index[k] for k in range(d)]
        C1_sw, C_sw, D_sw = C1_final[rows, :], C_full[rows, :], D_full[rows, :]
        out = np.zeros((3 * d, n_x + n_u))
        # The impulse rows decide diodes by sign, and many of their entries are
        # exactly zero in exact arithmetic (J = I on the states the reset does
        # not touch).  Round-off there (~1e-16 relative) would make the sign
        # random and float32 (NPU) and float64 runs pick different topologies,
        # so entries below 1e-9 of their own magnitude bound are set to 0.
        imp_x = C1_sw @ (J - np.eye(n_x))
        imp_u = C1_sw @ K
        bound_x = np.abs(C1_sw) @ (np.abs(J) + np.eye(n_x))
        bound_u = np.abs(C1_sw) @ np.abs(K)
        imp_x[np.abs(imp_x) <= 1e-9 * bound_x] = 0.0
        imp_u[np.abs(imp_u) <= 1e-9 * bound_u] = 0.0
        # Only the sign of an impulse row is used, so each row is scaled to a
        # largest entry of 1.  The run-time round-off test then needs a single
        # threshold per step, IMPULSE_REL_TOL * sum|[x; u]| (see update_diodes),
        # which the NPU computes with one vector reduction.
        row_max = np.maximum(np.abs(imp_x).max(axis=1, initial=0.0), np.abs(imp_u).max(axis=1, initial=0.0))
        row_max[row_max == 0] = 1.0
        imp_x /= row_max[:, None]
        imp_u /= row_max[:, None]
        out[0:d, :n_x] = imp_x
        out[0:d, n_x:] = imp_u
        out[d:2 * d, :n_x] = C_sw @ J
        out[d:2 * d, n_x:] = C_sw @ K + D_sw
        out[2 * d:] = self._ahead_rows(C_sw, D_sw, A_red, B_red, J, K, h)
        return out

    @staticmethod
    def _ahead_rows(C_sw, D_sw, A, B, J, K, h) -> npt.NDArray:
        """The forward-Euler diode prediction one step ahead, on [x; u]."""
        Cz = C_sw + h * C_sw @ A
        Dz = D_sw + h * C_sw @ B
        return np.hstack([Cz @ J, Cz @ K + Dz])

    def _form_ABCD(self, A_d, B_d, C_nonimp, D_nonimp, C_imp, D_imp, J, K) -> npt.NDArray:
        """Rows applied to [x; u] (x = state before the reset):

            x[k+1]           = A_d (J x + K u) + B_d u
            y (no C1 term)   = C_n (J x + K u) + D_n u
            y (C1 x' term)   = C_i (J x + K u) + D_i u

        The two output blocks are kept separate for the C++/NPU code; their sum
        is the output.  (The "impulse" block is the finite term C1 E x', not an
        impulse.)
        """
        n_x, n_y, n_u = self.state_number(), self.output_number(), self.input_number()
        out = np.zeros((n_x + 2 * n_y, n_x + n_u))
        out[:n_x, :n_x] = A_d @ J
        out[:n_x, n_x:] = A_d @ K + B_d
        out[n_x:n_x + n_y, :n_x] = C_nonimp @ J
        out[n_x:n_x + n_y, n_x:] = C_nonimp @ K + D_nonimp
        out[n_x + n_y:, :n_x] = C_imp @ J
        out[n_x + n_y:, n_x:] = C_imp @ K + D_imp
        return out

    # ------------------------------------------------------------- h5 cache
    def _load_M_cache_from_file(self, file_path: str):
        """Load precomputed topologies written by save_iterative_matrix_to_file()."""
        import h5py
        with h5py.File(file_path, "r") as f:
            for raw_key in f.keys():
                if raw_key in ("metadata", "json_data", "input_data", "state", "switches"):
                    continue
                grp = f[raw_key]
                tf_key = "".join("T" if bit == "1" else "F" for bit in raw_key)
                self.M_cache[tf_key] = TopologyMatrices(
                    C1_DSW=np.array(grp["C1_DSW"][()], dtype=np.float64),
                    A_B_C_D_nonimp_C_D_imp=np.array(grp["A_B_C_D_nonimp_C_D_imp"][()], dtype=np.float64),
                )

    def save_iterative_matrix_to_file(self, file_path, end_simulation_time: float, iteration_step_number: int):
        """Write all topologies plus the recorded inputs/switch states for the C++/NPU code.

        Matrices are stored as float32 (what the C++/NPU code expects); the
        layout is unchanged from the original code.
        """
        if not file_path:
            return
        import h5py
        current_switch_states = self.switch_state.copy()
        net = self.network_matrix
        general_info = {
            "y_size": net.y_label_size,
            "u_size": net.u_label_size,
            "state_size": net.x_label_size,
            "iteration_frequency": self.iteration_frequency,
            "diode_size": len(self.diode_index),
            "switch_size": len(self.external_switch_index),
            "end_time": end_simulation_time,
            "iteration_step_number": iteration_step_number,
        }
        with h5py.File(file_path, "w") as f:
            vlen = h5py.special_dtype(vlen=str)
            ds = f.create_dataset("metadata/y_labels", (len(net.y_labels),), dtype=vlen)
            ds[:] = list(net.y_labels)
            ds = f.create_dataset("metadata/s_labels", (len(net.s_labels),), dtype=vlen)
            ds[:] = [net.m_column_labels_to_obj_map[lab].name for lab in net.s_labels]
            f.create_dataset("json_data/general_info", data=json.dumps(general_info),
                             dtype=h5py.string_dtype(encoding="utf-8"))
            for case in range(2 ** net.s_labels_size):
                bool_states, _ = int_to_binary_list(case, net.s_labels_size)
                topo = self.M_cache[self.generate_M_cache_key(bool_states)]
                name = "".join(str(int(x)) for x in bool_states)
                f.create_dataset(f"{name}/C1_DSW", data=topo.C1_DSW.astype(np.float32))
                f.create_dataset(f"{name}/A_B_C_D_nonimp_C_D_imp", data=topo.A_B_C_D_nonimp_C_D_imp.astype(np.float32))
            grp = f.create_group("input_data")
            for k, v in self.u_record.items():
                grp.create_dataset(k, data=np.asarray(v, dtype=np.float64))  # float64 as in the original files
            grp = f.create_group("state")
            for k, v in self.switch_diode_status_record.items():
                grp.create_dataset(name=k, data=v)
            grp = f.create_group("switches")
            for k, v in self.switch_record.items():
                grp.create_dataset(name=net.m_column_labels_to_obj_map[k].name, data=v)
        self.switch_state = current_switch_states

    # ------------------------------------------------------------- messages
    def _on_step(self) -> bool:
        return self.cur_system_time == 0 or is_rise_edge(self.iteration_frequency, self.cur_system_time)

    def update(self, message: Message):
        if isinstance(message, SystemTimeMessage):
            self.cur_system_time = message.get_time()
            return
        assert self.cur_system_time == message.system_time
        if not self._on_step():
            return
        if isinstance(message, VoltageCurrentMessage):
            label = message.source_column_label
            self.u[self.u_label_map[label], 0] = message.value
            self.u_record.setdefault(label, []).append(message.value)
        elif isinstance(message, OversamplingMessage):
            if message.system_time == 0:
                for key, value in message.switch_states_map.items():
                    ind = self.switch_label_index_map[key]
                    self.switch_state[ind] = bool(value)
                    self.switch_triggered[ind] = False
                # every element's column must match its initial state
                for lab in self.network_matrix.s_labels:
                    ele = self.network_matrix.m_column_labels_to_obj_map[lab]
                    idx = self.switch_label_index_map[lab]
                    assert lab == (ele.element_current_name if self.switch_state[idx] else ele.element_voltage_name)
                if len(self.switch_state) > 0:
                    self.iterative_all_possible_switch_scenarion()
            else:
                for key, value in message.switch_states_map.items():
                    ind = self.switch_label_index_map[key]
                    self.switch_triggered[ind] = bool(value) != self.switch_state[ind]
                    self.switch_state[ind] = bool(value)
            for key, value in message.switch_states_map.items():
                self.switch_record.setdefault(key, []).append(value)
        else:
            raise ValueError(f"unexpected message {type(message).__name__}")

    def publish(self):
        if self._on_step():
            self.iteration()

    # ------------------------------------------------------------ stepping
    def handle_external_switch(self) -> int:
        """Swap the network columns of external switches toggled this step."""
        list_to_swap = []
        for i, triggered in enumerate(self.switch_triggered):
            if triggered:
                sw_volt_lab, sw_I_lab = self.switch_index_label_map[i]
                # the column still holds the old state's label; swap it to the new one
                old_lab = sw_volt_lab if self.switch_state[i] else sw_I_lab
                assert self.network_matrix.s_labels[i] == old_lab
                list_to_swap.append(old_lab)
        if list_to_swap:
            self.swap_col_and_update(list_to_swap, assert_no_cache=True)
        return len(list_to_swap)

    IMPULSE_REL_TOL = 1e-6   # normalised impulse below this fraction of sum|[x;u]| counts as zero

    def update_diodes(self, topology_changed: bool, x_u: npt.NDArray) -> list[int]:
        """Single pass of the diode rule on the decision rows (see _form_C1_DSW).

        OFF -> ON : impulse in diode voltage > 0 when the topology just changed,
                    or voltage now > 0 and still > 0 one step ahead.
        ON -> OFF : impulse in diode current < 0 when the topology just changed,
                    or current now < 0 and still < 0 one step ahead.
        Every diode is decided in the topology after the external switches
        moved, so a diode whose change is forced by another diode's change
        follows one step later.  (Re-deciding in the new topology was tried and
        made the LLC less accurate: at coarse steps the second pass reacts to
        the overshoot caused by detecting zero crossings on the step grid.)
        An impulse row (scaled to a largest entry of 1) whose value is at most
        IMPULSE_REL_TOL * sum|[x; u]| is treated as zero: it is then
        cancellation round-off (seen as +-1e-19 in the LLC), and its sign would
        otherwise differ between float64 and float32 (C++/NPU) runs.  The C++
        and NPU code apply the same test.
        Returns the s-indices that toggled.
        """
        d = self.diode_number()
        C1_DSW_res = self.cur.C1_DSW @ x_u
        impulse = C1_DSW_res[0:d, 0].copy()
        impulse[np.abs(impulse) <= self.IMPULSE_REL_TOL * np.abs(x_u).sum()] = 0.0
        natural = C1_DSW_res[d:2 * d, 0]
        z_next = C1_DSW_res[2 * d:, 0]
        labels_to_swap, toggled = [], []
        for k, i in enumerate(self.diode_index):
            volt_lab, I_lab = self.switch_index_label_map[i]
            if not self.switch_state[i]:
                if (topology_changed and impulse[k] > 0) or (natural[k] > 0 and z_next[k] > 0):
                    self.switch_state[i] = True
                    labels_to_swap.append(volt_lab)
                    toggled.append(i)
            else:
                if (topology_changed and impulse[k] < 0) or (natural[k] < 0 and z_next[k] < 0):
                    self.switch_state[i] = False
                    labels_to_swap.append(I_lab)
                    toggled.append(i)
        if labels_to_swap:
            self.swap_col_and_update(labels_to_swap, assert_no_cache=True)
        return toggled

    def iteration(self):
        if self.cur_system_time == 0.0:
            self.swap_col_and_update([])
        self.switch_diode_status_record.setdefault("state", []).append(bool_list_to_uint32(self.switch_state))

        x_u = np.concatenate((self.x, self.u), axis=0)
        n_toggled = self.handle_external_switch()
        self.update_diodes(n_toggled > 0, x_u)

        n_x, n_y = self.state_number(), self.output_number()
        res = self.cur.A_B_C_D_nonimp_C_D_imp @ x_u
        self.y_cur = res[n_x:n_x + n_y] + res[n_x + n_y:n_x + 2 * n_y]
        if self.cur.J is not None:
            self.x_output.append((self.cur.J @ self.x + self.cur.K @ self.u)[:, 0].tolist())
        self.x = res[:n_x]

        self.time_t.append(self.cur_system_time)
        self.y_output.append(self.y_cur[:, 0].tolist())

    # -------------------------------------------------------------- results
    def output_names(self) -> list[str]:
        names = []
        for lab in self.network_matrix.y_labels:
            ele = self.network_matrix.m_column_labels_to_obj_map[lab]
            names.append(f"Voltage: {ele.name}" if isinstance(ele, Voltmeter) else f"Current: {ele.name}")
        return names

    def output_dataframe(self):
        import pandas as pd
        y = np.asarray(self.y_output, dtype=np.float64).reshape(len(self.time_t), -1)
        df = pd.DataFrame(y, columns=self.output_names())
        df.insert(0, "time", np.asarray(self.time_t))
        return df

    def save_output_csv(self, outputfile_name: str):
        self.output_dataframe().to_csv(outputfile_name, index=False)

    def plot_output_graph(self, ax1_y_ticks=None, ax2_y_ticks=None, outputfile_name: str | None = "output.csv"):
        import plotly.graph_objects as go
        from plotly.subplots import make_subplots
        df = self.output_dataframe()
        fig = make_subplots(rows=2, cols=1, shared_xaxes=True, subplot_titles=("Voltage", "Current"))
        for name in df.columns[1:]:
            fig.add_trace(go.Scatter(x=df["time"], y=df[name], mode="lines", name=name),
                          row=1 if name.startswith("Voltage") else 2, col=1)
        fig.update_layout(title="Output Graph", showlegend=True)
        fig.update_xaxes(title_text="Time", row=2, col=1)
        fig.update_yaxes(title_text="Voltage", row=1, col=1)
        fig.update_yaxes(title_text="Current", row=2, col=1)
        if ax1_y_ticks is not None:
            fig.update_yaxes(tickmode="linear", dtick=ax1_y_ticks, row=1, col=1)
        if ax2_y_ticks is not None:
            fig.update_yaxes(tickmode="linear", dtick=ax2_y_ticks, row=2, col=1)
        fig.show()
        if outputfile_name:
            df.to_csv(outputfile_name, index=False)

    def plot_switch_graph(self):
        import plotly.graph_objects as go
        from plotly.subplots import make_subplots
        t = np.asarray(self.time_t)
        fig = make_subplots(rows=1, cols=1, subplot_titles=("Switch state",))
        for lab, values in self.switch_record.items():
            ele = self.network_matrix.m_column_labels_to_obj_map[lab]
            fig.add_trace(go.Scatter(x=t, y=np.asarray(values, dtype=int), mode="lines", name=ele.name))
        fig.update_layout(xaxis_title="Time", yaxis_title="State", template="plotly_white")
        fig.show()


def run_simulation(netlist: list[str], end_sim_t: float, iteration_frequency: float, *,
                   supress_inconsistency: bool = False, integration_method: str = "zoh",
                   cache_file: str | None = None, h5_output_file: str = "",
                   show_progress: bool = True) -> StateSpaceSimulationModule:
    """Build the circuit from a netlist, simulate it and return the state-space module.

    Results are in .time_t, .y_output (see .output_dataframe()) and .x_output.
    """
    net = system_realization(list(netlist), supress_inconsistency)
    mm = MessageManager()
    time_msg = SystemTimeMessage(message_manager=mm)
    sw_msgs = [SwitchMessage(message_manager=mm) for _ in net.external_switch_labels]
    src_msgs = [VoltageCurrentMessage(manager=mm) for _ in net.u_labels]
    over_msg = OversamplingMessage(message_manager=mm)

    ss = StateSpaceSimulationModule(net, iteration_frequency, integration_method)
    ss.cache_file = cache_file
    over = SwitchOversampleModule(sample_frequency=iteration_frequency, network_matrix=net, oversample_message=over_msg)
    sources = [VoltageCurrentSimulationModule(net.m_column_labels_to_obj_map[lab], src_msgs[i])
               for i, lab in enumerate(net.u_labels)]
    switches = []
    for i, lab in enumerate(net.external_switch_labels):
        ele = net.m_column_labels_to_obj_map[lab]
        assert isinstance(ele, ExternalSwitch)
        switches.append(SwitchSimulationModule(ele, sw_msgs[i], system_clock_frequency=iteration_frequency))
    clock = SystemClockSimulationModule(iteration_frequency, time_msg)

    for mod in [over, ss] + sources + switches:
        time_msg.attach(mod)
    for mod in switches:
        mod.switch_message.attach(over)
    for mod in sources:
        mod.voltage_current_source_message.attach(ss)
    over_msg.attach(ss)
    clock.update_list_of_node_module([ss, over] + sources + switches)

    n_steps = clock.start_simuation(end_sim_t, show_progress=show_progress)
    if h5_output_file:
        ss.save_iterative_matrix_to_file(h5_output_file, end_simulation_time=end_sim_t, iteration_step_number=n_steps)
    return ss
