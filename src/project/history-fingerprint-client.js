// A pixel proof is optional acceleration. Failed/stalled workers must release
// every waiting proof and be replaced, never retain a poisoned serial queue.
export function createHistoryFingerprintClient({
  createWorker = () => new Worker(new URL('./history-fingerprint-worker.js', import.meta.url), { type: 'module' }),
  timeoutMs = 15000,
  available = () => typeof Worker !== 'undefined',
  maxPendingRequests = 32,
  maxPendingBytes = 32 * 1024 * 1024
} = {}) {
  let worker = null,
    serial = 0,
    bytes = 0,
    pendingBytes = 0;
  const requests = new Map(),
    sources = new Map();
  function fail(current, error) {
    if (worker !== current) return;
    worker = null;
    try {
      current.terminate();
    } catch {
      /* Proof failure still releases its callers. */
    }
    for (const request of requests.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    requests.clear();
    pendingBytes = 0;
    for (const [source, value] of sources)
      if (value instanceof Promise) {
        sources.delete(source);
        bytes -= source.length * 2;
      }
  }
  return function fingerprint(source) {
    if (!available() || typeof source !== 'string' || !source.startsWith('data:image/')) return source;
    const cached = sources.get(source);
    if (cached) return cached;
    // Cache eviction alone did not bound messages already posted to a slow
    // worker. Pixel proofs can fall back to disk; duplicating arbitrarily many
    // large PNG strings into its queue can instead exhaust the entire process.
    if (requests.size >= maxPendingRequests || pendingBytes + source.length * 2 > maxPendingBytes)
      return Promise.reject(Error('History pixel comparison queue is full'));
    if (!worker) {
      let current;
      try {
        worker = current = createWorker();
      } catch (error) {
        return Promise.reject(error);
      }
      current.onmessage = ({ data }) => {
        if (worker !== current) return;
        const request = requests.get(data.id);
        if (!request) return;
        requests.delete(data.id);
        pendingBytes -= request.bytes;
        clearTimeout(request.timer);
        if (data.error) request.reject(Error(data.error));
        else request.resolve(data.result);
      };
      current.onerror = (error) => fail(current, Error(error.message || 'History pixel comparison failed'));
      current.onmessageerror = () => fail(current, Error('History pixel comparison reply could not be read'));
    }
    const current = worker;
    const promise = new Promise((resolve, reject) => {
      const id = ++serial,
        timer = setTimeout(() => fail(current, Error('History pixel comparison timed out')), timeoutMs);
      requests.set(id, { resolve, reject, timer, bytes: source.length * 2 });
      pendingBytes += source.length * 2;
      try {
        current.postMessage({ id, source });
      } catch (error) {
        fail(current, error);
      }
    });
    void promise.then(
      (result) => {
        if (sources.get(source) === promise) sources.set(source, result);
      },
      () => {
        if (sources.get(source) === promise) {
          sources.delete(source);
          bytes -= source.length * 2;
        }
      }
    );
    sources.set(source, promise);
    bytes += source.length * 2;
    while (sources.size > 256 || bytes > 32 * 1024 * 1024) {
      const oldest = sources.keys().next().value;
      sources.delete(oldest);
      bytes -= oldest.length * 2;
    }
    return promise;
  };
}
