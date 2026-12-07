import numpy as np
from sim_driver import run, outputs, HALF_BRIDGE_LLC

# inductance / capacitance matrix E in x order ['I_L1','I_LS0','I_LS1','I_LS2','V_C1','V_C2']
Ls = np.array([280e-6, 968e-9, 968e-9]); K = np.full((3,3), 0.99); np.fill_diagonal(K, 1.0)
Lm = K*np.sqrt(np.outer(Ls, Ls))
E = np.zeros((6,6)); E[0,0] = 60e-6; E[1:4,1:4] = Lm; E[4,4] = 24e-9; E[5,5] = 1000e-6
energy = lambda x: 0.5*x @ E @ x

rec = []
def hook(ss):
    orig = ss.iteration
    state = {"key": None}
    def it():
        x_prev = ss.x_with_dep[:,0].astype(np.float64).copy(); u = ss.u[:,0].astype(np.float64).copy() if ss.u.shape[1]==1 else ss.u[0].astype(np.float64)
        orig()
        key = ss.generate_M_cache_key(ss.switch_state)
        if state["key"] is not None and key != state["key"]:
            rec.append((ss.cur_system_time, state["key"], key, x_prev, u))
        state["key"] = key
    ss.iteration = it

ss, net = run(HALF_BRIDGE_LLC, 0.004, 2e6, hook=hook)
assert net.x_labels == ['I_L1','I_LS0','I_LS1','I_LS2','V_C1','V_C2'], net.x_labels
worst = []
for (t, k0, k1, x, u) in rec:
    cd = ss.M_cache[k1]
    M0 = np.array(cd[4], dtype=np.float64); Adep = np.array(cd[8], dtype=np.float64); Bdep = np.array(cd[9], dtype=np.float64)
    dep = [i for i in range(6) if not np.allclose(Adep[i], np.eye(6)[i])]
    ind = [i for i in range(6) if i not in dep]
    x_code = Adep @ x
    # charge/flux-conserving jump: differential rows of the new topology keep M0*E*x, algebraic rows enforced
    rows = [r for r in range(M0.shape[0]) if np.any(np.abs(M0[r]) > 1e-12)]
    G = np.vstack([M0[rows] @ E, (np.eye(6) - Adep)[dep]])
    h = np.concatenate([M0[rows] @ E @ x, (Bdep @ u)[dep]])
    x_ok, *_ = np.linalg.lstsq(G, h, rcond=None)
    d = np.abs(x_code - x_ok)
    worst.append((d[:4].max(), t, k0, k1, x[:4], x_code[:4], x_ok[:4], energy(x), energy(x_code), energy(x_ok)))
worst.sort(key=lambda r: -r[0])
print(f"topology changes: {len(rec)}")
big = [w for w in worst if w[0] > 0.5]
print(f"changes where code's inductor-current jump differs from the flux-conserving jump by > 0.5 A: {len(big)}")
gain = [w for w in worst if w[8] > w[7]*(1+1e-6) + 1e-12]
print(f"changes where the code's jump INCREASES stored energy (physically impossible): {len(gain)}")
for w in worst[:4]:
    print(f"  t={w[1]*1e6:8.2f}us {w[2]}->{w[3]}  |diff|={w[0]:.2f} A")
    print(f"     before      I_L1,I_LS0,I_LS1,I_LS2 = {np.array2string(w[4], precision=2)}  W={w[7]*1e3:.4f} mJ")
    print(f"     code        = {np.array2string(w[5], precision=2)}  W={w[8]*1e3:.4f} mJ")
    print(f"     conserving  = {np.array2string(w[6], precision=2)}  W={w[9]*1e3:.4f} mJ")
