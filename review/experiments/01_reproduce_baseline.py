import time, sys, numpy as np, pandas as pd
from sim_driver import run, outputs, HALF_BRIDGE_LLC, REPO
t0 = time.time()
ss, net = run(HALF_BRIDGE_LLC, 0.004, 2e6)
print("run time %.1fs" % (time.time() - t0))
t, y, labels = outputs(ss, net)
print("labels", labels)
print("x_labels", net.x_labels, "u", net.u_labels, "s", net.s_labels)
ref = pd.read_csv(f"{REPO}/csv_data/Half-bridge-llcx20.csv")
yr = ref.values[:, 1:]
print("shape mine", y.shape, "stored", yr.shape)
print("max |mine - stored csv| per column:")
for i, c in enumerate(ref.columns[1:]):
    print("  %-22s %.3e" % (c, np.max(np.abs(y[:, i] - yr[:, i]))))
