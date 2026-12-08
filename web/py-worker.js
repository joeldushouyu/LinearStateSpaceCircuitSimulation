// Runs the repository's Python in the browser (Pyodide), off the page's main
// thread: the circuit editor posts { id, request } and gets the page data
// that web/circuit_data.py editor_json builds. A module worker
// (new Worker(url, { type: 'module' })).
//
// { id, request: { warmup: true } } only loads Python; { reference: true, ... }
// returns circuit_data.reference_json (the Python simulation, for editor.html?check).
// Messages to the page (id 0: loading Python, for whichever request waits):
// { id, type: 'status', text } | { id, type: 'progress',
// done, total } | { id, type: 'result', json } | { id, type: 'error', text }.
//
// The simulator modules (listed in py-modules.txt) live at the repository
// root. GitHub Pages serves them from py/ (copied there by
// .github/workflows/pages.yml); a local server started in the repository
// root serves them from ../ (the page is then at /web/editor.html).

const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';
const ROOT = self.location.pathname.endsWith('/web/py-worker.js') ? ['../', 'py/'] : ['py/', '../'];

let python = null;   // promise of the circuit_data module

async function source(name, bases) {
  for (const base of bases) {
    const r = await fetch(base + name, { cache: 'no-cache' }).catch(() => null);
    if (r?.ok) return r.text();
  }
  throw new Error(`could not load ${name}. Serve the repository root (python -m http.server) and open /web/editor.html, or use the GitHub Pages site.`);
}

async function boot(status) {
  status('Loading Python (Pyodide, about 20 MB the first time)…');
  const { loadPyodide } = await import(`${PYODIDE}pyodide.mjs`);
  const py = await loadPyodide({ indexURL: PYODIDE });
  await py.loadPackage(['numpy', 'scipy', 'sympy']);
  status('Loading the simulator…');
  const modules = (await source('py-modules.txt', [''])).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const files = await Promise.all([
    ...modules.map(async (n) => [n, await source(n, ROOT)]),
    source('circuit_data.py', ['']).then((t) => ['circuit_data.py', t]),
  ]);
  const dir = '/home/pyodide/sim';
  py.FS.mkdirTree(dir);
  for (const [n, text] of files) py.FS.writeFile(`${dir}/${n}`, text);
  py.runPython(`import sys; sys.path.insert(0, ${JSON.stringify(dir)})`);
  return py.pyimport('circuit_data');
}

self.onmessage = async ({ data: { id, request } }) => {
  const post = (msg) => self.postMessage({ id, ...msg });
  try {
    python ??= boot((text) => self.postMessage({ id: 0, type: 'status', text }));
    const mod = await python;
    if (request.warmup) { post({ type: 'result', json: 'null' }); return; }
    if (request.reference) { post({ type: 'result', json: mod.reference_json(JSON.stringify(request)) }); return; }
    post({ type: 'status', text: 'Building the matrices…' });
    const json = mod.editor_json(JSON.stringify(request), (done, total) => post({ type: 'progress', done, total }));
    post({ type: 'result', json });
  } catch (err) {
    python = null;   // try loading again next time
    post({ type: 'error', text: String(err?.message ?? err) });
  }
};
