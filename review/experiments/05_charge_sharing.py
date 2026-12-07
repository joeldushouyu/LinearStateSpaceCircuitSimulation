import numpy as np
from sim_driver import run, outputs
# C1 is charged to 10 V through R1; at ~0.5 ms switch S1 connects the empty C2 in parallel.
# Ideal answer (charge conservation): both jump to (C1*10 + C2*0)/(C1+C2), then recharge with tau = R1*(C1+C2).
def case(C1, C2, order):
    body = {
        "C1": f"C1, NA, 0, {C1}",
        "C2": f"C2, NB, 0, {C2}",
    }
    net = ["Vin, N1, 0, 10, 0", "R1, N1, NA, 10"] + [body[k] for k in order] + [
           "S1, NA, NB, OFF, 1000, 0.5, 0.0", "R2, NB, 0, 1e6", "VM1, NA, 0", "VM2, NB, 0"]
    ss, nm = run(net, 0.7e-3, 1e6)
    t, y, lab = outputs(ss, nm); L = {n:i for i,n in enumerate(lab)}
    sw = np.array(ss.switch_record[[k for k in ss.switch_record][0]], dtype=bool)
    k = np.argmax(sw)                       # first step with the switch closed
    tau = 10*(C1+C2); dt = 1e-6
    v0 = 10*C1/(C1+C2)
    ideal = [10 - (10 - v0)*np.exp(-(j*dt)/tau) for j in range(1, 4)]
    print(f"C1={C1:g} C2={C2:g} netlist order {order}: dependent state chosen = {ss.dependent_state_labels}")
    print(f"   before switch: V1={y[k-1, L['VM1']]:.3f} V2={y[k-1, L['VM2']]:.3f}")
    print(f"   sim  after: V1/V2 at steps k+1..k+3 = " + ", ".join(f"{y[k+j, L['VM1']]:.3f}/{y[k+j, L['VM2']]:.3f}" for j in range(1, 4)))
    print(f"   ideal after (charge conserved)      = " + ", ".join(f"{v:.3f}" for v in ideal))
case(1e-6, 1e-6, ["C1", "C2"])
case(1e-6, 1e-6, ["C2", "C1"])
case(1e-6, 9e-6, ["C1", "C2"])
