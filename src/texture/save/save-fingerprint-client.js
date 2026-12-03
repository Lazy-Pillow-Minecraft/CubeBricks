// Saved-pixel proofs must not queue an unbounded number of old PNG snapshots.
// Only the active request is posted to the decoder; waiting work has a byte
// budget, and a broken worker releases every caller before it is replaced.
export function createSaveFingerprintClient({
  createWorker = () => new Worker(new URL('./save-fingerprint-worker.js', import.meta.url), { type: 'module' }),
  timeoutMs = 15000,
  maxRequests = 32,
  maxBytes = 32 * 1024 * 1024
} = {}) {
  let worker = null,
    active = null,
    timer = null,
    serial = 0,
    bytes = 0;
  const queue = [];
  function stop(error) {
    const previous = worker;
    worker = null;
    clearTimeout(timer);
    timer = null;
    if (previous) {
      previous.onmessage = previous.onerror = previous.onmessageerror = null;
      try {
        previous.terminate();
      } catch {
        /* Still release all callers. */
      }
    }
    const requests = active ? [active, ...queue] : [...queue];
    active = null;
    queue.length = 0;
    bytes = 0;
    for (const request of requests) request.reject(error);
  }
  function pump() {
    if (active || !queue.length) return;
    try {
      if (!worker) {
        const current = (worker = createWorker());
        current.onmessage = ({ data }) => {
          if (worker !== current || data.id !== active?.id) return;
          clearTimeout(timer);
          timer = null;
          const request = active;
          active = null;
          bytes -= request.bytes;
          if (data.error) request.reject(Error(data.error));
          else request.resolve(data.result);
          pump();
        };
        current.onerror = (event) => {
          if (worker === current) stop(Error(event.message || 'Texture pixel comparison failed'));
        };
        current.onmessageerror = () => {
          if (worker === current) stop(Error('Texture pixel comparison reply could not be read'));
        };
      }
      active = queue.shift();
      timer = setTimeout(() => stop(Error('Texture pixel comparison timed out')), timeoutMs);
      worker.postMessage({ id: active.id, source: active.source });
    } catch (error) {
      stop(error);
    }
  }
  function fingerprint(source) {
    const size = source.length * 2,
      count = queue.length + Number(Boolean(active));
    // One large image can be compared on its own, without admitting a second
    // copy into the queue while it is being decoded.
    if (count >= maxRequests || (count && bytes + size > maxBytes))
      return Promise.reject(Error('Texture pixel comparison queue is full'));
    return new Promise((resolve, reject) => {
      queue.push({ id: ++serial, source, bytes: size, resolve, reject });
      bytes += size;
      pump();
    });
  }
  return {
    fingerprint,
    dispose: () => stop(Error('Texture pixel comparison disposed')),
    get pendingCount() {
      return queue.length + Number(Boolean(active));
    },
    get pendingBytes() {
      return bytes;
    }
  };
}
