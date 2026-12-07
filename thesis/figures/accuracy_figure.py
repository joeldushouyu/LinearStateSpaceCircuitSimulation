"""Thesis figure: half-bridge LLC at x20, PLECS vs. original vs. corrected Python.

Run from the repository root:  python thesis/figures/accuracy_figure.py
Writes thesis/images/llc-x20-corrected-vs-plecs.png
"""
import os
import sys

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, REPO)

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd

from circuits import half_bridge_llc
from Simulation import run_simulation


def column(df, meter):
    """First column whose name contains the meter name (PLECS 'X:Measured', ours 'Voltage: X')."""
    for c in df.columns:
        name = c.split(":")[1].strip() if c.startswith(("Voltage:", "Current:")) else c.split(":")[0]
        if name == meter:
            return df[c].values
    raise KeyError(meter)


c = half_bridge_llc()


def corrected(oversample):
    return run_simulation(c.netlist, c.end_time, oversample * c.switch_frequency, supress_inconsistency=True,
                          integration_method=c.integration_method, show_progress=False).output_dataframe()


new20, new40 = corrected(20), corrected(40)
old = pd.read_csv(os.path.join(REPO, "csv_data", "Half-bridge-llcx20.csv"))      # original code, x20
plecs = pd.read_csv(os.path.join(REPO, "csv_data", "half-bridge-llc-plec-x20.csv"))
traces = [(plecs, "PLECS", dict(color="k", lw=1.8)),
          (old, "original reset, x20", dict(color="tab:orange", lw=1.0, ls="--")),
          (new20, "corrected reset, x20", dict(color="tab:blue", lw=1.0)),
          (new40, "corrected reset, x40", dict(color="tab:green", lw=1.0, ls="-."))]

panels = [("AML1", "AML1", "$i_{L1}$ / A", (3.96e-3, 4.0e-3)),
          ("VMC1", "VC1", "$v_{C1}$ / V", (3.96e-3, 4.0e-3)),
          ("VMout", "Vmout", "$v_{out}$ / V", (0.0, 4.0e-3))]
fig, axes = plt.subplots(len(panels), 1, figsize=(6.2, 7.4))
for ax, (ours, theirs, ylabel, (t0, t1)) in zip(axes, panels):
    for df, label, style in traces:
        t = df.iloc[:, 0].values
        y = column(df, theirs if df is plecs else ours)
        m = (t >= t0) & (t <= t1)
        ax.plot(t[m] * 1e3, y[m], label=label, **style)
    ax.set_ylabel(ylabel)
    ax.set_xlabel("time / ms")
    ax.grid(True, lw=0.3)
axes[2].set_ylim(25, 40)
axes[0].legend(loc="upper center", bbox_to_anchor=(0.5, 1.32), fontsize=8, ncol=2)
fig.tight_layout()
out = os.path.join(REPO, "thesis", "images", "llc-x20-corrected-vs-plecs.png")
fig.savefig(out, dpi=200)
print("wrote", out)
