import { prepare, simulate, cost, METHOD_NAMES, MIN_STEPS_PER_PERIOD, methodsOf, isDiodeMeter, worstDifference } from './sim.js';
import { drawSchematic, eng, SCHEMATICS } from './schematic.js';
import { toSchematic } from './netlist.js';
import { exampleDrawing } from './editor-examples.js';

// view: default window in seconds (null = whole run); compare: comparison on at load
const EXAMPLES = [
  {
    id: 'charge_sharing', tab: 'Two capacitors', title: 'Two capacitors and a switch',
    blurb: 'C1 charges through R1. When S1 closes, C1 and C2 are tied together and their voltages must jump to one value. This simulator\'s reset keeps the total charge Q across that jump. The dashed comparison uses the rule this project had before the fix: keep one capacitor\'s voltage and set the other to match. Here it keeps C2\'s, so the charge C1·(v1 − v2) is lost at every closing (all of it at the first, when C2 is empty).',
    show: ['VMC1', 'VMC2', 'Q'], duty: ['S1'], src: [0.2, 2], naive: true, compare: true, annotate: 'S1',
  },
  {
    id: 'buck', tab: 'Buck', title: 'Buck converter',
    blurb: '12 V in, 50 kHz, 80 % duty. While S1 is off the diode carries the inductor current; with these values the current never reaches zero, so the diode turns off only when S1 turns back on.',
    show: ['VM1-VR', 'AM1-IL', 'AMD1'], duty: ['S1'], src: [0.25, 2], view: [0.88e-3, 1.0e-3],
  },
  {
    id: 'boost', tab: 'Boost', title: 'Boost converter',
    blurb: '6 V in, 50 kHz, 60 % duty. The diode decides by itself when to conduct, from the matrices of the present topology. With these values the inductor current never reaches zero; the LLC tab shows diodes turning off on their own.',
    show: ['VM1-VR', 'AM1-IL', 'AMD1'], duty: ['S1'], src: [0.25, 2], view: [1.88e-3, 2.0e-3],
  },
  {
    id: 'half_bridge_llc', tab: 'Half-bridge LLC', title: 'Half-bridge LLC converter',
    blurb: '1000 V in, switching at 100 kHz into a 60 µH, 24 nF resonant tank, with a centre-tapped rectifier: 2 switches and 2 diodes, 16 topologies, 40 steps per period. Dashed lines are PLECS (Plexim), run with a fixed 0.5 µs step and events placed inside the step; this page steps every 0.25 µs. The two agree to about 0.3 % once the start-up transient has passed. Dotted lines are SPICE.',
    show: ['VMout', 'AML1', 'AMD1', 'AMD2'], fsw: [60e3, 160e3], src: [0.4, 1.2], plecs: true, wide: true, view: [3.0e-3, 3.04e-3],
  },
  // drawn by the circuit editor (editor-examples.js), which offers them as starting points
  {
    id: 'fb_llc', tab: 'Full-bridge LLC', title: 'Full-bridge LLC converter', drawing: true,
    blurb: '400 V in, 100 kHz into a 30 µH, 84 nF tank (resonant at 100 kHz), an 8:1 transformer and a full-bridge rectifier: about 49 V out. 4 switches and 4 diodes give 256 topologies, all precomputed. At 80 steps per period the output is 0.2 % below SPICE; at 40 it is 1 % below, because each diode turns off at the end of a step rather than inside it (pick 40 under Time step to see it).',
    show: ['VMo', 'AMr', 'AM_D1', 'AM_D3'], fsw: [60e3, 160e3], src: [0.4, 1.2], wide: true, view: [0.97e-3, 1.0e-3],
  },
  {
    id: 'dab', tab: 'DAB', title: 'Dual active bridge', drawing: true,
    blurb: 'Two full bridges on either side of a 1:1 transformer and a 50 µH link inductor; the secondary bridge switches 0.1 period after the primary, and that phase shift sets the power. 8 switches, 256 topologies, no diodes: every switch is driven.',
    show: ['VMo', 'AMk'], src: [0.4, 1.2], wide: true, view: [2.97e-3, 3.0e-3],
  },
  {
    id: 'inverter_3ph', tab: '3-phase inverter', title: 'Three-phase inverter with LC filter', drawing: true,
    blurb: 'A 600 V six-step inverter: each leg is on for half of the 400 Hz period, the legs a third of a period apart. An LC filter (1 mH, 25 µF) smooths the steps into nearly sine waves for a star 10 Ω + 5 mH load. 6 switches, 64 topologies, 9 states; both star points float, so one load current always follows from the other two (a dependent state). The legs switch 66.7 steps apart, between grid points, which is most of the difference from SPICE.',
    show: ['VMa', 'VMab', 'AMa', 'AMl'], fsw: [200, 800], src: [0.25, 1.5], wide: true,
  },
  {
    id: 'flyback', tab: 'Flyback', title: 'Flyback converter with RCD clamp', drawing: true,
    blurb: '48 V in, 100 kHz, 40 % duty through a 2:1 coupled inductor with 2 % leakage. When S1 opens, the leakage current has nowhere to go but the clamp diode Dc into Cc and Rc; the secondary then delivers the stored energy to the output. The clamp conducts for about 0.2 µs, so this example takes 100 steps per period.',
    show: ['VMo', 'AMs', 'AM_Do', 'AM_Dc'], duty: ['S1'], src: [0.25, 1.5], view: [1.97e-3, 2.0e-3],
  },
  {
    id: 'interleaved_boost', tab: 'Interleaved boost', title: 'Two-phase interleaved boost', drawing: true,
    blurb: '24 V to about 48 V through two boost phases that switch half a period apart. Each inductor ripples at 100 kHz, but the output capacitor sees the two currents interleaved, so its ripple is at 200 kHz and smaller.',
    show: ['VMo', 'AM1', 'AM2'], duty: ['S1', 'S2'], src: [0.25, 1.5], view: [2.97e-3, 3.0e-3],
  },
];

// The schematic of a gallery example: hand-placed (schematic.js) or the editor's drawing.
const schematicOf = (id) => SCHEMATICS[id] ?? toSchematic(exampleDrawing(id));

// Reference simulations drawn with this page's traces (same colours):
// PLECS (in <id>.json, the LLC only) and SPICE (<id>.spice.json, every gallery
// example, web/spice_reference.py). Both were run with the example's values.
const REFS = [
  { key: 'plecs', name: 'PLECS', dash: [6, 4], toggle: 'PLECS reference (dashed)' },
  { key: 'spice', name: 'SPICE', dash: [1.5, 3], toggle: 'SPICE reference, ngspice (dotted)' },
];

// Trace colours (the accent pink is kept for "switched on").
const PALETTE = {
  light: ['#0a7c95', '#6a3fd0', '#b36200', '#1d8a4c', '#c0136a', '#06222e', '#8a5a00', '#4b6874'],
  dark: ['#47c3df', '#a98bff', '#f0a23a', '#4fd18a', '#ff4f93', '#e4f3f8', '#d6b25e', '#8fb0bd'],
};
const UNIT_ORDER = ['V', 'A', 'C'];
const SPEEDS = { slow: 0.25, normal: 1, fast: 5 };
const M = { L: 64, R: 14, T: 6, B: 22 };   // scope margins (px)

// ?embed: inside the circuit editor (editor.html), which posts the circuit to show.
const EMBED = new URLSearchParams(location.search).has('embed');

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const cache = {};
const colours = {};
let S = null;
let selectToken = 0;
let firstLoad = true;
let scopeVisible = true;

function isDark() {
  const c = getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number);
  return c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11 < 128;
}
function refreshColours() {
  for (const n of ['ink', 'mute', 'line', 'accent', 'panel']) {
    const p = document.createElement('span');
    p.style.color = `var(--${n})`;
    document.body.appendChild(p);
    colours[n] = getComputedStyle(p).color;
    p.remove();
  }
}

// An example's data; with n, the same example at n steps per switching period.
function load(id, n) {
  return fetchJson(n ? `data/${id}.x${n}.json` : `data/${id}.json`);
}

function fetchJson(file) {
  cache[file] ??= fetch(file).then((r) => {
    if (!r.ok) throw new Error(`${file}: ${r.status}`);
    return r.json();
  }).catch((err) => { delete cache[file]; throw err; });
  return cache[file];
}

// Link parameters, e.g. ?zoom=0,60e-6&speed=slow&compare=1&t=20e-6&play=0&method=trapezoid&steps=80#charge_sharing
function linkParams() {
  const q = new URLSearchParams(location.search);
  const zoom = q.get('zoom')?.split(',').map(Number);
  return {
    zoom: zoom && zoom.length === 2 && zoom.every(isFinite) ? zoom : null,
    speed: SPEEDS[q.get('speed')] ? q.get('speed') : null,
    compare: q.has('compare') ? q.get('compare') !== '0' : null,
    t: q.has('t') ? +q.get('t') : null,
    play: q.has('play') ? q.get('play') !== '0' : null,
    method: q.get('method'),
    steps: q.has('steps') ? +q.get('steps') : null,
  };
}

// ------------------------------------------------------------------ traces
function traces(ex, data) {
  const list = data.outputs.map((o, i) => ({ name: o.name, unit: o.unit, get: (run) => run.y[i] }));
  if (ex.id === 'charge_sharing') {
    const caps = data.states.filter((s) => s.unit === 'V').map((s) => [`VM${s.name}`, s.value]);
    const idx = caps.map(([m]) => data.outputs.findIndex((o) => o.name === m));
    list.push({
      name: 'Q', unit: 'C', unitLabel: 'coulombs', label: 'Q = C1·v1 + C2·v2',
      get: (run) => {
        if (!run.q) {
          run.q = new Float64Array(run.steps);
          for (let k = 0; k < run.steps; k++) run.q[k] = caps.reduce((a, [, c], j) => a + c * run.y[idx[j]][k], 0);
        }
        return run.q;
      },
    });
  }
  const order = [...ex.show, ...list.map((t) => t.name).filter((n) => !ex.show.includes(n))];
  return order.map((n) => list.find((t) => t.name === n)).filter(Boolean);
}

// Colours go to the visible traces only, each keeping its colour while shown.
function assignColours() {
  const pal = PALETTE[isDark() ? 'dark' : 'light'];
  const used = new Set();
  for (const t of S.traces) {
    if (!S.shown.has(t.name)) t.slot = undefined;
    else if (t.slot !== undefined) used.add(t.slot);
  }
  for (const t of S.traces) {
    if (!S.shown.has(t.name) || t.slot !== undefined) continue;
    let s = 0;
    while (used.has(s) && s < pal.length - 1) s++;
    t.slot = s;
    used.add(s);
  }
  for (const t of S.traces) t.color = t.slot === undefined ? colours.mute : pal[t.slot % pal.length];
}

// ------------------------------------------------------------------ setup
async function select(id) {
  const token = ++selectToken;
  const ex = EXAMPLES.find((e) => e.id === id);
  for (const b of $('tabs').children) b.setAttribute('aria-pressed', b.dataset.id === id);
  $('ex-title').textContent = ex.title;
  $('ex-blurb').textContent = 'Loading the precomputed matrices…';
  let data;
  try {
    data = await load(id);
  } catch (err) {
    if (token === selectToken) $('ex-blurb').textContent = `Could not load the matrices (${err.message}).`;
    return;
  }
  if (token !== selectToken) return;   // another tab was chosen meanwhile
  const link = firstLoad ? linkParams() : {};
  firstLoad = false;
  if (link.steps && link.steps !== data.oversample && data.oversamples?.includes(link.steps)) {
    const other = await load(id, link.steps).catch(() => null);
    if (token !== selectToken) return;
    if (other) data = { ...other, plecs: other.plecs ?? data.plecs };
  }
  show(ex, data, schematicOf(id), link);
  history.replaceState(null, '', location.search + `#${id}`);   // tab clicks drop the search (see boot)
}

// A circuit from the editor: { title, data (circuit_data.page_data), sch (netlist.js toSchematic) }.
function customExample({ title, data }) {
  const pwm = data.switches.filter((s) => s.kind === 'switch');
  const freqs = [...new Set(pwm.map((s) => s.f))];
  const n = data.switches.length;
  const parts = [`${data.states.length} state${data.states.length === 1 ? '' : 's'}`,
    `${n} switch${n === 1 ? '' : 'es'} and diode${n === 1 ? '' : 's'}`, `${Object.keys(data.topologies).length} topolog${n ? 'ies' : 'y'}`];
  return {
    id: 'custom', title,
    blurb: `Your circuit: ${parts.join(', ')}. The matrices were built in this browser by the repository's Python (Pyodide); the step below runs in JavaScript.`,
    // the meters the user placed first; the diode meters the editor adds (VM_D1, AM_D1) on request
    show: data.outputs.map((o) => o.name).filter((m) => !isDiodeMeter(m)).slice(0, 4),
    duty: pwm.length <= 3 ? pwm.map((s) => s.name) : [],
    fsw: freqs.length === 1 ? [freqs[0] / 2, freqs[0] * 2] : null,
    src: data.sources.length ? [0, 2] : null,
  };
}

function show(ex, data, sch, link = {}) {
  $('ex-title').textContent = ex.title;
  $('ex-blurb').textContent = ex.blurb;
  document.querySelector('.bench').style.setProperty('--left', ex.wide ? '1.2fr' : '1fr');
  document.querySelector('.bench').classList.toggle('wide', !!ex.wide);
  const method = methodsOf(data).includes(link.method) ? link.method : data.method;
  S = {
    ex, data, method, model: prepare(data, method), traces: traces(ex, data),
    shown: new Set(ex.show),
    params: link.params ? structuredClone(link.params) : { duty: {}, fsw: null, srcScale: 1 },
    showNaive: link.compare ?? !!ex.compare, showRef: { plecs: !!ex.plecs, spice: true }, spice: null,
    playing: link.play ?? !reduceMotion, k: 0,
    win: [0, data.steps], pinned: null, panelKey: null, lastEvent: -2, topoCells: null,
    allChips: false, layer: null, layerKey: '', lastPanels: 0,
  };
  if (link.speed) $('speed').value = String(SPEEDS[link.speed]);
  const view = link.zoom ?? ex.view;
  if (view) S.win = [view[0] * data.fs, view[1] * data.fs];
  S.k = link.t != null ? link.t * data.fs : S.win[0];
  S.schem = drawSchematic($('schem'), sch, data.netlist);
  $('netlist').textContent = data.netlist.join('\n');
  buildControls();
  buildOverlays();
  buildChips();
  rerun();
  buildTopologies();
  renderCost();
  setPlaying(S.playing);
  zoomTo(S.win[0], S.win[1]);
  // the SPICE reference loads after the page is shown (it can be a few MB)
  if (!EMBED) {
    const mine = S;
    fetchJson(`data/${ex.id}.spice.json`).then((ref) => {
      if (S !== mine) return;
      S.spice = ref;
      buildOverlays();
      updateNotes();
      S.layerKey = '';
      frame(true);
    }, () => {});
  }
}

// The references to draw: [{ name, dash, ref }], none while a slider has
// changed the circuit away from the values they were run with.
function activeRefs() {
  if (!paramsAreDefault()) return [];
  return REFS.map((r) => ({ ...r, ref: r.key === 'spice' ? S.spice : S.data[r.key] }))
    .filter((r) => r.ref && S.showRef[r.key]);
}

// A reference's value at simulation step k (its own time grid, linear interpolation), or null.
function refAt(ref, name, k) {
  const col = ref.cols[name];
  if (!col) return null;
  const f = (k / S.data.fs - ref.t0) / ref.dt, i = Math.floor(f + 1e-9), w = Math.max(0, f - i);
  if (i < 0 || i >= ref.n) return null;
  return i + 1 < ref.n ? col[i] + w * (col[i + 1] - col[i]) : col[i];
}

function rerun() {
  S.run = simulate(S.model, S.params);
  S.naiveRun = S.ex.naive ? simulate(S.model, { ...S.params, naive: true }) : null;
  const t = S.run.topoIdx;
  S.events = [];
  for (let k = 1; k < S.run.steps; k++) if (t[k] !== t[k - 1]) S.events.push(k);
  S.share = new Float64Array(S.model.keys.length);
  S.entries = new Uint32Array(S.model.keys.length);
  for (let k = 0; k < S.run.steps; k++) S.share[t[k]] += 1 / S.run.steps;
  for (const k of S.events) S.entries[t[k]]++;
  S.matCache = {};
  S.panelKey = null;
  S.lastEvent = -2;
  S.layerKey = '';
  if (S.topoCells) updateTopologies();
  updateNotes();
  frame(true);
}

const paramsAreDefault = () => S.params.fsw === null && S.params.srcScale === 1 && Object.keys(S.params.duty).length === 0;
// null when nothing switches
const stepsPerPeriod = () => { const f = S.params.fsw ?? S.data.f_sw; return f ? S.data.fs / f : null; };

function buildControls() {
  const c = $('controls');
  c.replaceChildren();
  S.sliders = [];
  const row = (label, id, ...els) => {
    const l = Object.assign(document.createElement('label'), { htmlFor: id, textContent: label });
    const wrap = document.createElement('div');
    wrap.className = 'slider';
    wrap.append(...els);
    c.append(l, wrap);
  };
  // a slider from def; starts at value (kept across a change of step), Reset returns to def
  const add = (id, label, min, max, step, def, value, fmt, apply) => {
    const inp = Object.assign(document.createElement('input'), { type: 'range', id, min, max, step, value });
    const out = document.createElement('output');
    out.htmlFor = id;
    let pending = false;
    const set = (v, run) => {
      out.textContent = fmt(v);
      apply(v);
      if (run && !pending) {
        pending = true;
        requestAnimationFrame(() => { pending = false; rerun(); });
      }
    };
    set(+value, false);
    inp.addEventListener('input', () => set(+inp.value, true));
    row(label, id, out, inp);
    S.sliders.push(() => { inp.value = def; set(+def, false); });
  };
  const { data, ex } = S;
  const methods = methodsOf(data);
  if (methods.length > 1) {
    // the step matrices of every method are precomputed: switching only swaps A_d, B_d
    const sel = Object.assign(document.createElement('select'), { id: 'method', className: 'btn method' });
    for (const m of methods) sel.append(new Option(`${METHOD_NAMES[m] ?? m}${m === data.method ? ' (default)' : ''}`, m, false, m === S.method));
    const choose = (m) => {
      S.method = m;
      sel.value = m;
      S.model = prepare(data, m);
      setLinkParam('method', m === data.method ? null : m);
    };
    sel.addEventListener('change', () => { choose(sel.value); rerun(); });
    row('Method', 'method', sel);
    S.sliders.push(() => choose(data.method));
  }
  const steps = stepOptions();
  if (steps) {
    const sel = Object.assign(document.createElement('select'), { id: 'steps', className: 'btn' });
    for (const o of steps.options) sel.append(new Option(o.text, o.value, false, o.value === steps.current));
    // while the editor builds again: the menu is locked and the note says what happens
    const note = Object.assign(document.createElement('span'), { id: 'step-note', className: 'note step-note' });
    note.setAttribute('role', 'status');
    sel.addEventListener('change', () => { sel.disabled = true; steps.choose(sel.value); });
    row(steps.label, 'steps', sel, note);
  }
  // a switch's label shows both its frequency and its duty, whichever slider moved
  const switchLabel = (sw) => S.schem.setValue(sw.name, `${eng(S.params.fsw ?? sw.f, 'Hz')} · ${Math.round((S.params.duty[sw.name] ?? sw.duty) * 100)}%`);
  for (const name of ex.duty || []) {
    const sw = data.switches.find((s) => s.name === name);
    add(`duty-${name}`, `${name} duty`, 0.05, 0.95, 0.01, sw.duty, S.params.duty[name] ?? sw.duty, (v) => `${Math.round(v * 100)} %`, (v) => {
      if (Math.abs(v - sw.duty) < 1e-9) delete S.params.duty[name]; else S.params.duty[name] = v;
      switchLabel(sw);
    });
  }
  if (ex.fsw) {
    const f0 = data.f_sw;
    add('fsw', 'Switching f', ex.fsw[0], ex.fsw[1], (ex.fsw[1] - ex.fsw[0]) / 200, f0, S.params.fsw ?? f0, (v) => `${eng(v, 'Hz')}, ${(data.fs / v).toFixed(1)} steps/period`, (v) => {
      S.params.fsw = v === f0 ? null : v;
      for (const s of data.switches) if (s.kind === 'switch') switchLabel(s);
    });
  }
  if (ex.src) {
    // scales every source; with one source the label shows its value
    const one = data.sources.length === 1 ? data.sources[0] : null;
    const text = (src, v) => eng(src.amplitude * v, src.unit) + (src.frequency ? ` ${eng(src.frequency, 'Hz')}` : '');
    add('src', one ? one.name : 'Sources', ex.src[0], ex.src[1], 0.01, 1, S.params.srcScale, (v) => (one ? text(one, v) : `× ${v.toFixed(2)}`), (v) => {
      S.params.srcScale = v;
      for (const src of data.sources) S.schem.setValue(src.name, text(src, v));
    });
  }
  const reset = Object.assign(document.createElement('button'), { type: 'button', className: 'btn', textContent: 'Reset values' });
  reset.addEventListener('click', () => { for (const r of S.sliders) r(); rerun(); });
  const note = Object.assign(document.createElement('span'), { className: 'note', textContent: 'Same matrices, new method, switching pattern or input: nothing is re-derived.' });
  note.style.margin = '0';
  const buttons = document.createElement('div');
  buttons.className = 'row';
  buttons.append(reset, note);
  c.append(document.createElement('span'), buttons);
}

// The time-step menu: { label, options: [{ value, text }], current, choose(value) }, or null.
// Gallery examples load the same example built at another number of steps per
// switching period (web/data/<id>.x<N>.json); circuits from the editor ask the
// editor to build them again at the new step.
function stepOptions() {
  const { data, ex } = S;
  const f = data.f_sw, h = 1 / data.fs;
  const perPeriod = (n) => `${n} steps per period (h = ${eng(1 / (n * f), 's')})${n < MIN_STEPS_PER_PERIOD ? ', coarse' : ''}`;
  if (data.oversamples) {
    return {
      label: 'Time step', current: String(data.oversample),
      options: data.oversamples.map((n) => ({ value: String(n), text: perPeriod(n) + (n === data.oversample_default ? ' (default)' : '') })),
      choose: (v) => changeSteps(+v),
    };
  }
  if (!EMBED) return null;
  const ask = (hNew) => {
    S.keepParams = true;
    stepNote(`Building at h = ${eng(hNew, 's')}…`);
    window.parent.postMessage({ type: 'step', h: hNew }, location.origin);
    // an editor that never answers (an older copy still cached) must not leave the menu locked
    clearTimeout(S.stepTimer);
    S.stepTimer = setTimeout(() => stepFailed('The editor did not answer. Reload the page (Ctrl+Shift+R): the browser may still hold an older copy of it.'), 5000);
  };
  if (f) {
    const now = Math.round(data.fs / f * 1000) / 1000;
    const ns = [...new Set([10, 20, 40, 80, now])].sort((a, b) => a - b);
    return {
      label: 'Time step', current: String(now),
      options: ns.map((n) => ({ value: String(n), text: perPeriod(n) + (n === now ? ' (current)' : '') })),
      choose: (v) => ask(1 / (+v * f)),
    };
  }
  const hs = [h / 4, h / 2, h, h * 2, h * 4];
  return {
    label: 'Time step', current: String(h),
    options: hs.map((x) => ({ value: String(x), text: `h = ${eng(x, 's')}${x === h ? ' (current)' : ''}` })),
    choose: (v) => ask(+v),
  };
}

// The note beside the Time step menu (embedded in the editor).
function stepNote(text, done, total) {
  const note = $('step-note');
  if (!note) return;
  note.textContent = text;
  if (total) note.prepend(Object.assign(document.createElement('progress'), { max: total, value: done }), ' ');
}

// The editor kept the old step: unlock the menu, showing why.
function stepFailed(why) {
  clearTimeout(S.stepTimer);
  S.keepParams = false;
  buildControls();
  stepNote(why);
}

// The gallery example at n steps per switching period, keeping the method,
// slider values, playhead and zoom.
async function changeSteps(n) {
  const { ex, data } = S;
  const base = await load(ex.id);
  const next = n === base.oversample ? base : await load(ex.id, n).catch(() => null);
  if (!next) { buildControls(); return; }   // could not load: keep the current step
  next.plecs ??= base.plecs;
  const fs = data.fs;
  show(ex, next, schematicOf(ex.id), {
    method: S.method, params: S.params, t: S.k / fs, zoom: [S.win[0] / fs, S.win[1] / fs], play: S.playing,
  });
  setLinkParam('steps', n === base.oversample ? null : n);
}

// Sets or removes a ?name=value link parameter (gallery only).
function setLinkParam(name, value) {
  if (EMBED) return;
  const q = new URLSearchParams(location.search);
  if (value == null) q.delete(name); else q.set(name, value);
  history.replaceState(null, '', `${q.size ? `?${q}` : location.pathname}${location.hash}`);
}

function buildChips() {
  const box = $('chips');
  box.replaceChildren();
  assignColours();
  S.layerKey = '';
  const extra = S.traces.filter((t) => !S.ex.show.includes(t.name) && !S.shown.has(t.name)).length;
  for (const t of S.traces) {
    if (!S.allChips && extra > 2 && !S.ex.show.includes(t.name) && !S.shown.has(t.name)) continue;
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'chip' });
    const on = S.shown.has(t.name);
    b.setAttribute('aria-pressed', on);
    if (on) b.style.color = t.color;
    const sw = document.createElement('i');
    if (on) sw.style.background = t.color;
    b.append(sw, document.createTextNode(`${t.label || t.name} (${t.unitLabel || t.unit})`));
    b.addEventListener('click', () => {
      if (S.shown.has(t.name)) S.shown.delete(t.name); else S.shown.add(t.name);
      buildChips();
      S.layerKey = '';
      frame(true);
    });
    box.append(b);
  }
  if (!S.allChips && extra > 2) {
    const more = Object.assign(document.createElement('button'), { type: 'button', className: 'chip', textContent: `+ ${extra} more meters` });
    more.addEventListener('click', () => { S.allChips = true; buildChips(); });
    box.append(more);
  }
}

function buildOverlays() {
  const box = $('overlays');
  box.replaceChildren();
  const toggle = (id, label, checked, on) => {
    const l = Object.assign(document.createElement('label'), { className: 'toggle', htmlFor: id });
    const i = Object.assign(document.createElement('input'), { type: 'checkbox', id, checked });
    i.addEventListener('change', () => { on(i.checked); S.layerKey = ''; frame(true); });
    l.append(i, document.createTextNode(label));
    box.append(l);
    return l;
  };
  if (S.ex.naive) toggle('naive', 'Compare: keep one capacitor\'s voltage instead (dashed)', S.showNaive, (v) => { S.showNaive = v; });
  S.refToggles = [];
  for (const r of REFS) {
    if (!(r.key === 'spice' ? S.spice : S.data[r.key])) continue;
    S.refToggles.push(toggle(r.key, r.toggle, S.showRef[r.key], (v) => { S.showRef[r.key] = v; renderRefTable(); }));
  }
}

function plecsMean(name, t0, t1) {
  const p = S.data.plecs;
  const col = p?.cols[name];
  if (!col) return null;
  let a = 0, n = 0;
  for (let i = 0; i < p.n; i++) {
    const t = p.t0 + i * p.dt;
    if (t >= t0 && t < t1) { a += col[i]; n++; }
  }
  return n ? a / n : null;
}

function updateNotes() {
  const touch = matchMedia('(pointer: coarse)').matches;
  const spp = stepsPerPeriod();
  let note = `Step h = ${eng(1 / S.data.fs, 's')}${spp ? `, ${+spp.toFixed(1)} steps per switching period` : ''}. ${touch ? 'Tap or drag sideways on the scope to move the playhead.' : 'Click or drag on the scope to move the playhead; Ctrl + scroll or pinch to zoom.'}`;
  const ok = paramsAreDefault();
  for (const l of S.refToggles || []) {
    l.setAttribute('aria-disabled', !ok);
    l.querySelector('input').disabled = !ok;
  }
  if (S.data.plecs) {
    const i = S.data.outputs.findIndex((o) => o.name === 'VMout');
    const T = S.run.steps / S.data.fs;
    if (ok && i >= 0) {
      let a = 0, n = 0;
      for (let k = 0; k < S.run.steps; k++) if (k / S.data.fs >= T - 1e-3) { a += S.run.y[i][k]; n++; }
      const ours = a / n, ref = plecsMean('VMout', T - 1e-3, T);
      const num = (v) => (!Number.isFinite(v) ? 'diverged' : Math.abs(v) < 1e5 ? v.toFixed(2) : v.toExponential(2));   // a blown-up run stays readable
      if (ref != null) note = `Mean output voltage over the last 1 ms: ${num(ours)} V here, ${ref.toFixed(2)} V in PLECS (${num(((ours - ref) / ref) * 100)} %). ${note}`;
    } else if (!ok) note = `PLECS was run at 100 kHz and 1000 V; reset the values to compare. ${note}`;
  }
  $('scope-note').textContent = note;
  updateQuality(spp);
  renderRefTable();
}

// Every meter against SPICE over the last whole switching periods (about the
// last fifth of the run, past the start-up): means, RMS values and the RMS of
// the difference, as a share of the SPICE RMS.
function renderRefTable() {
  const box = $('ref-table');
  const ref = S.spice;
  if (!ref || EMBED) { box.hidden = true; return; }
  box.hidden = false;
  const head = `<summary>Every meter against SPICE (${esc(ref.tool)})</summary>`;
  if (!paramsAreDefault()) {
    box.innerHTML = `${head}<p class="note">SPICE was run with the example's values; press Reset values to compare.</p>`;
    return;
  }
  const { fs, f_sw } = S.data, n = S.run.steps;
  const per = f_sw ? Math.max(1, Math.round(fs / f_sw)) : 1;
  const k0 = Math.max(0, n - Math.max(1, Math.floor(0.2 * n / per)) * per);
  const num = (v, unit) => (Number.isFinite(v) ? eng(v, unit, 4) : 'diverged');
  const rows = S.data.outputs.map((o, i) => {
    const y = S.run.y[i];
    let sa = 0, sb = 0, qa = 0, qb = 0, qd = 0, m = 0;
    for (let k = k0; k < n; k++) {
      const b = refAt(ref, o.name, k);
      if (b == null) continue;
      const a = y[k];
      sa += a; sb += b; qa += a * a; qb += b * b; qd += (a - b) * (a - b); m++;
    }
    if (!m) return '';
    const rmsB = Math.sqrt(qb / m), diff = Math.sqrt(qd / m) / (rmsB || 1) * 100;
    const big = !(diff < 1);
    return `<tr${big ? ' class="big"' : ''}><th scope="row">${esc(o.name)}</th><td>${num(sa / m, o.unit)}</td><td>${num(sb / m, o.unit)}</td><td>${num(Math.sqrt(qa / m), o.unit)}</td><td>${num(rmsB, o.unit)}</td><td>${Number.isFinite(diff) ? diff.toFixed(diff < 0.1 ? 3 : 2) : '—'} %</td></tr>`;
  }).join('');
  const span = `the last ${eng((n - k0) / fs, 's')}${f_sw ? ` (${Math.round((n - k0) / per)} switching periods)` : ''}`;
  box.innerHTML = `${head}<p class="note">Over ${span}. SPICE places every switching edge at its exact time and uses near-ideal switches (1 mΩ on) and diodes (about 15 mV forward); this page switches on its ${eng(1 / fs, 's')} step grid with ${esc(METHOD_NAMES[S.method] || S.method)}. The RMS of the difference counts every sample, so an edge a step early or late adds to it even where the means agree. Rows of 1 % or more are marked.</p>
  <div class="scroll"><table class="m reftab"><thead><tr><th scope="col">Meter</th><th scope="col">Mean here</th><th scope="col">Mean SPICE</th><th scope="col">RMS here</th><th scope="col">RMS SPICE</th><th scope="col">RMS of the difference</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

// Warnings about the run's quality: too few steps per switching period, or a
// method that is unstable at this step in a topology the run uses.
function updateQuality(spp) {
  const out = [];
  if (spp && spp < MIN_STEPS_PER_PERIOD) {
    out.push(`Only ${+spp.toFixed(1)} steps per switching period (at least ${MIN_STEPS_PER_PERIOD} recommended). The switching instants snap to a coarse time grid, so ripple, averages and diode timing can be far off. For trustworthy results pick more steps per period under Time step${S.ex.fsw ? ', or a lower switching frequency' : ''}.`);
  }
  // A method is unstable at this step where A_d has an eigenvalue above 1 in
  // magnitude (Python computes the largest, "growth", per topology). How much
  // that matters depends on how long the run stays in that topology: a mode
  // growing ×g per step grows ×g^n over a stay of n steps.
  const t = S.run.topoIdx, longest = new Float64Array(S.model.keys.length);
  for (let k = 0, run = 0; k < S.run.steps; k++) {
    run = k && t[k] === t[k - 1] ? run + 1 : 1;
    longest[t[k]] = Math.max(longest[t[k]], run);
  }
  let worst = null;
  S.model.keys.forEach((key, i) => {
    const g = S.data.topologies[key].discrete?.[S.method]?.growth ?? 0;
    if (!longest[i] || g <= 1 + 1e-9) return;
    const amp = g ** longest[i];
    if (!worst || amp > worst.amp) worst = { key, g, n: longest[i], amp };
  });
  const blownUp = S.run.y.some((y) => !Number.isFinite(y[S.run.steps - 1]));
  if (worst || blownUp) {
    const name = METHOD_NAMES[S.method] ?? S.method;
    const on = worst && topoLabel(worst.key).map((sw) => `${sw.name} ${sw.on ? 'on' : 'off'}`).join(', ');
    const where = worst ? ` With ${on || 'this topology'}, a mode grows ×${worst.g.toFixed(6)} per step, ×${worst.amp < 1.01 ? worst.amp.toFixed(4) : worst.amp < 1e6 ? worst.amp.toPrecision(3) : worst.amp.toExponential(1)} over the longest stay there (${worst.n} steps).` : '';
    if (blownUp || worst.amp > 1.1) {
      out.push(`${name} is unstable at this step.${where} The results are not trustworthy; pick another method or a smaller step.`);
    } else {
      out.push({ mild: true, text: `${name} is slightly unstable at this step.${where} The other topologies damp it in this run, so the effect is small; compare with the exact zero-order hold to be sure.` });
    }
  }
  const box = $('quality');
  box.replaceChildren(...out.map((w) => Object.assign(document.createElement('p'), { textContent: `⚠ ${w.text ?? w}` })));
  box.classList.toggle('mild', out.every((w) => w.mild));
  box.hidden = !out.length;
}

// ------------------------------------------------------------------ topologies
const topoLabel = (key) => S.data.switches.map((s, i) => ({ name: s.name, on: key[i] === 'T' }));

function buildTopologies() {
  const box = $('topos');
  box.replaceChildren();
  const n = S.data.switches.length;
  $('topo-sub').innerHTML = `${S.model.keys.length} = 2<sup>${n}</sup> models, one per state of ${esc(S.data.switches.map((s) => s.name).join(', '))}. Click one to pin its matrices; the bar is its share of the run.`;
  S.topoCells = {};
  for (const key of [...S.model.keys].sort()) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'topo' });
    b.setAttribute('aria-pressed', 'false');
    const bits = document.createElement('div');
    bits.className = 'bits';
    for (const { name, on } of topoLabel(key)) {
      const s = document.createElement('span');
      s.className = `bit${on ? ' on' : ''}`;
      s.textContent = `${name} ${on ? 'on' : 'off'}`;
      bits.append(s);
    }
    const info = document.createElement('div');
    const bar = document.createElement('div');
    bar.className = 'share';
    b.append(bits, info, bar);
    b.addEventListener('click', () => {
      S.pinned = S.pinned === key ? null : key;
      S.panelKey = null;
      updateTopologies();
      frame(true);
    });
    S.topoCells[key] = { b, info, bar };
    box.append(b);
  }
  updateTopologies();
}

function updateTopologies() {
  S.model.keys.forEach((key, i) => {
    const c = S.topoCells[key];
    const share = S.share[i];
    c.info.textContent = share > 0 ? `${(share * 100).toFixed(share < 0.01 ? 2 : 1)} % of steps` : 'never used';
    c.bar.style.width = `${share * 100}%`;
    c.b.classList.toggle('unvisited', share === 0);
    c.b.classList.toggle('pinned', S.pinned === key);
    c.b.setAttribute('aria-pressed', S.pinned === key);
  });
}

// ------------------------------------------------------------------ matrices
function fmt(v) {
  if (v === 0) return '·';
  const a = Math.abs(v);
  if (a >= 1e-3 && a < 1e4) return String(+v.toPrecision(3));
  const [m, e] = v.toExponential(2).split('e');
  return `${+m}e${+e}`;
}
const labelHtml = (lab) => {
  const [q, ...rest] = lab.split('_');
  return `${esc(q.toLowerCase())}<sub>${esc(rest.join('_'))}</sub>`;
};

function matTable(rowLabels, groups) {
  let maxL = -Infinity, minL = Infinity;
  for (const g of groups) for (const r of g.m) for (const v of r) if (v) {
    const l = Math.log10(Math.abs(v));
    maxL = Math.max(maxL, l); minL = Math.min(minL, l);
  }
  const span = Math.max(maxL - minL, 1);
  let h = '<table class="m"><thead><tr><th></th>';
  groups.forEach((g, gi) => g.labels.forEach((l, j) => { h += `<th class="${gi && !j ? 'sep' : ''}">${l}</th>`; }));
  h += '</tr></thead><tbody>';
  rowLabels.forEach((rl, r) => {
    h += `<tr><th>${rl}</th>`;
    groups.forEach((g, gi) => g.m[r].forEach((v, j) => {
      const cls = [gi && !j ? 'sep' : '', v === 0 ? 'z' : ''].join(' ');
      let style = '';
      if (v) {
        const w = Math.round(8 + 40 * (Math.log10(Math.abs(v)) - minL) / span);
        style = ` style="background:color-mix(in srgb,var(${v > 0 ? '--accent' : '--neg'}) ${w}%,transparent)"`;
      }
      h += `<td class="${cls}"${style} title="${esc(v)}">${fmt(v)}</td>`;
    }));
    h += '</tr>';
  });
  return `${h}</tbody></table>`;
}

function matricesHtml(key) {
  const t = S.data.topologies[key];
  const xl = S.data.states.map((s) => labelHtml(s.label));
  const ul = S.data.sources.map((s) => esc(s.name));
  const h = 1 / S.data.fs;
  const seen = new Set();
  const eigRows = t.eig.map(([re, im]) => ({ re, im }))
    .sort((a, b) => Math.hypot(b.re, b.im) - Math.hypot(a.re, a.im))
    .filter((e) => {
      const k = `${e.re.toPrecision(6)}|${Math.abs(e.im).toPrecision(6)}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((e) => `<tr><td style="text-align:left">${fmt(e.re)}${e.im ? ` ± ${fmt(Math.abs(e.im))}j` : ''}</td><td>${fmt(Math.hypot(e.re, e.im) * h)}</td></tr>`).join('');
  // t.dependent names the derivative side (v_L for an inductor, i_C for a capacitor); show the state.
  const dual = (lab) => (lab.startsWith('V_') ? `I_${lab.slice(2)}` : `V_${lab.slice(2)}`);
  const step = S.method === S.data.method ? t : t.discrete[S.method];
  const dep = t.dependent.length
    ? ` Dependent states here, set by the others: ${t.dependent.map((l) => labelHtml(dual(l))).join(', ')}.`
    : ' All states are independent here.';
  return `
    <div class="mat"><h3>Continuous model (reduced)</h3><p>ẋ = A x + B u between switching instants; dependent states follow the others.</p><div class="scroll">${matTable(xl, [{ labels: xl, m: t.A }, { labels: ul, m: t.B }])}</div></div>
    <div class="mat"><h3>State reset</h3><p>x⁺ = J x + K u keeps the total charge of connected capacitors and the total flux linkage of connected inductors. It is applied every step; a state that already fits this topology is left unchanged.${dep}</p><div class="scroll">${matTable(xl, [{ labels: xl, m: t.J }, { labels: ul, m: t.K }])}</div></div>
    <div class="mat"><h3>Discrete step</h3><p>x[k+1] = A<sub>d</sub> x⁺ + B<sub>d</sub> u, h = ${esc(eng(h, 's'))}, ${esc(METHOD_NAMES[S.method] || S.method)}</p><div class="scroll">${matTable(xl, [{ labels: xl, m: step.Ad }, { labels: ul, m: step.Bd }])}</div></div>
    <div class="mat"><h3>Natural modes</h3><p>Eigenvalues of A for the independent states. |λ|h well below 1 means the step resolves that mode.</p><div class="scroll"><table class="m"><thead><tr><th style="text-align:left">λ (1/s)</th><th>|λ|h</th></tr></thead><tbody>${eigRows}</tbody></table></div></div>`;
}

function renderMatrices(key) {
  const i = S.model.keys.indexOf(key);
  const on = topoLabel(key).map(({ name, on }) => `${name} ${on ? 'on' : 'off'}`).join(' · ');
  $('mat-sub').textContent = `${S.pinned ? 'Pinned: ' : ''}${on}. Used for ${(S.share[i] * 100).toFixed(1)} % of the steps, entered ${S.entries[i]} times.`;
  S.matCache[key] ??= matricesHtml(key);
  $('mats').innerHTML = S.matCache[key];
}

function renderCost() {
  const c = cost(S.model);
  $('cost').innerHTML = [
    [c.macs, 'multiply-adds per step (every meter is an output)'],
    [eng(c.bytes, 'B'), `matrices for ${c.topologies} topologies, float32`],
    [S.data.steps.toLocaleString('en'), `steps of ${eng(1 / S.data.fs, 's')}`],
  ].map(([v, l]) => `<div><div class="fig-num">${esc(v)}</div><small>${esc(l)}</small></div>`).join('');
}

// ------------------------------------------------------------------ event
function renderEvent(e) {
  const box = $('event');
  if (e < 0) {
    box.innerHTML = '<p class="note" style="margin:0">No topology change before the playhead yet.</p>';
    return;
  }
  const { run, data } = S;
  const before = S.model.keys[run.topoIdx[e - 1]], after = S.model.keys[run.topoIdx[e]];
  const changes = data.switches.map((s, i) => (before[i] !== after[i] ? `${s.name} ${after[i] === 'T' ? 'on' : 'off'}` : null)).filter(Boolean);
  const xs = data.states.map((s, i) => [s, run.xPre[i][e], run.xPost[i][e]]);
  // Values far below the others of the same unit are round-off; show them as 0.
  const scale = {};
  for (const [s, a, b] of xs) scale[s.unit] = Math.max(scale[s.unit] || 0, Math.abs(a), Math.abs(b));
  for (const x of xs) for (const j of [1, 2]) if (Math.abs(x[j]) < 1e-9 * scale[x[0].unit]) x[j] = 0;
  const jump = xs.some(([s, a, b]) => Math.abs(b - a) > 1e-9 * scale[s.unit]);
  const energy = (sel) => {
    let acc = 0;
    for (let i = 0; i < xs.length; i++) for (let j = 0; j < xs.length; j++) acc += xs[i][sel] * data.E[i][j] * xs[j][sel];
    return acc / 2;
  };
  const e0 = energy(1), e1 = energy(2);
  const rows = xs.map(([s, a, b]) => `<tr><th style="text-align:left">${labelHtml(s.label)}</th><td>${esc(eng(a, s.unit))}</td><td>${esc(eng(b, s.unit))}</td></tr>`).join('');
  let extra = '';
  if (S.ex.id === 'charge_sharing') {
    const q = (sel) => xs.reduce((a, x) => a + (x[0].unit === 'V' ? x[0].value * x[sel] : 0), 0);
    extra = `<tr><th style="text-align:left">charge</th><td>${esc(eng(q(1), 'C'))}</td><td>${esc(eng(q(2), 'C'))}</td></tr>`;
  }
  const loss = e0 > 0 ? 1 - e1 / e0 : 0;
  const msg = !jump ? 'The state does not jump here: it is already consistent with the new topology.'
    : loss > 1e-6 ? `The jump loses ${(loss * 100).toFixed(1)} % of the stored energy. In a real circuit it heats the switch and the wiring; the ideal model puts that loss into the instant of switching. Because switching lands on the step grid, part of the jump can come from the step itself.`
    : loss < -1e-6 ? `The stored energy rises by ${(-loss * 100).toFixed(1)} %: a source in the switched loop supplies it.`
    : 'The state jumps, but the stored energy does not change.';
  box.innerHTML = `<p class="note" style="margin:0 0 6px">Step ${(e + 1).toLocaleString('en')}, t = ${esc(eng(e / data.fs, 's'))}: ${esc(changes.join(', '))}.</p>
    <div class="scroll"><table class="m"><thead><tr><th></th><th>x before</th><th>x⁺ after reset</th></tr></thead><tbody>${rows}
    <tr><th style="text-align:left">energy</th><td>${esc(eng(e0, 'J'))}</td><td>${esc(eng(e1, 'J'))}</td></tr>${extra}</tbody></table></div>
    <p class="note">${esc(msg)}</p>`;
}

// ------------------------------------------------------------------ scope
function niceTicks(lo, hi, n) {
  const step0 = (hi - lo || 1) / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= step0) || 10 * mag;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

// The traces, grid, annotation and logic rows: redrawn only when the view changes.
function drawLayer(W, H, dpr) {
  const [a, b] = S.win;
  const refs = activeRefs();
  const key = [W, H, dpr, a, b, [...S.shown].join(), S.showNaive, refs.map((r) => r.key).join(), colours.ink].join('|');
  if (S.layer && S.layerKey === key) return;
  S.layerKey = key;
  S.layer ??= document.createElement('canvas');
  const cv = S.layer;
  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const shown = S.traces.filter((t) => S.shown.has(t.name));
  const units = UNIT_ORDER.filter((u) => shown.some((t) => t.unit === u));
  const logicH = S.data.switches.length * 16 + 8, gap = 10;
  const panelH = units.length ? (H - M.T - M.B - logicH - gap * units.length) / units.length : 0;
  const PW = W - M.L - M.R;
  const X = (k) => M.L + ((k - a) / (b - a)) * PW;
  const k0 = Math.max(0, Math.floor(a)), k1 = Math.min(S.run.steps - 1, Math.ceil(b));
  ctx.font = '12px Inter, sans-serif';
  ctx.textBaseline = 'middle';
  const fs = S.data.fs;

  units.forEach((u, pi) => {
    const top = M.T + pi * (panelH + gap);
    const series = [];
    for (const t of shown.filter((t) => t.unit === u)) {
      series.push({ arr: t.get(S.run), color: t.color, i0: k0, i1: k1, at: (i) => i, per: 1 });
      if (S.showNaive && S.naiveRun) series.push({ arr: t.get(S.naiveRun), color: t.color, dash: true, i0: k0, i1: k1, at: (i) => i, per: 1 });
      // a reference samples on its own grid: per = its samples per simulation step
      for (const { ref, dash } of refs) {
        if (!ref.cols[t.name]) continue;
        const i0 = Math.max(0, Math.floor((a / fs - ref.t0) / ref.dt)), i1 = Math.min(ref.n - 1, Math.ceil((b / fs - ref.t0) / ref.dt));
        series.push({ arr: ref.cols[t.name], color: t.color, dash, alpha: 0.8, i0, i1, at: (i) => (ref.t0 + i * ref.dt) * fs, per: 1 / (fs * ref.dt) });
      }
    }
    let lo = Infinity, hi = -Infinity;
    for (const s of series) for (let i = s.i0; i <= s.i1; i++) {
      const v = s.arr[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (!isFinite(lo)) { lo = -1; hi = 1; }
    if (hi - lo < 1e-12 * Math.max(1, Math.abs(hi))) { lo -= 1e-9 + Math.abs(lo) * 0.05; hi += 1e-9 + Math.abs(hi) * 0.05; }
    const pad = (hi - lo) * 0.08;
    lo -= pad; hi += pad;
    const Y = (v) => top + panelH - ((v - lo) / (hi - lo)) * panelH;
    ctx.strokeStyle = colours.line;
    ctx.lineWidth = 1;
    ctx.fillStyle = colours.mute;
    ctx.textAlign = 'right';
    let ticks = niceTicks(lo, hi, Math.max(2, Math.floor(panelH / 40)));
    if (ticks.length < 2) ticks = niceTicks(lo, hi, 4);
    for (const v of ticks) {
      const y = Math.round(Y(v)) + 0.5;
      ctx.beginPath(); ctx.moveTo(M.L, y); ctx.lineTo(W - M.R, y); ctx.stroke();
      ctx.fillText(eng(v, u, 3), M.L - 6, y);
    }
    if (lo < 0 && hi > 0) {
      ctx.strokeStyle = colours.mute;
      const y = Math.round(Y(0)) + 0.5;
      ctx.beginPath(); ctx.moveTo(M.L, y); ctx.lineTo(W - M.R, y); ctx.stroke();
    }
    ctx.save();
    ctx.beginPath(); ctx.rect(M.L, top, PW, panelH); ctx.clip();
    for (const s of series) {
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = s.alpha ?? 1;
      ctx.lineWidth = s.dash ? 1.6 : 1.8;
      ctx.setLineDash(s.dash ? (Array.isArray(s.dash) ? s.dash : [5, 4]) : []);
      ctx.beginPath();
      const spp = ((b - a) / PW) * s.per;   // samples per pixel
      let first = true;
      if (spp > 1.5) {
        let px = null, mn = 0, mx = 0;
        const flush = () => {
          if (px === null) return;
          const x = M.L + px + 0.5;
          if (first) { ctx.moveTo(x, Y(mx)); first = false; } else ctx.lineTo(x, Y(mx));
          ctx.lineTo(x, Y(mn));
        };
        for (let i = s.i0; i <= s.i1; i++) {
          const v = s.arr[i];
          const p = Math.floor(X(s.at(i)) - M.L);
          if (p !== px) { flush(); px = p; mn = mx = v; } else { if (v < mn) mn = v; if (v > mx) mx = v; }
        }
        flush();
      } else {
        for (let i = s.i0; i <= s.i1; i++) {
          const x = X(s.at(i)), y = Y(s.arr[i]);
          if (first) { ctx.moveTo(x, y); first = false; } else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }
    ctx.restore();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  });

  // annotation at the first closing of the named switch
  if (S.ex.annotate && units.length) {
    const st = S.run.states[S.data.switches.findIndex((s) => s.name === S.ex.annotate)];
    let kc = -1;
    for (let k = 1; k < S.run.steps; k++) if (st[k] && !st[k - 1]) { kc = k; break; }
    const x = X(kc);
    if (kc > 0 && x > M.L + 4 && x < W - M.R - 4) {
      ctx.strokeStyle = colours.ink;
      ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, M.T); ctx.lineTo(Math.round(x) + 0.5, M.T + units.length * (panelH + gap) - gap); ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '600 13px Inter, sans-serif';
      ctx.textAlign = x > M.L + PW * 0.55 ? 'right' : 'left';
      const label = PW < 480 ? `${S.ex.annotate} closes: Q kept` : `${S.ex.annotate} closes: v1 and v2 jump, Q does not`;
      const tx = x + (ctx.textAlign === 'left' ? 6 : -6);
      ctx.lineWidth = 4;
      ctx.strokeStyle = colours.panel;
      ctx.strokeText(label, tx, M.T + 10);
      ctx.fillStyle = colours.ink;
      ctx.fillText(label, tx, M.T + 10);
      ctx.font = '12px Inter, sans-serif';
      ctx.lineWidth = 1;
    }
  }

  // logic rows
  const lt = M.T + units.length * (panelH + gap);
  S.data.switches.forEach((s, i) => {
    const y0 = lt + i * 16 + 3, hgt = 11;
    ctx.fillStyle = colours.mute;
    ctx.textAlign = 'right';
    ctx.fillText(s.name, M.L - 6, y0 + hgt / 2);
    const arr = S.run.states[i];
    ctx.fillStyle = colours.accent;
    let start = -1;
    for (let k = k0; k <= k1 + 1; k++) {
      const on = k <= k1 && arr[k];
      if (on && start < 0) start = k;
      if (!on && start >= 0) {
        const x1 = Math.max(M.L, X(start)), x2 = Math.min(W - M.R, X(k));
        ctx.fillRect(x1, y0, Math.max(1, x2 - x1), hgt);
        start = -1;
      }
    }
    ctx.strokeStyle = colours.line;
    ctx.beginPath(); ctx.moveTo(M.L, y0 + hgt + 0.5); ctx.lineTo(W - M.R, y0 + hgt + 0.5); ctx.stroke();
  });

  // time axis
  ctx.fillStyle = colours.mute;
  ctx.textAlign = 'center';
  let tt = niceTicks(a / fs, b / fs, Math.max(2, Math.floor(PW / 110)));
  if (tt.filter((t) => { const x = X(t * fs); return x >= M.L - 1 && x <= W - M.R + 1; }).length < 2) tt = niceTicks(a / fs, b / fs, 4);
  for (const t of tt) {
    const x = X(t * fs);
    if (x < M.L - 1 || x > W - M.R + 1) continue;
    const label = eng(t, 's', 3);
    const w = ctx.measureText(label).width;
    ctx.fillText(label, Math.min(x, W - 2 - w / 2), H - M.B / 2);
  }
}

function drawScope() {
  const box = $('scope-box'), cv = $('scope');
  const W = box.clientWidth, H = box.clientHeight, dpr = devicePixelRatio || 1;
  if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
  }
  drawLayer(W, H, dpr);
  const ctx = cv.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.drawImage(S.layer, 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const [a, b] = S.win;
  const px = M.L + ((S.k - a) / (b - a)) * (W - M.L - M.R);
  if (px >= M.L && px <= W - M.R) {
    ctx.strokeStyle = colours.ink;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(px, M.T); ctx.lineTo(px, H - M.B); ctx.stroke();
  }
}

// ------------------------------------------------------------------ readout
function renderReadout(k) {
  const shown = S.traces.filter((t) => S.shown.has(t.name)).slice(0, 4);
  const refs = activeRefs();
  $('readout').innerHTML = shown.map((t) => {
    const v = t.get(S.run)[k];
    let sub = '';
    if (S.showNaive && S.naiveRun) sub = `keep-one rule: ${eng(t.get(S.naiveRun)[k], t.unit, 3)}`;
    else {
      sub = refs.map((r) => [r.name, refAt(r.ref, t.name, k)]).filter(([, v]) => v != null)
        .map(([name, v]) => `${name}: ${eng(v, t.unit, 3)}`).join(' · ');
    }
    return `<div><small>${esc(t.label || t.name)}</small><div class="fig-num" style="color:${t.color}">${esc(eng(v, t.unit, 3))}</div>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
  }).join('');
}

// ------------------------------------------------------------------ frame
// force: redraw the slow panels now (otherwise at most 4 times a second while playing)
function frame(force = false) {
  if (!S || !S.run) return;
  const k = Math.min(S.run.steps - 1, Math.max(0, Math.floor(S.k)));
  if (scopeVisible || force) drawScope();
  const { data, run } = S;
  const on = {};
  data.switches.forEach((s, i) => { on[s.name] = run.states[i][k]; });
  const st = {};
  data.states.forEach((s, i) => { st[s.name] = { v: run.xPost[i][k], unit: s.unit }; });
  S.schem.update(on, st);
  $('clock').textContent = `t = ${(k / data.fs * 1e6).toFixed(2)} µs · step ${k + 1} of ${run.steps}`;
  $('scope').setAttribute('aria-valuetext', `t = ${eng(k / data.fs, 's', 4)}`);
  renderReadout(k);
  const now = performance.now();
  if (!force && S.playing && now - S.lastPanels < 250) return;
  S.lastPanels = now;
  const ti = run.topoIdx[k];
  const key = S.pinned ?? S.model.keys[ti];
  if (S.panelKey !== key) {
    S.panelKey = key;
    renderMatrices(key);
  }
  for (const [kk, c] of Object.entries(S.topoCells || {})) c.b.classList.toggle('active', kk === S.model.keys[ti]);
  let lo = 0, hi = S.events.length - 1, ev = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (S.events[m] <= k) { ev = S.events[m]; lo = m + 1; } else hi = m - 1;
  }
  if (ev !== S.lastEvent) { S.lastEvent = ev; renderEvent(ev); }
}

let lastTs = 0;
function tick(ts) {
  const dt = Math.min(0.1, (ts - lastTs) / 1000 || 0);
  lastTs = ts;
  if (S && S.playing && S.run) {
    const span = S.win[1] - S.win[0];
    S.k += (span / 6) * +$('speed').value * dt;
    if (S.k >= S.run.steps - 1) S.k = 0;
    if (S.k > S.win[1] - span * 0.02 || S.k < S.win[0]) {
      const a = Math.max(0, Math.min(S.run.steps - span, S.k - span * 0.05));
      S.win = [a, a + span];
    }
    frame();
  }
  requestAnimationFrame(tick);
}

function setPlaying(p) {
  if (!S) return;
  S.playing = p;
  $('play').textContent = p ? 'Pause' : 'Play';
  if (!p) frame(true);
}

function zoomTo(a, b) {
  if (!S) return;
  const n = S.run.steps;
  const span = Math.min(n, Math.max(8, b - a));
  a = Math.max(0, Math.min(n - span, a));
  S.win = [a, a + span];
  frame(true);
}

function setupScope() {
  const cv = $('scope');
  const toK = (e) => {
    const r = cv.getBoundingClientRect();
    const f = (e.clientX - r.left - M.L) / (r.width - M.L - M.R);
    return S.win[0] + Math.max(0, Math.min(1, f)) * (S.win[1] - S.win[0]);
  };
  // Mouse: seek on press. Touch: seek after a mostly horizontal move or on a tap,
  // so vertical swipes still scroll the page.
  let drag = null;
  cv.addEventListener('pointerdown', (e) => {
    if (!S) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', seeking: e.pointerType === 'mouse' };
    if (drag.seeking) {
      cv.setPointerCapture(e.pointerId);
      setPlaying(false);
      S.k = toK(e);
      frame(true);
    }
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.seeking) {
      const dx = Math.abs(e.clientX - drag.x), dy = Math.abs(e.clientY - drag.y);
      if (dx > 8 && dx > dy) { drag.seeking = true; cv.setPointerCapture(e.pointerId); setPlaying(false); } else return;
    }
    S.k = toK(e);
    frame();
  });
  cv.addEventListener('pointerup', (e) => {
    if (drag && drag.touch && !drag.seeking && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) {
      setPlaying(false);
      S.k = toK(e);
      frame(true);
    }
    drag = null;
  });
  for (const ev of ['pointercancel', 'lostpointercapture']) cv.addEventListener(ev, () => { drag = null; });
  cv.addEventListener('wheel', (e) => {
    if (!S || !(e.ctrlKey || e.metaKey) || e.deltaY === 0) return;   // plain scrolling scrolls the page
    e.preventDefault();
    const k = toK(e);
    const f = Math.exp(Math.max(-0.5, Math.min(0.5, e.deltaY * 0.004)));
    zoomTo(k - (k - S.win[0]) * f, k + (S.win[1] - k) * f);
  }, { passive: false });
  cv.addEventListener('keydown', (e) => {
    if (!S) return;
    const span = S.win[1] - S.win[0];
    const step = e.shiftKey ? span / 10 : Math.max(1, span / 200);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      setPlaying(false);
      S.k = Math.max(0, Math.min(S.run.steps - 1, S.k + (e.key === 'ArrowRight' ? step : -step)));
      if (S.k < S.win[0] || S.k > S.win[1]) zoomTo(S.k - span / 2, S.k + span / 2); else frame(true);
    } else if (e.key === '+' || e.key === '=') zoomTo(S.k - span * 0.35, S.k + span * 0.35);
    else if (e.key === '-') zoomTo(S.k - span * 0.7, S.k + span * 0.7);
    else if (e.key === ' ') setPlaying(!S.playing);
    else return;
    e.preventDefault();
  });
  $('play').addEventListener('click', () => S && setPlaying(!S.playing));
  $('zoom-all').addEventListener('click', () => S && zoomTo(0, S.run.steps));
  $('zoom-here').addEventListener('click', () => {
    if (!S) return;
    const per = stepsPerPeriod() ?? (S.win[1] - S.win[0]) / 8;
    zoomTo(S.k - 2 * per, S.k + 2 * per);
  });
  new ResizeObserver(() => { if (S) { S.layerKey = ''; frame(true); } }).observe($('scope-box'));
  new IntersectionObserver((es) => { scopeVisible = es[0].isIntersecting; }).observe($('scope-box'));
}

// ------------------------------------------------------------------ check
async function check() {
  const out = $('check');
  out.hidden = false;
  const lines = [];
  for (const ex of EXAMPLES) {
    const data = await load(ex.id);
    const run = simulate(prepare(data));
    const ref = await (await fetch(`test/${ex.id}.ref.json`)).json();
    const { worst, where } = worstDifference(data.outputs, run, ref);
    lines.push(`${ex.id}: ${run.steps} steps, worst relative difference ${worst.toExponential(2)} (${where})`);
  }
  out.textContent = lines.join('\n');
  out.scrollIntoView({ block: 'center' });
  window.__check = lines;
}

// ------------------------------------------------------------------ boot
{
  for (const ex of EXAMPLES) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: ex.tab });
    b.dataset.id = ex.id;
    b.addEventListener('click', () => {
      if (ex.id === S?.ex.id) return;
      history.pushState(null, '', location.pathname + `#${ex.id}`);   // Back returns to the previous example
      select(ex.id);
    });
    $('tabs').append(b);
  }
  refreshColours();
  const retheme = () => { refreshColours(); if (S) { buildChips(); S.layerKey = ''; frame(true); } };
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', retheme);
  new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  setupScope();
  if (EMBED) embed();
  else {
    const fromUrl = () => {
      const id = location.hash.slice(1);
      if (EXAMPLES.some((e) => e.id === id) && id !== S?.ex.id) select(id);
    };
    addEventListener('hashchange', fromUrl);
    addEventListener('popstate', fromUrl);
    const want = location.hash.slice(1);
    select(EXAMPLES.some((e) => e.id === want) ? want : 'charge_sharing');
    if (new URLSearchParams(location.search).has('check')) check();
  }
  requestAnimationFrame(tick);
}

// Inside editor.html: show what the editor posts, and report this page's height
// so the editor can size the frame. Messages: from the editor { type: 'show',
// title, data, sch }, { type: 'step-status', text } (building at a new step)
// and { type: 'step-failed', text }; to it { type: 'ready' }, { type: 'height',
// height } and { type: 'step', h } (the Time step menu).
function embed() {
  document.documentElement.classList.add('embed');
  const parent = window.parent;
  addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.source !== parent) return;
    const type = e.data?.type;
    if (S && type === 'step-status') { clearTimeout(S.stepTimer); stepNote(e.data.text, e.data.done, e.data.total); return; }   // the editor is building
    if (S && type === 'step-failed') { stepFailed(e.data.text || 'The step was not changed.'); return; }
    if (type !== 'show') return;
    const { title, data, sch } = e.data;
    // the method stays; after a change of step also the sliders and playback
    const keep = !S ? {} : S.keepParams ? { method: S.method, params: S.params, play: S.playing } : { method: S.method };
    if (S) clearTimeout(S.stepTimer);
    show(customExample({ title, data }), data, sch, keep);
  });
  // the body's own height (the document's would never shrink below the frame's)
  new ResizeObserver(() => parent.postMessage({ type: 'height', height: document.body.offsetHeight }, location.origin))
    .observe(document.body);
  parent.postMessage({ type: 'ready' }, location.origin);
}
