const { parentPort } = require('node:worker_threads');
const path = require('node:path');
const { ProjectJournal } = require('./project-journal.cjs');

const journals = new Map();
const queues = new Map();
const metadata = (journal) =>
  journal && {
    state: journal.state,
    projectUuid: journal.projectUuid,
    lastCheckoutChangedUids: journal.lastCheckoutChangedUids,
    lastCheckoutTextureChanged: journal.lastCheckoutTextureChanged
  };
const methods = new Set([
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
  'finishHistoryImport',
  'historyGraph',
  'setHistoryMark',
  'pruneHistoryBranch',
  'uvRemapFile'
]);
async function respond({ request, journalId, directory, method, args }) {
  const existing = journals.get(journalId);
  try {
    if (method === 'dispose') {
      await journals.get(journalId)?.dispose();
      journals.delete(journalId);
      parentPort.postMessage({ request, result: null });
      return;
    }
    let journal = journals.get(journalId),
      result;
    if (method === 'fromArchive') {
      if (journal) throw new Error('不能向已打开的工作记录重新导入归档');
      const entries = args[1] && new Map([...args[1]].map(([key, bytes]) => [key, Buffer.from(bytes)]));
      journal = await ProjectJournal.fromArchive(
        Buffer.from(args[0]),
        directory,
        entries,
        (value, label) => parentPort.postMessage({ request, progress: { value, label } }),
        args[2] || {},
        (progress) => parentPort.postMessage({ historyProgress: { directory, ...progress } })
      );
      journals.set(journalId, journal);
    } else {
      if (!methods.has(method)) throw new Error('Unknown journal worker operation');
      if (!journal) {
        journal = new ProjectJournal(directory);
        journal.onHistoryProgress = (progress) =>
          parentPort.postMessage({ historyProgress: { directory, ...progress } });
        journals.set(journalId, journal);
        if (!['load', 'initialize'].includes(method)) await journal.load();
      }
      result = await journal[method](...args);
      if (result === journal) result = null;
    }
    parentPort.postMessage({ request, result, metadata: metadata(journal) });
  } catch (error) {
    if (['initialize', 'load'].includes(method) || (method === 'fromArchive' && !existing)) {
      const failed = journals.get(journalId);
      await failed?.dispose().catch(() => {});
      journals.delete(journalId);
    }
    parentPort.postMessage({
      request,
      metadata: metadata(journals.get(journalId)),
      error: { message: error.message, code: error.code, stack: error.stack }
    });
  }
}
// Async message handlers otherwise overlap: content/load can observe half of
// a commit, or a second load can replace a live background import. Queue by
// directory as well as handling reads/disposal, even for two wrapper objects.
parentPort.on('message', (message) => {
  const directory = path.resolve(message.directory);
  const key = process.platform === 'win32' ? directory.toLowerCase() : directory;
  const previous = queues.get(key) || Promise.resolve();
  const task = previous.catch(() => {}).then(() => respond(message));
  queues.set(key, task);
  void task
    .finally(() => {
      if (queues.get(key) === task) queues.delete(key);
    })
    .catch(() => {});
});
