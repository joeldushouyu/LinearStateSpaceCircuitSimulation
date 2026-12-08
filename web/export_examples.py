"""Export the gallery examples for the web page (web/index.html).

For every example this runs the Python simulator once and writes
web/data/<id>.json (see circuit_data.page_data, which the circuit editor
uses too) plus the gallery extras: the comparison reset J0/K0 and the PLECS
reference.  web/test/<id>.ref.json holds the Python outputs, which
web/index.html?check compares against.  The page's "Steps per period" menu
loads web/data/<id>.x<N>.json: the same example built at N steps per
switching period (without the PLECS reference, which the page takes from
<id>.json). The SPICE references (web/data/<id>.spice.json) come from
web/spice_reference.py.

    python web/export_examples.py            # from the repository root
"""
import json
import os
import sys

import numpy as np

WEB = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(WEB)
sys.path[:0] = [ROOT, WEB]

from circuit_data import build_module, page_data   # noqa: E402
from circuits import (Circuit, boost, buck, dab, fb_llc, flyback, half_bridge_llc,   # noqa: E402
                      interleaved_boost, inverter_3ph)
from Simulation import run_simulation   # noqa: E402

OUT = WEB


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
# that PLECS (which locates events inside the step) does not show.  The
# full-bridge LLC needs 80 for the same reason (0.2 % from SPICE; 1 % at 40).
# The flyback's clamp diode conducts for about 0.2 us: 100 steps per period.
# Every example also has a SPICE reference (web/spice_reference.py).
EXAMPLES = [
    ("charge_sharing", charge_sharing(), 50, None, None),
    ("buck", buck(), 20, None, None),
    ("boost", boost(), 20, None, None),
    ("half_bridge_llc", half_bridge_llc(), 40, "csv_data/half-bridge-llc-plec-x20.csv", LLC_PLECS),
    ("fb_llc", fb_llc(), 80, None, None),
    ("dab", dab(), 40, None, None),
    ("inverter_3ph", inverter_3ph(), 200, None, None),
    ("flyback", flyback(), 100, None, None),
    ("interleaved_boost", interleaved_boost(), 40, None, None),
]


# Steps per switching period the page offers besides each example's own.
OVERSAMPLES = (10, 20, 40, 80)


def export(ex_id, c: Circuit, oversample, plecs_csv, plecs_map):
    fs = c.switch_frequency * oversample
    ss = run_simulation(c.netlist, c.end_time, fs, supress_inconsistency=c.supress_inconsistency,
                        integration_method=c.integration_method, show_progress=False)
    data = page_data(ss, c.netlist, c.end_time, c.switch_frequency, naive=ex_id == "charge_sharing")
    n_x, n_u, n_y = ss.state_number(), ss.input_number(), ss.output_number()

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

    options = sorted({*OVERSAMPLES, oversample})
    data = {"id": ex_id, "name": c.name, "oversample": oversample, "oversamples": options,
            "oversample_default": oversample, **data, "plecs": plecs}
    with open(os.path.join(OUT, "data", f"{ex_id}.json"), "w") as f:
        json.dump(data, f, separators=(",", ":"))
    y = np.asarray(ss.y_output, dtype=np.float64)
    with open(os.path.join(OUT, "test", f"{ex_id}.ref.json"), "w") as f:
        json.dump({"y": y.tolist()}, f)
    print(f"{ex_id}: {len(data['topologies'])} topologies, n_x={n_x} n_u={n_u} n_y={n_y}, "
          f"{data['steps']} steps, plecs={'yes' if plecs else 'no'}")
    for n in options:
        if n == oversample:
            continue
        ss_n = build_module(c.netlist, c.switch_frequency * n, c.integration_method,
                            supress_inconsistency=c.supress_inconsistency)
        variant = {"id": ex_id, "name": c.name, "oversample": n, "oversamples": options,
                   "oversample_default": oversample, **page_data(ss_n, c.netlist, c.end_time, c.switch_frequency, naive=ex_id == "charge_sharing"), "plecs": None}
        with open(os.path.join(OUT, "data", f"{ex_id}.x{n}.json"), "w") as f:
            json.dump(variant, f, separators=(",", ":"))
        print(f"  x{n}: {variant['steps']} steps")


if __name__ == "__main__":
    only = set(sys.argv[1:])
    for ex in EXAMPLES:
        if not only or ex[0] in only:
            export(*ex)
