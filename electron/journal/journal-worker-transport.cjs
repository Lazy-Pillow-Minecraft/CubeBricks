const { Worker } = require('node:worker_threads');
const path = require('node:path');

// A timed-out mutation has an uncertain result. Stop and join the old worker
// before rejecting its callers: a retry must load/recover disk state, never
// run beside an old writer which can still finish later.
class JournalWorkerTransport {
  constructor({
    createWorker = () => new Worker(path.join(__dirname, './journal-worker.cjs')),
    requestTimeoutMs = 120000,
    longRequestTimeoutMs = 30 * 60 * 1000
  } = {}) {
    this.createWorker = createWorker;
    this.requestTimeoutMs = requestTimeoutMs;
    this.longRequestTimeoutMs = longRequestTimeoutMs;
    this.worker = null;
    this.stopping = null;
    this.sequence = 0;
    this.pending = new Map();
    this.historyListeners = new Set();
  }
  stop(current, error, terminate = true) {
    if (current.journalStopping) return current.journalStopping;
    if (this.worker === current) this.worker = null;
    const tasks = [];
    for (const [id, task] of this.pending)
      if (task.worker === current) {
        this.pending.delete(id);
        clearTimeout(task.timer);
        tasks.push(task);
      }
    const stopped = Promise.resolve()
      .then(() => (terminate ? current.terminate() : null))
      .catch((cause) => {
        // Do not permit a replacement writer if termination itself failed.
        this.terminationFailure = new Error(`无法停止旧的历史记录任务，请保留当前模型并重启软件：${cause.message}`);
        this.terminationFailure.code = 'JOURNAL_WORKER_STOP_FAILED';
      });
    const settled = stopped.then(() => {
      for (const task of tasks) task.reject(this.terminationFailure || error);
    });
    current.journalStopping = settled;
    this.stopping = settled;
    void settled.then(() => {
      if (this.stopping === settled) this.stopping = null;
    });
    return settled;
  }
  arm(id, task) {
    clearTimeout(task.timer);
    task.timer = setTimeout(() => {
      if (this.pending.get(id) !== task) return;
      const error = new Error(
        `历史记录后台任务无响应（${task.method}），已停止该任务；请重试以恢复工作记录。当前模型仍保留在窗口内。`
      );
      error.code = 'JOURNAL_WORKER_TIMEOUT';
      void this.stop(task.worker, error);
    }, task.timeout);
    task.timer.unref?.();
  }
  ensureWorker() {
    if (this.worker) return this.worker;
    const current = (this.worker = this.createWorker());
    current.on('message', (response) => {
      if (current.journalStopping) return;
      if (response.historyProgress) {
        for (const [id, task] of this.pending)
          if (task.worker === current && task.journal.directory === response.historyProgress.directory)
            this.arm(id, task);
        for (const listener of this.historyListeners) {
          try {
            listener(response.historyProgress);
          } catch (error) {
            console.warn('History progress listener failed', error);
          }
        }
        return;
      }
      const task = this.pending.get(response.request);
      if (!task || task.worker !== current) return;
      if (response.progress) {
        this.arm(response.request, task);
        try {
          task.onProgress?.(response.progress.value, response.progress.label);
        } catch {
          task.onProgress = null;
        }
        return;
      }
      this.pending.delete(response.request);
      clearTimeout(task.timer);
      if (!this.pending.size) current.unref();
      if (response.metadata) Object.assign(task.journal, response.metadata);
      if (response.error) {
        const error = new Error(response.error.message);
        if (response.error.code) error.code = response.error.code;
        error.stack = response.error.stack || error.stack;
        task.reject(error);
      } else task.resolve(response);
    });
    current.on('error', (error) => {
      void this.stop(current, error);
    });
    current.on('messageerror', (error) => {
      void this.stop(current, error);
    });
    current.on('exit', (code) => {
      void this.stop(current, new Error(`项目记录工作线程已结束 (${code})`), false);
    });
    current.unref();
    return current;
  }
  async request(journal, method, args, onProgress) {
    await this.stopping;
    if (this.terminationFailure) throw this.terminationFailure;
    const current = this.ensureWorker(),
      request = ++this.sequence;
    return new Promise((resolve, reject) => {
      // Compression can intentionally be slow. Opening/import completion and
      // disposal retain the normal inactivity deadline; import progress renews
      // it while files are actually advancing.
      const long = method === 'archive';
      const task = {
        worker: current,
        journal,
        method,
        resolve,
        reject,
        onProgress,
        timeout: long ? this.longRequestTimeoutMs : this.requestTimeoutMs
      };
      this.pending.set(request, task);
      this.arm(request, task);
      current.ref();
      try {
        current.postMessage({ request, journalId: journal.workerId, directory: journal.directory, method, args });
      } catch (error) {
        this.pending.delete(request);
        clearTimeout(task.timer);
        if (!this.pending.size) current.unref();
        reject(error);
      }
    });
  }
}
module.exports = { JournalWorkerTransport };
