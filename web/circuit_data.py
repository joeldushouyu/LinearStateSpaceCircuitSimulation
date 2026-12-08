"""Turn a netlist into the JSON the web pages step with.

Shared by web/export_examples.py (the gallery, which also runs the Python
simulation for the reference outputs) and web/py-worker.js (the circuit
editor, which runs this file in the browser through Pyodide), so both pages
get the same matrices from the same code.

The JSON holds the netlist, labels, PWM and source settings, and for every
switch/diode state the matrices the C++/NPU code steps with (C1_DSW,
A_B_C_D_nonimp_C_D_imp) plus the ones shown on the page (A, B, J, K, A_d, B_d,
eigenvalues).  web/sim.js steps it.  "discrete" holds A_d, B_d for every
integration method (util.INTEGRATION_METHODS), so the pages can switch the
method without deriving anything again: only the state rows of the step
change, x[k+1] = A_d (J x + K u) + B_d u.
"""
import json
import math

import numpy as np
import sympy as sp

from Element import Capacitor, Diode, ExternalSwitch, Voltmeter
from FormNetworkMatrix import system_realization
from Simulation import StateSpaceSimulationModule, run_simulation
from util import INTEGRATION_METHODS, discretize

# The editor refuses runs longer than this (web/sim.js keeps every step of
# every output and state in memory).
MAX_STEPS = 400_000


def energy_matrix(net) -> np.ndarray:
    """E with stored energy = x' E x / 2 (as in tests/test_simulation.py)."""
    labels = list(net.x_labels)
    E = sp.zeros(len(labels), len(labels))
    for i, lab in enumerate(labels):
        ele = net.m_column_labels_to_obj_map[lab]
        if isinstance(ele, Capacitor):
            E[i, i] = ele.capacitance
        else:
            E[i, i] = ele.inductance
            for name, k in zip(ele.mutual_inductor_names, ele.K_factors):
                other = net.element_name_obj_map[name]
                E[i, labels.index(other.element_current_name)] = k * sp.sqrt(ele.inductance * other.inductance)
    return np.array(E.subs(net.symbolic_to_value_map), dtype=np.float64)


def naive_projection(t, net) -> np.ndarray:
    """Reset that keeps the independent states and sets the dependent ones to match.

    J projects onto the states allowed in the topology, weighted so that charge
    and flux are kept.  This returns the projection onto the same set that
    leaves the independent states unchanged instead (the rule the original code
    used: keep one capacitor's voltage), for the gallery's comparison mode.
    """
    J = np.asarray(t.J, dtype=np.float64)

    def dual(lab):   # V_C1 <-> I_C1
        return ("I_" if lab.startswith("V_") else "V_") + lab[2:]

    ind = [list(net.x_labels).index(dual(lab)) for lab in t.independent_state_labels]
    U, sv, _ = np.linalg.svd(J)
    m = int((sv > 1e-9 * max(sv[0], 1e-300)).sum())
    if m != len(ind):
        raise ValueError(f"rank of J is {m}, but {len(ind)} independent states; cannot build the comparison reset")
    Z = U[:, :m]
    R = Z @ np.linalg.inv(Z[ind, :])
    P = np.zeros_like(J)
    P[:, ind] = R
    return P


def step_growth(Ad: np.ndarray, n_dep: int) -> float:
    """Largest |eigenvalue| of A_d over the independent states: above 1 the
    step makes errors grow (the method is unstable at this h).  Each dependent
    state adds a zero column to A, so an eigenvalue 1 to A_d; those are left out."""
    if not Ad.size:
        return 0.0
    ev = np.linalg.eigvals(Ad)
    if n_dep:
        ev = ev[np.argsort(np.abs(ev - 1.0))][n_dep:]
    return float(np.abs(ev).max(initial=0.0))


def discrete_steps(t, h: float) -> dict:
    """{method: {"Ad", "Bd", "growth"}} for every integration method; a method
    that fails for this topology is left out."""
    out = {}
    n_dep = len(t.dependent_state_labels)
    for name in INTEGRATION_METHODS:
        try:
            Ad, Bd = discretize(t.A, t.B, h, name)
        except (np.linalg.LinAlgError, ValueError, ArithmeticError):
            continue
        if np.isfinite(Ad).all() and np.isfinite(Bd).all():
            out[name] = {"Ad": mat(Ad), "Bd": mat(Bd), "growth": step_growth(Ad, n_dep)}
    return out


def mat(a) -> list:
    return np.asarray(a, dtype=np.float64).tolist()


def build_module(netlist: list[str], fs: float, method: str = "zoh", *,
                 supress_inconsistency: bool = False, progress=None) -> StateSpaceSimulationModule:
    """Realize the netlist and build the matrices of every switch/diode state."""
    net = system_realization(list(netlist), supress_inconsistency)
    ss = StateSpaceSimulationModule(net, fs, method)
    ss.build_all_topologies(progress)
    return ss


def page_data(ss: StateSpaceSimulationModule, netlist: list[str], end_time: float, f_sw: float,
              *, naive: bool = False) -> dict:
    """Everything web/sim.js and web/app.js need, as plain JSON-able values.

    f_sw sets the default zoom ("steps per period"); 0 when nothing switches.
    naive adds J0/K0, the comparison reset of the gallery's first example.
    """
    net = ss.network_matrix
    n_x, n_y = ss.state_number(), ss.output_number()
    fs = ss.iteration_frequency

    switches = []
    for i, (v_lab, _) in ss.switch_index_label_map.items():
        ele = net.m_column_labels_to_obj_map[v_lab]
        if isinstance(ele, Diode):
            switches.append({"name": ele.name, "kind": "diode", "init": bool(ele.initial_switch_state)})
        else:
            assert isinstance(ele, ExternalSwitch)
            switches.append({"name": ele.name, "kind": "switch", "f": ele.switch_frequency,
                             "duty": ele.duty_cycle, "delay": ele.time_delay,
                             "high_first": bool(ele.pwm_value_at_each_new_cycle)})
    sources = []
    for lab in net.u_labels:
        ele = net.m_column_labels_to_obj_map[lab]
        sources.append({"name": ele.name, "amplitude": ele.amplitude, "frequency": ele.frequency,
                        "unit": "V" if ele.is_voltage_source else "A"})
    outputs = []
    for lab in net.y_labels:
        ele = net.m_column_labels_to_obj_map[lab]
        outputs.append({"name": ele.name, "unit": "V" if isinstance(ele, Voltmeter) else "A"})
    states = []
    for lab in net.x_labels:
        ele = net.m_column_labels_to_obj_map[lab]
        cap = isinstance(ele, Capacitor)
        states.append({"name": ele.name, "label": lab, "unit": "V" if cap else "A",
                       "value": ele.capacitance if cap else ele.inductance})

    topologies = {}
    for key, t in ss.M_cache.items():
        if t.J is None or len(key) != len(switches):   # "" = before the switches were set
            continue
        ABCD = t.A_B_C_D_nonimp_C_D_imp
        # output rows applied to x+ (J, K removed), for the page's "without reset" mode
        Cy, Dy = t.C, t.D
        y_rows = ABCD[n_x:n_x + n_y] + ABCD[n_x + n_y:]
        if n_x and n_y:
            assert np.allclose(Cy @ t.J, y_rows[:, :n_x], atol=1e-9 * max(1, np.abs(y_rows).max()))
        ev = np.linalg.eigvals(t.A) if n_x else np.zeros(0)
        # The reduced A has a zero column (and eigenvalue) per dependent state; drop those.
        n_dep = len(t.dependent_state_labels)
        ev = sorted(ev, key=abs)[n_dep:] if n_dep else list(ev)
        topo = {
            "C1_DSW": mat(t.C1_DSW), "ABCD": mat(ABCD),
            "A": mat(t.A), "B": mat(t.B), "J": mat(t.J), "K": mat(t.K),
            "Ad": mat(t.A_d), "Bd": mat(t.B_d), "Cy": mat(Cy), "Dy": mat(Dy),
            "eig": [[float(z.real), float(z.imag)] for z in ev],
            "independent": t.independent_state_labels, "dependent": t.dependent_state_labels,
            "discrete": discrete_steps(t, 1.0 / fs),
        }
        if naive:
            J0 = naive_projection(t, net)
            topo["J0"] = mat(J0)
            topo["K0"] = mat((np.eye(J0.shape[0]) - J0) @ np.asarray(t.K, dtype=np.float64))
        topologies[key] = topo

    return {
        "netlist": list(netlist), "f_sw": f_sw, "fs": fs, "end_time": end_time,
        "steps": int(math.ceil(end_time * fs)), "method": ss.integration_method,
        "impulse_rel_tol": ss.IMPULSE_REL_TOL,
        "states": states, "sources": sources, "outputs": outputs, "switches": switches,
        "diode_index": ss.diode_index, "E": mat(energy_matrix(net)),
        "topologies": topologies,
    }


def _explain(e: Exception) -> str:
    """One readable line for an exception raised while building a circuit."""
    root = e
    while root.__cause__ is not None:
        root = root.__cause__
    msg = str(e) or type(e).__name__
    if isinstance(root, np.linalg.LinAlgError) or "Singular" in msg:
        msg += (" (a singular matrix: a transformer with coupling k = 1, or a loop or cut set"
                " that fixes a state completely, can cause this)")
    return msg


def reference_json(request_json: str) -> str:
    """The Python simulation's outputs for an editor request (editor.html?check
    compares web/sim.js against them): {"y": [[output per meter] per step]}."""
    req = json.loads(request_json)
    ss = run_simulation(req["netlist"], req["end_time"], req["fs"], supress_inconsistency=True,
                        integration_method=req.get("method", "zoh"), show_progress=False)
    return json.dumps({"y": np.asarray(ss.y_output, dtype=np.float64).tolist()})


# The editor's last build: (netlist, module). A new time step or method for the
# same netlist (the results' Time step menu) only discretises it again, which
# takes milliseconds instead of deriving every topology.
_last: tuple[tuple[str, ...], StateSpaceSimulationModule] | None = None


def _module(netlist: list[str], fs: float, method: str, progress=None) -> StateSpaceSimulationModule:
    global _last
    if _last is not None and _last[0] == tuple(netlist):
        ss = _last[1]
        ss.set_step(fs, method)
        return ss
    _last = None   # a failed build must not leave the old circuit behind
    ss = build_module(netlist, fs, method, supress_inconsistency=True, progress=progress)
    _last = (tuple(netlist), ss)
    return ss


def editor_json(request_json: str, progress=None) -> str:
    """Entry point for web/py-worker.js.

    request: {"netlist": [...], "fs": Hz, "end_time": s, "f_sw": Hz, "method": "zoh"}
    returns: the page data, or {"error": "..."}.
    """
    req = json.loads(request_json)
    try:
        steps = math.ceil(req["end_time"] * req["fs"])
        if not 0 < steps <= MAX_STEPS:
            raise ValueError(f"{steps:,} steps; the page allows 1 to {MAX_STEPS:,}. "
                             "Use a longer time step or a shorter run.")
        # The initial-topology check is skipped: circuits whose first topology
        # already has dependent states (a DC source across a capacitor,
        # inductors in series) are handled by the state reset like any other
        # topology. A changing source tied to a state is not (its derivative
        # is lost); the editor's checks (web/netlist.js) report that case.
        ss = _module(req["netlist"], req["fs"], req.get("method", "zoh"), progress)
        data = page_data(ss, req["netlist"], req["end_time"], req.get("f_sw", 0.0))
    except Exception as e:   # reported on the page instead of a traceback
        return json.dumps({"error": _explain(e)})
    return json.dumps(data, separators=(",", ":"))
