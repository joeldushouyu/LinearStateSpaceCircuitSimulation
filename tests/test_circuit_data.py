"""The JSON the circuit editor gets from web/circuit_data.py (run in Pyodide there)."""
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "web"))

from circuit_data import MAX_STEPS, editor_json   # noqa: E402


def request(netlist, fs=1e6, end_time=1e-4, f_sw=0.0):
    return json.dumps({"netlist": netlist, "fs": fs, "end_time": end_time, "f_sw": f_sw, "method": "zoh"})


def test_editor_json_builds_every_topology():
    net = ["Vin, N1, 0, 12, 0", "S1, N1, N2, ON, 50000, 0.5, 0", "L1, N2, N3, 1e-4",
           "D1, 0, NA, OFF, VM_D1, AM_D1", "VM_D1, 0, NA", "AM_D1, NA, N2",
           "C1, N3, 0, 1e-5", "R1, N3, 0, 5", "VM1, N3, 0"]
    calls = []
    data = json.loads(editor_json(request(net, fs=2e6, end_time=1e-3, f_sw=5e4), lambda d, n: calls.append((d, n))))
    assert sorted(data["topologies"]) == ["FF", "FT", "TF", "TT"]
    assert calls[-1] == (4, 4)
    assert data["steps"] == 2000 and data["sources"][0]["unit"] == "V"
    assert [s["name"] for s in data["switches"]] == ["S1", "D1"]
    assert "J0" not in data["topologies"]["TF"]


def test_switch_that_starts_off():
    """The switch columns start in the netlist state (OFF here), as in a run."""
    net = ["V1, N1, 0, 10, 0", "R1, N1, N2, 10", "C1, N2, 0, 1e-6", "S1, N2, N3, OFF, 20000, 0.5, 0",
           "C2, N3, 0, 4e-6", "R2, N3, 0, 20", "VM1, N2, 0", "VM2, N3, 0"]
    data = json.loads(editor_json(request(net, end_time=2e-4, f_sw=2e4)))
    assert sorted(data["topologies"]) == ["F", "T"]


def test_editor_json_reports_errors_as_text():
    no_ground = ["V1, N1, NX, 10, 0", "R1, N1, N2, 5", "C1, N2, NX, 1e-6", "VM1, N2, NX"]
    assert "error" in json.loads(editor_json(request(no_ground)))
    too_long = json.loads(editor_json(request(["V1, N1, 0, 1, 0", "R1, N1, 0, 1", "VM1, N1, 0"],
                                              fs=1e9, end_time=(MAX_STEPS + 1) / 1e9)))
    assert "steps" in too_long["error"]


def test_editor_build_matches_a_full_run():
    """Building every topology up front (the editor) gives the same matrices as
    the topologies a simulation run builds (the gallery's export)."""
    from circuit_data import build_module, page_data
    from circuits import buck
    from Simulation import run_simulation
    c = buck()
    fs = 20 * c.switch_frequency
    a = page_data(build_module(c.netlist, fs, supress_inconsistency=True), c.netlist, c.end_time, c.switch_frequency)
    ss = run_simulation(c.netlist, c.end_time, fs, supress_inconsistency=True, show_progress=False)
    b = page_data(ss, c.netlist, c.end_time, c.switch_frequency)
    assert a["topologies"] == b["topologies"]


def test_reference_json_is_the_full_run():
    from circuit_data import reference_json
    net = ["V1, N1, 0, 1, 0", "R1, N1, N2, 1000", "C1, N2, 0, 1e-6", "VM1, N2, 0"]
    y = json.loads(reference_json(request(net, fs=1e5, end_time=1e-3)))["y"]
    assert len(y) == 100 and len(y[0]) == 1
    assert abs(y[-1][0] - (1 - 2.718281828459045 ** -0.99)) < 0.01   # RC charge after ~1 tau


def test_page_data_naive_adds_the_comparison_reset():
    """The gallery's export (naive=True) adds J0/K0 to each topology."""
    from circuit_data import build_module, page_data
    net = ["V1, N1, 0, 10, 0", "R1, N1, N2, 10", "C1, N2, 0, 1e-6", "S1, N2, N3, OFF, 20000, 0.5, 0",
           "C2, N3, 0, 4e-6", "R2, N3, 0, 20", "VM1, N2, 0", "VM2, N3, 0"]
    data = page_data(build_module(net, 4e5, supress_inconsistency=True), net, 2e-4, 2e4, naive=True)
    assert all("J0" in t and "K0" in t for t in data["topologies"].values())


def test_editor_modules_need_only_what_pyodide_loads():
    """circuit_data imports only the modules in web/py-modules.txt and the
    packages web/py-worker.js loads (numpy, scipy, sympy)."""
    import shutil
    import subprocess
    import tempfile
    root = os.path.join(os.path.dirname(__file__), "..")
    with open(os.path.join(root, "web", "py-modules.txt")) as f:
        modules = [line.strip() for line in f if line.strip() and not line.startswith("#")]
    with tempfile.TemporaryDirectory() as tmp:
        for name in modules:
            shutil.copy(os.path.join(root, name), tmp)
        shutil.copy(os.path.join(root, "web", "circuit_data.py"), tmp)
        code = (
            "import sys, importlib.abc\n"
            "allowed = set(sys.stdlib_module_names) | {'numpy', 'scipy', 'sympy', 'mpmath'}\n"
            "class Block(importlib.abc.MetaPathFinder):\n"
            "    def find_spec(self, name, path, target=None):\n"
            "        top = name.split('.')[0]\n"
            "        if top not in allowed and not top.startswith('_'): raise ImportError('not in Pyodide: ' + name)\n"
            f"sys.path.insert(0, {tmp!r})\n"
            f"allowed |= {{m[:-3] for m in {modules!r}}} | {{'circuit_data'}}\n"
            "sys.meta_path.insert(0, Block())\n"
            "import circuit_data\n"
            "circuit_data.editor_json('{\"netlist\": [\"V1, N1, 0, 1, 0\", \"R1, N1, 0, 1\", \"VM1, N1, 0\"], "
            "\"fs\": 1000, \"end_time\": 0.01}')\n"
        )
        r = subprocess.run([sys.executable, "-I", "-c", code], capture_output=True, text=True, cwd=tmp)
    assert r.returncode == 0, r.stderr


def test_every_method_ships_its_step():
    """discrete[method] is util.discretize of the topology's A, B; the default
    method's entry is the A_d, B_d the run uses.  Forward Euler on an undamped
    LC with a large step is flagged as growing."""
    from util import INTEGRATION_METHODS, discretize
    import numpy as np
    net = ["V1, N1, 0, 1, 0", "AM1, N1, N2", "L1, N2, N3, 1e-3", "C1, N3, 0, 1e-6", "VM1, N3, 0"]
    data = json.loads(editor_json(request(net, fs=2e4, end_time=1e-3)))
    t = data["topologies"][""]
    assert sorted(t["discrete"]) == sorted(INTEGRATION_METHODS)
    assert t["discrete"]["zoh"]["Ad"] == t["Ad"] and t["discrete"]["zoh"]["Bd"] == t["Bd"]
    Ad, _ = discretize(np.array(t["A"]), np.array(t["B"]), 1 / 2e4, "trapezoid")
    assert np.array_equal(Ad, np.array(t["discrete"]["trapezoid"]["Ad"]))
    growth = {m: v["growth"] for m, v in t["discrete"].items()}
    assert growth["forward_euler"] > 1.1 and abs(growth["zoh"] - 1) < 1e-9 and growth["backward_euler"] < 1


def test_new_step_reuses_the_build_and_matches_a_fresh_one():
    """The Time step menu sends the same netlist at a new step: the module is
    discretised again (no progress calls) and the page data equals a fresh build."""
    import circuit_data
    sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
    from circuits import half_bridge_llc
    net = half_bridge_llc().netlist

    def req(fs, method):
        return json.dumps({"netlist": net, "fs": fs, "end_time": 1e-4, "f_sw": 1e5, "method": method})

    circuit_data._last = None
    editor_json(req(4e6, "zoh"))
    calls = []
    again = json.loads(editor_json(req(2e6, "pade02"), lambda d, n: calls.append(d)))
    assert calls == []
    circuit_data._last = None
    fresh = json.loads(editor_json(req(2e6, "pade02")))
    assert again["fs"] == fresh["fs"] == 2e6 and again["method"] == fresh["method"] == "pade02"
    for key, t in fresh["topologies"].items():
        for name in ("ABCD", "C1_DSW", "Ad", "Bd"):
            a, b = np.asarray(again["topologies"][key][name]), np.asarray(t[name])
            assert np.allclose(a, b, rtol=1e-12, atol=1e-12 * max(1.0, np.abs(b).max())), (key, name)
