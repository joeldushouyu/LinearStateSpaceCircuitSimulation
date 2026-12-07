# Review of the Python state-space simulator (and the method in the thesis)

Branch `python-sim-review`. This review covers the Python simulator only (`FormNetworkMatrix.py`, `util.py`,
`Simulation.py`, `main.py`) and thesis chapters 3–4 and §6.2. It does not cover the C++ and NPU code. However, both
load the per-topology matrices that Python writes (`C1_DSW`, `A_B_C_D_nonimp_C_D_imp` in the `.h5` file), so every
issue below in the discretisation or the jump rule also affects them.

Each claim below was checked by running the code. The scripts are in `review/experiments/`, with how to run them at the
end. The test case is the half-bridge LLC from `main.py` (x20, 0.5 µs, 4 ms), unless stated otherwise. My headless
driver reproduces `csv_data/Half-bridge-llcx20.csv` bit for bit (`01_reproduce_baseline.py`).

---

## Summary

| # | Finding | Kind | Severity | Evidence |
|---|---------|------|----------|----------|
| 1 | The state jump at a topology change does not conserve charge/flux. Which state is "kept" is arbitrary (it depends on element names), and in the LLC it creates energy | Method (thesis §4.4–4.5, eq. 4.19/4.23) | **High** | 05, 06, 07, 08 |
| 2 | "Padé(0,3)" uses −1/3 for the cubic coefficient; the correct value is −1/6. As coded the scheme is only 2nd order and amplifies undamped modes by up to 2.75×/step. Even the correct Padé(0,3) is not A-stable | Code bug + method | **High** | 03 |
| 3 | Accuracy is first order in Δt whatever the integrator, because events only happen on step boundaries. At x20 the AC waveforms differ from PLECS by about 30–50 % RMS | Method / claims in §6.2 | **High** for the thesis claims | 02, 04 |
| 4 | The input part of a dependent state (`B_dependent`, i.e. −A22⁻¹B2·u) is computed but never used. A capacitor clamped to a source "forgets" its voltage | Code bug (and eq. 4.19 omits it) | Medium | 09 |
| 5 | Diode states are decided per diode in a single pass, with no consistency iteration (not a complementarity solve). The impulse branches also do not check the diode's current state | Method + latent bug | Medium | 08, code reading |
| 6 | The PWM sampler gives the wrong duty depending on floating-point rounding: 53.3 % at x30, 55 % at 60 Hz x20 (exact at the LLC's x20) | Code bug | Medium (affects the full-bridge x30 runs) | 10 |
| 7 | Any circuit with two or more independent sources crashes | Code bug | Medium | 09 |
| 8 | The whole reference simulation runs in float32. The trajectory is sensitive enough that float32 vs float64 changes mean Vout by 1 % | Numerical | Medium | 04 |
| 9 | The "impulse" output part is really the derivative-dependent term C1·E·ẋ and is not impulsive. Dropping it at diode-toggle steps gives wrong instantaneous outputs | Method / naming | Low–Medium | code + t=0 sample |
| 10 | Smaller code issues: VCIS netlist bug, dead `simpilfied` path, stale tests, BDF labelled Radau, … | Code quality | Low | see §5 |

Hypotheses I checked and **could not** confirm in the LLC run: diode label/state bookkeeping never got out of sync
(0 mismatches in 8000 steps), the primary-loop KVL holds at every output sample, and the PWM duty is exact at x20.

---

## Status after the fixes (working tree, not committed)

The Python code and the thesis source (`thesis/`) were changed as follows. The experiment scripts in
`review/experiments/` still describe the **original** code: they use its API (commit 552fa41), so run them against a
checkout of that commit.

| # | Status | Where |
|---|--------|-------|
| 1 | **Fixed.** The reset is `x+ = J x- + K u` (charge/flux conserving, J² = J, JK = 0), folded into the precomputed matrices: `x_{k+1} = (A_d J) x_k + (A_d K + B_d) u_k`. Same `.h5` layout. | `util.apply_inductance_capactiance_to_state_matrix`, thesis §4.6 |
| 2 | **Fixed.** Padé(0,3) uses −1/6. The default is exact ZOH (`expm` of the augmented matrix); Padé(0,2) (L-stable) is available and used by the full-bridge LLC, whose undamped nH/nF parasitics need damping. | `util.discretize`, `circuits.py`, thesis §4.7.2 |
| 3 | **Open (documented).** Events are still placed on the step grid. Corrected x40 matches PLECS (VMout RMS 0.10 V); x20 still has a ±1.4 V Vout oscillation. Sub-step event location is listed as future work. | thesis §6.2.1, ch. 7 |
| 4 | **Fixed** by K. | — |
| 5 | **Partly.** Impulse branches now check the diode's state, sign typos in the thesis are fixed, and a round-off tolerance makes float32 and float64 pick the same topologies. A consistency iteration was tried and made coarse steps worse, so it is single-pass by design (documented). | `Simulation.update_diodes`, thesis §4.7.3 |
| 6 | **Fixed.** Integer step index, step-midpoint sampling. | `Simulation.SwitchSimulationModule` |
| 7 | **Fixed.** `u` is (m, 1). | `Simulation.py` |
| 8 | **Fixed.** float64 throughout; the `.h5` is still written as float32. | `Simulation.py` |
| 9 | **Fixed.** Outputs are evaluated at x⁺ and always include C1·E·ẋ (LLC VMp at t=0: 85.0 V, PLECS 85.3 V). | `Simulation.iteration`, thesis eq. 4.33 |
| 10 | **Fixed** (VCIS nodes, simplified-path labels, inductor sort, `main.py` is a CLI, tests in `tests/`, deps). | — |

Run `python -m pytest -q tests` (30 tests: analytic RC, charge sharing, clamped capacitor, J/K projection, energy never
created at a reset, LLC vs PLECS at x40, `.h5` round trip, full bridge mean Vout). `poetry.lock` is stale: run
`poetry lock`.

**C++/NPU (done in the follow-up commit):** the half-bridge LLC `Metadata_*.h5` files are regenerated (fixes 1, 2, 4);
the C++ reference and the NPU kernels always add the impulse block (fix 9), only let an impulse move a diode away
from its present state, and apply the round-off threshold `1e-6 * sum|[x; u]|` to impulse rows that the generator
scales to a largest entry of 1 (fix 5; same rule in Python). The compiled C++ reference reproduces Python (max
relative output difference 2.5e-6 to 1.8e-5) on the half-bridge LLC x20/x40, full-bridge LLC x30, boost and buck, and
over 40 ms of the LLC. The NPU kernels are changed but were not compiled or run (no XRT/mlir-aie on this machine).
The two boost-PFC `.h5` files are not regenerated.

---

## 1. The jump at a topology change (the main mathematical issue)

### What the thesis/code does
When a switch event makes some states algebraically dependent, eq. 4.14/4.19 splits x = (x1, x2) and the code sets

    x⁺ = A_dependent · x⁻   with   A_dependent = [[I, 0], [−A22⁻¹A21, 0]]

So the "independent" states x1 are kept unchanged, and the dependent states x2 are overwritten by the new
constraint (`util.py:357–362`, applied in `Simulation.py:780` as `A_dependent @ Ad`).

### Why this is not right in general
Across an ideal switching instant, x may step but stays bounded, while ẋ may contain a Dirac. Integrate the
differential rows of the **new** topology, M_d·E·ẋ = A_d·x + B_d·u, over [t⁻, t⁺]. The right-hand side integrates to 0,
so

    M_d·E·x⁺ = M_d·E·x⁻          (charge / flux-linkage conservation)
    A_alg·x⁺ + B_alg·u = 0       (new algebraic constraints)

This is the standard consistent re-initialisation of an index-1 switched linear network. It has a unique solution and
does not depend on which states you call "independent". The thesis rule agrees with it only when M_f12 = 0 (eq. 4.11),
i.e. when the kept and overwritten states are not coupled through E or through the reduced M. Capacitors in parallel,
inductors in series, and **coupled windings** (the LLC transformer) all violate this.

The Hungarian matching (§4.4, `util.py:520–562`) uses costs that are all 0 or ∞. It therefore finds *a* perfect
matching, not an optimal one, and which variables become "independent" is arbitrary. Because the jump keeps x1, the
simulated physics depends on that arbitrary choice.

### Evidence
* **Charge sharing** (`05`, `06`). C1 = 1 µF is charged to 10 V, and a switch then connects an empty 1 µF capacitor.
  The right answer is 5 V, then recharging (5.244 V one step later). The simulator gives **0.488 V**: C1 was chosen as
  dependent and its charge deleted. If the charged capacitor is named `CB` instead of `CA`, the *same circuit* gives
  **10.000 V**.
* **LLC** (`07`). At each of the 1635 topology changes in the 4 ms run I compared the code's jump with the
  charge/flux-conserving jump. In 676 of them the inductor currents differ by more than 0.5 A. In 12 the code's jump
  **increases** the stored energy ½xᵀEx, which is impossible: an ideal switching event can only dissipate. Worst case
  (t = 33 µs, D1 turning off): energy goes 289.6 → 395.9 mJ. The conserving jump gives 280.8 mJ.
* **Interaction with event timing** (`08`). At 32.5 µs, D1 carries +74 A and falls at about 800 A/µs, because the
  secondary leakage is only about 10 nH. The current crosses zero inside the step, but the diode stays on until the
  step boundary, so it ends at **−306 A** (reverse current). The diode then turns off and the 306 A is discarded
  without conserving flux, and D2 fires with a 151 A spike on the next step. This chain (a large overshoot past the
  zero crossing, then a non-conserving reset) plausibly explains the instabilities you saw. It also explains why
  adding small capacitors across the diodes, or going to x200, "fixed" the full-bridge case: a capacitor across the
  diode means turning the diode off no longer creates a dependent inductor current.

### Fix (no runtime cost)
The conserving jump depends only on the **new** topology, so it can be precomputed like everything else:

    x⁺ = J_α·x⁻ + K_α·u,    [J_α K_α] = G_α⁻¹·[[M_d E, 0], [0, −B_alg]],   G_α = [[M_d E], [A_alg]]

Then fold it into the per-topology matrices you already cache: x_{k+1} = Ad·J_α·x_k + (Ad·K_α + Bd)·u_k. The NPU
data flow (one matrix-vector multiply per step) stays the same. This also removes the need for the
dependent/independent bookkeeping and the Hungarian step for the dynamics.

## 2. The "Padé(0,3)" discretisation

`util.py:1115` sets `b3 = -1/3`. Padé(0,3) of eᶻ is 1/(1 − z + z²/2 − **z³/6**). Results (`03`):

* The local error of the coded formula is O(z³) instead of O(z⁴). At z = 0.1 it is 2.1e-4, against 5.0e-6 for the
  real Padé(0,3).
* On the imaginary axis, the coded formula amplifies by up to **2.75×** per step (at ωΔt ≈ 1.58). In the LLC, every
  topology with a switch on has an undamped tank mode (ωΔt ≈ 0.4), and the cached step matrices have spectral radius
  **1.0051–1.0053**: they add energy every step. Their relative error against the exact exp(AΔt) is about 2 %.
* Even the correct Padé(0,3) is **not A-stable**. Ehle's result says R_{p,q} is A-stable iff p ≤ q ≤ p+2, and (0,3)
  fails that. Its |R(iω)| reaches 1.061, and its spectral radius in the LLC topologies is 1.0010. Padé(0,1) and
  Padé(0,2) are L-stable (radius 1.0000 here); trapezoidal is A-stable.
* **Recommendation:** the matrices are computed offline, so use the exact zero-order-hold discretisation
  (`expm` of the augmented [[A, B], [0, 0]]·Δt). It costs nothing extra at runtime and removes the question entirely.
  If you want numerical damping for robustness, use Padé(0,2) deliberately and say so.

The thesis's C++ "FP32 ground truth" (§6.2) loads these same matrices, so it checks implementation equivalence, not
accuracy.

## 3. What accuracy the method can achieve, and the §6.2 claim

`04` reruns the LLC with different discretisations and step sizes and compares against `half-bridge-llc-plec-x20.csv`
(RMS difference over 3–4 ms; RMS of the PLECS signal in brackets):

| run | Vout (35.3) | I_L1 (6.4) | V_C1 (649) | I_out (93) | I_D1 (66) | mean Vout (PLECS 35.29) |
|---|---|---|---|---|---|---|
| repo as-is (float32, coded Padé) x20 | 1.12 | 3.00 | 180 | 44 | 35 | 34.52 |
| coded Padé, float64 x20 | 1.21 | 3.66 | 223 | 54 | 35 | 34.89 |
| correct Padé(0,3) x20 | 1.29 | 3.40 | 209 | 54 | 40 | 34.91 |
| Padé(0,2) x20 | 1.48 | 2.15 | 136 | 34 | 22 | 33.94 |
| exact ZOH x20 | 1.43 | 3.77 | 231 | 63 | 42 | 35.29 |
| exact ZOH x40 | 0.86 | 1.44 | 89 | 23 | 16 | 34.55 |
| exact ZOH x100 | 0.20 | 0.55 | 32 | 8.3 | 7.3 | 35.11 |
| exact ZOH x200 | 0.09 | 0.24 | 14 | 4.0 | 2.7 | 35.21 |

For reference, PLECS-HIL at x20 differs from PLECS by 0.98 / 2.2 / 145 / 32 / 23 on the same columns.

What this shows:
* The model converges to PLECS as Δt → 0, so the topology formulation itself is right. The convergence is **first
  order**: halving Δt roughly halves the error.
* At x20 the choice of integrator hardly matters. Even the *exact* integrator is no better than the buggy one. The
  error is dominated by event timing: PWM edges and diode zero crossings can only happen on step boundaries, which
  gives O(Δt) error per event, plus the jump issue in §1.
* "Aligns very closely with PLECS" (§6.2) holds for the averaged output voltage (within about 2 %), not for the AC
  waveforms: the resonant capacitor voltage is about 28 % RMS off, and I_L1, I_out and I_D1 are about 47–53 % off. It would be better to report
  error metrics like these, and to compare against PLECS-HIL at the same step as the fair fixed-step baseline.
* Raising the order of the integrator will not help. Step-level event handling would: split the step at known PWM
  edges, and interpolate diode zero crossings. That is how commercial real-time tools get usable accuracy at
  20–50 samples per period.
* The float32 vs float64 rows show the trajectory is sensitive: small perturbations flip individual diode decisions.
  Pointwise waveform overlays are therefore fragile evidence; use averaged or RMS metrics over a window.

## 4. Other method-level points from the thesis

* **Eq. 4.15** drops u̇. That is fine for DC sources, but the AC-source examples (60 Hz transformer demos, 50 Hz PFC)
  then get a missing −A22⁻¹B2·u̇ term in ẋ2.
* **Eq. 4.17** inverts (M_f11 − M_f12·A22⁻¹·A21) without arguing it is non-singular. It should either be proven or at
  least checked numerically (condition number) for every topology. The same applies to G_α in the fix in §1.
* **Eq. 4.19 / 4.23** omit the input term of the dependent states (finding 4). Eq. 4.23 writes Ad·A_dep·x_k +
  Bd·A_dep·u_k, but the code computes A_dep·(Ad·x_k + Bd·u_k). The thesis's Bd·A_dep is dimensionally inconsistent
  (A_dep is n×n, u is m×1).
* **Eq. 4.24**: C1·E·(A_dep − I)·x is the *area* of the Dirac (units V·s or A·s), not a voltage or current. Using its
  sign to decide diode states is reasonable, but say so.
* **Eq. 4.21**: y_impulse = C1·E·ẋ is not impulsive. It is the ordinary derivative-dependent part of an output, such
  as an inductor voltage L·di/dt. The rule "omit it when a diode toggled" (`Simulation.py:1248`) makes outputs such as
  V_L1 and V_p wrong at those steps. Example: at t = 0 the code turns D1 on (the same state PLECS starts in) but drops
  the term, so it reports V_p = 0 and V_L1 = 1000 V. PLECS reports 85 V and 915 V. One step later, with the term
  included, the repo gives 79.5 V and 850 V.
* **Diode logic (§4.6.2)**: decisions are made per diode in one pass. A consistent state for an ideal-diode network is
  the solution of a linear complementarity problem (v_D ≤ 0, i_D ≥ 0, v_D·i_D = 0 for all diodes at once). Real-time
  tools usually iterate the topology change a few times within a step until nothing flips. The trace in `08` shows
  one-step "half-commutations" (FTFT → FTFF → FTTF; TFTF → TFFF → TFFT). The thesis text says "else if
  I_D,impulse > 0: turn OFF", but the code uses < 0; make the sign conventions explicit. In the code
  (`Simulation.py:1146, 1150`), the impulse branches also do not check the diode's current state, and
  `swapTwoColumn` always toggles. A diode that is already ON and receives a positive impulse would therefore be
  swapped to the OFF matrices while marked ON. This never happened in the LLC run, but nothing prevents it.
* **Index assumption**: the method assumes an index-1 network (no capacitor–voltage-source loops, no inductor–
  current-source cutsets). Your buck netlist adds `Rin = 1 mΩ` for exactly this reason, and the LLC needs
  `supress=True`. State this as a restriction of the method.
* **Symbolic RREF** (sympy) pivots on symbolic expressions. These are assumed nonzero, but can vanish for specific
  parameter values (k → 1, equal resistors, …), which would silently change the pivot structure. The symbolic work is
  also the bottleneck for 2ⁿ topologies. Doing the per-topology elimination numerically with a pivot tolerance would
  be safer and faster.
* **Minor wording** (§4.2): Chua's theorem is about n linearly independent *columns* (branches) of the reduced
  incidence matrix forming a tree, not rows. The tree is chosen by pivot order (netlist order), not as a normal tree.
  That is fine for correctness, but say so.

## 5. Code issues (not method)

| Where | Issue | Confirmed |
|---|---|---|
| `Simulation.py:193` | PWM `val = t+dt <= D·T or t+dt >= T` depends on float rounding: x30 gives 53.3 % instead of 50 %, 60 Hz x20 gives 55 %. Use integer sample counting (`k mod N`). | yes (`10`) |
| `Simulation.py:277, 1230` | `u` is shaped (1, m) but concatenated with x (n, 1): two or more sources raise `ValueError`. | yes (`09`) |
| `Simulation.py:775`, iteration | `B_dependent` is never used. | yes (`09`) |
| `Simulation.py:291–297, util.py` | float32 everywhere in the reference model. | yes (`04`) |
| `Simulation.py:297` | `y_cur` is initialised with the input size (later overwritten). | reading |
| `FormNetworkMatrix.py:327` | VCIS is built with `node_a, node_a` (it should be `node_a, node_b`). | reading |
| `FormNetworkMatrix.py:92–94` | The `simpilfied=True` path discards the label slice, so labels and matrix go out of sync if that path is used. | reading |
| `FormNetworkMatrix.py:828–843` | The comparator for sorting inductors is not transitive with mutual inductors, so the order depends on input order. | reading |
| `util.py:1420` | `radau_integration_step` uses `method='BDF'`. | reading |
| `main.py:275` | `simulation_main` reads the module-global `supress`; the local `supress` in `half_brodge_llc()` has no effect. `main.py` also runs a simulation on import. | reading |
| `test_util.py` | 2 of 4 tests fail (stale `retrieve_Zsw_hat` signature). There are no tests of simulation behaviour (RC/RLC analytic, charge sharing, rectifier). | yes |
| `pyproject.toml` | Pins `numpy<2.2` and `numba 0.61`, which do not install on Python 3.14 (the only Python on this machine). | yes |

## 6. Suggested order of work, before touching C++/NPU

1. Add analytic regression tests (RC, RLC, charge sharing, a single-diode rectifier) so each fix below is measurable.
2. Switch to float64 and exact ZOH discretisation (fixes #2 and #8).
3. Replace the jump with the precomputed conserving J_α, K_α (fixes #1 and #4; the Hungarian step becomes
   unnecessary for the dynamics).
4. Make diode decisions consistent within a step (bounded iteration), with explicit sign conventions (#5).
5. Add step-level event handling: split steps at PWM edges, interpolate diode zero crossings. This is the change that
   actually improves x20 accuracy (#3).
6. Fix the small bugs (#6, #7, #10).

Steps 2–3 change only the matrices written to the `.h5` file, not their shapes, so the NPU pipeline should keep
working.

## How to rerun

The pinned dependencies do not install on Python 3.14, so I used a plain venv with current releases (numpy 2.5,
scipy 1.18, sympy 1.14):

```bash
python3 -m venv /tmp/simvenv && /tmp/simvenv/bin/pip install numpy scipy sympy pandas plotly matplotlib h5py progress numba
cd review/experiments && /tmp/simvenv/bin/python 07_llc_flux_conservation_at_jumps.py
```

The scripts print sympy matrices on stdout; filter for their summary lines. The whole set runs in about 1–2 minutes.
