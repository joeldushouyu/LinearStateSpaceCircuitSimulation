// Drawings in and out of the editor: checking a drawing read from a file,
// link or storage (normalize), the share-link text (pack, unpack), the .cir
// netlist file for main.py, and downloads.

import { PARTS } from './parts.js';
import { suggestSim, switchFrequency } from './netlist.js';
import { METHOD_NAMES } from './sim.js';

let idCounter = 0;
export const newId = (prefix) => `${prefix}${++idCounter}`;

// Limits for drawings from outside: a crafted link must not freeze the page.
const MAX_COORD = 500, MAX_PARTS = 400, MAX_WIRES = 2000, MAX_POINTS = 200;

// A drawing from a file, link, example or storage: unknown types and values
// dropped, missing values filled in, fresh ids. report.dropped counts the
// parts and wires left out.
export function normalize(raw, report = {}) {
  const coord = (v) => Number.isInteger(v) && Math.abs(v) <= MAX_COORD;
  const isPt = (q) => Array.isArray(q) && q.length === 2 && q.every(coord);
  const rawParts = Array.isArray(raw?.parts) ? raw.parts : [];
  const rawWires = Array.isArray(raw?.wires) ? raw.wires : [];
  const parts = rawParts
    .filter((p) => p && Object.hasOwn(PARTS, p.type) && coord(p.x) && coord(p.y))
    .slice(0, MAX_PARTS)
    .map((p) => {
      const def = PARTS[p.type];
      const props = { ...def.defaults };
      for (const f of def.fields) {
        const v = p.props?.[f.key];
        if (f.kind === 'num' ? typeof v === 'number' : f.kind === 'select' ? f.options.some(([o]) => o === v) : typeof v === 'string') props[f.key] = v;
      }
      return { id: newId('p'), type: p.type, name: p.type === 'GND' ? '' : String(p.name ?? '').slice(0, 40), x: p.x, y: p.y, rot: ((p.rot | 0) % 4 + 4) % 4, props };
    });
  const wires = rawWires
    .slice(0, MAX_WIRES)
    .map((w) => ({ id: newId('w'), pts: (Array.isArray(w?.pts) ? w.pts : []).slice(0, MAX_POINTS).filter(isPt).map((q) => [q[0], q[1]]) }))
    .filter((w) => w.pts.length >= 2);
  report.dropped = rawParts.length - parts.length + rawWires.length - wires.length;
  const suggested = suggestSim({ parts });
  const sim = { h: Number(raw?.sim?.h), end: Number(raw?.sim?.end), method: raw?.sim?.method };
  if (!(sim.h > 0 && isFinite(sim.h))) sim.h = suggested.h;
  if (!(sim.end > 0 && isFinite(sim.end))) sim.end = suggested.end;
  if (!Object.hasOwn(METHOD_NAMES, sim.method)) sim.method = 'zoh';
  return { title: typeof raw?.title === 'string' ? raw.title.slice(0, 120) : 'My circuit', parts, wires, sim };
}

// The drawing without the editor's ids: what files and links hold.
export const portable = (d) => ({ title: d.title, sim: d.sim, parts: d.parts.map(({ id, ...p }) => p), wires: d.wires.map((w) => ({ pts: w.pts })) });

// Drawing <-> compact link text (deflate + base64url).
export async function pack(d) {
  const json = JSON.stringify(portable(d));
  const bytes = new Uint8Array(await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function unpack(text) {
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text());
}

export const fileStem = (d) => (d.title.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'circuit').slice(0, 60);

// The .cir file: netlist lines (netlist.toNetlist) with the run settings as
// comments that circuits.load_netlist_file reads.
export function netlistFile(d, lines) {
  const head = [`# ${d.title}`, '# Drawn in the circuit editor (web/editor.html). Run it with', `#   python main.py --netlist ${fileStem(d)}.cir --plot`,
    `# fs = ${1 / d.sim.h}`, `# end = ${d.sim.end}`, `# method = ${d.sim.method}`];
  if (switchFrequency(d)) head.push(`# f_sw = ${switchFrequency(d)}`);
  return `${[...head, ...lines].join('\n')}\n`;
}

export function download(name, text, type) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
