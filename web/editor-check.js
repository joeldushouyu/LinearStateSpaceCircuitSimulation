// editor.html?check: unit checks of the editor's pure modules, then every
// starter circuit through the netlist, Python and web/sim.js, compared with
// Python's own simulation of the same netlist (expect ~1e-15), and for a few
// circuits every other integration method the viewer can switch to. The
// starters that are also gallery examples are checked against the gallery's
// netlist (circuits.py, in data/<id>.json): the same parts and values, wired
// the same way. Those with more than 64 topologies skip the Python run (the
// gallery's own ?check runs them). The lines are also left in window.__check.

import { readSI } from './schematic.js';
import { connect, toNetlist, switchFrequency } from './netlist.js';
import { prepare, simulate, worstDifference, isDiodeMeter, methodsOf } from './sim.js';
import { exampleDrawing, EXAMPLE_TITLES } from './editor-examples.js';
import { normalize } from './drawing-io.js';
import { python } from './py-client.js';
import { eng } from './schematic.js';

// A drawing from compact part tuples [type, name, x, y, rot, props] and wires.
const drawing = (parts, wires) => normalize({
  parts: parts.map(([type, name, x, y, rot = 0, props = {}]) => ({ type, name, x, y, rot, props })),
  wires: wires.map((pts) => ({ pts })),
});
const errors = (d) => toNetlist(d).problems.filter((p) => p.level === 'error').map((p) => p.text);
const warnings = (d) => toNetlist(d).problems.filter((p) => p.level === 'warning').map((p) => p.text);

// A drawing from netlist-like rows [type, name, nodeA, nodeB, props]: part i
// lies in row 3i, each node is a vertical bus to the right, node '0' grounded.
function fromNodes(rows) {
  const nodes = [...new Set(rows.flatMap((r) => [r[2], r[3]]))];
  const busX = (n) => 4 + 2 * nodes.indexOf(n);
  const bottom = 3 * rows.length;
  const parts = rows.map(([type, name, , , props = {}], i) => [type, name, 0, 3 * i, 0, props]);
  const wires = nodes.map((n) => [[busX(n), -1], [busX(n), bottom]]);
  rows.forEach(([, , a, b], i) => {
    wires.push([[-1, 3 * i], [-1, 3 * i + 1], [busX(a), 3 * i + 1]]);   // left pin: down, then right
    wires.push([[1, 3 * i], [busX(b), 3 * i]]);
  });
  if (nodes.includes('0')) parts.push(['GND', '', busX('0'), bottom]);
  return drawing(parts, wires);
}
const has = (texts, s) => texts.some((t) => t.includes(s)) || texts.join(' | ') || 'nothing reported';

// [name, () => true or a description of what went wrong]
const UNIT_CHECKS = [
  ['readSI prefixes', () => {
    const cases = [['4.7u', '', 4.7e-6], ['10k', '', 1e4], ['1meg', '', 1e6], ['1M', '', 1e6], ['1m', '', 1e-3],
      ['2 mH', 'H', 2e-3], ['1 kΩ', 'Ω', 1e3], ['2 ohm', 'Ω', 2], ['1fF', 'F', 1e-15], ['1 F', 'F', 1], ['50%', '', 0.5], ['1e-6', 's', 1e-6]];
    const bad = cases.filter(([t, u, v]) => Math.abs(readSI(t, u).value - v) > 1e-12 * Math.abs(v));
    return !bad.length || `misread ${bad.map((c) => c[0]).join(', ')}`;
  }],
  ['readSI refuses other units', () => ['10 mA', 'x', '1 kHz'].every((t) => readSI(t, 'V').problem) || 'accepted a wrong unit'],
  ['crossing wires do not connect, touching ends do', () => {
    const c = connect(drawing([], [[[0, 0], [4, 0]], [[2, -2], [2, 2]], [[4, 0], [4, 3]], [[1, 0], [1, 1]]]));
    const nets = new Set(c.dots.map((q) => q.join()));
    return (nets.has('1,0') && !nets.has('2,0')) || `junction dots at ${[...nets].join(' ')}`;
  }],
  ['a voltage source loop is an error', () => {
    const d = drawing([['V', 'V1', 0, 0, 1], ['V', 'V2', 2, 0, 1], ['GND', '', 0, 2], ['VM', 'VM1', 4, 0, 1]],
      [[[0, -1], [2, -1], [4, -1]], [[0, 1], [2, 1], [4, 1]], [[0, 1], [0, 2]]]);
    return errors(d).some((t) => t.includes('loop of voltage sources')) || errors(d).join(' | ');
  }],
  ['a diode in a short loop is a warning', () => {
    const d = drawing([['V', 'V1', 0, 0, 1], ['S', 'S1', 2, -1], ['D', 'D1', 4, 0, 3], ['GND', '', 0, 2], ['VM', 'VM1', 6, 0, 1]],
      [[[0, -1], [1, -1]], [[3, -1], [4, -1], [6, -1]], [[0, 1], [4, 1], [6, 1]], [[0, 1], [0, 2]]]);
    return has(warnings(d), 'D1 is in a loop');
  }],
  ['a transformer secondary without ground is an error', () => {
    const d = drawing([['V', 'V1', 0, 0, 1], ['T', 'T1', 3, 0], ['R', 'R1', 6, 0, 1], ['GND', '', 0, 2], ['VM', 'VM1', 8, 0, 1]],
      [[[0, -1], [2, -1]], [[0, 1], [2, 1]], [[0, 1], [0, 2]], [[4, -1], [6, -1], [8, -1]], [[4, 1], [6, 1], [8, 1]]]);
    return errors(d).some((t) => t.includes('not connected to ground')) || errors(d).join(' | ');
  }],
  ['a current source with no path is an error', () => {
    const d = drawing([['I', 'I1', 0, 0, 1], ['C', 'C1', 2, -1], ['GND', '', 0, 2], ['VM', 'VM1', 4, 0, 1]],
      [[[0, -1], [1, -1]], [[3, -1], [4, -1]], [[0, 1], [4, 1]], [[0, 1], [0, 2]]]);
    // I1 -> C1 -> back only through the voltmeter, which is open
    return errors(d).some((t) => t.includes('I1\'s current has no path')) || errors(d).join(' | ');
  }],
  ['diode and transformer lines', () => {
    const d = drawing([['V', 'V1', 0, 0, 1], ['D', 'D1', 2, -1], ['T', 'T1', 5, 0, 0, { Lp: 4e-3, n: 2, k: 0.9, dots: 'opposite' }],
      ['R', 'R1', 8, 0, 1], ['GND', '', 0, 2], ['GND', '', 8, 2], ['VM', 'VM1', 10, 0, 1], ['R', 'R2', 4, 0, 1]],
    [[[0, -1], [1, -1]], [[3, -1], [4, -1]], [[0, 1], [4, 1]], [[0, 1], [0, 2]], [[6, -1], [8, -1], [10, -1]], [[6, 1], [8, 1], [10, 1]], [[8, 1], [8, 2]]]);
    const { lines, problems } = toNetlist(d);
    if (!lines) return problems.map((p) => p.text).join(' | ');
    const want = ['D1, N1, D1_k, OFF, VM_D1, AM_D1', 'VM_D1, N1, D1_k', 'AM_D1, D1_k, N2',
      'LT1p, N2, 0, 0.004, [LT1s], [0.9]', 'LT1s, 0, N3, 0.001, [LT1p], [0.9]'];
    const missing = want.filter((l) => !lines.includes(l));
    return !missing.length || `missing ${missing.join(' / ')} in ${lines.join(' / ')}`;
  }],
  ['readSI reads compound units', () => (readSI('2 A/V', 'A/V').value === 2 && readSI('4.7 µA/V', 'A/V').value === 4.7e-6) || 'refused A/V'],
  ['a capacitor across a sine source is an error', () => has(errors(fromNodes([
    ['V', 'V1', 'a', '0', { amp: 10, freq: 1000 }], ['AM', 'AM1', 'a', 'b'], ['C', 'C1', 'b', '0']])), 'C1 is directly across V1')],
  ['a capacitor across a DC source is fine', () => {
    const p = toNetlist(fromNodes([['V', 'V1', 'a', '0'], ['AM', 'AM1', 'a', 'b'], ['C', 'C1', 'b', '0']])).problems;
    return !p.length || p.map((x) => x.text).join(' | ');
  }],
  ['a peak rectifier is a warning', () => has(warnings(fromNodes([
    ['V', 'V1', 'a', '0', { amp: 10, freq: 1000 }], ['D', 'D1', 'a', 'b'], ['C', 'C1', 'b', '0'], ['R', 'R1', 'b', '0'], ['VM', 'VM1', 'b', '0']])), 'C1 is directly across V1 whenever')],
  ['an inductor in series with a sine current source is an error', () => has(errors(fromNodes([
    ['I', 'I1', '0', 'a', { amp: 1, freq: 1000 }], ['L', 'L1', 'a', '0'], ['VM', 'VM1', 'a', '0']])), 'L1 carries only the current of I1')],
  ['a current source through a switch is a warning', () => has(warnings(fromNodes([
    ['I', 'I1', '0', 'a'], ['S', 'S1', 'a', 'b'], ['R', 'R1', 'b', '0'], ['VM', 'VM1', 'b', '0']])), 'I1\'s current can only flow through switches')],
  ['one switch across a source is an error', () => has(errors(fromNodes([
    ['V', 'V1', 'a', '0'], ['S', 'S1', 'a', '0'], ['R', 'R1', 'a', '0'], ['VM', 'VM1', 'a', '0']])), 'S1 shorts V1')],
  ['a diode across a switch is only a warning', () => {
    const d = fromNodes([['V', 'V1', 'a', '0'], ['S', 'S1', 'a', 'm'], ['D', 'D1', 'm', 'a'], ['S', 'S2', 'm', '0', { start: 'OFF' }], ['D', 'D2', '0', 'm'],
      ['R', 'R1', 'm', 'o'], ['L', 'L1', 'o', '0'], ['AM', 'AM1', 'o', 'p'], ['R', 'R2', 'p', '0']]);
    return !errors(d).length || errors(d).join(' | ');
  }],
  ['normalize keeps only valid values', () => {
    const d = normalize({ parts: [{ type: 'S', name: 'S1', x: 0, y: 0, props: { start: 'ON, 1' } }, { type: 'R', x: 1e9, y: 0 }, { type: 'toString', x: 0, y: 0 }], sim: { h: '5', end: -1 } });
    return (d.parts.length === 1 && d.parts[0].props.start === 'ON' && d.sim.h === 5 && d.sim.end > 0) || JSON.stringify(d);
  }],
];

// circuits whose other integration methods are compared with Python too
const METHOD_CHECKS = ['charge_sharing', 'transformer'];
// starters drawn from the gallery's netlists (the editor's own buck, boost and
// charge_sharing are different circuits from the gallery's)
const GALLERY = ['interleaved_boost', 'flyback', 'fb_llc', 'dab', 'inverter_3ph'];

// '' when two netlists are the same circuit up to node names: every element
// (by name) has the same values and its nodes map one to one, ground to
// ground. Resistors and capacitors may be turned around.
export function sameCircuit(a, b) {
  const parse = (lines) => new Map(lines.map((l) => {
    const f = l.split(/,(?![^[]*\])/).map((x) => x.trim());
    return [f[0], { nodes: [f[1], f[2]], rest: f.slice(3) }];
  }));
  const A = parse(a), B = parse(b);
  if (A.size !== B.size) return `${A.size} elements, ${B.size} in the other`;
  const same = (x, y) => x.length === y.length && x.every((v, i) => {
    const p = Number(v), q = Number(y[i]);
    return v === y[i] || (Number.isFinite(p) && Math.abs(p - q) <= 1e-12 * Math.max(Math.abs(p), Math.abs(q)));
  });
  const fwd = new Map([['0', '0']]), back = new Map([['0', '0']]);
  const tie = (x, y) => (fwd.get(x) ?? y) === y && (back.get(y) ?? x) === x && (fwd.set(x, y), back.set(y, x), true);
  // a few passes: an element joins once one of its nodes is placed (or none can be)
  let left = [...A.keys()];
  for (let pass = 0; left.length && pass < 50; pass++) {
    left = left.filter((name) => {
      const ea = A.get(name), eb = B.get(name);
      if (!eb) throw new Error(`${name} is missing in the other netlist`);
      if (!same(ea.rest, eb.rest)) throw new Error(`${name}: ${ea.rest.join(', ')} vs ${eb.rest.join(', ')}`);
      const [a1, a2] = ea.nodes, [b1, b2] = eb.nodes;
      const placed = fwd.has(a1) || fwd.has(a2);
      if (!placed && pass < 49) return true;
      const flip = /^[RC]/.test(name) && !/^(CCVS|CCCS)/.test(name);
      const fits = (x, y) => (fwd.get(a1) ?? x) === x && (fwd.get(a2) ?? y) === y && (back.get(x) ?? a1) === a1 && (back.get(y) ?? a2) === a2;
      if (fits(b1, b2)) { tie(a1, b1); tie(a2, b2); return false; }
      if (flip && fits(b2, b1)) { tie(a1, b2); tie(a2, b1); return false; }
      throw new Error(`${name} is wired differently (${a1}-${a2} vs ${b1}-${b2})`);
    });
  }
  return '';
}

export async function check(out) {
  out.hidden = false;
  const lines = [];
  const show = () => { out.textContent = lines.join('\n'); };
  for (const [name, f] of UNIT_CHECKS) {
    let r;
    try { r = f(); } catch (err) { r = `threw ${err.message}`; }
    lines.push(`${r === true ? 'ok  ' : 'FAIL'} ${name}${r === true ? '' : `: ${r}`}`);
  }
  show();
  for (const id of Object.keys(EXAMPLE_TITLES)) {
    const d = normalize(exampleDrawing(id));
    const { lines: netlist, problems } = toNetlist(d);
    if (!netlist) { lines.push(`${id}: ${problems.map((p) => p.text).join(' ')}`); continue; }
    if (GALLERY.includes(id)) {
      const gallery = await fetch(`data/${id}.json`).then((r) => r.json());
      let r;
      try { r = sameCircuit(netlist, gallery.netlist); } catch (err) { r = err.message; }
      lines.push(`${r ? 'FAIL' : 'ok  '} ${id}: the drawing is the gallery's circuits.py netlist${r ? `: ${r}` : ''}`);
      show();
      if (d.parts.filter((p) => p.type === 'S' || p.type === 'D').length > 6) continue;
    }
    const req = { netlist, fs: 1 / d.sim.h, end_time: d.sim.end, f_sw: switchFrequency(d), method: d.sim.method };
    const data = await python(req);
    if (data.error) { lines.push(`${id}: ${data.error}`); continue; }
    const run = simulate(prepare(data));
    const ref = await python({ ...req, reference: true });
    const { worst, where } = worstDifference(data.outputs, run, ref);
    // mean of the first meter over the last fifth, as a sanity value
    const m = data.outputs.findIndex((o) => !isDiodeMeter(o.name));
    const tail = run.y[m].slice(Math.floor(run.steps * 0.8));
    const mean = tail.reduce((a, v) => a + v, 0) / tail.length;
    lines.push(`${id}: ${Object.keys(data.topologies).length} topologies, ${run.steps} steps, worst relative difference ${worst.toExponential(2)} (${where}); ${data.outputs[m].name} mean over the last fifth ${eng(mean, data.outputs[m].unit, 4)}`);
    show();
    if (!METHOD_CHECKS.includes(id)) continue;
    for (const method of methodsOf(data).slice(1)) {
      const other = simulate(prepare(data, method));
      const r = worstDifference(data.outputs, other, await python({ ...req, method, reference: true }));
      lines.push(`${id} ${method}: worst relative difference ${r.worst.toExponential(2)} (${r.where})`);
      show();
    }
  }
  show();
  window.__check = lines;
}
