"""Behavioural tests of the simulator.

Run with:  python -m pytest -q tests
"""
import math
import os
import sys

import numpy as np
import pandas as pd
import pytest
import scipy.linalg
import sympy as sp

from circuits import full_bridge_llc, half_bridge_llc
from Element import Capacitor, ExternalSwitch, Inductor, Node
from Simulation import StateSpaceSimulationModule, SwitchSimulationModule, run_simulation
from util import INTEGRATION_METHODS, discretize

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


def sim(netlist, end, fs, **kw):
    return run_simulation(netlist, end, fs, show_progress=False, **kw)


def outputs(ss):
    """DataFrame indexed by meter name."""
    df = ss.output_dataframe()
    df.columns = ["time"] + [c.split(": ", 1)[1] for c in df.columns[1:]]
    return df


def energy_matrix(net):
    """E with stored energy = x' E x / 2, in the order of net.x_labels."""
    labels = list(net.x_labels)
    E = sp.zeros(len(labels), len(labels))
    for i, lab in enumerate(labels):
        ele = net.m_column_labels_to_obj_map[lab]
        if isinstance(ele, Capacitor):
            E[i, i] = ele.capacitance
        else:
            assert isinstance(ele, Inductor)
            E[i, i] = ele.inductance
            for name, k in zip(ele.mutual_inductor_names, ele.K_factors):
                other = net.element_name_obj_map[name]
                j = labels.index(other.element_current_name)
                E[i, j] = k * sp.sqrt(ele.inductance * other.inductance)
    return np.array(E.subs(net.symbolic_to_value_map), dtype=np.float64)


# --------------------------------------------------------------------- PWM
@pytest.mark.parametrize("f_sw, duty, oversample", [
    (100e3, 0.5, 20), (100e3, 0.5, 30), (100e3, 0.5, 7), (50e3, 0.6, 20),
    (100e3, 0.37, 100), (60, 0.5, 20), (1000, 0.5, 1000),
])
def test_pwm_duty_is_exact(f_sw, duty, oversample):
    sw = ExternalSwitch("S", Node("a"), Node("b"), True, f_sw, duty, 0.0)
    m = SwitchSimulationModule(sw, None, f_sw * oversample)
    periods = 50
    on = [m.pwm_at_time_t(k / (f_sw * oversample)) for k in range(periods * oversample)]
    # ON when the step midpoint is in the ON part: ceil(D*N - 1/2) steps (= D*N when integer)
    assert sum(on) == math.ceil(duty * oversample - 0.5 - 1e-9) * periods


def test_pwm_matches_original_sequence_for_llc_x20():
    """The thesis results used the original sampler; at x20 it was exact, keep its phase."""
    f, D, fs = 100e3, 0.5, 2e6

    def legacy(t):
        period, dt = 1 / f, 1 / fs
        tip = t - period * math.floor(t / period)
        tip = round(tip / dt, 9) * dt
        return tip + dt <= D * period or tip + dt >= period

    sw = ExternalSwitch("S", Node("a"), Node("b"), True, f, D, 0.0)
    m = SwitchSimulationModule(sw, None, fs)
    ks = range(1, 8000)
    assert [m.pwm_at_time_t(k / fs) for k in ks] == [legacy(k / fs) for k in ks]


# -------------------------------------------------------------- integrators
def _stable_system(n=4, m=2, seed=0):
    rng = np.random.default_rng(seed)
    A = rng.normal(size=(n, n))
    A -= (np.max(np.linalg.eigvals(A).real) + 1.0) * np.eye(n)
    return A, rng.normal(size=(n, m))


def _exact(A, B, h):
    n, m = A.shape[0], B.shape[1]
    M = np.zeros((n + m, n + m))
    M[:n, :n], M[:n, n:] = A * h, B * h
    E = scipy.linalg.expm(M)
    return E[:n, :n], E[:n, n:]


@pytest.mark.parametrize("method, order", [
    ("pade03", 3), ("pade02", 2), ("trapezoid", 2), ("backward_euler", 1), ("forward_euler", 1), ("radau", 5),
])
def test_integrator_order(method, order):
    """Local error of A_d and B_d is O(h^(order+1))."""
    A, B = _stable_system()
    errs = []
    for h in (0.02, 0.01):
        Ad, Bd = discretize(A, B, h, method)
        Ae, Be = _exact(A, B, h)
        errs.append(max(np.abs(Ad - Ae).max(), np.abs(Bd - Be).max()))
    rate = math.log2(errs[0] / errs[1])
    assert rate == pytest.approx(order + 1, abs=0.35)


def test_zoh_is_exact():
    A, B = _stable_system()
    Ad, Bd = discretize(A, B, 0.1, "zoh")
    Ae, Be = _exact(A, B, 0.1)
    np.testing.assert_allclose(Ad, Ae, atol=1e-13)
    np.testing.assert_allclose(Bd, Be, atol=1e-13)


def test_pade03_cubic_coefficient():
    """Pade(0,3) of e^z is 1/(1 - z + z^2/2 - z^3/6) (the thesis code used -1/3)."""
    z = -0.3
    Ad, _ = discretize(np.array([[z]]), np.array([[1.0]]), 1.0, "pade03")
    assert Ad[0, 0] == pytest.approx(1 / (1 - z + z**2 / 2 - z**3 / 6))


def test_unknown_method_rejected():
    with pytest.raises(ValueError):
        discretize(np.eye(1), np.eye(1), 1.0, "nope")
    assert "zoh" in INTEGRATION_METHODS


# ------------------------------------------------------- simple circuits
def test_rc_charging_matches_analytic_solution():
    R, C, V = 1e3, 1e-6, 10.0
    net = ["Vin, N1, 0, 10, 0", f"R1, N1, NA, {R}", f"C1, NA, 0, {C}", "VM1, NA, 0"]
    ss = sim(net, 3e-3, 1e5)
    df = outputs(ss)
    expected = V * (1 - np.exp(-df.time.values / (R * C)))
    np.testing.assert_allclose(df.VM1.values, expected, atol=1e-9)


def test_two_independent_sources():
    net = ["Va, N1, 0, 5, 0", "Ra, N1, N2, 1", "Vb, N3, 0, 3, 0", "Rb, N3, N2, 1", "C1, N2, 0, 1e-6", "VM1, N2, 0"]
    df = outputs(sim(net, 20e-6, 1e6))
    assert df.VM1.values[-1] == pytest.approx(4.0)


def test_current_source_charges_rc():
    """1 A into R || C: v = R (1 - exp(-t / RC))."""
    R, C = 10.0, 1e-6
    df = outputs(sim(["I1, 0, N1, 1, 0", f"R1, N1, 0, {R}", f"C1, N1, 0, {C}", "VM1, N1, 0"], 50e-6, 1e6))
    np.testing.assert_allclose(df.VM1.values, R * (1 - np.exp(-df.time.values / (R * C))), atol=1e-9)


def test_lc_without_resistors():
    """No resistor at all (the F block of the network matrix is empty): v_C = V (1 - cos wt)."""
    L, C = 1e-3, 1e-6
    df = outputs(sim(["V1, N1, 0, 10, 0", f"L1, N1, N2, {L}", f"C1, N2, 0, {C}", "VM1, N2, 0"], 200e-6, 1e6))
    w = 1 / math.sqrt(L * C)
    np.testing.assert_allclose(df.VM1.values, 10 * (1 - np.cos(w * df.time.values)), atol=1e-6)


def test_circuit_without_states():
    """A resistive divider has no state; the step is the output equation alone."""
    df = outputs(sim(["V1, N1, 0, 10, 0", "R1, N1, N2, 3", "R2, N2, 0, 2", "VM1, N2, 0"], 5e-6, 1e6))
    np.testing.assert_allclose(df.VM1.values, 4.0)


def test_inductors_in_series_share_one_current():
    """L1 and L2 in series: one state is dependent from the start (needs the
    initial-topology check off); together they act as L1 + L2."""
    L = 1e-3
    net = ["V1, N1, 0, 10, 0", f"L1, N1, N2, {L}", f"L2, N2, N3, {L}", "R1, N3, 0, 1", "VM1, N3, 0"]
    df = outputs(sim(net, 1e-3, 1e5, supress_inconsistency=True))
    np.testing.assert_allclose(df.VM1.values, 10 * (1 - np.exp(-df.time.values / (2 * L))), atol=1e-9)


def test_netlist_file(tmp_path):
    from circuits import load_netlist_file
    p = tmp_path / "rc.cir"
    p.write_text("# from the editor\n# fs = 1e5\n# end = 3e-3\n# method = zoh\n"
                 "Vin, N1, 0, 10, 0\nR1, N1, NA, 1000\nC1, NA, 0, 1e-6\nVM1, NA, 0\n")
    c, fs = load_netlist_file(str(p))
    assert (fs, c.end_time, c.integration_method, c.name) == (1e5, 3e-3, "zoh", "rc")
    assert c.netlist == ["Vin, N1, 0, 10, 0", "R1, N1, NA, 1000", "C1, NA, 0, 1e-6", "VM1, NA, 0"]


def _charge_sharing(C1, C2, order):
    body = {"C1": f"C1, NA, 0, {C1}", "C2": f"C2, NB, 0, {C2}"}
    net = ["Vin, N1, 0, 10, 0", "R1, N1, NA, 10"] + [body[k] for k in order] + [
        "S1, NA, NB, OFF, 1000, 0.5, 0.0", "R2, NB, 0, 1e6", "VM1, NA, 0", "VM2, NB, 0"]
    ss = sim(net, 0.7e-3, 1e6)
    df = outputs(ss)
    closed = np.asarray(next(iter(ss.switch_record.values())), dtype=bool)
    k = int(np.argmax(closed))
    return df, k


@pytest.mark.parametrize("order", [["C1", "C2"], ["C2", "C1"]])
def test_charge_sharing_conserves_charge_whatever_the_names(order):
    """C1 at 10 V, C2 at 0 V, switch closes: both must go to (C1*10 + C2*0)/(C1+C2).

    The original A_dependent rule kept one capacitor's voltage (10 V or 0 V
    depending on element names)."""
    C1, C2 = 1e-6, 9e-6
    df, k = _charge_sharing(C1, C2, order)
    v1_before = df.VM1.values[k - 1]
    assert v1_before == pytest.approx(10.0, abs=1e-6)
    v_shared = C1 * v1_before / (C1 + C2)
    assert df.VM1.values[k] == pytest.approx(v_shared, rel=1e-9)
    assert df.VM2.values[k] == pytest.approx(v_shared, rel=1e-9)
    # then both recharge through R1 with tau = R1 (C1 + C2)
    tau, h = 10 * (C1 + C2), 1e-6
    for j in range(1, 4):
        expected = 10 - (10 - v_shared) * math.exp(-j * h / tau)
        assert df.VM1.values[k + j] == pytest.approx(expected, rel=1e-6)  # R2 = 1 MOhm bleeds a little


def test_capacitor_clamped_to_source_keeps_its_voltage():
    """While S1 is closed the capacitor is tied to the 10 V source (B2 != 0). When it
    opens the capacitor must start from 10 V and decay with tau = 1 ms. The original
    code dropped the -A22^-1 B2 u term and restarted it at 0 V."""
    net = ["Vin, N1, 0, 10, 0", "S1, N1, NA, OFF, 1000, 0.5, 0.0", "C1, NA, 0, 1e-6", "R1, NA, 0, 1e3", "VM1, NA, 0"]
    ss = sim(net, 1.3e-3, 1e6)
    df = outputs(ss)
    closed = np.asarray(next(iter(ss.switch_record.values())), dtype=bool)
    on = np.where(closed)[0]
    assert np.allclose(df.VM1.values[on], 10.0)
    k_open = on[-1] + 1
    assert df.VM1.values[k_open] == pytest.approx(10.0)
    assert df.VM1.values[k_open + 100] == pytest.approx(10 * math.exp(-100e-6 / 1e-3), rel=1e-9)


# ------------------------------------------------------------ the LLC
@pytest.fixture(scope="module")
def llc_x40():
    c = half_bridge_llc()
    return sim(c.netlist, c.end_time, 40 * c.switch_frequency, supress_inconsistency=True)


def test_reset_matrices_are_projections(llc_x40):
    """J J = J and J K = 0: resetting an already consistent state changes nothing."""
    for key, topo in llc_x40.M_cache.items():
        if topo.J is None:
            continue
        J, K = topo.J, topo.K
        np.testing.assert_allclose(J @ J, J, atol=1e-9 * max(1.0, np.abs(J).max()), err_msg=key)
        np.testing.assert_allclose(J @ K, 0, atol=1e-9 * max(1.0, np.abs(K).max()), err_msg=key)


def test_reset_never_creates_energy():
    """At every topology change of the LLC the reset may dissipate stored energy
    but never create it (the original rule created up to +37 %)."""
    c = half_bridge_llc()
    events = []
    orig = StateSpaceSimulationModule.iteration

    def spy(self):
        x, u, before = self.x.copy(), self.u.copy(), self.cur
        orig(self)
        if self.cur is not before and self.cur.J is not None:
            events.append((x, self.cur.J @ x + self.cur.K @ u, self.cur.K))
    StateSpaceSimulationModule.iteration = spy
    try:
        ss = sim(c.netlist, 1e-3, 20 * c.switch_frequency, supress_inconsistency=True)
    finally:
        StateSpaceSimulationModule.iteration = orig
    E = energy_matrix(ss.network_matrix)
    assert len(events) > 100
    for x, x_plus, K in events:
        assert np.all(K == 0)   # no state is clamped to the source in this circuit
        e0, e1 = 0.5 * (x.T @ E @ x).item(), 0.5 * (x_plus.T @ E @ x_plus).item()
        assert e1 <= e0 * (1 + 1e-9) + 1e-12


def test_llc_t0_output_uses_consistent_state(llc_x40):
    """At t = 0 the primary voltage is 85 V in PLECS (the original code reported 0 V)."""
    assert outputs(llc_x40).VMp.values[0] == pytest.approx(85.0, abs=0.1)


def test_llc_matches_plecs(llc_x40):
    plecs = pd.read_csv(os.path.join(REPO, "csv_data", "half-bridge-llc-plec-x20.csv"))
    tp = plecs.iloc[:, 0].values

    def pcol(name):
        return plecs[[c for c in plecs.columns if c.startswith(name + ":")][0]].values
    df = outputs(llc_x40)
    w = df.time.values >= 0.003
    rms = {}
    for ours, theirs in {"VMout": "Vmout", "AML1": "AML1", "VMC1": "VC1", "AMD1": "AM_D1"}.items():
        ref = np.interp(df.time.values[w], tp, pcol(theirs))
        rms[ours] = np.sqrt(np.mean((df[ours].values[w] - ref) ** 2))
    assert rms["VMout"] < 0.2          # output ~35 V
    assert rms["AML1"] < 0.5           # resonant current ~6 A amplitude
    assert rms["VMC1"] < 10            # resonant capacitor ~650 V amplitude
    assert rms["AMD1"] < 2
    assert df.VMout.values[w].mean() == pytest.approx(pcol("Vmout")[tp >= 0.003].mean(), rel=0.005)


def test_h5_cache_round_trip(tmp_path):
    """The float32 matrices written for the C++/NPU code reproduce the float64 run:
    same topology at every step (no sign ties decided differently) and outputs
    equal to float32 precision."""
    import h5py
    c = half_bridge_llc()
    fs = 20 * c.switch_frequency
    path = str(tmp_path / "llc.h5")
    a = sim(c.netlist, 1e-3, fs, supress_inconsistency=True, h5_output_file=path)
    with h5py.File(path, "r") as f:
        n_x, n_y, n_u, d = 6, a.output_number(), 1, 2
        assert f["0000/A_B_C_D_nonimp_C_D_imp"].shape == (n_x + 2 * n_y, n_x + n_u)
        assert f["0000/C1_DSW"].shape == (3 * d, n_x + n_u)
        assert f["0000/C1_DSW"].dtype == np.float32
    b = sim(c.netlist, 1e-3, fs, supress_inconsistency=True, cache_file=path)
    assert a.switch_diode_status_record["state"] == b.switch_diode_status_record["state"]
    ya, yb = np.asarray(a.y_output), np.asarray(b.y_output)
    scale = np.abs(ya).max(axis=0) + 1e-9
    assert np.max(np.abs(ya - yb) / scale) < 1e-4


def test_full_bridge_llc_runs_close_to_plecs():
    """Smoke test of a netlist with controlled sources and undamped parasitics."""
    c = full_bridge_llc()
    ss = sim(c.netlist, c.end_time, 30 * c.switch_frequency, supress_inconsistency=True,
             integration_method=c.integration_method)
    df = outputs(ss)
    plecs = pd.read_csv(os.path.join(REPO, "csv_data", "full-bridge-llc-plecx30.csv"))
    ref = plecs[[k for k in plecs.columns if k.startswith("Vmout:")][0]].values[plecs.iloc[:, 0].values >= 0.8e-3]
    assert df.VMout.values[df.time.values >= 0.8e-3].mean() == pytest.approx(ref.mean(), rel=0.1)



def test_short_current_source_line_names_the_element():
    import pytest
    from FormNetworkMatrix import system_realization
    with pytest.raises(ValueError, match="I1: a current source line"):
        system_realization(["I1, N1, 0, 1", "R1, N1, 0, 1", "VM1, N1, 0"], True)


def test_main_needs_exactly_one_circuit():
    import subprocess
    root = os.path.join(os.path.dirname(__file__), "..")
    for args in ([], ["buck", "--netlist", "x.cir"]):
        r = subprocess.run([sys.executable, "main.py", *args], capture_output=True, text=True, cwd=root)
        assert r.returncode == 2 and "netlist" in r.stderr
