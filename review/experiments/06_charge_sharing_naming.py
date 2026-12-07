import numpy as np
from sim_driver import run, outputs
for charged, empty in [("CA", "CB"), ("CB", "CA")]:
    net = ["Vin, N1, 0, 10, 0", "R1, N1, NA, 10", f"{charged}, NA, 0, 1e-6", f"{empty}, NB, 0, 1e-6",
           "S1, NA, NB, OFF, 1000, 0.5, 0.0", "R2, NB, 0, 1e6", "VM1, NA, 0", "VM2, NB, 0"]
    ss, nm = run(net, 0.7e-3, 1e6)
    t, y, lab = outputs(ss, nm); L = {n:i for i,n in enumerate(lab)}
    sw = np.array(ss.switch_record[list(ss.switch_record)[0]], dtype=bool); k = np.argmax(sw)
    print(f"charged cap named {charged}, empty named {empty}: dependent={ss.dependent_state_labels}; "
          f"V right after closing = {y[k+1, L['VM1']]:.3f} V (charge-conserving answer 5.244 V)")
