import numpy as np, traceback
from sim_driver import run, outputs
# (a) capacitor clamped directly to a voltage source while S1 is closed (state tied to u => B2 != 0)
net = ["Vin, N1, 0, 10, 0", "S1, N1, NA, OFF, 1000, 0.5, 0.0", "C1, NA, 0, 1e-6", "R1, NA, 0, 1e3", "VM1, NA, 0"]
ss, nm = run(net, 1.3e-3, 1e6)
t, y, lab = outputs(ss, nm)
sw = np.array(ss.switch_record[list(ss.switch_record)[0]], dtype=bool)
on = np.where(sw)[0]; k_open = on[-1] + 1
print(f"(a) while S1 closed: output VM1 = {y[on[5],0]:.3f} V, stored state V_C1 = {ss.x_output[on[5]] if ss.x_output else 'n/a'}")
print(f"    right after S1 opens (t={t[k_open]*1e3:.3f} ms): VM1 = {y[k_open+1,0]:.3f} V  (should start at 10 V and decay with tau=1 ms)")
print(f"    B_dependent of the closed topology: {np.array(ss.M_cache['T'][9]).ravel()}  (used by the iteration? see Simulation.iteration)")
# (b) two independent voltage sources
net2 = ["Va, N1, 0, 5, 0", "Ra, N1, N2, 1", "Vb, N3, 0, 3, 0", "Rb, N3, N2, 1", "C1, N2, 0, 1e-6", "VM1, N2, 0"]
try:
    ss2, nm2 = run(net2, 20e-6, 1e6)
    t2, y2, _ = outputs(ss2, nm2); print("(b) two sources ran; final VM1 =", y2[-1])
except Exception as e:
    print("(b) two sources FAILED:", type(e).__name__, str(e).splitlines()[0][:150])
