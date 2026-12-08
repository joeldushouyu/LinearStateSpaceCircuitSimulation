// Schematics drawn as SVG: the hand-placed gallery examples, and the circuits
// drawn in the editor (netlist.js toSchematic converts a drawing to this same
// format).
// Coordinates are in grid units (U px). A part runs from point a to point b;
// for sources a is + (a current source pushes current from a to b inside
// it), for diodes a is the anode. Part names match the netlist, so values
// and live states come from the data.
//
// Part types: R L C V I S D, meters VM AM, and the controlled sources
// E (voltage-controlled voltage source), G (voltage-controlled current
// source), H (current-controlled voltage source), F (current-controlled
// current source), as in SPICE.

export const U = 40;
const NS = 'http://www.w3.org/2000/svg';

export const SCHEMATICS = {
  charge_sharing: {
    w: 14, h: 6.2,
    parts: [
      { t: 'V', n: 'Vin', a: [1, 1], b: [1, 5] },
      { t: 'R', n: 'R1', a: [2, 1], b: [5, 1] },
      { t: 'C', n: 'C1', a: [6, 1], b: [6, 5] },
      { t: 'S', n: 'S1', a: [6.5, 1], b: [9, 1] },
      { t: 'C', n: 'C2', a: [9.5, 1], b: [9.5, 5] },
      { t: 'R', n: 'R2', a: [12, 1], b: [12, 5] },
    ],
    wires: [[[1, 1], [2, 1]], [[5, 1], [6.5, 1]], [[9, 1], [12, 1]], [[1, 5], [12, 5]]],
    dots: [[6, 1], [9.5, 1], [6, 5], [9.5, 5]],
    gnd: [[1, 5]],
  },
  buck: {
    w: 15.4, h: 6.2,
    parts: [
      { t: 'V', n: 'Vin', a: [1, 1], b: [1, 5] },
      { t: 'R', n: 'Rin', a: [1.6, 1], b: [3.6, 1], short: true },
      { t: 'S', n: 'S1', a: [4, 1], b: [6.8, 1] },
      { t: 'D', n: 'D1', a: [7.4, 5], b: [7.4, 1] },
      { t: 'L', n: 'L1', a: [7.8, 1], b: [10.6, 1] },
      { t: 'C', n: 'C1', a: [11.2, 1], b: [11.2, 5] },
      { t: 'R', n: 'R1', a: [13.4, 1], b: [13.4, 5] },
    ],
    wires: [[[1, 1], [1.6, 1]], [[3.6, 1], [4, 1]], [[6.8, 1], [7.8, 1]], [[10.6, 1], [13.4, 1]], [[1, 5], [13.4, 5]]],
    dots: [[7.4, 1], [11.2, 1], [7.4, 5], [11.2, 5]],
    gnd: [[1, 5]],
  },
  boost: {
    w: 14.4, h: 6.2,
    parts: [
      { t: 'V', n: 'Vin', a: [1, 1], b: [1, 5] },
      { t: 'L', n: 'L1', a: [1.8, 1], b: [4.8, 1] },
      { t: 'S', n: 'S1', a: [5.6, 1], b: [5.6, 5] },
      { t: 'D', n: 'D1', a: [6.2, 1], b: [9, 1] },
      { t: 'C', n: 'C1', a: [10, 1], b: [10, 5] },
      { t: 'R', n: 'R1', a: [12.4, 1], b: [12.4, 5] },
    ],
    wires: [[[1, 1], [1.8, 1]], [[4.8, 1], [6.2, 1]], [[9, 1], [12.4, 1]], [[1, 5], [12.4, 5]]],
    dots: [[5.6, 1], [10, 1], [5.6, 5], [10, 5]],
    gnd: [[1, 5]],
  },
  half_bridge_llc: {
    w: 22.4, h: 9.6,
    parts: [
      { t: 'V', n: 'Vin', a: [1, 1], b: [1, 7] },
      { t: 'S', n: 'S1', a: [4, 1], b: [4, 4], lab: 'left' },
      { t: 'S', n: 'S2', a: [4, 4], b: [4, 7], lab: 'left' },
      { t: 'L', n: 'L1', a: [4.6, 4], b: [7.2, 4] },
      { t: 'C', n: 'C1', a: [7.6, 4], b: [9.6, 4] },
      { t: 'L', n: 'LS0', a: [10.4, 4], b: [10.4, 7], lab: 'left' },
      { t: 'L', n: 'LS1', a: [12, 3.2], b: [12, 5.4], flip: true },
      { t: 'L', n: 'LS2', a: [12, 5.4], b: [12, 7.6], flip: true },
      { t: 'D', n: 'D1', a: [13.4, 2.4], b: [15.6, 2.4] },
      { t: 'D', n: 'D2', a: [13.4, 8.4], b: [15.6, 8.4] },
      { t: 'C', n: 'C2', a: [17.6, 2.4], b: [17.6, 5.4] },
      { t: 'R', n: 'Rout', a: [20.2, 2.4], b: [20.2, 5.4] },
    ],
    wires: [
      [[1, 1], [4, 1]], [[4, 4], [4.6, 4]], [[7.2, 4], [7.6, 4]], [[9.6, 4], [10.4, 4]],
      [[1, 7], [10.4, 7]],
      [[12, 3.2], [12, 2.4], [13.4, 2.4]], [[12, 7.6], [12, 8.4], [13.4, 8.4]],
      [[15.6, 2.4], [20.2, 2.4]], [[15.6, 8.4], [16.4, 8.4], [16.4, 2.4]],
      [[12, 5.4], [13.2, 5.4]],
    ],
    dots: [[4, 4], [16.4, 2.4], [17.6, 2.4], [12, 5.4]],
    gnd: [[1, 7], [13.2, 5.4], [17.6, 5.4], [20.2, 5.4]],
    core: [[11.08, 3.4, 11.08, 7.4], [11.32, 3.4, 11.32, 7.4]],
  },
};

const UNIT = { R: 'Ω', L: 'H', C: 'F', V: 'V', I: 'A' };
const PREFIX = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];

export function eng(v, unit = '', digits = 3) {
  if (!isFinite(v)) return '–';
  if (v === 0) return `0 ${unit}`.trim();
  const a = Math.abs(v);
  for (const [f, p] of PREFIX) {
    if (a >= f * 0.9995) return `${+(v / f).toPrecision(digits)} ${p}${unit}`;
  }
  return `${v.toExponential(2)} ${unit}`;
}

// 4.7e-6 -> "4.7µ": the value as it can be typed back (see readSI).
export function formatSI(v) {
  if (!isFinite(v) || v === 0) return String(v);
  const a = Math.abs(v);
  for (const [f, p] of PREFIX) if (a >= f * (1 - 1e-12)) return `${+(v / f).toPrecision(6)}${p}`;
  return String(v);
}

// Typed prefixes. Case-sensitive as printed: m milli, M mega (meg also mega, as in SPICE).
const TYPED = { f: 1e-15, p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, 'μ': 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, meg: 1e6, Meg: 1e6, MEG: 1e6, G: 1e9 };
const sameUnit = (typed, unit) => typed === unit || (unit === 'Ω' && /^(ohms?|Ohms?)$/.test(typed));

// "4.7u", "4.7 µF", "10k", "1meg", "2e-6", "50 kHz", "50%" -> { value } or { problem }.
// A unit after the number must be the field's own: "10 mA" in a voltage field is refused.
export function readSI(text, unit = '') {
  const m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)\s*(meg|Meg|MEG|[fpnuµμmkKMG])?\s*(\S*)\s*$/.exec(text);
  const example = `e.g. 4.7µ, 10k, 1e-6${unit ? ` or 4.7 µ${unit}` : ''}`;
  if (!m) return { problem: `not a number (${example})` };
  const [, num, pre, rest] = m;
  if (!unit && rest === '%' && !pre) return { value: +num / 100 };
  if (rest && !sameUnit(rest, unit)) return { problem: unit ? `the unit here is ${unit}, not ${pre ?? ''}${rest}` : `takes no unit (${pre ?? ''}${rest}?)` };
  return { value: +num * (pre ? TYPED[pre] : 1) };
}

// Netlist values by element name: R/L/C value, source amplitude (+ frequency), S frequency and duty.
export function netlistValues(netlist) {
  const out = {};
  for (const line of netlist) {
    const f = line.match(/\[.*?\]|[^,\s]+/g);
    const n = f[0];
    if (/^(VM|AM|VCVS|VCIS|ICVS|ICIS)/.test(n)) continue;   // meters and controlled sources (parsed by prefix)
    if (n[0] === 'S') out[n] = { f: +f[4], duty: +f[5] };
    else if (n[0] === 'D') out[n] = {};
    else if ('RLCVI'.includes(n[0])) out[n] = { v: +f[3], f: 'VI'.includes(n[0]) ? +f[4] : 0 };
  }
  return out;
}

// Value text under a gallery part's name, from its netlist line.
function valueFromNetlist(p, v) {
  if (!v) return '';
  if (p.t === 'S') return `${eng(v.f, 'Hz')} · ${Math.round(v.duty * 100)}%`;
  let s = p.t in UNIT && v.v !== undefined ? eng(v.v, UNIT[p.t]) : '';
  if ('VI'.includes(p.t) && v.f) s += ` ${eng(v.f, 'Hz')}`;
  return s;
}

export const svgEl = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};

// The symbol of a two-terminal part, drawn along +x from 0 to len in g.
function body(g, p, len) {
  const c = len / 2;
  const lead = (x1, x2) => svgEl('line', { x1, y1: 0, x2, y2: 0, class: 'w' }, g);
  const arrow = () => svgEl('path', { d: `M${c - 10},0 h18 M${c + 3},-6 l6,6 l-6,6`, class: 'w thin' }, g);
  const plusMinus = (r) => svgEl('path', { d: `M${c - r + 6},-5 v10 M${c - r + 1},0 h10 M${c + r - 11},0 h10`, class: 'w thin' }, g);
  if (p.t === 'R') {
    const hb = p.short ? 18 : 26;
    lead(0, c - hb); lead(c + hb, len);
    const pts = [[c - hb, 0]];
    for (let i = 0; i < 6; i++) pts.push([c - hb + (i + 0.5) * (2 * hb / 6), i % 2 ? 8 : -8]);
    pts.push([c + hb, 0]);
    svgEl('polyline', { points: pts.map((q) => q.join(',')).join(' '), class: 'w' }, g);
  } else if (p.t === 'L') {
    const hb = 26, r = hb / 4;
    lead(0, c - hb); lead(c + hb, len);
    let d = `M${c - hb},0`;
    for (let i = 0; i < 4; i++) d += ` a${r},${r} 0 0 ${p.flip ? 0 : 1} ${2 * r},0`;
    svgEl('path', { d, class: 'w' }, g);
  } else if (p.t === 'C') {
    lead(0, c - 5); lead(c + 5, len);
    svgEl('line', { x1: c - 5, y1: -15, x2: c - 5, y2: 15, class: 'w plate' }, g);
    svgEl('line', { x1: c + 5, y1: -15, x2: c + 5, y2: 15, class: 'w plate' }, g);
  } else if (p.t === 'V' || p.t === 'I' || p.t === 'VM' || p.t === 'AM') {
    lead(0, c - 18); lead(c + 18, len);
    svgEl('circle', { cx: c, cy: 0, r: 18, class: 'w src' }, g);
    if (p.t === 'V') plusMinus(18);
    else if (p.t === 'I') arrow();
  } else if ('EGHF'.includes(p.t)) {
    lead(0, c - 20); lead(c + 20, len);
    svgEl('path', { d: `M${c - 20},0 L${c},-20 L${c + 20},0 L${c},20 Z`, class: 'w src' }, g);
    if (p.t === 'E' || p.t === 'H') plusMinus(20); else arrow();
  } else if (p.t === 'S') {
    lead(0, c - 22); lead(c + 22, len);
    svgEl('line', { x1: c - 22, y1: 0, x2: c + 22, y2: 0, class: 'lever closed' }, g);
    svgEl('line', { x1: c - 22, y1: 0, x2: c + 17, y2: -17, class: 'lever open' }, g);
    svgEl('circle', { cx: c - 22, cy: 0, r: 3.5, class: 'contact' }, g);
    svgEl('circle', { cx: c + 22, cy: 0, r: 3.5, class: 'contact' }, g);
  } else if (p.t === 'D') {
    lead(0, c - 12); lead(c + 12, len);
    svgEl('path', { d: `M${c - 12},-13 L${c - 12},13 L${c + 12},0 Z`, class: 'w tri' }, g);
    svgEl('line', { x1: c + 12, y1: -14, x2: c + 12, y2: 14, class: 'w' }, g);
  }
}

// Letters drawn upright inside meters, whatever the part's direction.
const GLYPH = { VM: 'V', AM: 'A' };

// One part with its name, value and (for L and C) live-value labels.
// valueText: shown under the name ('' for none). Returns the elements to update.
export function drawPart(svg, p, valueText = '') {
  const [ax, ay] = [p.a[0] * U, p.a[1] * U], [bx, by] = [p.b[0] * U, p.b[1] * U];
  const len = Math.hypot(bx - ax, by - ay);
  const ang = Math.atan2(by - ay, bx - ax) * 180 / Math.PI;
  const g = svgEl('g', { transform: `translate(${ax},${ay}) rotate(${ang})`, class: `part ${p.t}`, 'data-n': p.n }, svg);
  body(g, p, len);
  const mx = (ax + bx) / 2, my = (ay + by) / 2;
  if (GLYPH[p.t]) svgEl('text', { x: mx, y: my + 5, 'text-anchor': 'middle', class: 'glyph' }, svg).textContent = GLYPH[p.t];
  const out = { g, val: null, live: null };
  if (p.noLabel) return out;
  const vert = Math.abs(ax - bx) < Math.abs(ay - by);
  const left = p.lab === 'left';
  const lx = vert ? mx + (left ? -26 : 26) : mx, ly = vert ? my - 10 : my - 42;
  const anchor = vert ? (left ? 'end' : 'start') : 'middle';
  svgEl('text', { x: lx, y: ly, 'text-anchor': anchor, class: 'lab' }, svg).textContent = p.label ?? p.n;
  if (valueText) {
    out.val = svgEl('text', { x: lx, y: ly + 18, 'text-anchor': anchor, class: 'val' }, svg);
    out.val.textContent = valueText;
  }
  if (p.t === 'L' || p.t === 'C') {
    out.live = svgEl('text', { x: lx, y: vert ? ly + (valueText ? 37 : 18) : my + 36, 'text-anchor': anchor, class: 'live' }, svg);
  }
  return out;
}

export function drawGround(svg, [gx, gy]) {
  const x = gx * U, y = gy * U;
  return svgEl('path', { d: `M${x},${y} v10 M${x - 12},${y + 10} h24 M${x - 8},${y + 15} h16 M${x - 4},${y + 20} h8`, class: 'w thin' }, svg);
}

export function drawWire(svg, pts, cls = 'w') {
  return svgEl('polyline', { points: pts.map((q) => `${q[0] * U},${q[1] * U}`).join(' '), class: cls }, svg);
}

// Builds the SVG of a schematic (an entry of SCHEMATICS, or one made by
// netlist.js toSchematic); returns an updater(stateByName, valueByName).
export function drawSchematic(svg, sch, netlist) {
  const vals = netlistValues(netlist);
  svg.replaceChildren();
  svg.setAttribute('viewBox', `0 ${-0.5 * U} ${sch.w * U} ${(sch.h + 0.5) * U}`);
  svg.style.minWidth = sch.w > 16 ? `${Math.round(sch.w * U * 0.6)}px` : '';   // wide circuits scroll on phones
  for (const w of sch.wires) drawWire(svg, w);
  for (const [x1, y1, x2, y2] of sch.core || []) svgEl('line', { x1: x1 * U, y1: y1 * U, x2: x2 * U, y2: y2 * U, class: 'w core' }, svg);
  for (const q of [...(sch.dots || []), ...(sch.polarity || [])]) svgEl('circle', { cx: q[0] * U, cy: q[1] * U, r: 4, class: 'dot' }, svg);
  for (const q of sch.gnd) drawGround(svg, q);
  const live = {}, valEls = {}, parts = {};
  for (const p of sch.parts) {
    const d = drawPart(svg, p, p.val ?? valueFromNetlist(p, vals[p.n]));
    parts[p.n] = d.g;
    if (d.val) valEls[p.n] = d.val;
    if (d.live) live[p.n] = d.live;
  }
  return {
    update(onByName, stateByName) {
      for (const [n, on] of Object.entries(onByName)) parts[n]?.classList.toggle('on', !!on);
      for (const [n, t] of Object.entries(live)) {
        const s = stateByName[n];
        t.textContent = s ? eng(s.v, s.unit) : '';
      }
    },
    setValue(n, text) { if (valEls[n]) valEls[n].textContent = text; },
  };
}
