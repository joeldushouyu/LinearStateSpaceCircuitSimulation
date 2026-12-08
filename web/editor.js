// The circuit editor: draw a circuit, turn it into a netlist (netlist.js),
// build its matrices with the repository's Python in a worker (py-client.js,
// py-worker.js) and show the result in the gallery viewer (index.html?embed,
// in a frame).

import { PARTS, PALETTE, pinPoints, partSymbols, nextName } from './parts.js';
import { connect, toNetlist, toSchematic, suggestSim, switchFrequency } from './netlist.js';
import { drawPart, drawGround, drawWire, svgEl, eng, formatSI, readSI, U } from './schematic.js';
import { METHOD_NAMES, MIN_STEPS_PER_PERIOD } from './sim.js';
import { exampleDrawing, EXAMPLE_TITLES } from './editor-examples.js';
import { normalize, portable, newId, pack, unpack, fileStem, netlistFile, download } from './drawing-io.js';
import { python, startPython, stopPython, pythonLoading } from './py-client.js';

const STORE = 'circuit-editor:v1';
const MAX_STEPS = 400_000;   // as circuit_data.MAX_STEPS
const MIN_SCALE = 0.25, MAX_SCALE = 4;   // view zoom limits, in drawing px per screen px

const $ = (id) => document.getElementById(id);
const svg = $('canvas');

// ------------------------------------------------------------------ state
let doc;                       // the drawing (netlist.js format) plus title and sim settings
let sel = null;                // { kind: 'part' | 'wire', id }
let mode = { name: 'select' }; // | { name: 'place', type, rot } | { name: 'wire', pts }
let pointer = null;            // last grid point under the mouse
let view = { x: -40, y: -80, s: 1 };   // viewBox origin (px) and drawing px per screen px
let showProblems = false;      // after the first Run: list problems and mark the parts
let lastProblems = [];
let running = false;
let shownJson = null;          // the drawing the results below were built from
const undoStack = [], redoStack = [];

const allNames = () => new Set(doc.parts.map((p) => p.name));
const findPart = (id) => doc.parts.find((p) => p.id === id);
// as circuit_data.editor_json computes it: ceil(end_time * fs) with fs = 1 / h
const stepCount = () => Math.ceil(doc.sim.end * (1 / doc.sim.h));
// steps per switching period, null without switches
const stepsPerPeriod = () => (switchFrequency(doc) ? 1 / (switchFrequency(doc) * doc.sim.h) : null);

// The netlist's problems plus the run settings': too many steps (an error),
// too few steps per switching period (a warning: the run still goes ahead).
function runProblems() {
  const { lines, problems } = toNetlist(doc);
  const steps = stepCount(), spp = stepsPerPeriod();
  if (steps > MAX_STEPS) problems.push({ level: 'error', text: `${steps.toLocaleString('en')} steps; the page allows ${MAX_STEPS.toLocaleString('en')}. Use a longer time step or a shorter end time (Run settings, with nothing selected).`, ids: [] });
  if (spp && spp < MIN_STEPS_PER_PERIOD) problems.push({ level: 'warning', text: lowStepsText(spp), ids: [] });
  return { lines: problems.some((p) => p.level === 'error') ? null : lines, problems };
}
const lowStepsText = (spp) => `Only ${+spp.toPrecision(3)} steps per switching period; at least ${MIN_STEPS_PER_PERIOD} are recommended. The switching instants snap to a coarse time grid, so ripple, averages and diode timing can be far off. It still runs; for trustworthy results use a time step of ${eng(1 / (MIN_STEPS_PER_PERIOD * switchFrequency(doc)), 's')} or less (Run settings).`;
const status = (text) => { $('status').textContent = text; };

// Merges collinear runs and drops zero-length segments and empty wires.
function tidyWires() {
  for (const w of doc.wires) {
    const pts = [];
    for (const q of w.pts) {
      const last = pts[pts.length - 1];
      if (last && last[0] === q[0] && last[1] === q[1]) continue;
      if (pts.length >= 2) {
        const a = pts[pts.length - 2], b = last;
        if ((a[0] === b[0] && b[0] === q[0]) || (a[1] === b[1] && b[1] === q[1])) {
          // collinear: keep b only if the run turns back on itself
          const back = (q[0] - b[0]) * (b[0] - a[0]) + (q[1] - b[1]) * (b[1] - a[1]) < 0;
          if (!back) { pts[pts.length - 1] = q; continue; }
        }
      }
      pts.push(q);
    }
    w.pts = pts;
  }
  doc.wires = doc.wires.filter((w) => w.pts.length >= 2);
}

// ------------------------------------------------------------------ undo and storage
// Records the drawing as it was before an edit (JSON) for Undo.
function commit(before) {
  undoStack.push(before);
  if (undoStack.length > 200) undoStack.shift();
  redoStack.length = 0;
}

// An edit: fn changes doc. fromInspector keeps the inspector's fields (and the focus in them).
function change(fn, { fromInspector = false } = {}) {
  commit(JSON.stringify(doc));
  fn();
  changed({ fromInspector });
}

function changed({ fromInspector = false } = {}) {
  tidyWires();
  if (sel && !(sel.kind === 'part' ? findPart(sel.id) : doc.wires.some((w) => w.id === sel.id))) sel = null;
  try { localStorage.setItem(STORE, JSON.stringify(doc)); } catch { /* private mode or full: no autosave */ }
  render();
  if (fromInspector) { refreshInspector(); updateProblems(); } else renderInspector();
  $('stale').hidden = shownJson === null || shownJson === JSON.stringify(portable(doc));
  if (doc.parts.length) startPython();   // load Python in the background while the user draws
}

function undoRedo(from, to) {
  if (!from.length) return;
  to.push(JSON.stringify(doc));
  doc = JSON.parse(from.pop());
  changed();
}

// A new drawing in place of the current one; Undo brings the old one back.
function replaceDrawing(raw, { fit = true } = {}) {
  const report = {};
  const next = normalize(raw, report);
  if (doc?.parts.length) commit(JSON.stringify(doc));
  doc = next;
  sel = null;
  setMode({ name: 'select' });
  changed();
  if (fit) fitView();
  return report;
}


// ------------------------------------------------------------------ view
function toGrid(e) {
  const p = svg.createSVGPoint();
  p.x = e.clientX; p.y = e.clientY;
  const w = p.matrixTransform(svg.getScreenCTM().inverse());
  return [w.x / U, w.y / U];
}
const snap = ([x, y]) => [Math.round(x), Math.round(y)];
const clampScale = (s) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

function applyView() {
  const w = svg.clientWidth * view.s, h = svg.clientHeight * view.s;
  svg.setAttribute('viewBox', `${view.x} ${view.y} ${w} ${h}`);
  renderGrid();
}

function fitView() {
  const pts = [...doc.parts.flatMap(pinPoints), ...doc.wires.flatMap((w) => w.pts)];
  const W = svg.clientWidth || 800, H = svg.clientHeight || 500;
  if (!pts.length) { view = { x: -U, y: -U, s: 1 }; applyView(); return; }
  const x0 = Math.min(...pts.map((q) => q[0])) - 2, x1 = Math.max(...pts.map((q) => q[0])) + 3;
  const y0 = Math.min(...pts.map((q) => q[1])) - 2, y1 = Math.max(...pts.map((q) => q[1])) + 2;
  const s = clampScale(Math.max(((x1 - x0) * U) / W, ((y1 - y0) * U) / H, 0.6));
  view = { x: ((x0 + x1) / 2) * U - (W * s) / 2, y: ((y0 + y1) / 2) * U - (H * s) / 2, s };
  applyView();
}

// Zoom by f keeping the drawing point under screen point (sx, sy) (relative to the canvas) in place.
function zoomAt(sx, sy, f) {
  const wx = view.x + sx * view.s, wy = view.y + sy * view.s;
  view.s = clampScale(view.s * f);
  view.x = wx - sx * view.s;
  view.y = wy - sy * view.s;
  applyView();
}
const zoomCentre = (f) => zoomAt(svg.clientWidth / 2, svg.clientHeight / 2, f);

// Pans so that the part is in view (after picking it from the problem list).
function showPart(part) {
  const [vx, vy, vw, vh] = svg.getAttribute('viewBox').split(' ').map(Number);
  const x = part.x * U, y = part.y * U;
  if (x > vx + U && x < vx + vw - U && y > vy + U && y < vy + vh - U) return;
  view.x = x - vw / 2;
  view.y = y - vh / 2;
  applyView();
}

// ------------------------------------------------------------------ rendering
const layers = {};
function setupLayers() {
  svg.replaceChildren();
  for (const n of ['grid', 'wires', 'parts', 'marks', 'overlay']) layers[n] = svgEl('g', { class: n }, svg);
}

function renderGrid() {
  const g = layers.grid;
  g.replaceChildren();
  const [vx, vy, vw, vh] = svg.getAttribute('viewBox').split(' ').map(Number);
  const step = view.s > 2 ? 5 : 1;
  const x0 = Math.floor(vx / U / step) * step, y0 = Math.floor(vy / U / step) * step;
  let d = '';
  for (let x = x0; x * U <= vx + vw; x += step) for (let y = y0; y * U <= vy + vh; y += step) d += `M${x * U},${y * U}h0.01`;
  svgEl('path', { d, class: 'gridline', 'stroke-linecap': 'round', 'stroke-width': 2.5 * Math.max(1, view.s) }, g);
}

// One part's symbols into parent; returns the group.
function drawPartInto(parent, part, cls = '') {
  const g = svgEl('g', { class: `ed-part ${cls}`, 'data-part': part.id }, parent);
  const pins = pinPoints(part);
  const s = partSymbols(part, pins);
  // a generous invisible box so the part is easy to grab (outlined when selected)
  const xs = pins.map((q) => q[0]), ys = pins.map((q) => q[1]);
  const pad = 0.45;
  svgEl('rect', {
    class: 'hitbox', rx: 6, x: (Math.min(...xs) - pad) * U, y: (Math.min(...ys) - pad) * U,
    width: (Math.max(...xs) - Math.min(...xs) + 2 * pad) * U, height: (Math.max(...ys) - Math.min(...ys) + 2 * pad) * U,
  }, g);
  for (const q of s.gnd || []) drawGround(g, q);
  for (const [x1, y1, x2, y2] of s.core || []) svgEl('line', { x1: x1 * U, y1: y1 * U, x2: x2 * U, y2: y2 * U, class: 'w core' }, g);
  for (const q of s.polarity || []) svgEl('circle', { cx: q[0] * U, cy: q[1] * U, r: 3.5, class: 'dot' }, g);
  for (const p of s.parts) drawPart(g, p, p.val);
  return g;
}

function render() {
  const conn = connect(doc);
  const bad = new Set(showProblems ? lastProblems.flatMap((p) => p.ids) : []);
  layers.wires.replaceChildren();
  for (const w of doc.wires) {
    const g = svgEl('g', { 'data-wire': w.id }, layers.wires);
    drawWire(g, w.pts, 'hit');
    drawWire(g, w.pts, `w${sel?.kind === 'wire' && sel.id === w.id ? ' sel' : ''}`);
  }
  layers.parts.replaceChildren();
  for (const p of doc.parts) drawPartInto(layers.parts, p, [sel?.kind === 'part' && sel.id === p.id ? 'sel' : '', bad.has(p.id) ? 'bad' : ''].join(' '));
  layers.marks.replaceChildren();
  for (const q of conn.dots) svgEl('circle', { cx: q[0] * U, cy: q[1] * U, r: 4, class: 'dot' }, layers.marks);
  // pins with nothing attached
  for (const [, net] of conn.nets) {
    if (net.pins.length !== 1 || net.pins[0].part.type === 'GND') continue;
    const { part, pin } = net.pins[0];
    const q = pinPoints(part)[pin];
    if (!doc.wires.some((w) => w.pts.some((r) => r[0] === q[0] && r[1] === q[1]))) {
      svgEl('circle', { cx: q[0] * U, cy: q[1] * U, r: 5, class: 'open-pin' }, layers.marks);
    }
  }
  renderOverlay();
  $('empty').hidden = doc.parts.length > 0 || mode.name !== 'select';
  $('undo').disabled = !undoStack.length;
  $('redo').disabled = !redoStack.length;
  $('rotate').disabled = !(sel?.kind === 'part') && mode.name !== 'place';
  $('delete').disabled = !sel;
}

// L-shaped route from a to b: horizontal first.
const route = (a, b) => (a[0] === b[0] || a[1] === b[1] ? [b] : [[b[0], a[1]], b]);

function renderOverlay() {
  const g = layers.overlay;
  g.replaceChildren();
  if (!pointer) return;
  if (mode.name === 'place') {
    drawPartInto(g, { id: 'ghost', type: mode.type, name: '', x: pointer[0], y: pointer[1], rot: mode.rot, props: { ...PARTS[mode.type].defaults } }, 'ghost');
  } else if (mode.name === 'wire') {
    if (mode.pts.length) {
      const last = mode.pts[mode.pts.length - 1];
      drawWire(g, [...mode.pts, ...route(last, pointer)], 'preview');
    }
    svgEl('circle', { cx: pointer[0] * U, cy: pointer[1] * U, r: 3.5, class: 'snap' }, g);
  }
}

function setHint() {
  const hints = {
    select: 'Click a part to edit it, drag to move. Wheel or pinch: zoom · drag the background: pan · F: fit.',
    place: 'Click (or Enter) to place · R rotates · Esc or right-click stops placing.',
    wire: 'Click to start a wire and at each corner · it ends on a pin or wire, or double-click · Esc stops.',
  };
  $('hint').textContent = hints[mode.name];
}

function setMode(m) {
  mode = m;
  svg.classList.toggle('wire', m.name === 'wire');
  svg.classList.toggle('place', m.name === 'place');
  $('mode-select').setAttribute('aria-pressed', m.name === 'select');
  $('mode-wire').setAttribute('aria-pressed', m.name === 'wire');
  for (const b of $('palette').children) b.setAttribute('aria-pressed', m.name === 'place' && b.dataset.type === m.type);
  setHint();
  if (layers.overlay) render();
}

// ------------------------------------------------------------------ actions
function placePart(type, at, rot) {
  change(() => {
    const p = { id: newId('p'), type, name: type === 'GND' ? '' : nextName(type, allNames()), x: at[0], y: at[1], rot, props: { ...PARTS[type].defaults } };
    doc.parts.push(p);
    sel = { kind: 'part', id: p.id };
  });
}

function rotateSelection() {
  if (mode.name === 'place') { mode.rot = (mode.rot + 1) % 4; renderOverlay(); return; }
  if (sel?.kind !== 'part') return;
  change(() => { const p = findPart(sel.id); p.rot = (p.rot + 1) % 4; });
}

function deleteSelection() {
  if (!sel) return;
  change(() => {
    if (sel.kind === 'part') doc.parts = doc.parts.filter((p) => p.id !== sel.id);
    else doc.wires = doc.wires.filter((w) => w.id !== sel.id);
    sel = null;
  });
}

// Is q a place a wire can end on: a pin or a point of an existing wire?
function isConnection(q) {
  const on = (a, b) => (a[0] === b[0] && a[0] === q[0] && (q[1] - a[1]) * (q[1] - b[1]) <= 0)
    || (a[1] === b[1] && a[1] === q[1] && (q[0] - a[0]) * (q[0] - b[0]) <= 0);
  return doc.parts.some((p) => pinPoints(p).some((r) => r[0] === q[0] && r[1] === q[1]))
    || doc.wires.some((w) => w.pts.slice(1).some((b, i) => on(w.pts[i], b)));
}

function wireClick(q) {
  if (!mode.pts.length) { mode.pts = [q]; renderOverlay(); return; }
  const last = mode.pts[mode.pts.length - 1];
  if (last[0] === q[0] && last[1] === q[1]) { finishWire(); return; }   // second click on the same point
  mode.pts.push(...route(last, q));
  if (isConnection(q)) finishWire(); else renderOverlay();
}

function finishWire() {
  const pts = mode.pts;
  mode.pts = [];
  if (pts.length >= 2) change(() => doc.wires.push({ id: newId('w'), pts }));
  else renderOverlay();
}

// Where a part grabbed now would move from: its position, pins and the wires as they are.
const grab = (part) => ({ id: part.id, x: part.x, y: part.y, pins: pinPoints(part), wires: structuredClone(doc.wires) });

// Moving a part drags the ends of the wires attached to its pins along.
function dragPart(start, dx, dy) {
  const part = findPart(start.id);
  part.x = start.x + dx;
  part.y = start.y + dy;
  const moved = (q) => start.pins.some((r) => r[0] === q[0] && r[1] === q[1]);
  doc.wires = start.wires.map((w0) => {
    const pts = w0.pts.map((q) => [...q]);
    const n = pts.length;
    const ends = [0, n - 1].filter((i) => moved(w0.pts[i]));
    if (!ends.length) return { ...w0, pts };
    if (ends.length === 2) return { ...w0, pts: pts.map(([x, y]) => [x + dx, y + dy]) };
    const i = ends[0], j = i === 0 ? 1 : n - 2;   // the moved end and its neighbour
    const horizontal = w0.pts[i][1] === w0.pts[j][1];
    pts[i] = [pts[i][0] + dx, pts[i][1] + dy];
    if (n === 2) {
      const corner = horizontal ? [pts[i][0], pts[j][1]] : [pts[j][0], pts[i][1]];
      return { ...w0, pts: [pts[0], corner, pts[1]] };
    }
    if (horizontal) pts[j][1] = pts[i][1]; else pts[j][0] = pts[i][0];
    return { ...w0, pts };
  });
  render();
}

function select(next) {
  sel = next;
  render();
  renderInspector();
}

// ------------------------------------------------------------------ pointer input
function setupCanvas() {
  let drag = null;              // { kind: 'pan' | 'part', ... }
  const touches = new Map();    // pointerId -> [clientX, clientY], for pinch zoom
  let pinch = null;             // { dist, s } while two pointers are down
  const spread = () => { const [a, b] = [...touches.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  const midpoint = () => {
    const [a, b] = [...touches.values()], r = svg.getBoundingClientRect();
    return [(a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top];
  };

  svg.addEventListener('contextmenu', (e) => { e.preventDefault(); escape(); });
  svg.addEventListener('pointerdown', (e) => {
    svg.focus({ preventScroll: true });
    if (e.button === 2) return;
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) {   // a second finger: pinch zoom instead of whatever the first one started
      if (drag?.kind === 'part' && drag.moved) { dragEnd(); }
      drag = null;
      pinch = { dist: spread(), s: view.s };
      return;
    }
    if (touches.size > 2) return;
    const q = snap(toGrid(e));
    pointer = q;
    const target = e.target.closest('[data-part],[data-wire]');
    if (e.button === 1 || (mode.name === 'select' && !target)) {
      drag = { kind: 'pan', x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false };
      svg.setPointerCapture(e.pointerId);
      return;
    }
    if (mode.name === 'place') { placePart(mode.type, q, mode.rot); return; }
    if (mode.name === 'wire') { wireClick(q); return; }
    if (target?.dataset.part) {
      const part = findPart(target.dataset.part);
      sel = { kind: 'part', id: part.id };
      drag = { kind: 'part', ...grab(part), at: toGrid(e), before: JSON.stringify(doc), moved: false };
      svg.setPointerCapture(e.pointerId);
    } else if (target?.dataset.wire) sel = { kind: 'wire', id: target.dataset.wire };
    render();
    renderInspector();
  });
  svg.addEventListener('pointermove', (e) => {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && touches.size === 2) {
      const [mx, my] = midpoint();
      zoomAt(mx, my, (pinch.s * (pinch.dist / spread())) / view.s);
      return;
    }
    const g = toGrid(e);
    const q = snap(g);
    if (!drag && (!pointer || q[0] !== pointer[0] || q[1] !== pointer[1])) { pointer = q; renderOverlay(); }
    if (!drag) return;
    if (drag.kind === 'pan') {
      view.x = drag.vx - (e.clientX - drag.x) * view.s;
      view.y = drag.vy - (e.clientY - drag.y) * view.s;
      drag.moved ||= Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4;
      svg.classList.toggle('panning', drag.moved);
      applyView();
    } else {
      const dx = Math.round(g[0] - drag.at[0]), dy = Math.round(g[1] - drag.at[1]);
      if (dx === drag.dx && dy === drag.dy) return;
      drag.dx = dx; drag.dy = dy;
      drag.moved = true;
      dragPart(drag, dx, dy);
    }
  });
  const dragEnd = () => {
    if (drag?.kind === 'pan' && !drag.moved && sel) select(null);
    if (drag?.kind === 'part' && drag.moved) { commit(drag.before); changed(); }
    svg.classList.remove('panning');
    drag = null;
  };
  const up = (e) => {
    touches.delete(e.pointerId);
    if (pinch) { if (!touches.size) pinch = null; return; }
    dragEnd();
  };
  svg.addEventListener('pointerup', up);
  svg.addEventListener('pointercancel', up);
  svg.addEventListener('dblclick', (e) => {
    if (mode.name === 'wire') finishWire();
    else if (e.target.closest('[data-part]')) $('props').querySelector('input, select')?.focus();
  });
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { pointer = null; renderOverlay(); } });
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(Math.max(-0.5, Math.min(0.5, e.deltaY * 0.002))));
  }, { passive: false });
  new ResizeObserver(applyView).observe(svg);
  $('zoom-in').addEventListener('click', () => zoomCentre(1 / 1.25));
  $('zoom-out').addEventListener('click', () => zoomCentre(1.25));
  $('zoom-fit').addEventListener('click', fitView);
}

function escape() {
  if (mode.name === 'wire' && mode.pts.length) { finishWire(); return; }
  if (mode.name !== 'select') { setMode({ name: 'select' }); return; }
  if (sel) select(null);
}

// The centre of the view on the grid: where Enter places a part without a mouse.
function viewCentre() {
  const [vx, vy, vw, vh] = svg.getAttribute('viewBox').split(' ').map(Number);
  return snap([(vx + vw / 2) / U, (vy + vh / 2) / U]);
}

function setupKeys() {
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === 'Enter') {
      e.preventDefault();
      document.activeElement?.blur?.();   // commits a value still being typed
      run();
      return;
    }
    if (e.key === 'Escape' && closeMenu()) return;
    // single keys act on the editor only, not while typing or in links and menus
    if (e.target.closest('input, select, textarea, a, summary, .menu, #results')) return;
    const k = e.key.toLowerCase();
    const undo = mod && k === 'z' && !e.shiftKey, redo = mod && ((k === 'z' && e.shiftKey) || k === 'y');
    const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (undo) undoRedo(undoStack, redoStack);
    else if (redo) undoRedo(redoStack, undoStack);
    else if (mod || e.altKey) return;
    else if (e.key === 'Escape') escape();
    else if (e.key === 'Enter' && mode.name === 'place' && e.target === svg) placePart(mode.type, pointer ?? viewCentre(), mode.rot);
    else if (k === 'r') rotateSelection();
    else if (e.key === 'Delete' || e.key === 'Backspace') deleteSelection();
    else if (k === 'w') setMode({ name: 'wire', pts: [] });
    else if (k === 'g') setMode({ name: 'place', type: 'GND', rot: 0 });
    else if (k === 'f') fitView();
    else if (ARROWS[e.key] && sel?.kind === 'part') {
      const start = grab(findPart(sel.id));
      change(() => dragPart(start, ...ARROWS[e.key]));
    } else return;
    e.preventDefault();
  });
}

// ------------------------------------------------------------------ palette and toolbar
function setupPalette() {
  const box = $('palette');
  for (const type of PALETTE) {
    const def = PARTS[type];
    const b = Object.assign(document.createElement('button'), { type: 'button', title: def.help || def.label });
    b.dataset.type = type;
    const [x, y, w, h] = def.icon ?? [-1.05, -0.55, 2.1, 1.1];
    const icon = svgEl('svg', { viewBox: `${x * U} ${y * U} ${w * U} ${h * U}`, class: 'schem', 'aria-hidden': 'true' });
    drawPartInto(icon, { id: 'icon', type, name: '', x: 0, y: 0, rot: 0, props: { ...def.defaults } });
    b.append(icon, Object.assign(document.createElement('span'), { textContent: def.label }));
    b.addEventListener('click', () => {
      setMode(mode.name === 'place' && mode.type === type ? { name: 'select' } : { name: 'place', type, rot: 0 });
      svg.focus({ preventScroll: true });
    });
    box.append(b);
  }
}

const menu = document.querySelector('.menu');
// Closes the File menu; true if it was open.
function closeMenu() {
  if (!menu.open) return false;
  menu.open = false;
  menu.querySelector('summary').focus();
  return true;
}

function setupToolbar() {
  $('run').addEventListener('click', () => (running ? stopPython('Stopped.') : run()));
  $('mode-select').addEventListener('click', () => setMode({ name: 'select' }));
  $('mode-wire').addEventListener('click', () => setMode({ name: 'wire', pts: [] }));
  $('rotate').addEventListener('click', rotateSelection);
  $('delete').addEventListener('click', deleteSelection);
  $('undo').addEventListener('click', () => undoRedo(undoStack, redoStack));
  $('redo').addEventListener('click', () => undoRedo(redoStack, undoStack));

  const ex = $('examples');
  ex.append(new Option('…', ''), new Option('Empty canvas', 'empty'));
  for (const [id, title] of Object.entries(EXAMPLE_TITLES)) ex.append(new Option(title, id));
  ex.addEventListener('change', () => {
    const id = ex.value;
    ex.value = '';
    if (!id) return;
    const had = doc.parts.length;
    replaceDrawing(id === 'empty' ? { title: 'My circuit' } : exampleDrawing(id));
    if (had) status('Undo (Ctrl+Z) brings back the previous drawing.');
  });

  document.addEventListener('click', (e) => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  $('save-json').addEventListener('click', () => {
    closeMenu();
    download(`${fileStem(doc)}.json`, JSON.stringify({ format: 'circuit-editor', version: 1, ...portable(doc) }, null, 1), 'application/json');
  });
  $('open-json').addEventListener('click', () => { closeMenu(); $('file').click(); });
  $('file').addEventListener('change', async () => {
    const f = $('file').files[0];
    $('file').value = '';
    if (!f) return;
    try {
      const { dropped } = replaceDrawing(JSON.parse(await f.text()));
      status(`Opened ${f.name}${dropped ? `; ${dropped} unreadable part${dropped === 1 ? '' : 's'} or wire${dropped === 1 ? '' : 's'} left out` : ''}. Undo brings back the previous drawing.`);
    } catch (err) { status(`Could not open ${f.name}: ${err.message}`); }
  });
  $('save-netlist').addEventListener('click', () => {
    closeMenu();
    const { lines, problems } = toNetlist(doc);
    if (!lines) { showProblems = true; updateProblems(problems); render(); status('Fix the problems in the list first.'); return; }
    download(`${fileStem(doc)}.cir`, netlistFile(doc, lines), 'text/plain');
  });
  $('share').addEventListener('click', async () => {
    closeMenu();
    const url = `${location.origin}${location.pathname}#c=${await pack(doc)}`;
    try {
      await navigator.clipboard.writeText(url);
      status('Link copied. It holds the whole drawing; nothing is stored on a server.');
    } catch {
      prompt('Copy this link; it holds the whole drawing:', url);
    }
  });
}


// ------------------------------------------------------------------ inspector
let fieldCount = 0;
let refreshInspector = () => {};   // updates what the inspector derives from doc, without rebuilding it

// A labelled control; key names it so focus can return to it after a rebuild.
function field(label, input, key, extra = []) {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  input.id = `f-${++fieldCount}`;
  input.dataset.key = key;
  const l = Object.assign(document.createElement('label'), { htmlFor: input.id, textContent: label });
  for (const x of extra) {
    x.id = `${input.id}-${x.className}`;
    input.setAttribute('aria-describedby', [input.getAttribute('aria-describedby'), x.id].filter(Boolean).join(' '));
  }
  wrap.append(l, input, ...extra);
  return wrap;
}

// A number input that accepts SI prefixes and the field's unit; commit(v) on change if valid.
function numberInput(label, key, value, unit, commit, check = () => '') {
  const input = Object.assign(document.createElement('input'), { type: 'text', inputMode: 'decimal', value: formatSI(value), autocomplete: 'off', spellcheck: false });
  const err = Object.assign(document.createElement('div'), { className: 'err' });
  const reads = Object.assign(document.createElement('div'), { className: 'reads' });
  const validate = () => {
    const { value: v, problem } = readSI(input.value, unit);
    const msg = problem ?? check(v);
    input.setAttribute('aria-invalid', !!msg);
    err.textContent = msg;
    // say how a prefix was read (M is mega, m is milli)
    reads.textContent = !msg && /[a-zA-Zµμ%]/.test(input.value) ? `= ${eng(v, unit, 6)}` : '';
    return msg ? null : v;
  };
  input.addEventListener('input', validate);
  input.addEventListener('change', () => { const v = validate(); if (v !== null) commit(v); });
  return field(unit ? `${label} (${unit})` : label, input, key, [err, reads]);
}

function selectInput(label, key, options, value, commit) {
  const s = document.createElement('select');
  for (const [v, text] of options) s.append(new Option(text, v, false, v === value));
  s.addEventListener('change', () => commit(s.value));
  return field(label, s, key);
}

function renderInspector() {
  const box = $('props');
  const focused = box.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  box.replaceChildren();
  refreshInspector = () => {};
  const h = (text) => Object.assign(document.createElement('h2'), { textContent: text });
  const p = (text, cls = 'help') => Object.assign(document.createElement('p'), { className: cls, textContent: text });
  const edit = (fn) => change(fn, { fromInspector: true });
  if (sel?.kind === 'part') {
    const part = findPart(sel.id);
    const def = PARTS[part.type];
    box.append(h(def.label));
    if (def.help) box.append(p(def.help));
    if (part.type !== 'GND') {
      const name = Object.assign(document.createElement('input'), { type: 'text', value: part.name, autocomplete: 'off', spellcheck: false, maxLength: 40 });
      name.addEventListener('change', () => edit(() => renameMeter(part, name.value.trim())));
      box.append(field('Name', name, 'name'));
    }
    for (const f of def.fields) {
      const set = (v) => edit(() => { findPart(part.id).props[f.key] = v; });
      if (f.kind === 'num') box.append(numberInput(f.label, f.key, part.props[f.key], f.unit, set, f.check));
      else if (f.kind === 'select') box.append(selectInput(f.label, f.key, f.options, part.props[f.key], set));
      else {
        const meters = doc.parts.filter((q) => q.type === f.meter).map((q) => [q.name, q.name]);
        box.append(selectInput(f.label, f.key, [['', meters.length ? 'choose…' : `(place a ${f.meter === 'VM' ? 'voltmeter' : 'ammeter'} first)`], ...meters], part.props[f.key], set));
      }
    }
    box.append(p('R rotates, Delete removes, the arrow keys move it.', 'help'));
  } else if (sel?.kind === 'wire') {
    box.append(h('Wire'), p('Delete removes it. Wires connect where an end touches a pin or another wire; wires that only cross do not connect.'));
  } else {
    box.append(h('Circuit'));
    const title = Object.assign(document.createElement('input'), { type: 'text', value: doc.title, maxLength: 120 });
    title.addEventListener('change', () => edit(() => { doc.title = title.value.trim() || 'My circuit'; }));
    box.append(field('Title', title, 'title'));
    box.append(h('Run settings'));
    const derived = Object.assign(document.createElement('div'), { className: 'derived' });
    const low = Object.assign(document.createElement('p'), { className: 'low-steps' });
    refreshInspector = () => {
      const steps = stepCount(), spp = stepsPerPeriod();
      derived.textContent = `${steps.toLocaleString('en')} steps${spp ? `, ${+spp.toPrecision(3)} per switching period` : ''}${steps > MAX_STEPS ? ` (the page allows ${MAX_STEPS.toLocaleString('en')})` : ''}.`;
      low.hidden = !(spp && spp < MIN_STEPS_PER_PERIOD);
      low.textContent = low.hidden ? '' : `⚠ ${lowStepsText(spp)}`;
    };
    refreshInspector();
    const positive = (v) => (v > 0 ? '' : 'must be above 0');
    box.append(numberInput('End time', 'end', doc.sim.end, 's', (v) => edit(() => { doc.sim.end = v; }), positive));
    box.append(numberInput('Time step h', 'h', doc.sim.h, 's', (v) => edit(() => { doc.sim.h = v; }), positive));
    box.append(derived, low);
    box.append(selectInput('Method (the results can switch it too)', 'method', Object.entries(METHOD_NAMES), doc.sim.method, (v) => edit(() => { doc.sim.method = v; })));
    const sug = Object.assign(document.createElement('button'), { type: 'button', className: 'btn', textContent: 'Suggest from the parts' });
    sug.dataset.key = 'suggest';
    sug.title = '40 steps per switching period and 40 periods; or 200 steps per sine period and 5 periods';
    sug.addEventListener('click', () => change(() => Object.assign(doc.sim, suggestSim(doc))));
    box.append(sug);
  }
  if (focused) box.querySelector(`[data-key="${focused}"]`)?.focus();
  updateProblems();
}

// Renaming a meter also renames it in the controlled sources that read it.
function renameMeter(part, name) {
  const old = part.name;
  findPart(part.id).name = name;
  if (!PARTS[part.type].meter) return;
  for (const q of doc.parts) for (const f of PARTS[q.type].fields) if (f.kind === 'meter' && q.props[f.key] === old) q.props[f.key] = name;
}

let problemsShown = '';   // what the list shows, so it is rebuilt (and announced) only when it changes
function updateProblems(problems) {
  lastProblems = problems ?? (showProblems ? runProblems().problems : []);
  const list = showProblems ? lastProblems : [];
  const sig = JSON.stringify(list.map((pr) => [pr.level, pr.text, pr.ids]));
  if (sig === problemsShown) return;
  problemsShown = sig;
  const box = $('problems');
  box.replaceChildren();
  if (!list.length) return;
  box.append(Object.assign(document.createElement('h2'), { textContent: list.some((pr) => pr.level === 'error') ? 'To fix before running' : 'Check before trusting the results' }));
  const ul = document.createElement('ul');
  for (const pr of list) {
    const li = document.createElement('li');
    li.className = pr.level;
    li.append(Object.assign(document.createElement('strong'), { textContent: pr.level === 'error' ? 'Error: ' : 'Warning: ' }));
    if (pr.ids.length && findPart(pr.ids[0])) {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: pr.text, title: 'Select the part' });
      b.addEventListener('click', () => {
        const part = findPart(pr.ids[0]);
        if (!part) return;
        select({ kind: 'part', id: part.id });
        showPart(part);
        $('props').querySelector('input, select')?.focus();
      });
      li.append(b);
    } else li.append(pr.text);
    ul.append(li);
  }
  box.append(ul);
}

// ------------------------------------------------------------------ the viewer
// The viewer frame posts 'ready' once, so it is loaded only after this listener exists.
const viewer = $('viewer');
let viewerReady;
const viewerLoaded = new Promise((r) => { viewerReady = r; });
addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== viewer.contentWindow) return;
  if (e.data?.type === 'ready') viewerReady();
  else if (e.data?.type === 'height') viewer.style.height = `${Math.ceil(e.data.height)}px`;
  else if (e.data?.type === 'step') changeStep(e.data.h);
});

// The results' Time step menu: the new step goes into the run settings (Undo
// takes it back) and the circuit is built again.
// The viewer is told what happens ('step-status'), and 'step-failed' if the
// old results stay; the same netlist is only discretised again (circuit_data.py).
async function changeStep(h) {
  const post = (type, text, done, total) => viewer.contentWindow.postMessage({ type, text, done, total }, location.origin);
  if (!(h > 0 && isFinite(h))) { post('step-failed', 'Not a valid time step.'); return; }
  if (running) { post('step-failed', 'A build is still running; try again when it has finished.'); return; }
  post('step-status', `Building at h = ${eng(h, 's')}…`);
  change(() => { doc.sim.h = h; });
  if (!(await run((text, done, total) => post('step-status', text, done, total)))) post('step-failed', `Not changed: ${$('status').textContent}`);
}
viewer.src = 'index.html?embed';

function setRunning(on) {
  running = on;
  $('run').textContent = on ? 'Cancel' : 'Run';
  $('run').title = on ? 'Stop building (Python is loaded again on the next Run)' : 'Build the matrices and simulate (Ctrl+Enter)';
  $('run').classList.toggle('primary', !on);
}

// The bar beside Run: indeterminate while Python loads, then topologies built of all.
function buildProgress(done, total) {
  const bar = $('build-bar');
  if (total) { bar.max = total; bar.value = done; } else bar.removeAttribute('value');
  $('build-text').textContent = total ? `${done} / ${total} topologies` : pythonLoading() ? 'Loading Python…' : 'Building…';
}

// Builds and shows the circuit; true if the results were updated. onStatus
// (text, done, total) also gets the progress messages.
async function run(onStatus = () => {}) {
  if (running) return false;
  showProblems = true;
  const { lines, problems } = runProblems();
  updateProblems(problems);
  render();
  if (!lines) { status('Fix the problems in the list first.'); return false; }
  setRunning(true);
  const report = (text, done, total) => {
    status(text);
    buildProgress(done, total);
    onStatus(text, done, total);
  };
  $('build').hidden = false;
  report(pythonLoading() || 'Building the matrices…');
  const t0 = performance.now();
  const built = JSON.stringify(portable(doc));
  try {
    const data = await python({ netlist: lines, fs: 1 / doc.sim.h, end_time: doc.sim.end, f_sw: switchFrequency(doc), method: doc.sim.method }, report);
    if (data.error) {
      updateProblems([{ level: 'error', text: `The simulator could not build this circuit: ${data.error}`, ids: [] }]);
      status('The simulator reported a problem (see the list).');
      return false;
    }
    await viewerLoaded;
    const first = $('results').hidden;
    $('results').hidden = false;   // before showing, so the viewer lays out at its real size
    viewer.contentWindow.postMessage({ type: 'show', title: doc.title, data, sch: toSchematic(doc) }, location.origin);
    shownJson = built;
    $('stale').hidden = shownJson === JSON.stringify(portable(doc));
    status(`Built ${Object.keys(data.topologies).length} topolog${data.switches.length ? 'ies' : 'y'} in ${((performance.now() - t0) / 1000).toFixed(1)} s; ${data.steps.toLocaleString('en')} steps of ${eng(1 / data.fs, 's')} below.`);
    if (first) $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  } catch (err) {
    status(err.message === 'Stopped.' ? 'Stopped.' : `Python failed: ${err.message}`);
    return false;
  } finally {
    setRunning(false);
    $('build').hidden = true;
  }
}

// ------------------------------------------------------------------ boot
// A drawing from a #c= link (then the address bar is cleared, so a reload
// keeps later edits), else the autosave, else the buck example.
async function initialDrawing() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORE)); } catch { /* nothing saved */ }
  if (!saved?.parts) saved = null;
  const m = /#c=([A-Za-z0-9_-]+)/.exec(location.hash);
  if (m) {
    history.replaceState(null, '', location.pathname + location.search);
    try { return { drawing: await unpack(m[1]), from: 'link', saved }; } catch { status('The link does not hold a readable drawing; showing your last one.'); }
  }
  return { drawing: saved ?? exampleDrawing('buck') };
}

{
  setupLayers();
  setupPalette();
  setupToolbar();
  setupCanvas();
  setupKeys();
  const { drawing, from, saved } = await initialDrawing();
  if (from === 'link' && saved?.parts.length) {
    doc = normalize(saved);   // so Undo brings the user's own drawing back
    replaceDrawing(drawing);
    status('Opened the drawing from the link. Undo (Ctrl+Z) brings back your own.');
  } else replaceDrawing(drawing);
  setHint();
  if (new URLSearchParams(location.search).has('check')) (await import('./editor-check.js')).check($('check'));
}
