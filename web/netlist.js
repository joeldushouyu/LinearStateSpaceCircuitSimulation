// From an editor drawing to a netlist: which pins are connected, checks that
// catch the mistakes the simulator cannot report clearly, the netlist lines
// (format: circuits.py), and the schematic the results page draws.
//
// A drawing is { parts: [part], wires: [{ id, pts: [[x, y], ...] }], sim }
// (parts: see parts.js). Pins and wire points are on the integer grid. A pin
// or a wire end connects to a wire it touches anywhere; wires that only cross
// do not connect.

import { PARTS, pinPoints, partSymbols, nameProblem } from './parts.js';

const key = ([x, y]) => `${x},${y}`;

// point on segment (inclusive), on the grid so exact arithmetic is fine
function onSegment(q, a, b) {
  const cross = (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]);
  if (cross !== 0) return false;
  return Math.min(a[0], b[0]) <= q[0] && q[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= q[1] && q[1] <= Math.max(a[1], b[1]);
}

class UnionFind {
  constructor() { this.p = new Map(); }
  find(k) {
    if (!this.p.has(k)) this.p.set(k, k);
    let r = k;
    while (this.p.get(r) !== r) r = this.p.get(r);
    while (this.p.get(k) !== r) { const n = this.p.get(k); this.p.set(k, r); k = n; }
    return r;
  }
  union(a, b) { this.p.set(this.find(a), this.find(b)); }
}

const segments = (wires) => wires.flatMap((w) => w.pts.slice(1).map((b, i) => [w.pts[i], b]));

// Connectivity: { pins: {partId: [net]}, nets: Map(net -> {points, pins}), dots }.
// Nets are named by their first point's key; see nodeNames for netlist names.
export function connect(drawing) {
  const uf = new UnionFind();
  const pins = {};
  const points = [];   // every pin and wire vertex
  for (const p of drawing.parts) {
    pins[p.id] = pinPoints(p);
    for (const q of pins[p.id]) { points.push(q); uf.find(key(q)); }
  }
  for (const w of drawing.wires) {
    for (const q of w.pts) points.push(q);
    for (let i = 1; i < w.pts.length; i++) uf.union(key(w.pts[i - 1]), key(w.pts[i]));
  }
  // a pin or vertex touching a wire anywhere joins it
  const segs = segments(drawing.wires);
  for (const q of points) for (const [a, b] of segs) if (onSegment(q, a, b)) uf.union(key(q), key(a));

  const pinNets = {};
  const nets = new Map();
  for (const p of drawing.parts) {
    pinNets[p.id] = pins[p.id].map((q, i) => {
      const n = uf.find(key(q));
      if (!nets.has(n)) nets.set(n, { pins: [] });
      nets.get(n).pins.push({ part: p, pin: i });
      return n;
    });
  }
  return { pinNets, nets, dots: junctionDots(drawing, pins, segs) };
}

// Points where three or more wire ends, pins or wire runs meet.
function junctionDots(drawing, pins, segs) {
  const degree = new Map();
  const bump = (q, n) => degree.set(key(q), (degree.get(key(q)) || 0) + n);
  for (const p of drawing.parts) if (p.type !== 'GND') for (const q of pins[p.id]) bump(q, 1);
  const ends = [];
  for (const [a, b] of segs) { bump(a, 1); bump(b, 1); ends.push(a, b); }
  // a wire end on the middle of another segment is a T: the run counts twice
  for (const q of ends) for (const [a, b] of segs) if (onSegment(q, a, b) && key(q) !== key(a) && key(q) !== key(b)) bump(q, 2);
  for (const p of drawing.parts) for (const q of pins[p.id]) for (const [a, b] of segs) if (onSegment(q, a, b) && key(q) !== key(a) && key(q) !== key(b)) bump(q, 2);
  return [...degree].filter(([, d]) => d >= 3).map(([k]) => k.split(',').map(Number));
}

// Open pins are circled on the canvas; the name says which one.
const pinName = (part, i) => PARTS[part.type].pinNames?.[i] ?? `circled ${i ? 'right' : 'left'} end${part.rot ? ' (before rotating)' : ''}`;

// Edges of the circuit graph: [part, netA, netB] per conducting branch.
function edges(drawing, pinNets) {
  const out = [];
  for (const p of drawing.parts) {
    const n = pinNets[p.id];
    for (let i = 0; i + 1 < n.length; i += 2) out.push([p, n[i], n[i + 1]]);   // the transformer: two windings
  }
  return out;
}

// parts.js branch roles: 'voltage' parts fix the voltage between their ends
// (an ammeter is a short), 'current' parts the current through them (a voltmeter is open).
const branch = (p) => PARTS[p.type].branch;
const isVoltage = (p) => branch(p) === 'voltage';
const isCurrent = (p) => branch(p) === 'current';

// Checks; returns [{ level: 'error'|'warning', text, ids }].
function check(drawing, conn) {
  const out = [];
  const err = (text, ids = []) => out.push({ level: 'error', text, ids });
  const { pinNets, nets } = conn;
  const parts = drawing.parts.filter((p) => p.type !== 'GND');
  if (!parts.length) { err('The canvas is empty: pick parts from the palette.'); return out; }

  // names
  const seen = new Map();
  for (const p of parts) {
    const problem = nameProblem(p);
    if (problem) err(`${p.name || '(no name)'}: the name ${problem}.`, [p.id]);
    if (seen.has(p.name)) err(`Two parts are named ${p.name}.`, [p.id, seen.get(p.name).id]);
    seen.set(p.name, p);
  }
  // values
  for (const p of parts) {
    for (const f of PARTS[p.type].fields) {
      const v = p.props[f.key];
      if (f.kind === 'num') {
        if (typeof v !== 'number' || !isFinite(v)) err(`${p.name}: ${f.label.toLowerCase()} is not a number.`, [p.id]);
        else if (f.check(v)) err(`${p.name}: ${f.label.toLowerCase()} ${f.check(v)}.`, [p.id]);
      } else if (f.kind === 'meter') {
        const m = parts.find((q) => q.name === v);
        const kind = f.meter === 'VM' ? 'voltmeter' : 'ammeter';
        if (!v) err(`${p.name}: choose the ${kind} that controls it.`, [p.id]);
        else if (!m || m.type !== f.meter) err(`${p.name}: ${v} is not a ${kind} in this circuit.`, [p.id]);
      }
    }
  }
  if (!parts.some((p) => PARTS[p.type].independent)) err('Add a voltage or current source: without one every value stays 0.');
  if (!parts.some((p) => PARTS[p.type].meter)) err('Add a voltmeter or an ammeter: the meters are what the scope shows.');
  const nSwitch = parts.filter((p) => branch(p) === 'switch' || branch(p) === 'diode').length;
  if (nSwitch > 8) err(`${nSwitch} switches and diodes means ${2 ** nSwitch} topologies to build; the page allows up to 8 (256, about 20 s to build in the browser).`);

  // wiring
  if (!drawing.parts.some((p) => p.type === 'GND')) err('Add a ground: one node has to be 0 V.');
  for (const [, net] of nets) {
    const real = net.pins.filter((q) => q.part.type !== 'GND');
    if (net.pins.length === 1 && real.length === 1) {
      const { part, pin } = real[0];
      err(`${part.name}: the ${pinName(part, pin)} is not connected to anything.`, [part.id]);
    }
  }
  for (const p of parts) {
    const n = pinNets[p.id];
    if (p.type === 'T') {
      if (n[0] === n[1] || n[2] === n[3]) err(`${p.name}: a winding has both ends on the same wire.`, [p.id]);
    } else if (n[0] === n[1]) err(`${p.name} has both ends on the same wire, so it does nothing; remove it or rewire it.`, [p.id]);
  }
  const E = edges(drawing, pinNets);
  const warn = (text, ids = []) => out.push({ level: 'warning', text, ids });
  // nets joined by the branches that pass keep(part), leaving out edge skip
  const joined = (keep, skip) => {
    const u = new UnionFind();
    for (const e of E) if (e !== skip && keep(e[0])) u.union(e[1], e[2]);
    return u;
  };
  const role = (...roles) => (p) => roles.includes(branch(p));
  const linked = (u, [, a, b]) => u.find(a) === u.find(b);

  // every separate piece needs a ground
  const uf = joined(() => true);
  const grounded = new Set(drawing.parts.filter((p) => p.type === 'GND').map((p) => uf.find(pinNets[p.id][0])));
  const reported = new Set();
  for (const p of parts) {
    const r = uf.find(pinNets[p.id][0]);
    if (grounded.has(r) || reported.has(r)) continue;
    reported.add(r);
    const piece = parts.filter((q) => uf.find(pinNets[q.id][0]) === r);
    const hint = piece.some((q) => q.type === 'T') ? ' (a transformer secondary is a separate piece)' : '';
    err(`${piece.map((q) => q.name).join(', ')} ${piece.length > 1 ? 'are' : 'is'} not connected to ground${hint}: add a ground to that piece.`, piece.map((q) => q.id));
  }

  // loops of voltage sources (and ammeters), cut sets of current sources (and voltmeters)
  const loops = new UnionFind();
  for (const [p, a, b] of E) {
    if (!isVoltage(p)) continue;
    if (loops.find(a) === loops.find(b)) err(`${p.name} closes a loop of voltage sources and ammeters only; their voltages would have to agree exactly. Add a resistor in the loop.`, [p.id]);
    loops.union(a, b);
  }

  // A source shorted by a switch: wrong whenever that switch is on. By
  // several switches: fine only if they are never on together.
  for (const e of E) {
    const p = e[0];
    if (PARTS[p.type].meter || !isVoltage(p) || linked(joined(isVoltage, e), e)) continue;
    const single = E.find((s) => branch(s[0]) === 'switch' && linked(joined((q) => isVoltage(q) || q === s[0], e), e));
    if (single) err(`${single[0].name} shorts ${p.name} whenever it is on, and the simulator cannot report that. Add a resistor in that loop.`, [single[0].id, p.id]);
    else if (linked(joined(role('voltage', 'switch'), e), e)) warn(`${p.name} is shorted whenever the switches across it are all on. Make sure their PWM signals never overlap (one starts on, the other starts off), or add a resistor.`, [p.id]);
  }

  // A diode in a loop of zero-impedance branches (sources, switches, other
  // diodes, ammeters). Bridges and antiparallel diodes on complementary
  // switches are fine; a buck's freewheeling diode straight across the
  // source and switch is not (the gallery's buck has Rin for this).
  for (const e of E) {
    if (branch(e[0]) === 'diode' && linked(joined(role('voltage', 'switch', 'diode'), e), e)) {
      warn(`${e[0].name} is in a loop of only sources, switches and diodes. That works when the loop can never conduct all at once (a bridge, diodes across complementary switches); otherwise the diode cannot be decided and the results are wrong (an output stuck at 0). Then add a resistor in the loop, large enough that R·C or L/R is a few time steps.`, [e[0].id]);
    }
  }

  // A capacitor across a sine or controlled voltage source, or an inductor
  // carrying only a sine or controlled current source: the simulator ties the
  // state to the source but cannot take the source's derivative, so the
  // capacitor's current (the inductor's voltage) is lost.
  const varies = (p) => !PARTS[p.type].meter && (PARTS[p.type].independent ? p.props.freq > 0 : isVoltage(p) || isCurrent(p));
  const inComponent = (u, net) => (e) => u.find(e[1]) === u.find(net) || u.find(e[2]) === u.find(net);
  for (const e of E) {
    const [p, a] = e;
    if (p.type !== 'C') continue;
    for (const [roles, level] of [[['voltage'], 'error'], [['voltage', 'switch', 'diode'], 'warning']]) {
      const u = joined(role(...roles), e);
      if (!linked(u, e)) continue;
      const src = E.find((s) => isVoltage(s[0]) && varies(s[0]) && inComponent(u, a)(s));
      if (!src) continue;   // maybe a changing source through the switches
      const when = level === 'error' ? '' : ' whenever the switches or diodes between them conduct (a peak rectifier is like this)';
      out.push({ level, text: `${p.name} is directly across ${src[0].name}${when}. The simulator cannot follow the current into a capacitor tied to a changing source, so ${p.name}'s current is lost. Add a resistor in series with ${p.name} (R·C at least a few time steps).`, ids: [p.id, src[0].id] });
      break;
    }
  }
  for (const e of E) {
    const [p, a] = e;
    if (p.type !== 'L' && p.type !== 'T') continue;
    for (const [conducts, level] of [[(q) => !isCurrent(q), 'error'], [(q) => !isCurrent(q) && !['switch', 'diode'].includes(branch(q)), 'warning']]) {
      const u = joined(conducts, e);
      if (linked(u, e)) continue;
      // the current sources crossing the cut around a's side, with this inductor
      const src = E.find((s) => isCurrent(s[0]) && varies(s[0]) && (u.find(s[1]) === u.find(a)) !== (u.find(s[2]) === u.find(a)));
      if (!src) continue;   // maybe a changing source through the switches
      const when = level === 'error' ? '' : ' whenever the switches or diodes around it are off';
      out.push({ level, text: `${p.name} carries only the current of ${src[0].name}${when}. The simulator cannot follow the voltage of an inductor tied to a changing current, so it is lost. Add a resistor across ${p.name}.`, ids: [p.id, src[0].id] });
      break;
    }
  }

  // A current source needs a path that is not another current source (or voltmeter) ...
  const paths = joined((q) => !isCurrent(q));
  const steady = joined((q) => !isCurrent(q) && !['switch', 'diode'].includes(branch(q)));
  for (const e of E) {
    const p = e[0];
    if (!isCurrent(p) || PARTS[p.type].meter) continue;
    if (!linked(paths, e)) err(`${p.name}'s current has no path except through other current sources or voltmeters. Add a resistor across it.`, [p.id]);
    // ... and one that is there while the switches and diodes are off
    else if (!linked(steady, e)) warn(`${p.name}'s current can only flow through switches or diodes; while they are off it has nowhere to go and the results are wrong. Add a resistor across ${p.name}.`, [p.id]);
  }
  return out;
}

// Netlist node names: 0 for ground, N1, N2, ... in drawing order otherwise.
function nodeNames(drawing, conn) {
  const names = new Map();
  for (const p of drawing.parts) if (p.type === 'GND') names.set(conn.pinNets[p.id][0], '0');
  let i = 0;
  for (const p of drawing.parts) for (const n of conn.pinNets[p.id]) if (!names.has(n)) names.set(n, `N${++i}`);
  return names;
}

// { lines, problems, conn }: lines is null when there are errors.
export function toNetlist(drawing) {
  const conn = connect(drawing);
  const problems = check(drawing, conn);
  if (problems.some((p) => p.level === 'error')) return { lines: null, problems, conn };
  const names = nodeNames(drawing, conn);
  const lines = [];
  for (const p of drawing.parts) {
    if (p.type === 'GND') continue;
    lines.push(...PARTS[p.type].line(p, conn.pinNets[p.id].map((n) => names.get(n))));
  }
  // names the editor generates (transformer coils, diode meters) must not clash with the user's
  const elems = lines.map((l) => l.split(',')[0]);
  const dup = elems.find((n, i) => elems.indexOf(n) !== i);
  if (dup) {
    const owners = drawing.parts.filter((p) => p.type !== 'GND' && PARTS[p.type].line(p, conn.pinNets[p.id].map((n) => names.get(n))).some((l) => l.split(',')[0] === dup));
    return { lines: null, problems: [{ level: 'error', text: `Two elements end up named ${dup} (${owners.map((p) => p.name).join(' and ')}); rename one of them.`, ids: owners.map((p) => p.id) }], conn };
  }
  return { lines, problems, conn };
}

// The drawing as a schematic.js schematic, moved to a small margin.
export function toSchematic(drawing, conn = connect(drawing)) {
  const parts = [], gnd = [], core = [], polarity = [];
  for (const p of drawing.parts) {
    const s = partSymbols(p, pinPoints(p));
    parts.push(...s.parts);
    gnd.push(...(s.gnd || []));
    core.push(...(s.core || []));
    polarity.push(...(s.polarity || []));
  }
  const wires = drawing.wires.map((w) => w.pts);
  const all = [...parts.flatMap((p) => [p.a, p.b]), ...gnd, ...wires.flat()];
  if (!all.length) return { w: 4, h: 3, parts, wires, gnd, core, polarity, dots: [] };
  const x0 = Math.min(...all.map((q) => q[0])) - 1, y0 = Math.min(...all.map((q) => q[1])) - 1.4;
  const x1 = Math.max(...all.map((q) => q[0])) + 2.6, y1 = Math.max(...all.map((q) => q[1])) + 1;
  const mv = (q) => [q[0] - x0, q[1] - y0];
  return {
    w: x1 - x0, h: y1 - y0,
    parts: parts.map((p) => ({ ...p, a: mv(p.a), b: mv(p.b) })),
    wires: wires.map((w) => w.map(mv)), gnd: gnd.map(mv), dots: conn.dots.map(mv),
    core: core.map(([a, b, c, d]) => [a - x0, b - y0, c - x0, d - y0]), polarity: polarity.map(mv),
  };
}

// Defaults for the run from the parts: the step and the switching frequency the page zooms to.
// The highest PWM frequency (0 without switches): the period the viewer zooms to.
export const switchFrequency = (drawing) => Math.max(0, ...drawing.parts.filter((p) => p.type === 'S').map((p) => p.props.f));

export function suggestSim(drawing) {
  const fsw = switchFrequency(drawing);
  const fsrc = Math.max(0, ...drawing.parts.filter((p) => p.type === 'V' || p.type === 'I').map((p) => p.props.freq));
  if (fsw) return { h: 1 / (40 * fsw), end: 40 / fsw };
  if (fsrc) return { h: 1 / (200 * fsrc), end: 5 / fsrc };
  return { h: 1e-6, end: 1e-3 };
}
