// The page side of py-worker.js: one worker that loads Python once and
// answers requests by id. The worker can be stopped (Cancel) and is started
// again on the next request.

let worker = null;
let jobs = 0;
let booting = '';            // the worker's latest loading message while Python loads
const pending = new Map();   // id -> handler of that request's messages

// Starts the worker and loads Python in the background (no-op if running).
export function startPython() {
  if (worker) return;
  worker = new Worker(new URL('./py-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.id === 0) {
      booting = data.text;
      for (const f of pending.values()) f({ type: 'status', text: data.text });
    } else pending.get(data.id)?.(data);
  };
  // a worker that cannot start never answers: drop it so the next request starts a new one
  worker.onerror = (e) => stopPython(e.message || 'the Python worker could not start');
  booting = 'Starting Python…';
  python({ warmup: true }).then(() => { booting = ''; }, () => {});
}

// Stops the worker; requests still waiting fail with reason.
export function stopPython(reason = 'Stopped.') {
  worker?.terminate();
  worker = null;
  booting = '';
  const waiting = [...pending.values()];
  pending.clear();
  for (const f of waiting) f({ type: 'error', text: reason });
}

// The loading message while Python is still loading, '' once it is ready.
export const pythonLoading = () => booting;

// Sends a request; onStatus(text, done, total) gets loading and progress
// messages (done and total: topologies built so far, once building starts).
// Resolves to the parsed result, rejects with the worker's error text.
export function python(request, onStatus = () => {}) {
  startPython();
  const id = ++jobs;
  return new Promise((resolve, reject) => {
    pending.set(id, (m) => {
      if (m.type === 'status') onStatus(m.text);
      else if (m.type === 'progress') onStatus(`Building topology ${m.done} of ${m.total}…`, m.done, m.total);
      else {
        pending.delete(id);
        if (m.type === 'result') resolve(JSON.parse(m.json)); else reject(new Error(m.text));
      }
    });
    worker.postMessage({ id, request });
  });
}
