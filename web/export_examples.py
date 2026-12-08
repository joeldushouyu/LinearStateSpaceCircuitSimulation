"""Export the gallery examples for the web page (web/index.html).

For every example this runs the Python simulator once and writes
web/data/<id>.json with everything the page needs: the netlist, labels,
PWM and source settings, and for every topology the matrices the C++/NPU
code steps with (C1_DSW, A_B_C_D_nonimp_C_D_imp) plus the ones shown on
the page (A, B, J, K, A_d, B_d, eigenvalues).  web/test/<id>.ref.json holds
the Python outputs, which web/index.html?check compares against.

    python web/export_examples.py            # from the repository root
"""
import json
import math
import os
import sys

import numpy as np
import sympy as sp

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, ROOT)

from circuits import Circuit, boost, buck, half_bridge_llc   # noqa: E402
from Element import Capacitor, Diode, ExternalSwitch, Inductor, Voltmeter  # noqa: E402
from Simulation import run_simulation   # noqa: E402

OUT = os.path.join(ROOT, "web")


def charge_sharing() -> Circuit:
    """C1 charges through R1; S1 dumps it into C2, which R2 drains."""
    return Circuit("charge_sharing", [
        "Vin, N1, 0, 10, 0",
        "AMin, N1, N1a",
        "R1, N1a, NA, 10",
        "C1, NA, 0, 1e-6",
        "S1, NA, NB, OFF, 20000, 0.5, 0.0",
        "C2, NB, 0, 4e-6",
        "R2, NB, 0, 20",
        "VMC1, NA, 0",
        "VMC2, NB, 0",
    ], 20000, 2e-4)


# PLECS meter name -> netlist meter name, for the meters shown on the page
LLC_PLECS = {"Vmout": "VMout", "Vp": "VMp", "VC1": "VMC1", "AML1": "AML1",
             "AM_D1": "AMD1", "AM_D2": "AMD2"}

# id, circuit, oversampling, PLECS reference and its meter map.  The LLC runs at
# 40 steps per period: at 20 the on-grid diode turn-off leaves a +-1.4 V ripple
# that PLECS (which locates events inside the step) does not show.
EXAMPLES = [
    ("charge_sharing", charge_sharing(), 50, None, None),
    ("buck", buck(), 20, None, None),
    ("boost", boost(), 20, None, None),
    ("half_bridge_llc", half_bridge_llc(), 40, "csv_data/half-bridge-llc-plec-x20.csv", LLC_PLECS),
]


def energy_matrix(net):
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


def naive_projection(t, net):
    """Reset that keeps the independent states and sets the dependent ones to match.

    J projects onto the states allowed in the topology, weighted so that charge
    and flux are kept.  This returns the projection onto the same set that
    leaves the independent states unchanged instead (the rule the original code
    used: keep one capacitor's voltage), for the page's comparison mode.
    """
    J = np.asarray(t.J, dtype=np.float64)
    dual = lambda lab: ("I_" if lab.startswith("V_") else "V_") + lab[2:]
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


def mat(a):
    return np.asarray(a, dtype=np.float64).tolist()


def export(ex_id, c: Circuit, oversample, plecs_csv, plecs_map):
    fs = c.switch_frequency * oversample
    ss = run_simulation(c.netlist, c.end_time, fs, supress_inconsistency=c.supress_inconsistency,
                        integration_method=c.integration_method, show_progress=False)
    net = ss.network_matrix
    n_x, n_u, n_y = ss.state_number(), ss.input_number(), ss.output_number()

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
        sources.append({"name": ele.name, "amplitude": ele.amplitude, "frequency": ele.frequency})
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
        assert np.allclose(Cy @ t.J, y_rows[:, :n_x], atol=1e-9 * max(1, np.abs(y_rows).max()))
        ev = np.linalg.eigvals(t.A) if n_x else np.zeros(0)
        # The reduced A has a zero column (and eigenvalue) per dependent state; drop those.
        n_dep = len(t.dependent_state_labels)
        ev = sorted(ev, key=abs)[n_dep:] if n_dep else list(ev)
        J0 = naive_projection(t, net)
        topologies[key] = {
            "C1_DSW": mat(t.C1_DSW), "ABCD": mat(ABCD),
            "A": mat(t.A), "B": mat(t.B), "J": mat(t.J), "K": mat(t.K), "J0": mat(J0), "K0": mat((np.eye(J0.shape[0]) - J0) @ np.asarray(t.K, dtype=np.float64)),
            "Ad": mat(t.A_d), "Bd": mat(t.B_d), "Cy": mat(Cy), "Dy": mat(Dy),
            "eig": [[float(z.real), float(z.imag)] for z in ev],
            "independent": t.independent_state_labels, "dependent": t.dependent_state_labels,
        }

    plecs = None
    if plecs_csv:
        import pandas as pd
        ref = pd.read_csv(os.path.join(ROOT, plecs_csv))
        cols = {}
        for col in ref.columns[1:]:
            meter = plecs_map.get(col.split(":")[0])
            if meter:
                cols[meter] = [float(f"{v:.5g}") for v in ref[col].values]
        assert len(cols) == len(plecs_map), cols.keys()
        t = ref.iloc[:, 0].values
        plecs = {"t0": float(t[0]), "dt": float(t[1] - t[0]), "n": len(t), "cols": cols}

    data = {
        "id": ex_id, "name": c.name, "netlist": c.netlist, "f_sw": c.switch_frequency,
        "oversample": oversample, "fs": fs, "end_time": c.end_time,
        "steps": int(math.ceil(c.end_time * fs)), "method": c.integration_method,
        "impulse_rel_tol": ss.IMPULSE_REL_TOL,
        "states": states, "sources": sources, "outputs": outputs, "switches": switches,
        "diode_index": ss.diode_index, "E": mat(energy_matrix(net)),
        "topologies": topologies, "plecs": plecs,
    }
    with open(os.path.join(OUT, "data", f"{ex_id}.json"), "w") as f:
        json.dump(data, f, separators=(",", ":"))
    y = np.asarray(ss.y_output, dtype=np.float64)
    with open(os.path.join(OUT, "test", f"{ex_id}.ref.json"), "w") as f:
        json.dump({"y": y.tolist()}, f)
    print(f"{ex_id}: {len(topologies)} topologies, n_x={n_x} n_u={n_u} n_y={n_y}, "
          f"{data['steps']} steps, plecs={'yes' if plecs else 'no'}")


if __name__ == "__main__":
    only = set(sys.argv[1:])
    for ex in EXAMPLES:
        if not only or ex[0] in only:
            export(*ex)
