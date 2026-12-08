// Starter drawings for the circuit editor (format: netlist.js).
// Parts: [type, name, x, y, rot, props]; rot 1 is vertical with pin a on top,
// rot 3 vertical with pin a at the bottom.

const P = (type, name, x, y, rot = 0, props = {}) => ({ type, name, x, y, rot, props });
const W = (...pts) => ({ pts });

const DEFS = {
  rc: {
    title: 'RC low-pass filter',
    parts: [
      P('V', 'V1', 1, 3, 1, { amp: 10, freq: 1000 }),
      P('R', 'R1', 3, 2, 0, { R: 1000 }),
      P('C', 'C1', 6, 3, 1, { C: 1e-6 }),
      P('VM', 'VM1', 8, 3, 1),
      P('GND', '', 1, 4),
    ],
    wires: [W([1, 2], [2, 2]), W([4, 2], [8, 2]), W([1, 4], [8, 4])],
    sim: { h: 5e-6, end: 5e-3, method: 'zoh' },
  },
  charge_sharing: {
    title: 'Two capacitors and a switch',
    parts: [
      P('V', 'V1', 1, 3, 1, { amp: 10, freq: 0 }),
      P('R', 'R1', 3, 2, 0, { R: 10 }),
      P('VM', 'VM1', 4, 3, 1),
      P('C', 'C1', 6, 3, 1, { C: 1e-6 }),
      P('S', 'S1', 8, 2, 0, { f: 20e3, duty: 0.5, delay: 0, start: 'OFF' }),
      P('C', 'C2', 10, 3, 1, { C: 4e-6 }),
      P('VM', 'VM2', 12, 3, 1),
      P('R', 'R2', 14, 3, 1, { R: 20 }),
      P('GND', '', 1, 4),
    ],
    wires: [W([1, 2], [2, 2]), W([4, 2], [7, 2]), W([9, 2], [14, 2]), W([1, 4], [14, 4])],
    sim: { h: 1e-6, end: 2e-4, method: 'zoh' },
  },
  buck: {
    title: 'Buck converter',
    parts: [
      P('V', 'V1', 1, 3, 1, { amp: 12, freq: 0 }),
      // 1 mOhm: without it V1, S1 and D1 form a loop with no resistance (see netlist.js)
      P('R', 'Rin', 3, 2, 0, { R: 1e-3 }),
      P('S', 'S1', 5, 2, 0, { f: 50e3, duty: 0.5, delay: 0, start: 'ON' }),
      P('D', 'D1', 7, 3, 3),
      P('L', 'L1', 9, 2, 0, { L: 125e-6 }),
      P('AM', 'AM1', 11, 2, 0),
      P('C', 'C1', 13, 3, 1, { C: 4e-6 }),
      P('R', 'R1', 15, 3, 1, { R: 2.5 }),
      P('VM', 'VM1', 17, 3, 1),
      P('GND', '', 1, 4),
    ],
    wires: [W([1, 2], [2, 2]), W([6, 2], [8, 2]), W([12, 2], [17, 2]), W([1, 4], [17, 4])],
    sim: { h: 5e-7, end: 1e-3, method: 'zoh' },
  },
  boost: {
    title: 'Boost converter',
    parts: [
      P('V', 'V1', 1, 3, 1, { amp: 6, freq: 0 }),
      P('L', 'L1', 3, 2, 0, { L: 150e-6 }),
      P('AM', 'AM1', 5, 2, 0),
      P('S', 'S1', 7, 3, 1, { f: 50e3, duty: 0.6, delay: 0, start: 'ON' }),
      P('D', 'D1', 8, 2, 0),
      P('C', 'C1', 10, 3, 1, { C: 33e-6 }),
      P('R', 'R1', 12, 3, 1, { R: 6 }),
      P('VM', 'VM1', 14, 3, 1),
      P('GND', '', 1, 4),
    ],
    wires: [W([1, 2], [2, 2]), W([6, 2], [7, 2]), W([9, 2], [14, 2]), W([1, 4], [14, 4])],
    sim: { h: 5e-7, end: 2e-3, method: 'zoh' },
  },
  transformer: {
    title: 'Transformer and rectifier',
    parts: [
      P('V', 'V1', 1, 3, 1, { amp: 50, freq: 1000 }),
      P('R', 'R1', 3, 2, 0, { R: 1 }),
      P('T', 'T1', 6, 3, 0, { Lp: 10e-3, n: 2, k: 0.99, dots: 'same' }),
      P('D', 'D1', 8, 2, 0),
      P('C', 'C1', 10, 3, 1, { C: 10e-6 }),
      P('R', 'R2', 12, 3, 1, { R: 100 }),
      P('VM', 'VM1', 14, 3, 1),
      P('GND', '', 1, 4),
      P('GND', '', 7, 4),
    ],
    wires: [W([1, 2], [2, 2]), W([4, 2], [5, 2]), W([1, 4], [5, 4]), W([9, 2], [14, 2]), W([7, 4], [14, 4])],
    sim: { h: 5e-6, end: 5e-3, method: 'zoh' },
  },
  amplifier: {
    title: 'Controlled source (amplifier)',
    parts: [
      P('V', 'V1', 1, 3, 1, { amp: 1, freq: 1000 }),
      P('VM', 'VMin', 3, 3, 1),
      P('E', 'VCVS1', 6, 3, 1, { gain: 10, ctrl: 'VMin' }),
      P('R', 'R1', 8, 2, 0, { R: 100 }),
      P('C', 'C1', 10, 3, 1, { C: 1e-6 }),
      P('VM', 'VMout', 12, 3, 1),
      P('GND', '', 1, 4),
    ],
    wires: [W([1, 2], [3, 2]), W([6, 2], [7, 2]), W([9, 2], [12, 2]), W([1, 4], [12, 4])],
    sim: { h: 5e-6, end: 5e-3, method: 'zoh' },
  },
};

export const EXAMPLE_TITLES = Object.fromEntries(Object.entries(DEFS).map(([k, d]) => [k, d.title]));

// A fresh drawing (new ids) for the example.
export function exampleDrawing(id) {
  const d = structuredClone(DEFS[id]);
  let n = 0;
  return {
    title: d.title,
    parts: d.parts.map((p) => ({ ...p, id: `p${++n}` })),
    wires: d.wires.map((w) => ({ ...w, id: `w${++n}` })),
    sim: d.sim,
  };
}
