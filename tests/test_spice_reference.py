"""web/spice_reference.py: the SPICE decks follow the simulator's PWM, and every
gallery example ships a SPICE reference for every meter (ngspice not needed)."""
import json
import os
import re
import sys

import pytest

WEB = os.path.join(os.path.dirname(__file__), "..", "web")
sys.path[:0] = [os.path.join(WEB, ".."), WEB]

from spice_reference import TR, pwm_pulse, to_spice   # noqa: E402


def pulse_level(spec: str, t: float) -> int:
    a, b, td, tr, tf, pw, per = (float(x) for x in re.search(r"PULSE\(([^)]*)\)", spec)[1].split())
    if t < td:
        return int(a)
    return int(b) if (t - td) % per < tr + pw else int(a)


@pytest.mark.parametrize("start_on", [True, False])
@pytest.mark.parametrize("duty", [0.5, 0.4, 0.75])
@pytest.mark.parametrize("delay_periods", [0.0, 0.1, 1 / 3, 2 / 3, 0.9])
def test_gate_follows_the_simulators_pwm(start_on, duty, delay_periods):
    """Simulation.SwitchSimulationModule: on while ((t - delay) / T mod 1) < duty
    (inverted for OFF), periodic also before the delay. Checked at step midpoints."""
    f, n = 100e3, 40
    T = 1 / f
    spec = pwm_pulse("g", start_on, f, duty, delay_periods * T)
    for k in range(3 * n):
        t = (k + 0.5) * T / n
        on = ((t - delay_periods * T) / T) % 1.0 < duty
        assert pulse_level(spec, t) == int(on == start_on), (k, spec)
    first_edge = float(re.search(r"PULSE\(\S+ \S+ (\S+)", spec)[1])
    assert first_edge > 0 and first_edge + TR / 2 <= T   # nothing switches at t = 0


def test_deck_translates_every_part():
    net = ["V1, NP, 0, 24, 0", "L1, NP, N1, 1e-4", "AM1, N1, N1a", "S1, N1a, 0, ON, 100000, 0.5, 0",
           "D1, N1a, D1_k, OFF, VM_D1, AM_D1", "VM_D1, N1a, D1_k", "AM_D1, D1_k, NO",
           "LT1p, NO, 0, 1e-3, [LT1s], [0.99]", "LT1s, NS, 0, 1e-4, [LT1p], [0.99]", "R2, NS, 0, 5",
           "Co, NO, 0, 4.7e-5", "Ro, NO, 0, 20", "VM1-VR, 0, NO"]
    deck, labels = to_spice(net, 2.5e-7, 1e-3, "out.txt")
    assert labels == ["AM1", "VM_D1", "AM_D1", "VM1-VR"]
    assert deck.count("K_") == 1                      # one coupling statement per pair
    assert "S1 N1a 0 S1_g 0 SWMOD" in deck and "D1 N1a D1_k DIDEAL" in deck
    assert "let p3 = -v(NO)" in deck                  # a meter from ground: no v(0, x)
    assert "VVM1_VR" not in deck                       # voltmeters are probes, not sources


def test_every_gallery_example_has_a_spice_reference():
    from export_examples import EXAMPLES
    for ex_id, *_ in EXAMPLES:
        with open(os.path.join(WEB, "data", f"{ex_id}.json")) as f:
            data = json.load(f)
        with open(os.path.join(WEB, "data", f"{ex_id}.spice.json")) as f:
            ref = json.load(f)
        assert ref["n"] == data["steps"] and abs(ref["dt"] * data["fs"] - 1) < 1e-12, ex_id
        assert set(ref["cols"]) == {o["name"] for o in data["outputs"]}, ex_id
        assert all(len(c) == ref["n"] for c in ref["cols"].values()), ex_id
