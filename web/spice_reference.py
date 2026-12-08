"""SPICE references for the gallery: every example run in ngspice.

Writes web/data/<id>.spice.json, {"tool", "t0", "dt", "n", "cols": {meter:
[values]}}: every voltmeter and ammeter of the netlist, sampled on the
example's default time grid just after each step starts (the simulator's
outputs at step k are the values once the switches have changed at t_k).
The page draws them dashed next to its own traces and lists the difference
of each meter.

The netlist is translated as directly as SPICE allows:
  switches  ngspice SW, 1 mOhm on, 1 GOhm off, driven by a PULSE that
            follows Simulation.SwitchSimulationModule's PWM (periodic, shifted
            by the delay, also before the delay)
  diodes    a sharp exponential diode (about 15 mV forward at 5 A, no charge)
  meters    voltmeters are probes, ammeters 0 V sources
and ngspice runs with steps of at most h/20 and a large shunt resistance from
every node to ground (OPTIONS: it lets ngspice step through the instants
where an inductor current jumps into a diode).
The simulator itself places switching on its step grid; SPICE does not.

    python web/spice_reference.py [ids]     # needs ngspice (apt install ngspice)
"""
import json
import os
import re
import subprocess
import sys
import tempfile

import numpy as np

WEB = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.dirname(WEB), WEB]

RON, ROFF, TR = 1e-3, 1e9, 1e-9
DIODE = "DIDEAL D(IS=1e-12 N=0.02 RS=1e-4 CJO=0)"


def _name(x: str) -> str:
    return re.sub(r"[^A-Za-z0-9_]", "_", x)


def pwm_pulse(gate: str, start_on: bool, f: float, duty: float, delay: float) -> str:
    """A PULSE source for a switch that is on during [delay + kT, delay + kT +
    duty T) for every integer k, inverted when it starts off. The PULSE starts
    at the level of t = 0+ and has its first edge after 0, so complementary
    gates are never mid-transition together at t = 0."""
    T = 1.0 / f
    on_w = duty * T
    phase = (-delay) % T                 # time since the last on-window began
    on0 = phase < on_w
    first = (on_w - phase) if on0 else (T - phase)
    pw = (T - on_w) if on0 else on_w     # width of the other level
    a, b = (1, 0) if on0 == start_on else (0, 1)
    return f"V{gate} {gate} 0 PULSE({a} {b} {first - TR / 2:.12g} {TR} {TR} {max(pw - TR, TR):.12g} {T:.12g})"


# Solver settings, tried in turn until ngspice gets through the run: the
# shunt resistance from every node to ground (1 GOhm, then 100 MOhm) lets it
# step through the instants where an inductor current jumps into a diode.
OPTIONS = ["method=gear maxord=2 rshunt=1e9 reltol=1e-4",
           "method=gear maxord=2 rshunt=1e8 reltol=1e-4",
           "method=gear maxord=2 rshunt=1e9 reltol=1e-3"]


def to_spice(netlist: list[str], h: float, end: float, out_file: str, options: str = OPTIONS[0]) -> tuple[str, list[str]]:
    """The ngspice deck and the meter names it writes, in column order."""
    lines, probes, coupled = ["* gallery example"], {}, set()
    for raw in netlist:
        f = [x.strip() for x in re.split(r",(?![^\[]*\])", raw)]
        name, a, b = f[0], _name(f[1]), _name(f[2])
        n = _name(name)
        if name.startswith("VM"):
            probes[name] = f"v({a})" if b == "0" else f"-v({b})" if a == "0" else f"v({a},{b})"
        elif name.startswith("AM"):
            lines.append(f"V{n} {a} {b} DC 0")
            probes[name] = f"i(V{n})"
        elif name.startswith(("VCVS", "VCIS", "ICVS", "ICIS")):
            raise ValueError(f"no SPICE translation for controlled sources: {raw}")
        elif name.startswith("V"):
            amp, freq = float(f[3]), float(f[4])
            lines.append(f"{n} {a} {b} " + (f"SIN(0 {amp} {freq})" if freq else f"DC {amp}"))
        elif name.startswith("S"):
            lines.append(pwm_pulse(f"{n}_g", f[3] == "ON", float(f[4]), float(f[5]), float(f[6])))
            lines.append(f"{n} {a} {b} {n}_g 0 SWMOD")
        elif name.startswith("D"):
            lines.append(f"{n} {a} {b} DIDEAL")
        elif name.startswith("L"):
            lines.append(f"{n} {a} {b} {float(f[3])} IC=0")
            if len(f) > 4:
                others = [x.strip() for x in f[4].strip("[]").split(",")]
                ks = [float(x) for x in f[5].strip("[]").split(",")]
                for o, k in zip(others, ks):
                    pair = tuple(sorted((n, _name(o))))
                    if pair not in coupled:
                        coupled.add(pair)
                        lines.append(f"K_{pair[0]}_{pair[1]} {pair[0]} {pair[1]} {k}")
        elif name.startswith("C"):
            lines.append(f"{n} {a} {b} {float(f[3])} IC=0")
        elif name.startswith("R"):
            lines.append(f"{n} {a} {b} {float(f[3])}")
        else:
            raise ValueError(f"no SPICE translation for {raw}")
    labels = list(probes)
    lines += [f".model SWMOD SW(RON={RON} ROFF={ROFF} VT=0.5 VH=0)", f".model {DIODE}",
              f".options {options}",
              ".control", f"tran {h / 20:.6g} {end:.6g} 0 {h / 20:.6g} uic",
              # each probe gets its own vector: wrdata would read "a -v(x)" as a - v(x)
              *[f"let p{i} = {probes[l]}" for i, l in enumerate(labels)],
              f"wrdata {out_file} " + " ".join(f"p{i}" for i in range(len(labels))),
              ".endc", ".end"]
    return "\n".join(lines) + "\n", labels


def run_spice(netlist: list[str], h: float, end: float):
    """ngspice's time points, values (one column per meter), meter names and
    the solver settings that worked (OPTIONS)."""
    with tempfile.TemporaryDirectory() as tmp:
        out, cir = os.path.join(tmp, "out.txt"), os.path.join(tmp, "deck.cir")
        for options in OPTIONS:
            deck, labels = to_spice(netlist, h, end, out, options)
            with open(cir, "w") as fh:
                fh.write(deck)
            r = subprocess.run(["ngspice", "-b", cir], capture_output=True, text=True)
            log = r.stdout + r.stderr
            if not r.returncode and "aborted" not in log and os.path.exists(out):
                raw = np.loadtxt(out, ndmin=2)
                return raw[:, 0], raw[:, 1::2], labels, options
        raise RuntimeError(f"ngspice failed with every setting:\n{log[-2000:]}")


def ngspice_version() -> str:
    r = subprocess.run(["ngspice", "-v"], capture_output=True, text=True)
    m = re.search(r"ngspice-(\S+)", r.stdout + r.stderr)
    return f"ngspice {m[1]}" if m else "ngspice"


def reference(netlist: list[str], fs: float, end: float) -> dict:
    h = 1.0 / fs
    t, y, labels, options = run_spice(netlist, h, end)
    n = int(np.ceil(end * fs))
    t0 = 0.02 * h    # just after each step starts, past the 1 ns gate edges
    grid = t0 + np.arange(n) * h
    cols = {lab: [float(f"{v:.5g}") for v in np.interp(grid, t, y[:, i])] for i, lab in enumerate(labels)}
    if t[-1] < end * (1 - 1e-9):
        raise RuntimeError(f"ngspice stopped at {t[-1]:g} s of {end:g} s")
    return {"tool": ngspice_version(), "options": options, "t0": t0, "dt": h, "n": n, "cols": cols}


if __name__ == "__main__":
    from export_examples import EXAMPLES
    only = set(sys.argv[1:])
    for ex_id, c, oversample, *_ in EXAMPLES:
        if only and ex_id not in only:
            continue
        ref = reference(c.netlist, c.switch_frequency * oversample, c.end_time)
        with open(os.path.join(WEB, "data", f"{ex_id}.spice.json"), "w") as f:
            json.dump(ref, f, separators=(",", ":"))
        print(f"{ex_id}: {len(ref['cols'])} meters, {ref['n']} samples", flush=True)
