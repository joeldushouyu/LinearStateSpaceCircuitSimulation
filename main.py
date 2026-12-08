"""Command-line entry point.

Examples
--------
    python main.py half_bridge_llc                       # x20, writes csv_data/half_bridge_llc_x20.csv
    python main.py half_bridge_llc --oversample 40 --plot
    python main.py half_bridge_llc --h5 Metadata_half_bridge_llc_0.004.h5   # matrices for the C++/NPU code
    python main.py half_bridge_llc --compare csv_data/half-bridge-llc-plec-x20.csv
    python main.py --netlist my_circuit.cir --plot       # a file saved by the web circuit editor

Nothing runs on import; use Simulation.run_simulation() from Python.
"""
import argparse
import logging
import sys

from circuits import CIRCUITS, load_netlist_file
from util import INTEGRATION_METHODS

# Fewer steps per switching period than this get a warning (web/sim.js has the same).
MIN_STEPS_PER_PERIOD = 20


def compare_with_reference(sim_csv: str, reference_csv: str, label: str = "PLECS"):
    """Overlay every simulated output with the reference column of the same meter name.

    Simulation columns are "Voltage: <meter>" / "Current: <meter>"; PLECS
    columns are "<meter>:Measured ...". Names are matched case-insensitively.
    """
    import matplotlib.pyplot as plt
    import pandas as pd

    sim = pd.read_csv(sim_csv)
    ref = pd.read_csv(reference_csv)
    ref_cols = {c.split(":")[0].lower(): c for c in ref.columns[1:]}
    for col in sim.columns[1:]:
        meter = col.split(": ", 1)[1]
        match = ref_cols.get(meter.lower())
        if match is None:
            continue
        fig, ax = plt.subplots()
        ax.plot(sim.iloc[:, 0], sim[col], label="python")
        ax.plot(ref.iloc[:, 0], ref[match], label=label, linestyle="--")
        ax.set_xlabel("time / s")
        ax.set_ylabel(col)
        ax.grid(True)
        ax.legend()
    plt.show()


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("circuit", nargs="?", choices=sorted(CIRCUITS))
    p.add_argument("--netlist", default=None, help="netlist file to run instead of a named circuit")
    p.add_argument("--oversample", type=float, default=None,
                   help="simulation steps per switching period (default 20; a netlist file sets its own step)")
    p.add_argument("--end", type=float, default=None, help="end time in seconds (default: per circuit)")
    p.add_argument("--method", choices=sorted(INTEGRATION_METHODS), default=None,
                   help="discretisation (default: the circuit's, see circuits.py)")
    p.add_argument("--csv", default=None, help="output CSV (default csv_data/<circuit>_x<N>.csv)")
    p.add_argument("--h5", default="", help="also write all topology matrices to this .h5 file")
    p.add_argument("--cache", default=None, help="load topology matrices from this .h5 file instead of building them")
    p.add_argument("--plot", action="store_true", help="show an interactive plot of the outputs")
    p.add_argument("--compare", default=None, help="reference CSV (e.g. PLECS) to overlay")
    p.add_argument("-v", "--verbose", action="store_true")
    args = p.parse_args(argv)

    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.WARNING)
    from Simulation import run_simulation

    if (args.circuit is None) == (args.netlist is None):
        p.error("give either a circuit name or --netlist FILE")
    if args.netlist:
        circuit, fs = load_netlist_file(args.netlist)
        if args.oversample is not None:
            if not circuit.switch_frequency:
                p.error("--oversample needs '# f_sw = ...' in the netlist file")
            fs = circuit.switch_frequency * args.oversample
        csv = args.csv or f"csv_data/{circuit.name}.csv"
    else:
        circuit = CIRCUITS[args.circuit]()
        oversample = 20 if args.oversample is None else args.oversample
        fs = circuit.switch_frequency * oversample
        csv = args.csv or f"csv_data/{circuit.name}_x{oversample:g}.csv"
    end = args.end if args.end is not None else circuit.end_time
    if circuit.switch_frequency and fs / circuit.switch_frequency < MIN_STEPS_PER_PERIOD:
        print(f"warning: only {fs / circuit.switch_frequency:.3g} steps per switching period (at least "
              f"{MIN_STEPS_PER_PERIOD} recommended); switching instants snap to a coarse grid, so ripple, "
              "averages and diode timing can be far off", file=sys.stderr)

    ss = run_simulation(circuit.netlist, end, fs, supress_inconsistency=circuit.supress_inconsistency,
                        integration_method=args.method or circuit.integration_method,
                        cache_file=args.cache, h5_output_file=args.h5)
    ss.save_output_csv(csv)
    print(f"wrote {csv}" + (f" and {args.h5}" if args.h5 else ""))
    if args.plot:
        ss.plot_output_graph(outputfile_name=None)
    if args.compare:
        compare_with_reference(csv, args.compare)


if __name__ == "__main__":
    main()
