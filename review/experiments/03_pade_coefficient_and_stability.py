import numpy as np, scipy.linalg as sl
from sim_driver import run, HALF_BRIDGE_LLC
import util

ss, net = run(HALF_BRIDGE_LLC, 2e-6, 2e6)   # just build all 16 topologies
dt = 5e-7
print("topology   max|eig(A)*dt|  rho(expm)  rho(Pade03-as-coded)  rho(Pade03-correct)  rho(Pade02)   ||Ad_code-expm||/||expm||")
worst = 0
for key, cd in sorted(ss.M_cache.items()):
    if key == "":
        continue
    A = np.array(cd[5], dtype=np.float64)
    Ad_code = np.array(cd[18], dtype=np.float64)
    n = A.shape[0]; I = np.eye(n); Z = A * dt
    E = sl.expm(Z)
    D_code = I - Z + Z @ Z / 2 - Z @ Z @ Z / 3          # what util.get_pade_03_integeration builds
    D_true = I - Z + Z @ Z / 2 - Z @ Z @ Z / 6          # Pade(0,3): 1/sum_{k<=3} (-z)^k/k!
    P03c = np.linalg.inv(D_code); P03t = np.linalg.inv(D_true)
    P02 = np.linalg.inv(I - Z + Z @ Z / 2)
    rho = lambda M: np.max(np.abs(np.linalg.eigvals(M)))
    rel = np.linalg.norm(Ad_code - E) / np.linalg.norm(E)
    worst = max(worst, rel)
    print(f"{key}   {np.max(np.abs(np.linalg.eigvals(A)))*dt:12.3f}  {rho(E):9.4f}  {rho(P03c):20.4f}  {rho(P03t):19.4f}  {rho(P02):11.4f}   {rel:.3e}")
    assert np.allclose(Ad_code, P03c, rtol=1e-3, atol=1e-5), "cached Ad is not the -1/3 formula?"

# scalar check of the coefficient: local error of each rational approx vs e^z
print()
for z in [0.01, 0.1, 0.5]:
    e = np.exp(z)
    c = 1 / (1 - z + z**2/2 - z**3/3); t = 1 / (1 - z + z**2/2 - z**3/6)
    print(f"z={z:5}: |code-e^z|={abs(c-e):.2e}  |pade03-e^z|={abs(t-e):.2e}")
# amplification on the imaginary axis (undamped oscillation), worst case
w = np.linspace(0, 4, 4001)
for name, b3 in [("as coded (-1/3)", -1/3), ("Pade(0,3) (-1/6)", -1/6)]:
    D = 1 - 1j*w + (1j*w)**2/2 + b3*(1j*w)**3
    g = 1/np.abs(D)
    print(f"{name}: max |R(i w dt)| = {g.max():.3f} at w*dt = {w[g.argmax()]:.2f}")
g2 = 1/np.abs(1 - 1j*w + (1j*w)**2/2); print(f"Pade(0,2): max |R(i w dt)| = {g2.max():.3f}")
