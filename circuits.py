"""Netlists of the circuits studied in the thesis.

Netlist line formats (see FormNetworkMatrix.read_netlis_description):
    V<name>, n+, n-, amplitude, frequency        voltage source (frequency 0 = DC)
    I<name>, n+, n-, amplitude, frequency        current source, flowing from n+ to n- inside it
    S<name>, n+, n-, ON|OFF, f_sw, duty, delay   PWM switch (ON = high at the start of each period)
    D<name>, n+, n-, ON|OFF, <voltmeter>, <ammeter>   diode, anode n+; the meters measure it
    L<name>, n+, n-, L [, [mutual names], [k factors]]  (coupled inductors: 0 < k < 1)
    C<name>, n+, n-, C          R<name>, n+, n-, R
    VCVS<name>, n+, n-, gain, <voltmeter>        VCIS: current source, gain in A/V
    ICVS<name>, n+, n-, gain, <ammeter>          ICIS: current source, gain in A/A
    VM<name>, n+, n-            AM<name>, n+, n-       meters (the outputs)
Node 0 is ground.  A netlist file (see load_netlist_file) adds the time step
and end time in comment lines; the web circuit editor writes such files.
"""
import os
import re
from dataclasses import dataclass


@dataclass(frozen=True)
class Circuit:
    name: str
    netlist: list[str]
    switch_frequency: float
    end_time: float
    supress_inconsistency: bool = False
    # Discretisation (util.INTEGRATION_METHODS). Exact ZOH is the most accurate
    # for well-damped netlists; netlists with undamped high-frequency parasitics
    # need a damping (L-stable) method, see full_bridge_llc().
    integration_method: str = "zoh"


def boost(switch_frequency: float = 50e3, duty: float = 0.6) -> Circuit:
    return Circuit("boost", [
        "Vin, N1, 0, 6, 0",
        f"S1, N2, 0, ON, {switch_frequency}, {duty}, 0.0",
        "L1, N1, N4, 150e-6",
        "D1, N2, NAMD1, OFF, VMD1, AMD1",
        "AMD1, NAMD1, N3",
        "VMD1, N2, NAMD1",
        "C1, N3, 0, 33.33e-6",
        "R1, N3, 0, 6",
        "VM1-VR, N3,0",
        "AM1-IL, N4, N2",
    ], switch_frequency, 0.002)


def buck(switch_frequency: float = 50e3, duty: float = 0.8) -> Circuit:
    return Circuit("buck", [
        "Vin, N1, 0, 12, 0",
        "Rin, N1, N1r, 0.001",  # avoids a C-E loop / I-J cutset
        f"S1, N1r, N2-AM, ON, {switch_frequency}, {duty}, 0.0",
        "L1, N2, NA, 125e-06",
        "D1, 0, NAMD1, OFF, VMD1, AMD1",
        "VMD1, 0, NAMD1",
        "AMD1, NAMD1, N2",
        "C1, N3, 0, 4e-06",
        "R1, N3, N3-Resistor, 2.5",
        "VM1-VR, N3, 0",
        "AM1-IL, NA, N3",
        "VM2-Vin, N1, 0",
        "AM2-MOSFET, N2-AM, N2",
        "AM3-Resistor, N3-Resistor, 0",
    ], switch_frequency, 0.001)


def half_bridge_llc(switch_frequency: float = 100e3, duty: float = 0.5) -> Circuit:
    """The half-bridge LLC converter of thesis chapter 5 (fig. 5.2)."""
    return Circuit("half_bridge_llc", [
        "Vin, NSource, 0, 1000, 0",
        f"S1, NSource, NSW, ON, {switch_frequency}, {duty}, 0.0",
        "VMSw1, NSource, NSW",
        f"S2, NSW, 0, OFF, {switch_frequency}, {duty}, 0.0",
        "VMSw2, NSW, 0",
        "AML1, NSW, NR",
        "L1, NR, NLR, 60e-6",
        "VML1, NR, NLR",
        "VMC1, NLR, NC",
        "C1, NLR, NC, 24e-9",
        "LS0, NC, 0, 280e-6, [LS1, LS2], [0.99, 0.99]",
        "VMp, NC, 0",
        "LS1, N3, 0, 968e-9, [LS0, LS2], [0.99, 0.99]",
        "AMD1, N3, N3AM",
        "VMD1, N3AM, N5",
        "D1, N3AM, N5, OFF, VMD1, AMD1",
        "VMS1, N3, 0",
        "LS2, 0, N4, 968e-9, [LS0, LS1], [0.99, 0.99]",
        "AMD2, N4, N4AM",
        "VMD2, N4AM, N5",
        "D2, N4AM, N5, OFF, VMD2, AMD2",
        "VMS2, N4, 0",
        "AMIout, N5, N6",
        "C2, N6, 0, 1000e-6",
        "Rout, N6, 0, 0.48",
        "VMout, N6, 0",
    ], switch_frequency, 0.004, supress_inconsistency=True)


def full_bridge_llc(switch_frequency: float = 100e3, duty: float = 0.5) -> Circuit:
    return Circuit("full_bridge_llc", [
        "Vin, NVIN, 0, 600, 0",
        "LVin, NVIN, 0, 1e-9",
        "VMLp, NVIN, 0",
        "ICIS-1, 0, NVIN, -1, AMS1",  # negative because of how the current is measured
        "ICIS-2, 0, NVIN, 1, AMS2",
        "VCVS-1, NA-AM, 0, 1, VMLp",
        "LVCVCS-1, NA-AM, 0, 1e-9",
        "AMS1, NA-AM, NSource",
        f"S1, NSource, NA, ON, {switch_frequency}, {duty}, 0.0",
        "VCVS-2, 0, NA-BM, 1, VMLp",
        "LVCVS-2, 0, NA-BM, 1e-9",
        "AMS2, NA-BM, NBSource",
        f"S3, NBSource, NA, OFF, {switch_frequency}, {duty}, 0.0",
        "Rr, NA, Nrr, 0.01",
        "Lr, Nrr, Nlr, 2e-6",
        "AMLr, Nlr, NlrAM",
        "Cr, NlrAM, Ncr, 60e-9",
        "VMCr, NlrAM, Ncr",
        "Lm, 0, Ncr, 100e-6",
        "LS0, Ncr, 0, 400e-6, [LS1, LS2], [0.99, 0.99]",
        "LS1, N3, 0, 1e-6, [LS0, LS2], [0.99, 0.99]",
        "AMD1, N3, N3AM",
        "VMD1, N3AM, ND1D2",
        "D1, N3AM, ND1D2, OFF, VMD1, AMD1",
        "CD1, N3AM, ND1D2, 1e-9",
        "LS2, 0, N4, 1e-6, [LS0, LS1], [0.99, 0.99]",
        "AMD2, N4, N4AM",
        "VMD2, N4AM, ND1D2",
        "D2, N4AM, ND1D2, OFF, VMD2, AMD2",
        "CD2, N4AM, ND1D2, 1e-9",
        "C1, ND1D2, 0, 1e-3",
        "AMOut, ND1D2, Nout",
        "R1, Nout, 0, 0.25",
        "VMout, Nout, 0",
    ], switch_frequency, 1e-3, supress_inconsistency=True,
        # The 1 nH source-emulation inductors and the 1 nF diode capacitors form
        # undamped LC modes up to ~3e8 rad/s (Re(lambda) = 0, lambda*h ~ 100 at x30).
        # Exact ZOH reproduces that lossless ringing aliased onto the grid and it
        # corrupts the diode decisions; Pade(0,2) (L-stable) damps it. With it the
        # x30 mean output is 58.5 V vs 55.6 V in PLECS.
        integration_method="pade02")


def boost_pfc_half_bridge_llc(switch_frequency: float = 50e3, duty: float = 0.5) -> Circuit:
    return Circuit("boost_pfc_half_bridge_llc", [
        "VAC, Nsource, 0, 156, 50",
        "Rvac, Nsource, Nrs_lf, 100",
        "Lf, Nrs_lf, Nlf_cf, 330e-6",
        "Cf, Nlf_cf, 0, 3e-6",
        "VMCF, Nlf_cf, 0",
        "AMDpa, Nlf_cf, NDpa_a",
        "VMDpa, NDpa_a, ND_lp",
        "Dpa, NDpa_a, ND_lp, OFF, VMDpa, AMDpa",
        "AMDpb, NDd_b, NDpb_a",
        "VMDpb, NDpb_a, 0",
        "Dpb, NDpb_a, 0, OFF, VMDpb, AMDpb",
        "AMDpc, 0, NDpc_a",
        "VMDpc, NDpc_a, ND_lp",
        "Dpc, NDpc_a, ND_lp, OFF, VMDpc, AMDpc",
        "AMDpd, NDd_b, NDpd_a",
        "VMDpd, NDpd_a, Nlf_cf",
        "Dpd, NDpd_a, Nlf_cf, OFF, VMDpd, AMDpd",
        "Lp1, ND_lp, NDP1_a, 90e-6",
        "Lp2, ND_lp, NDP2_a, 90e-6",
        f"S1, NDP1_a, NDd_b, ON, {switch_frequency}, {duty}, 0.0",
        f"S2, NDP2_a, NDd_b, OFF, {switch_frequency}, {duty}, 0.0",
        "AMDP1, NDP1_a, NDP1_n",
        "VMDP1, NDP1_n, NCP1",
        "DP1, NDP1_n, NCP1, OFF, VMDP1, AMDP1",
        "AMDP2, NDP2_a, NDP2_n",
        "VMDP2, NDP2_n, NCP1",
        "DP2, NDP2_n, NCP1, OFF, VMDP2, AMDP2",
        "CP1, NCP1, NDd_b, 880e-6",
        "VMCP1, NCP1, NDd_b",
        f"S3, NCP1, NS3_S4,  ON, {switch_frequency}, {duty}, 0.0",
        f"S4, NS3_S4, NDd_b, OFF, {switch_frequency}, {duty}, 0.0",
        "Lr, NS3_S4, Nlr_cr, 74e-6",
        "Cr, Nlr_cr, Nlmr1, 169e-9",
        "Lmr1, Nlmr1, NDd_b, 400e-6, [Lmr2, Lmr3], [0.99, 0.99]",
        "Lmr2, NLmr2, 0, 200e-6, [Lmr1, Lmr3], [0.99, 0.99]",
        "AMDsa, NLmr2, NDSA_N",
        "VMDsa, NDSA_N, NDSA_SB",
        "DSa, NDSA_N, NDSA_SB, OFF, VMDsa, AMDsa",
        "CDSA, NDSA_N, NDSA_SB, 12e-9",
        "Lmr3, 0, NLmr3, 200e-6, [Lmr1, Lmr2], [0.99, 0.99]",
        "AMDsb, NLmr3, NDSB_N",
        "VMDsb, NDSB_N, NDSA_SB",
        "DSb, NDSB_N, NDSA_SB, OFF, VMDsb, AMDsb",
        "CDSV, NDSB_N, NDSA_SB, 12e-9",
        "Routput, NDSA_SB, NCs1, 1",
        "Cs1, NCs1, 0, 40e-6",
        "Rcs1, NCs1, 0, 10",
        "VMout, NCs1, 0",
    ], switch_frequency, 0.3,
        # Has 12 nF diode snubbers like the full bridge; kept on the thesis'
        # Pade(0,3) (not re-verified: 4096 topologies take long to build).
        integration_method="pade03")


# ---------------------------------------------------------------------------
# Gallery and editor examples. web/editor-examples.js draws the same circuits
# with the same part names (the editor's diode D1 adds meters VM_D1/AM_D1 and
# a transformer T1 the coupled inductors LT1p/LT1s); editor.html?check checks
# that each drawing simulates like the netlist here. web/spice_reference.py
# runs them in ngspice for the gallery's SPICE comparison.

def _diode(name: str, anode: str, cathode: str) -> list[str]:
    k = f"{name}_k"
    return [f"{name}, {anode}, {k}, OFF, VM_{name}, AM_{name}", f"VM_{name}, {anode}, {k}", f"AM_{name}, {k}, {cathode}"]


def _transformer(name: str, p1: str, p2: str, s1: str, s2: str, Lp: float, n: float, k: float) -> list[str]:
    """The editor's transformer: primary p1-p2, secondary s1-s2 (dots at p1, s1), Ls = Lp/n^2."""
    lp, ls = f"L{name}p", f"L{name}s"
    return [f"{lp}, {p1}, {p2}, {Lp}, [{ls}], [{k}]", f"{ls}, {s1}, {s2}, {Lp / n ** 2}, [{lp}], [{k}]"]


def _bridge_legs(f: float, a: str, b: str, top: str, names=("S1", "S2", "S3", "S4"), delay: float = 0.0) -> list[str]:
    """Two complementary legs: the first switch of each pair on top. Leg a's top
    switch and leg b's bottom switch conduct in the first half period."""
    s1, s2, s3, s4 = names
    return [f"{s1}, {top}, {a}, ON, {f}, 0.5, {delay}", f"{s2}, {a}, 0, OFF, {f}, 0.5, {delay}",
            f"{s3}, {top}, {b}, OFF, {f}, 0.5, {delay}", f"{s4}, {b}, 0, ON, {f}, 0.5, {delay}"]


def fb_llc(switch_frequency: float = 100e3) -> Circuit:
    """Full-bridge LLC, 400 V to about 48 V: 30 uH / 84 nF tank (resonant at
    100 kHz), 8:1 transformer (150 uH, k 0.99), full-bridge rectifier.
    4 switches and 4 diodes: 256 topologies."""
    f = switch_frequency
    return Circuit("fb_llc", [
        "V1, NP, 0, 400, 0",
        *_bridge_legs(f, "NA", "NB", "NP"),
        "AMr, NA, NA1", "Lr, NA1, NA2, 30e-6", "Cr, NA2, NT, 84e-9",
        *_transformer("T1", "NT", "NB", "NS1", "NS2", 150e-6, 8, 0.99),
        *_diode("D1", "NS1", "NO"), *_diode("D2", "NS2", "NO"),
        *_diode("D3", "0", "NS1"), *_diode("D4", "0", "NS2"),
        "Co, NO, 0, 100e-6", "Ro, NO, 0, 2.4", "VMo, NO, 0",
    ], f, 1e-3, supress_inconsistency=True)


def dab(switch_frequency: float = 100e3, phase: float = 0.1) -> Circuit:
    """Dual active bridge, 400 V in, 1:1 transformer (1 mH, k 0.99) behind a
    50 uH, 0.1 ohm link inductor; the secondary bridge lags by phase periods.
    8 switches: 256 topologies."""
    f = switch_frequency
    return Circuit("dab", [
        "V1, NP, 0, 400, 0",
        *_bridge_legs(f, "NA", "NB", "NP"),
        "AMk, NA, NA1", "Rk, NA1, NA2, 0.1", "Lk, NA2, NT, 50e-6",
        *_transformer("T1", "NT", "NB", "NC", "ND", 1e-3, 1, 0.99),
        *_bridge_legs(f, "NC", "ND", "NO", ("S5", "S6", "S7", "S8"), phase / f),
        "Co, NO, 0, 20e-6", "Ro, NO, 0, 40", "VMo, NO, 0",
    ], f, 3e-3, supress_inconsistency=True)


def inverter_3ph(fundamental: float = 400.0) -> Circuit:
    """Three-phase six-step inverter, 600 V, LC filter (1 mH, 25 uF in star)
    into a star 10 ohm + 5 mH load; both star points float. 6 switches: 64
    topologies, 9 states (one load inductor current depends on the others)."""
    f = fundamental
    lines = ["V1, NP, 0, 600, 0"]
    for ph, d in (("A", 0.0), ("B", 1 / (3 * f)), ("C", 2 / (3 * f))):
        out = "NAx" if ph == "A" else f"N{ph}"
        lines += [f"S{ph}h, NP, N{ph}, ON, {f}, 0.5, {d}", f"S{ph}l, N{ph}, 0, OFF, {f}, 0.5, {d}",
                  f"Lf{ph}, {out}, NF{ph}, 1e-3", f"Cf{ph}, NF{ph}, NCN, 25e-6",
                  f"R{ph}, {'NFAl' if ph == 'A' else f'NF{ph}'}, NR{ph}, 10", f"L{ph}, NR{ph}, NLN, 5e-3"]
    return Circuit("inverter_3ph", lines + [
        "AMa, NA, NAx", "AMl, NFA, NFAl", "VMab, NFA, NFB", "VMa, NFA, NCN",
    ], f, 20e-3, supress_inconsistency=True)


def flyback(switch_frequency: float = 100e3, duty: float = 0.4) -> Circuit:
    """Flyback, 48 V to about 15 V: 2:1 coupled inductor (100 uH, k 0.98)
    with an RCD clamp (100 nF, 2 kohm) that takes the leakage energy.
    1 switch and 2 diodes."""
    f = switch_frequency
    return Circuit("flyback", [
        "V1, NP, 0, 48, 0",
        *_transformer("T1", "NP", "ND", "NS", "0", 100e-6, 2, 0.98)[:1],
        f"LT1s, 0, NS, {100e-6 / 4}, [LT1p], [0.98]",   # opposite dots: the secondary conducts while S1 is off
        "AMs, ND, NSW", f"S1, NSW, 0, ON, {f}, {duty}, 0",
        *_diode("Dc", "ND", "NC"), "Cc, NC, NP, 100e-9", "Rc, NC, NP, 2000",
        *_diode("Do", "NS", "NO"),
        "Co, NO, 0, 47e-6", "Ro, NO, 0, 10", "VMo, NO, 0",
    ], f, 2e-3, supress_inconsistency=True)


def interleaved_boost(switch_frequency: float = 100e3) -> Circuit:
    """Two-phase interleaved boost, 24 V to about 48 V: the phases switch half
    a period apart, so their ripples partly cancel at the output."""
    f = switch_frequency
    return Circuit("interleaved_boost", [
        "V1, NP, 0, 24, 0",
        "L1, NP, N1, 100e-6", "AM1, N1, NS1", f"S1, NS1, 0, ON, {f}, 0.5, 0",
        "L2, NP, N2, 100e-6", "AM2, N2, NS2", f"S2, NS2, 0, ON, {f}, 0.5, {0.5 / f}",
        *_diode("D1", "NS1", "NO"), *_diode("D2", "NS2", "NO"),
        "Co, NO, 0, 47e-6", "Ro, NO, 0, 20", "VMo, NO, 0",
    ], f, 3e-3, supress_inconsistency=True)


CIRCUITS = {
    "boost": boost,
    "buck": buck,
    "half_bridge_llc": half_bridge_llc,
    "full_bridge_llc": full_bridge_llc,
    "boost_pfc_half_bridge_llc": boost_pfc_half_bridge_llc,
    "fb_llc": fb_llc,
    "dab": dab,
    "inverter_3ph": inverter_3ph,
    "flyback": flyback,
    "interleaved_boost": interleaved_boost,
}


def load_netlist_file(path: str) -> tuple[Circuit, float]:
    """Read a netlist file; returns the circuit and its step rate fs (1/s).

    Lines starting with # are comments, except settings of the form
    "# fs = 4e6", "# end = 1e-3", "# method = zoh" and "# f_sw = 1e5".
    """
    settings: dict[str, str] = {}
    netlist: list[str] = []
    with open(path) as f:
        for line in f:
            line = line.strip()
            m = re.fullmatch(r"#\s*(fs|end|method|f_sw)\s*=\s*(\S+)", line)
            if m:
                settings[m[1]] = m[2]
            elif line and not line.startswith("#"):
                netlist.append(line)
    if "fs" not in settings or "end" not in settings:
        raise ValueError(f"{path}: needs '# fs = <steps per second>' and '# end = <seconds>' lines")
    name = os.path.splitext(os.path.basename(path))[0]
    # The initial-topology check is skipped, as in the web editor: a first
    # topology with dependent states is handled by the state reset.
    circuit = Circuit(name, netlist, float(settings.get("f_sw", 0)), float(settings["end"]),
                      supress_inconsistency=True, integration_method=settings.get("method", "zoh"))
    return circuit, float(settings["fs"])
