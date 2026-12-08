// The parts of the circuit editor: pins, editable fields, netlist lines and
// the symbols drawn for them (schematic.js part types).
//
// A placed part is { id, type, name, x, y, rot, props }: (x, y) is the centre
// of the part on the integer grid, rot the number of quarter turns clockwise.
// Pins are given relative to the centre before rotation.

import { eng } from './schematic.js';

// field kinds: num (a value, SI prefixes allowed), select (options), meter
// (the name of a voltmeter or ammeter in the circuit)
const num = (key, label, unit, check) => ({ key, label, unit, kind: 'num', check });
const positive = (v) => (v > 0 ? '' : 'must be above 0');
const nonNegative = (v) => (v >= 0 ? '' : 'must not be negative');
const finite = () => '';

// Two-terminal parts run from pin a (left at rot 0) to pin b.
const TWO_PINS = [[-1, 0], [1, 0]];
const fmtNum = (v) => String(v);   // shortest round-trip form; Python's float() reads it

function sourceText(p, unit) {
  return p.props.freq ? `${eng(p.props.amp, unit)} sine ${eng(p.props.freq, 'Hz')}` : eng(p.props.amp, unit);
}

// prefix: the netlist's name for the type (FormNetworkMatrix.read_netlis_description);
// label: the usual SPICE name.
function controlled(type, prefix, label, meter, gainUnit, help) {
  return {
    type, prefix, label, pins: TWO_PINS, branch: type === 'E' || type === 'H' ? 'voltage' : 'current',
    help: `${help} Its name starts with ${prefix}, the netlist's word for it.`,
    defaults: { gain: 1, ctrl: '' },
    fields: [num('gain', 'Gain', gainUnit, finite), { key: 'ctrl', label: `Controlled by (${meter === 'VM' ? 'voltmeter' : 'ammeter'})`, kind: 'meter', meter }],
    line: (p, [a, b]) => [`${p.name}, ${a}, ${b}, ${fmtNum(p.props.gain)}, ${p.props.ctrl}`],
    value: (p) => (p.props.ctrl ? `${eng(p.props.gain, gainUnit)} × ${p.props.ctrl}` : `${eng(p.props.gain, gainUnit)}`),
  };
}

// Each part: type, prefix (netlist name start), label, pins, defaults, fields,
// line(part, nodes) -> netlist lines, value(part) -> text by the symbol, help,
// branch: what it does to the circuit graph, for netlist.js's checks:
//   impedance (R, L, C, coupled L), voltage (fixes the voltage across it: V, E,
//   H and the ammeter, a short), current (fixes the current: I, G, F and the
//   voltmeter, an open), switch, diode, ground;
// independent: a source the user drives; meter: an output the scope shows;
// optional pinNames (for problem messages) and icon (palette icon box).
export const PARTS = {
  R: {
    type: 'R', prefix: 'R', branch: 'impedance', label: 'Resistor', pins: TWO_PINS,
    defaults: { R: 10 }, fields: [num('R', 'Resistance', 'Ω', positive)],
    line: (p, [a, b]) => [`${p.name}, ${a}, ${b}, ${fmtNum(p.props.R)}`],
    value: (p) => eng(p.props.R, 'Ω'),
  },
  L: {
    type: 'L', prefix: 'L', branch: 'impedance', label: 'Inductor', pins: TWO_PINS,
    defaults: { L: 1e-3 }, fields: [num('L', 'Inductance', 'H', positive)],
    line: (p, [a, b]) => [`${p.name}, ${a}, ${b}, ${fmtNum(p.props.L)}`],
    value: (p) => eng(p.props.L, 'H'),
  },
  C: {
    type: 'C', prefix: 'C', branch: 'impedance', label: 'Capacitor', pins: TWO_PINS,
    defaults: { C: 1e-6 }, fields: [num('C', 'Capacitance', 'F', positive)],
    line: (p, [a, b]) => [`${p.name}, ${a}, ${b}, ${fmtNum(p.props.C)}`],
    value: (p) => eng(p.props.C, 'F'),
  },
  V: {
    type: 'V', prefix: 'V', branch: 'voltage', independent: true, label: 'Voltage source', pins: TWO_PINS,
    help: 'DC, or a sine when the frequency is above 0. The + end is the left one before rotating.',
    defaults: { amp: 10, freq: 0 },
    fields: [num('amp', 'Amplitude', 'V', finite), num('freq', 'Frequency (0 = DC)', 'Hz', nonNegative)],
    line: (p, [a, b]) => [`${p.name}, ${a}, ${b}, ${fmtNum(p.props.amp)}, ${fmtNum(p.props.freq)}`],
    value: (p) => sourceText(p, 'V'),
  },
  I: {
    type: 'I', prefix: 'I', branch: 'current', independent: true, label: 'Current source', pins: TWO_PINS,
    help: 'Pushes current in the direction of the arrow. DC, or a sine when the frequency is above 0.',
    defaults: { amp: 1, freq: 0 },
    fields: [num('amp', 'Amplitude', 'A', finite), num('freq', 'Frequency (0 = DC)', 'Hz', nonNegative)],
    line: (p, [a, b]) => [`${p.name}, ${a}, ${b}, ${fmtNum(p.props.amp)}, ${fmtNum(p.props.freq)}`],
    value: (p) => sourceText(p, 'A'),
  },
  S: {
    type: 'S', prefix: 'S', branch: 'switch', label: 'Switch (PWM)', pins: TWO_PINS,
    help: 'An ideal switch driven by a PWM signal. "Starts on" closes it at the start of each period for the duty fraction.',
    defaults: { f: 50e3, duty: 0.5, delay: 0, start: 'ON' },
    fields: [
      num('f', 'Switching frequency', 'Hz', positive),
      num('duty', 'Duty (0 to 1)', '', (v) => (v >= 0 && v <= 1 ? '' : 'must be between 0 and 1')),
      num('delay', 'Delay', 's', nonNegative),
      { key: 'start', label: 'Each period', kind: 'select', options: [['ON', 'starts on'], ['OFF', 'starts off']] },
    ],
    line: (p, [a, b]) => [`${p.name}, ${a}, ${b}, ${p.props.start}, ${fmtNum(p.props.f)}, ${fmtNum(p.props.duty)}, ${fmtNum(p.props.delay)}`],
    value: (p) => `${eng(p.props.f, 'Hz')} · ${Math.round(p.props.duty * 100)}%${p.props.start === 'OFF' ? ' (inverted)' : ''}`,
  },
  D: {
    type: 'D', prefix: 'D', branch: 'diode', label: 'Diode', pins: TWO_PINS,
    help: 'An ideal diode: on while its current is positive, off while its voltage is negative. Anode on the left before rotating.',
    defaults: {}, fields: [],
    // The simulator decides a diode from a voltmeter across it and an
    // ammeter in series with it; both are added here, through node <name>_k.
    line: (p, [a, b]) => {
      const k = `${p.name}_k`;
      return [`${p.name}, ${a}, ${k}, OFF, VM_${p.name}, AM_${p.name}`, `VM_${p.name}, ${a}, ${k}`, `AM_${p.name}, ${k}, ${b}`];
    },
    value: () => '',
  },
  VM: {
    type: 'VM', prefix: 'VM', branch: 'current', meter: true, label: 'Voltmeter', pins: TWO_PINS,
    help: 'Measures the voltage of its left end against its right end (before rotating). Meters are the outputs: the scope shows them.',
    defaults: {}, fields: [],
    line: (p, [a, b]) => [`${p.name}, ${a}, ${b}`],
    value: () => '',
  },
  AM: {
    type: 'AM', prefix: 'AM', branch: 'voltage', meter: true, label: 'Ammeter', pins: TWO_PINS,
    help: 'Measures the current flowing through it from its left end to its right end (before rotating). Place it in series.',
    defaults: {}, fields: [],
    line: (p, [a, b]) => [`${p.name}, ${a}, ${b}`],
    value: () => '',
  },
  E: controlled('E', 'VCVS', 'VCVS', 'VM', '', 'Voltage-controlled voltage source: gain × the voltage of the chosen voltmeter.'),
  G: controlled('G', 'VCIS', 'VCCS', 'VM', 'A/V', 'Voltage-controlled current source: gain × the voltage of the chosen voltmeter, in the direction of the arrow.'),
  H: controlled('H', 'ICVS', 'CCVS', 'AM', 'Ω', 'Current-controlled voltage source: gain × the current of the chosen ammeter.'),
  F: controlled('F', 'ICIS', 'CCCS', 'AM', '', 'Current-controlled current source: gain × the current of the chosen ammeter, in the direction of the arrow.'),
  T: {
    type: 'T', prefix: 'T', label: 'Transformer', branch: 'impedance',
    pinNames: ['primary top', 'primary bottom', 'secondary top', 'secondary bottom'],
    icon: [-1.6, -1.3, 3.2, 2.6],   // palette icon box in grid units: x, y, width, height
    pins: [[-1, -1], [-1, 1], [1, -1], [1, 1]],   // primary top, bottom; secondary top, bottom
    help: 'Two coupled inductors. Turns ratio n = Np/Ns sets Ls = Lp/n². The coupling k must be below 1. The secondary usually needs its own ground.',
    defaults: { Lp: 1e-3, n: 1, k: 0.99, dots: 'same' },
    fields: [
      num('Lp', 'Primary inductance', 'H', positive),
      num('n', 'Turns ratio Np/Ns', '', positive),
      num('k', 'Coupling k (0 to 1)', '', (v) => (v > 0 && v < 1 ? '' : 'must be above 0 and below 1 (1 is not supported)')),
      { key: 'dots', label: 'Dots', kind: 'select', options: [['same', 'same side (in phase)'], ['opposite', 'opposite (inverted)']] },
    ],
    line: (p, [p1, p2, s1, s2]) => {
      const lp = `L${p.name}p`, ls = `L${p.name}s`, k = fmtNum(p.props.k);
      const [sa, sb] = p.props.dots === 'opposite' ? [s2, s1] : [s1, s2];
      return [`${lp}, ${p1}, ${p2}, ${fmtNum(p.props.Lp)}, [${ls}], [${k}]`,
        `${ls}, ${sa}, ${sb}, ${fmtNum(p.props.Lp / p.props.n ** 2)}, [${lp}], [${k}]`];
    },
    value: (p) => `${eng(p.props.Lp, 'H')}, ${+p.props.n.toPrecision(4)}:1, k ${p.props.k}`,
  },
  GND: { type: 'GND', prefix: '', label: 'Ground', branch: 'ground', pins: [[0, 0]], icon: [-1, -0.3, 2, 1.1], defaults: {}, fields: [], help: 'Node 0. Every separate part of the circuit needs one.' },
};

// Palette order.
export const PALETTE = ['R', 'L', 'C', 'V', 'I', 'S', 'D', 'T', 'VM', 'AM', 'E', 'G', 'H', 'F', 'GND'];

// Pin positions on the grid.
export function pinPoints(part) {
  return PARTS[part.type].pins.map(([u, v]) => {
    for (let r = 0; r < part.rot; r++) [u, v] = [-v, u];   // quarter turn clockwise (y down)
    return [part.x + u, part.y + v];
  });
}

// Symbols in the schematic.js format for one part at its pins:
// { parts, core, polarity, gnd }.
export function partSymbols(part, pins) {
  const def = PARTS[part.type];
  if (part.type === 'GND') return { parts: [], gnd: [pins[0]] };
  if (part.type === 'T') {
    const [p1, p2, s1, s2] = pins;
    const add = (q, d, f) => [q[0] + d[0] * f, q[1] + d[1] * f];
    const along = [(p2[0] - p1[0]) / 2, (p2[1] - p1[1]) / 2];    // unit vector down the coils
    const across = [(s1[0] - p1[0]) / 2, (s1[1] - p1[1]) / 2];   // unit vector primary -> secondary
    // two core lines between the coils, parallel to them
    const mid = add(p1, across, 1);
    const core = [-0.12, 0.12].map((o) => {
      const q0 = add(add(mid, across, o), along, 0.35), q1 = add(add(mid, across, o), along, 1.65);
      return [q0[0], q0[1], q1[0], q1[1]];
    });
    // polarity dots beside the "a" end of each coil, outside the core
    const sTop = part.props.dots === 'opposite' ? s2 : s1;
    const sAlong = part.props.dots === 'opposite' ? -1 : 1;
    const polarity = [add(add(p1, along, 0.45), across, -0.3), add(add(sTop, along, 0.45 * sAlong), across, 0.3)];
    const labelLeft = across[0] > 0 || across[1] !== 0;   // keep the name away from the core
    return {
      parts: [
        { t: 'L', n: `L${part.name}p`, a: p1, b: p2, label: part.name, val: def.value(part), lab: labelLeft ? 'left' : undefined },
        { t: 'L', n: `L${part.name}s`, a: s1, b: s2, flip: true, noLabel: true },
      ],
      core, polarity,
    };
  }
  return { parts: [{ t: part.type, n: part.name, a: pins[0], b: pins[1], val: def.value(part) }] };
}

// Names the parser reads as another element type (it dispatches on prefixes).
export function nameProblem(part) {
  const def = PARTS[part.type];
  const n = part.name;
  if (part.type === 'GND') return '';
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(n)) return 'use letters, digits and _ only, starting with a letter';
  if (!n.startsWith(def.prefix) || n.length === def.prefix.length) return `must start with ${def.prefix} and add something, e.g. ${def.prefix}1`;
  if (part.type === 'V' && /^V(M|CVS|CIS)/.test(n)) return 'must not start with VM, VCVS or VCIS here (the netlist reads those as other parts)';
  if (part.type === 'I' && /^IC(VS|IS)/.test(n)) return 'must not start with ICVS or ICIS here (the netlist reads those as other parts)';
  if (/^(VM|AM)_/.test(n)) return 'must not start with VM_ or AM_ (the names the editor adds for each diode)';
  if (n.endsWith('_k')) return 'must not end in _k';
  return '';
}

// Next free name with the type's prefix.
export function nextName(type, taken) {
  const prefix = PARTS[type].prefix;
  for (let i = 1; ; i++) if (!taken.has(`${prefix}${i}`)) return `${prefix}${i}`;
}
