// Hand-placed schematics for the gallery examples, drawn as SVG.
// Coordinates are in grid units (U px). A part runs from point a to point b
// (horizontal or vertical); for sources a is +, for diodes a is the anode.
// Part names match the netlist, so values and live states come from the data.

const U = 40;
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

const UNIT = { R: 'Ω', L: 'H', C: 'F', V: 'V' };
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

// Netlist values by element name: R/L/C value, V amplitude (+ frequency), S frequency and duty.
export function netlistValues(netlist) {
  const out = {};
  for (const line of netlist) {
    const f = line.match(/\[.*?\]|[^,\s]+/g);
    const n = f[0];
    if (/^(VM|AM)/.test(n)) continue;
    if (n[0] === 'S') out[n] = { f: +f[4], duty: +f[5] };
    else if (n[0] === 'D') out[n] = {};
    else if ('RLCV'.includes(n[0])) out[n] = { v: +f[3], f: n[0] === 'V' ? +f[4] : 0, k: n[0] === 'L' && f[5] ? f[5] : null };
  }
  return out;
}

const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};

function body(g, p, len) {
  const c = len / 2;
  const lead = (x1, x2) => el('line', { x1, y1: 0, x2, y2: 0, class: 'w' }, g);
  if (p.t === 'R') {
    const hb = p.short ? 18 : 26;
    lead(0, c - hb); lead(c + hb, len);
    const pts = [[c - hb, 0]];
    for (let i = 0; i < 6; i++) pts.push([c - hb + (i + 0.5) * (2 * hb / 6), i % 2 ? 8 : -8]);
    pts.push([c + hb, 0]);
    el('polyline', { points: pts.map((q) => q.join(',')).join(' '), class: 'w' }, g);
  } else if (p.t === 'L') {
    const hb = 26, r = hb / 4;
    lead(0, c - hb); lead(c + hb, len);
    let d = `M${c - hb},0`;
    for (let i = 0; i < 4; i++) d += ` a${r},${r} 0 0 ${p.flip ? 0 : 1} ${2 * r},0`;
    el('path', { d, class: 'w' }, g);
  } else if (p.t === 'C') {
    lead(0, c - 5); lead(c + 5, len);
    el('line', { x1: c - 5, y1: -15, x2: c - 5, y2: 15, class: 'w plate' }, g);
    el('line', { x1: c + 5, y1: -15, x2: c + 5, y2: 15, class: 'w plate' }, g);
  } else if (p.t === 'V') {
    lead(0, c - 18); lead(c + 18, len);
    el('circle', { cx: c, cy: 0, r: 18, class: 'w src' }, g);
    el('path', { d: `M${c - 12},-5 v10 M${c - 17},0 h10 M${c + 7},0 h10`, class: 'w thin' }, g);
  } else if (p.t === 'S') {
    lead(0, c - 22); lead(c + 22, len);
    el('line', { x1: c - 22, y1: 0, x2: c + 22, y2: 0, class: 'lever closed' }, g);
    el('line', { x1: c - 22, y1: 0, x2: c + 17, y2: -17, class: 'lever open' }, g);
    el('circle', { cx: c - 22, cy: 0, r: 3.5, class: 'contact' }, g);
    el('circle', { cx: c + 22, cy: 0, r: 3.5, class: 'contact' }, g);
  } else if (p.t === 'D') {
    lead(0, c - 12); lead(c + 12, len);
    el('path', { d: `M${c - 12},-13 L${c - 12},13 L${c + 12},0 Z`, class: 'w tri' }, g);
    el('line', { x1: c + 12, y1: -14, x2: c + 12, y2: 14, class: 'w' }, g);
  }
}

// Builds the SVG; returns an updater(stateByName, valueByName).
export function drawSchematic(svg, id, netlist) {
  const sch = SCHEMATICS[id];
  const vals = netlistValues(netlist);
  svg.replaceChildren();
  svg.setAttribute('viewBox', `0 ${-0.5 * U} ${sch.w * U} ${(sch.h + 0.5) * U}`);
  svg.style.minWidth = sch.w > 16 ? `${Math.round(sch.w * U * 0.6)}px` : '';   // the LLC scrolls on phones
  const P = (q) => q.map((v) => v * U);
  for (const w of sch.wires) el('polyline', { points: w.map((q) => P(q).join(',')).join(' '), class: 'w' }, svg);
  for (const [x1, y1, x2, y2] of sch.core || []) el('line', { x1: x1 * U, y1: y1 * U, x2: x2 * U, y2: y2 * U, class: 'w core' }, svg);
  for (const q of sch.dots || []) el('circle', { cx: q[0] * U, cy: q[1] * U, r: 4, class: 'dot' }, svg);
  for (const q of sch.gnd) {
    const [x, y] = P(q);
    el('path', { d: `M${x},${y} v10 M${x - 12},${y + 10} h24 M${x - 8},${y + 15} h16 M${x - 4},${y + 20} h8`, class: 'w thin' }, svg);
  }
  const live = {}, parts = {};
  for (const p of sch.parts) {
    const [ax, ay] = P(p.a), [bx, by] = P(p.b);
    const len = Math.hypot(bx - ax, by - ay);
    const ang = Math.atan2(by - ay, bx - ax) * 180 / Math.PI;
    const g = el('g', { transform: `translate(${ax},${ay}) rotate(${ang})`, class: `part ${p.t}`, 'data-n': p.n }, svg);
    body(g, p, len);
    parts[p.n] = g;
    // label
    const vert = Math.abs(ax - bx) < 1;
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    const left = p.lab === 'left';
    const lx = vert ? mx + (left ? -26 : 26) : mx, ly = vert ? my - 10 : my - 42;
    const anchor = vert ? (left ? 'end' : 'start') : 'middle';
    const t = el('text', { x: lx, y: ly, 'text-anchor': anchor, class: 'lab' }, svg);
    t.textContent = p.n;
    const v = vals[p.n] || {};
    let valueText = '';
    if (p.t in UNIT && v.v !== undefined) valueText = eng(v.v, UNIT[p.t]);
    if (p.t === 'V' && v.f) valueText += ` ${eng(v.f, 'Hz')}`;
    if (p.t === 'S') valueText = `${eng(v.f, 'Hz')} · ${Math.round(v.duty * 100)}%`;
    if (valueText) {
      const t2 = el('text', { x: lx, y: ly + 18, 'text-anchor': anchor, class: 'val' }, svg);
      t2.textContent = valueText;
      parts[p.n + ':val'] = t2;
    }
    if (p.t === 'L' || p.t === 'C') {
      const t3 = el('text', { x: lx, y: vert ? ly + (valueText ? 37 : 18) : my + 36, 'text-anchor': anchor, class: 'live' }, svg);
      live[p.n] = t3;
    }
  }
  return {
    update(onByName, stateByName) {
      for (const [n, on] of Object.entries(onByName)) parts[n]?.classList.toggle('on', !!on);
      for (const [n, t] of Object.entries(live)) {
        const s = stateByName[n];
        t.textContent = s ? eng(s.v, s.unit) : '';
      }
    },
    setValue(n, text) { if (parts[n + ':val']) parts[n + ':val'].textContent = text; },
  };
}
