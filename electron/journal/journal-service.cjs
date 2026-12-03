const { randomUUID } = require('node:crypto');
const { ProjectJournal } = require('./project-journal.cjs');
const { JournalWorkerTransport } = require('./journal-worker-transport.cjs');

const transport = new JournalWorkerTransport();

class WorkerProjectJournal {
  constructor(directory) {
    this.directory = directory;
    this.workerId = randomUUID();
    this.state = null;
  }
  async call(method, args = [], onProgress = null) {
    const response = await transport.request(this, method, args, onProgress);
    return ['initialize', 'load', 'fromArchive'].includes(method) ? this : response.result;
  }
  static inspectArchive(...args) {
    return ProjectJournal.inspectArchive(...args);
  }
  static historySignature(...args) {
    return ProjectJournal.historySignature(...args);
  }
  static fromArchive(bytes, directory, entries = null, onProgress = null, options = {}) {
    return new WorkerProjectJournal(directory).call('fromArchive', [bytes, entries, options], onProgress);
  }
}
for (const method of [
  'initialize',
  'load',
  'ensureReady',
  'commit',
  'content',
  'checkout',
  'navigate',
  'compactHistory',
  'setHistoryLimit',
  'setMolangPreview',
  'archive',
  'dispose',
  'finishHistoryImport',
  'historyGraph',
  'setHistoryMark',
  'pruneHistoryBranch',
  'uvRemapFile'
]) {
  WorkerProjectJournal.prototype[method] = function (...args) {
    return this.call(method, args);
  };
}
module.exports = {
  WorkerProjectJournal,
  onHistoryProgress(listener) {
    transport.historyListeners.add(listener);
    return () => transport.historyListeners.delete(listener);
  }
};
