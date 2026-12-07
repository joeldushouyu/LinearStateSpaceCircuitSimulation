import numpy as np
from sim_driver import run, outputs, HALF_BRIDGE_LLC
rows = []
def hook(ss):
    orig = ss.iteration
    def it():
        x_prev = ss.x_with_dep[:,0].copy()
        key_before = ss.generate_M_cache_key([bool(s) for s in ss.switch_state]) if None not in ss.switch_state else "----"
        orig()
        rows.append((ss.cur_system_time, key_before, ss.generate_M_cache_key(ss.switch_state), x_prev[:4].copy(), ss.y_cur[:,0].copy(), ss.use_impulse_in_y_output))
    ss.iteration = it
ss, net = run(HALF_BRIDGE_LLC, 40e-6, 2e6, hook=hook)
lab = [net.m_column_labels_to_obj_map[l].name for l in net.y_labels]; L = {n:i for i,n in enumerate(lab)}
print("t(us)  topo(S1 S2 D1 D2) before->after   x_prev[I_L1,I_LS0,I_LS1,I_LS2]          y: AMD1    AMD2   VMD1   VMD2  VMout  use_imp")
for t, k0, k1, x, y, ui in rows:
    if 27e-6 <= t <= 34e-6:
        print(f"{t*1e6:5.1f}  {k0}->{k1}   {np.array2string(x, precision=1, suppress_small=True):40s} {y[L['AMD1']]:8.1f} {y[L['AMD2']]:7.1f} {y[L['VMD1']]:6.1f} {y[L['VMD2']]:6.1f} {y[L['VMout']]:6.2f}  {ui}")
