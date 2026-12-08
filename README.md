
A netlist-to-state-space simulator for switched power-electronic circuits, with a charge- and flux-conserving state reset at every switching instant. It runs in Python, offline in C++, and on an AMD Ryzen AI NPU (not real-time, no physical I/O).



## Setup Procedure
1. Setup the [poetry environment](https://python-poetry.org/docs/basic-usage/) 
```bash
curl -sSL https://install.python-poetry.org | python3 -  # or other methods of your choice
 eval $(poetry env activate) # activate the poetry environment
 
```
2. Do a git submodule
```bash
git submodule update --init --recursive
```
3. Run the pure Python simulation. The netlists are in `circuits.py`; `main.py` is the command line:
```bash
python main.py half_bridge_llc                      # x20, writes csv_data/half_bridge_llc_x20.csv
python main.py half_bridge_llc --oversample 40 --plot
python main.py half_bridge_llc --h5 Metadata_half_bridge_llc_0.004.h5   # matrices for the C++/NPU code
python main.py --help
```
   From Python: `Simulation.run_simulation(netlist, end_time, iteration_frequency)` returns the
   simulation module; `.output_dataframe()` has the outputs.
4. Run the tests (`pip install pytest` if needed):
```bash
python -m pytest -q tests
```
   After editing `pyproject.toml` dependencies, run `poetry lock` to refresh `poetry.lock`.

### Method notes
* At every topology change the state is reset with `x+ = J x- + K u`, which keeps charge and
  flux linkage (thesis §4.6; source in `thesis/`, build with `make` or Docker TeX Live). `J`, `K` are folded into the precomputed matrices, so the
  `.h5` layout read by the C++/NPU code is unchanged.
* The default discretisation is the exact zero-order hold (`--method zoh`). Netlists with
  undamped high-frequency parasitics (the full-bridge LLC) need a damping method; each circuit in
  `circuits.py` carries its own choice.
* `review/` holds the review of the original code and the scripts that reproduce its findings
  (they were written against commit 552fa41 and use its API).


## Browser gallery
`web/` is a static page that simulates the example circuits in the browser from the same
precomputed matrices (schematic, scope, the matrices of the active topology). The examples run
from a two-capacitor switch to a full-bridge LLC and a dual active bridge (256 topologies each), a
three-phase inverter with an LC filter (9 states), a flyback with an RCD clamp and an interleaved
boost. Every example is compared with SPICE: ngspice traces drawn dotted on the scope, and a
table of every meter's mean, RMS and RMS difference. The half-bridge LLC also shows PLECS
(dashed). The Method menu switches the integration method: every method's `A_d`, `B_d` are
exported with the data. The Time step menu loads the example built at 10, 20, 40 or 80 steps per
switching period (`web/data/<id>.x<N>.json`; in the editor's results it discretises the circuit
again without deriving it). Fewer than 20 steps per period get a warning, and so does a method
whose step grows a mode (an eigenvalue of `A_d` above 1 in a topology the run uses), graded by
the growth over the longest stay there. It is deployed to GitHub Pages by
`.github/workflows/pages.yml`. To regenerate the data and run it locally:
```bash
python web/export_examples.py                # writes web/data/*.json and web/test/*.ref.json
python web/spice_reference.py                # writes web/data/*.spice.json (needs ngspice)
python -m http.server 8765 --directory web   # then open http://localhost:8765/?check
```
`?check` compares the JavaScript step with the Python outputs (expect ~1e-15).
`web/spice_reference.py` translates each netlist for ngspice: switches as 1 mΩ / 1 GΩ switches
driven by the same PWM, diodes as a sharp exponential diode (about 15 mV forward), ammeters as
0 V sources. SPICE places every edge at its exact time; this simulator puts it on the step grid,
which is most of the remaining difference (the full-bridge LLC's output is 1 % below SPICE at
40 steps per period and 0.2 % at 80, so it ships at 80).

`web/editor.html` is a schematic editor: place R, L, C, sources, switches, diodes, meters,
dependent sources and transformers, wire them and press Run. The repository's Python runs in the
browser ([Pyodide](https://pyodide.org), loaded from the jsDelivr CDN on the first Run) and derives
every topology; the viewer above then steps it. Locally it needs the repository root served, so
the worker can fetch the Python modules:
```bash
python -m http.server 8766                   # then open http://localhost:8766/web/editor.html
```
`http://localhost:8766/web/editor.html?check` builds each editor example in Pyodide and compares
it with a full `run_simulation`, and checks that the five examples shared with the gallery are
drawn exactly as their netlists in `circuits.py`. The editor builds up to 8 switches and diodes
(256 topologies, about 20 s in the browser, with a progress bar); a change of time step reuses
the derived matrices. File > Download netlist writes a `.cir` file that also runs natively:
```bash
python main.py --netlist my_circuit.cir --plot
```
Limits: a transformer's coupling must be below 1 and every part must connect to ground. The
simulator ties a capacitor directly across a sine or controlled source (or an inductor carrying
only such a current) to the source without its derivative, so that current (voltage) is lost; a
diode in a loop of only sources and switches may not be decidable. The editor lists these cases
before a run, with the fix (a resistor). `web/py-modules.txt` lists the Python modules the editor
loads; keep it in step with the imports of `web/circuit_data.py` (a test checks it).


## For running the npu code
Tested on a Ryzen AI Max (Strix Halo, `npu2`) with the in-kernel `amdxdna` driver, XRT 2.27 and
mlir-aie 1.4.6.dev25 (commit 1a66f9f, Peano compiler, no Vitis needed).

1. One-time setup: XRT (any install with a `setup.sh`), and a venv with the mlir-aie wheels.
   `llvm-aie` and `eudsl-python-extras` must match the mlir-aie commit, so install them from a
   checkout of that commit:
```bash
git clone https://github.com/Xilinx/mlir-aie.git ~/mlir-aie && git -C ~/mlir-aie checkout 1a66f9f
python3 -m venv ironenv                      # in the repo root (ignored by git)
ironenv/bin/pip install --pre mlir_aie -f https://github.com/Xilinx/mlir-aie/releases/expanded_assets/latest-wheels-4
ironenv/bin/pip install -r ~/mlir-aie/utils/peano-requirements.txt
(cd ~/mlir-aie && ~/LinearStateSpaceCircuitSimulation/ironenv/bin/pip install -r python/requirements.txt)
```
2. In every shell, source the environment (`XRT_SETUP` defaults to `/opt/xilinx/xrt/setup.sh`,
   `IRON_VENV` to `<repo>/ironenv`):
```bash
export XRT_SETUP=/path/to/xrt/setup.sh
source NPUproject/env_setup.sh
```
3. Generate the circuit configuration from a `.h5` file (written by `main.py --h5`; 0.004 is the
   end time). `config_two_CT_no_bank_conflict_only.sh` is for the cached design,
   `config_two_CT_no_cache.sh` for the runtime-fetching one. The C++ host build needs
   `libhdf5-dev`, `libeigen3-dev`, `nlohmann-json3-dev` and boost (`ubuntu_install.sh`).
```bash
cd cppReadCircuitDataLibrary
./config_two_CT_no_bank_conflict_only.sh ../Metadata_half_bridge_llc_0.004.h5
```
4. Build and run the matching design (`twoCTPerCircuit` = cached, `twoCTPerCircuitNoCache` =
   runtime fetching). `make run` writes `npuSim.csv` and copies it to `cppReadCircuitDataLibrary`.
```bash
cd NPUproject/twoCTPerCircuit
make clean && make
make run                                     # Metadata_half_bridge_llc_0.004.h5
make run ARGS="Metadata_half_bridge_llc_0.04.h5 $PWD/build/xclbins/mv.xclbin $PWD/build/insts/mv.txt"
```
   The `.h5` given to `make run` must be the one the configuration was generated from.
5. Run the C++ reference on the same file to compare (`hostSim.csv`):
```bash
cd cppReadCircuitDataLibrary
make
./runSim.sh ../Metadata_half_bridge_llc_0.004.h5
```

Measured on this setup (half-bridge LLC at 2 MHz, largest output difference relative to the
Python result):

| Design | 8 000 steps | 80 000 steps | vs Python |
|---|---|---|---|
| `twoCTPerCircuit` (cached) | 5.3 ms | 51.2 ms | 2.8e-6 |
| `twoCTPerCircuitNoCache` | 12.6 ms | 128.1 ms | 2.8e-6 |

Only these two designs are ported to mlir-aie 1.4.6 and tested. The others in `NPUproject/`
(`oneCT*`, `twoCTNoBankConflict`, the passthrough tests) have the common API renames but still
use older calls (`shim_dma_allocation`, trace setup) and have not been built.

### C++ / NPU and the `.h5` files
* The C++ reference (`cppReadCircuitDataLibrary`) and the NPU kernels implement the same step as
  `Simulation.py`: both output blocks are always added, an impulse only moves a diode away from its
  present state, and an impulse not larger than `IMPULSE_REL_TOL * sum|[x; u]|` (1e-6, rows scaled
  to a largest entry of 1 in the `.h5`) counts as zero. Keep `IMPULSE_REL_TOL` in
  `circuitSimCore.hpp` and `Simulation.py` equal.
* `.h5` files written by the original code (before the state-reset fix) must be regenerated.
  The `Metadata_half_bridge_llc*.h5` files in the repo are regenerated; the two boost-PFC files are not.
* The `NPUproject/*` symlinks are relative; `make config_stage` recreates the generated ones.

## Known Issue
Every switching event, including diode zero crossings, is placed on the time grid. At x20 the
half-bridge LLC output shows a +-1.4 V oscillation that PLECS (which locates events within the
step) does not; from x40 on the results match PLECS (thesis section 6.2.1). Sub-step event
location would fix this.


## TODO List
1. Refactor the code and documentation
2. Add more detail example in future
3. Finish the [technical document](./docs/AlgorithmDetail.pdf) that describe the algorithm.