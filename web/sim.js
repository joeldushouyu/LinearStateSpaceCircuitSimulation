// Fixed-step simulation of a switched linear circuit from precomputed topology
// matrices (web/data/<id>.json, written by web/export_examples.py).
// The step is the one in Simulation.py and the C++/NPU code:
//   1. external switches take their PWM value for the step,
//   2. diodes are decided from the rows C1_DSW [x; u],
//   3. [x_next; y_nonimp; y_imp] = A_B_C_D_nonimp_C_D_imp [x; u]   (reset folded in).

const flat = (m) => Float64Array.from(m.flat());

// util.INTEGRATION_METHODS, as the pages name them.
export const METHOD_NAMES = {
  zoh: 'exact zero-order hold', trapezoid: 'trapezoidal', backward_euler: 'backward Euler',
  radau: 'Radau IIA', pade03: 'Padé (0,3)', pade02: 'Padé (0,2)', forward_euler: 'forward Euler',
};

// Fewer steps than this per switching period: the switching instants land on
// a coarse grid, and ripple, averages and diode timing can be far off. The
// pages warn below it (they still run).
export const MIN_STEPS_PER_PERIOD = 20;

// The voltmeter and ammeter added for each diode's decision (parts.js D: VM_D1, AM_D1).
export const isDiodeMeter = (name) => /^(VM|AM)_/.test(name);

// Largest difference between a run and Python's outputs (ref.y[step][output]),
// relative to each output's largest magnitude: { worst, where }.
export function worstDifference(outputs, run, ref) {
  let worst = 0, where = '';
  outputs.forEach((o, i) => {
    let scale = 0, err = 0;
    for (let k = 0; k < run.steps; k++) {
      scale = Math.max(scale, Math.abs(ref.y[k][i]));
      err = Math.max(err, Math.abs(run.y[i][k] - ref.y[k][i]));
    }
    const rel = err / (scale || 1);
    if (rel >= worst) { worst = rel; where = o.name; }
  });
  return { worst, where };
}

// The integration methods every topology of data has matrices for (data.method first).
export function methodsOf(data) {
  const all = Object.values(data.topologies).map((t) => Object.keys(t.discrete ?? {}));
  const common = Object.keys(METHOD_NAMES).filter((m) => all.every((ms) => ms.includes(m)));
  return [data.method, ...common.filter((m) => m !== data.method)];
}

// The model web/sim.js steps. method (default: the one the data was built
// with) picks A_d, B_d from data.topologies[*].discrete; only the state rows
// of the folded step change: [A_d J, A_d K + B_d] (Simulation._form_ABCD).
export function prepare(data, method = data.method) {
  const nx = data.states.length, nu = data.sources.length, ny = data.outputs.length;
  const d = data.diode_index.length;
  const ncol = nx + nu;
  const topo = {};
  for (const [key, t] of Object.entries(data.topologies)) {
    const own = method === data.method;
    const step = own ? t : t.discrete[method];
    const ABCD = flat(t.ABCD), J = flat(t.J), K = flat(t.K), Ad = flat(step.Ad), Bd = flat(step.Bd);
    if (!own) {
      for (let r = 0; r < nx; r++) {
        for (let j = 0; j < ncol; j++) {
          let acc = j < nx ? 0 : Bd[r * nu + j - nx];
          for (let k = 0; k < nx; k++) acc += Ad[r * nx + k] * (j < nx ? J[k * nx + j] : K[k * nu + j - nx]);
          ABCD[r * ncol + j] = acc;
        }
      }
    }
    topo[key] = {
      key, C1: flat(t.C1_DSW), ABCD, Ad, Bd, Cy: flat(t.Cy), Dy: flat(t.Dy), J, K,
      J0: t.J0 && flat(t.J0), K0: t.K0 && flat(t.K0),   // gallery comparison reset only
    };
  }
  return { data, method, nx, nu, ny, d, topo, keys: Object.keys(data.topologies) };
}

// Python's round(): halves go to the even neighbour.
function pyRound(v) {
  const r = Math.round(v);
  return Math.abs(v % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

// Simulation.py SwitchSimulationModule.pwm_at_time_t
function pwm(sw, step0, fs, f, duty) {
  let on;
  if (duty === 0) on = false;
  else if (duty === 1) on = true;
  else {
    const t = step0 / fs;
    const step = pyRound((t - sw.delay) * fs);
    const frac = ((((step + 0.5) / (fs / f)) % 1) + 1) % 1;
    on = frac < duty - 1e-9;
  }
  return sw.high_first ? on : !on;
}

// opts: { duty: {name: value}, fsw: number|null, srcScale: number, naive: bool }
// naive: the comparison reset (J0, K0); diodes are still decided with the real reset.
export function simulate(model, opts = {}) {
  const { data, nx, nu, ny, d, topo } = model;
  const fs = data.fs, steps = data.steps, tol = data.impulse_rel_tol;
  const sw = data.switches;
  const ns = sw.length, ncol = nx + nu;
  const srcScale = opts.srcScale ?? 1;
  const naive = !!opts.naive;

  const y = Array.from({ length: ny }, () => new Float64Array(steps));
  const xPre = Array.from({ length: nx }, () => new Float64Array(steps));   // state before the reset
  const xPost = Array.from({ length: nx }, () => new Float64Array(steps));  // after the reset (x+)
  const states = Array.from({ length: ns }, () => new Uint8Array(steps));
  const topoIdx = new Uint16Array(steps);
  const keyIndex = Object.fromEntries(model.keys.map((k, i) => [k, i]));

  const s = sw.map((e) => (e.kind === 'diode' ? e.init : e.high_first));
  const x = new Float64Array(nx), xu = new Float64Array(ncol), res = new Float64Array(nx + 2 * ny);
  const key = () => s.map((b) => (b ? 'T' : 'F')).join('');
  const diodeIdx = data.diode_index;

  for (let k = 0; k < steps; k++) {
    const t = k / fs;
    for (let i = 0; i < nx; i++) xu[i] = x[i];
    data.sources.forEach((src, i) => {
      const a = src.amplitude * srcScale;
      xu[nx + i] = src.frequency > 0 ? a * Math.sin(2 * Math.PI * src.frequency * t) : a;
    });

    let changed = false;
    if (k > 0) {
      for (let i = 0; i < ns; i++) {
        const e = sw[i];
        if (e.kind !== 'switch') continue;
        const v = pwm(e, k, fs, opts.fsw ?? e.f, opts.duty?.[e.name] ?? e.duty);
        if (v !== s[i]) changed = true;
        s[i] = v;
      }
    }
    let cur = topo[key()];

    if (d > 0) {
      let sumAbs = 0;
      for (let j = 0; j < ncol; j++) sumAbs += Math.abs(xu[j]);
      const row = (r) => {
        let acc = 0;
        for (let j = 0; j < ncol; j++) acc += cur.C1[r * ncol + j] * xu[j];
        return acc;
      };
      const flip = [];
      for (let q = 0; q < d; q++) {
        let imp = row(q);
        if (Math.abs(imp) <= tol * sumAbs) imp = 0;
        const nat = row(d + q), next = row(2 * d + q);
        const i = diodeIdx[q];
        if (!s[i]) {
          if ((changed && imp > 0) || (nat > 0 && next > 0)) flip.push(i);
        } else if ((changed && imp < 0) || (nat < 0 && next < 0)) flip.push(i);
      }
      for (const i of flip) s[i] = !s[i];
      if (flip.length) cur = topo[key()];
    }

    if (!naive) {
      const M = cur.ABCD;
      for (let r = 0; r < nx + 2 * ny; r++) {
        let acc = 0;
        const o = r * ncol;
        for (let j = 0; j < ncol; j++) acc += M[o + j] * xu[j];
        res[r] = acc;
      }
      for (let r = 0; r < ny; r++) y[r][k] = res[nx + r] + res[nx + ny + r];
      for (let i = 0; i < nx; i++) {
        let acc = 0;
        for (let j = 0; j < nx; j++) acc += cur.J[i * nx + j] * xu[j];
        for (let j = 0; j < nu; j++) acc += cur.K[i * nu + j] * xu[nx + j];
        xPre[i][k] = xu[i];
        xPost[i][k] = acc;
        x[i] = res[i];
      }
    } else {
      // Comparison: reset with J0, K0 (keep the independent states and set the
      // dependent ones to match; see naive_projection in export_examples.py).
      const xp = new Float64Array(nx);
      for (let i = 0; i < nx; i++) {
        let acc = 0;
        for (let j = 0; j < nx; j++) acc += cur.J0[i * nx + j] * xu[j];
        for (let j = 0; j < nu; j++) acc += cur.K0[i * nu + j] * xu[nx + j];
        xp[i] = acc;
      }
      for (let r = 0; r < ny; r++) {
        let acc = 0;
        for (let j = 0; j < nx; j++) acc += cur.Cy[r * nx + j] * xp[j];
        for (let j = 0; j < nu; j++) acc += cur.Dy[r * nu + j] * xu[nx + j];
        y[r][k] = acc;
      }
      for (let i = 0; i < nx; i++) {
        let acc = 0;
        for (let j = 0; j < nx; j++) acc += cur.Ad[i * nx + j] * xp[j];
        for (let j = 0; j < nu; j++) acc += cur.Bd[i * nu + j] * xu[nx + j];
        xPre[i][k] = xu[i];
        xPost[i][k] = xp[i];
        res[i] = acc;
      }
      for (let i = 0; i < nx; i++) x[i] = res[i];
    }
    for (let i = 0; i < ns; i++) states[i][k] = s[i] ? 1 : 0;
    topoIdx[k] = keyIndex[cur.key];
  }
  return { y, xPre, xPost, states, topoIdx, steps, fs };
}

// Multiply-accumulates per step and float32 bytes for all topologies (what the NPU stores).
export function cost(model) {
  const { nx, nu, ny, d, keys } = model;
  const per = (nx + 2 * ny) * (nx + nu) + 3 * d * (nx + nu);
  return { macs: per, bytes: per * 4 * keys.length, topologies: keys.length };
}
