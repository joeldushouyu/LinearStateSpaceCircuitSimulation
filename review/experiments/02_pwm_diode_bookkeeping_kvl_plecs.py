import numpy as np, pandas as pd
from sim_driver import run, outputs, HALF_BRIDGE_LLC, REPO
from Element import Diode

events = {"corrupt": [], "diode_flips": 0, "steps": 0}
def hook(ss):
    net = ss.network_matrix
    orig_iter = ss.iteration
    def checked_iteration():
        orig_iter()
        events["steps"] += 1
        for i in ss.diode_index:
            v_lab, i_lab = ss.switch_index_label_map[i]
            expected = i_lab if ss.switch_state[i] else v_lab
            if net.s_labels[i] != expected:
                events["corrupt"].append((ss.cur_system_time, i, ss.switch_state[i], net.s_labels[i]))
    ss.iteration = checked_iteration

ss, net = run(HALF_BRIDGE_LLC, 0.004, 2e6, hook=hook)
t, y, labels = outputs(ss, net)
L = {n: i for i, n in enumerate(labels)}

# --- E1: PWM duty actually applied
for lab, rec in ss.switch_record.items():
    r = np.array(rec, dtype=float)
    print(f"E1 {lab}: ON fraction = {r.mean():.4f} over {len(r)} samples; first 40 = {''.join('1' if v else '0' for v in r[:40])}")

# --- E3: diode bookkeeping corruption
print(f"E3 steps={events['steps']}, diode label/state mismatches={len(events['corrupt'])}")
for e in events["corrupt"][:5]:
    print("   t=%.3e diode_idx=%d state=%s s_label=%s" % e)

# --- E8: KVL around the primary loop: Vsw2 = VL1 + VC1 + Vp
res = y[:, L["VMSw2"]] - (y[:, L["VML1"]] + y[:, L["VMC1"]] + y[:, L["VMp"]])
bad = np.abs(res) > 1e-2 * 1000
print(f"E8 KVL residual |Vsw2-(VL1+VC1+Vp)|: max={np.abs(res).max():.2f} V, steps with >10 V error: {bad.sum()} / {len(res)}")
print("    first offending times:", t[bad][:6])

# --- PLECS comparison
plecs = pd.read_csv(f"{REPO}/csv_data/half-bridge-llc-plec-x20.csv")
hil = pd.read_csv(f"{REPO}/csv_data/half-bridge-llc-plec-hilx20.csv")
pairs = {"VMout": "Vmout", "AML1": "AML1", "VMC1": "VC1", "AMIout": "AMI0", "VMp": "Vp", "AMD1": "AM_D1", "VML1": "VL1"}
def col(df, name):
    c = [k for k in df.columns if k.startswith(name + ":")][0]
    return df[c].values
tp = plecs.iloc[:, 0].values; th = hil.iloc[:, 0].values
print("time grids: py", t[:3], "plecs", tp[:3], "hil", th[:3], "lens", len(t), len(tp), len(th))
win = t >= 0.003
print("PLECS comparison over t in [3ms, 4ms] (RMS diff, and RMS of PLECS signal):")
for py, pl in pairs.items():
    a = y[:, L[py]]
    b = np.interp(t, tp, col(plecs, pl)); h = np.interp(t, th, col(hil, pl))
    rms = lambda v: np.sqrt(np.mean(v[win]**2))
    print(f"  {py:7s} py-plecs {rms(a-b):9.3f}  py-hil {rms(a-h):9.3f}  hil-plecs {rms(h-b):9.3f}  |plecs| {rms(b):9.3f}")
print("mean Vout last ms: py %.3f plecs %.3f hil %.3f" % (y[win, L['VMout']].mean(), np.interp(t, tp, col(plecs,'Vmout'))[win].mean(), np.interp(t, th, col(hil,'Vmout'))[win].mean()))
