import sim_driver  # puts the repo on sys.path
from Element import ExternalSwitch, Node
from Simulation import SwitchSimulationModule
import numpy as np
print("f_sw     duty  oversample | ON fraction over 50 periods (target = duty)")
for f, d, ovs in [(100e3, .5, 20), (50e3, .6, 20), (50e3, .5, 20), (100e3, .5, 30), (100e3, .5, 7), (100e3, .37, 20), (60, .5, 20), (1000, .5, 1000)]:
    sw = ExternalSwitch("S", Node("a"), Node("b"), True, f, d, 0.0)
    m = SwitchSimulationModule(sw, None, f*ovs)
    n = 50*ovs
    vals = [sw.initial_switch_state] + [m.pwm_at_time_t(k/(f*ovs), 0.0) for k in range(1, n)]
    print(f"{f:8.0f} {d:5.2f} {ovs:5d}      | {np.mean(vals):.4f}")
