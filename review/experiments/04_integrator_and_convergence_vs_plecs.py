import sys, time, numpy as np, pandas as pd, scipy.linalg as sl
import sim_driver
from sim_driver import run, outputs, HALF_BRIDGE_LLC, REPO
import Simulation

def make(kind):
    def f(A, B, dt):
        A = np.asarray(A, dtype=np.float64); B = np.asarray(B, dtype=np.float64)
        n, m = A.shape[0], B.shape[1]; I = np.eye(n); Z = A*dt
        if kind == "expm":  # exact zero-order-hold
            M = np.zeros((n+m, n+m)); M[:n,:n] = A*dt; M[:n,n:] = B*dt
            E = sl.expm(M); return E[:n,:n], E[:n,n:]
        b = {"pade03": [-1, 1/2, -1/6], "coded03": [-1, 1/2, -1/3], "pade02": [-1, 1/2], "beuler": [-1]}[kind]
        D = I.copy(); P = I.copy()
        for c in b:
            P = P @ Z; D = D + c*P
        Dinv = np.linalg.inv(D)
        # integral of the rational approx: A^{-1}(Dinv - I) = -dt * (sum_k c_k Z^{k-1}) Dinv
        S = np.zeros_like(I); P = I.copy()
        for c in b:
            S = S + c*P; P = P @ Z
        return Dinv, (-dt * S @ Dinv) @ B
    return f

plecs = pd.read_csv(f"{REPO}/csv_data/half-bridge-llc-plec-x20.csv")
tp = plecs.iloc[:,0].values
def col(df, name): return df[[k for k in df.columns if k.startswith(name+":")][0]].values
pairs = {"VMout":"Vmout", "AML1":"AML1", "VMC1":"VC1", "AMIout":"AMI0", "AMD1":"AM_D1"}

runs = [(k, 20) for k in ["coded03", "pade03", "pade02", "expm"]] + [("expm", 40), ("expm", 100), ("expm", 200)]
print("method   x   | RMS(py-PLECS) in [3,4] ms:  " + "  ".join(f"{p:>7s}" for p in pairs) + " | mean Vout | run s")
for kind, ovs in runs:
    Simulation.get_pade_03_integeration = make(kind)
    t0 = time.time()
    ss, net = run(HALF_BRIDGE_LLC, 0.004, 100e3*ovs)
    t, y, labels = outputs(ss, net); L = {n:i for i,n in enumerate(labels)}
    win = t >= 0.003
    errs = []
    for py, pl in pairs.items():
        b = np.interp(t, tp, col(plecs, pl))
        errs.append(np.sqrt(np.mean((y[win, L[py]] - b[win])**2)))
    print(f"{kind:8s} {ovs:3d} | {'':27s}" + "  ".join(f"{e:7.3f}" for e in errs) + f" | {y[win, L['VMout']].mean():8.3f} | {time.time()-t0:5.1f}")
print("PLECS mean Vout:", np.interp(t, tp, col(plecs,'Vmout'))[t>=0.003].mean())
