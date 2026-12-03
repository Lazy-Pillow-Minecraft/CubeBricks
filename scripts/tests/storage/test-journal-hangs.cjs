const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises'),
  path = require('node:path');
const { JournalWorkerTransport } = require('../../../electron/journal/journal-worker-transport.cjs');
const { stageJournalImport } = require('../../../electron/journal/journal-import.cjs');
const { Worker } = require('node:worker_threads');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const journal = { directory: 'test-history-directory', workerId: 'test-history' };

class FakeWorker extends EventEmitter {
  constructor(reply = false) {
    super();
    this.reply = reply;
    this.messages = [];
  }
  ref() {}
  unref() {}
  postMessage(message) {
    this.messages.push(message);
    if (this.reply)
      queueMicrotask(() =>
        this.emit('message', { request: message.request, result: 'ready', metadata: { state: { activeHead: 7 } } })
      );
  }
  terminate() {
    this.terminated = true;
    return this.join || Promise.resolve();
  }
}

test('a hung journal releases all queued callers only after its old writer has exited', { timeout: 3000 }, async () => {
  let release,
    count = 0;
  const first = new FakeWorker();
  first.join = new Promise((resolve) => {
    release = resolve;
  });
  const transport = new JournalWorkerTransport({
    createWorker: () => (++count === 1 ? first : new FakeWorker(true)),
    requestTimeoutMs: 15
  });
  const failed = Promise.allSettled([
    transport.request(journal, 'commit', []),
    transport.request(journal, 'content', [])
  ]);
  await wait(35);
  assert.equal(first.terminated, true);
  let completed = false;
  void failed.then(() => {
    completed = true;
  });
  const retry = transport.request(journal, 'content', []);
  await wait(20);
  assert.equal(completed, false, 'failure is not reported while an old writer can still run');
  assert.equal(count, 1, 'a replacement cannot overlap the old writer');
  release();
  assert(
    (await failed).every((result) => result.status === 'rejected' && result.reason.code === 'JOURNAL_WORKER_TIMEOUT')
  );
  assert.equal((await retry).result, 'ready');
  assert.equal(journal.state.activeHead, 7);
  assert.equal(transport.pending.size, 0);
  first.emit('error', Error('late old-worker failure'));
  assert.equal(
    (await transport.request(journal, 'content', [])).result,
    'ready',
    'late events cannot kill the replacement'
  );
});

test(
  'unreadable worker replies release callers and a failed termination cannot start a second writer',
  { timeout: 3000 },
  async () => {
    const first = new FakeWorker();
    first.terminate = () => Promise.reject(Error('cannot join worker'));
    let created = 0;
    const transport = new JournalWorkerTransport({
      createWorker: () => {
        created++;
        return first;
      }
    });
    const pending = assert.rejects(transport.request(journal, 'content', []), { code: 'JOURNAL_WORKER_STOP_FAILED' });
    await wait(0);
    first.emit('messageerror', Error('bad reply'));
    await pending;
    await assert.rejects(transport.request(journal, 'commit', []), { code: 'JOURNAL_WORKER_STOP_FAILED' });
    assert.equal(created, 1);
    assert.equal(transport.pending.size, 0);
  }
);

test(
  'import progress callback exceptions cannot strand successful imports or failed imports',
  { timeout: 5000 },
  async () => {
    const root = await fs.mkdtemp(path.join(path.resolve(__dirname, '../../..'), '.journal-hang-import-'));
    const previousWarn = console.warn;
    console.warn = () => {};
    try {
      for (const failure of [false, true]) {
        const entries = new Map([
          ['current_state', Buffer.from(JSON.stringify({ activeHead: 2 }))],
          ['transactions/2.json', Buffer.from(JSON.stringify({ pointers: {}, information: {} }))],
          ['transactions/1.json', Buffer.from('{}')]
        ]);
        if (failure) {
          const get = entries.get.bind(entries);
          entries.get = (name) => {
            if (name === 'transactions/1.json') throw Error('injected historical read failure');
            return get(name);
          };
        }
        const imported = await stageJournalImport(
          Buffer.from('isolated test archive'),
          path.join(root, String(failure)),
          entries,
          () => {},
          () => {
            throw Error('closed progress receiver');
          }
        );
        imported.start();
        if (failure) await assert.rejects(imported.done, /injected historical read failure/);
        else {
          await imported.done;
          assert.equal(imported.remaining.size, 0);
        }
        await imported.cancel();
      }
    } finally {
      console.warn = previousWarn;
      assert.equal(path.dirname(root), path.resolve(__dirname, '../../..'));
      await fs.rm(root, { recursive: true, force: true });
    }
  }
);

test('a timed-out pixel worker is discarded together with every queued proof', { timeout: 3000 }, async () => {
  const { createHistoryFingerprintClient } = await import('../../../src/project/history-fingerprint-client.js');
  const workers = [];
  const fingerprint = createHistoryFingerprintClient({
    available: () => true,
    timeoutMs: 15,
    createWorker: () => {
      const worker = {
        terminate() {
          this.terminated = true;
        },
        postMessage(message) {
          this.last = message;
          if (workers.length > 1)
            queueMicrotask(() => this.onmessage({ data: { id: message.id, result: 'rgba:fresh-worker' } }));
        }
      };
      workers.push(worker);
      return worker;
    }
  });
  const pending = await Promise.allSettled([
    fingerprint('data:image/png;base64,one'),
    fingerprint('data:image/png;base64,two')
  ]);
  assert(pending.every((result) => result.status === 'rejected' && /timed out/.test(result.reason.message)));
  assert.equal(workers[0].terminated, true);
  assert.equal(await fingerprint('data:image/png;base64,one'), 'rgba:fresh-worker');
  workers[0].onerror({ message: 'late error from terminated worker' });
  assert.equal(fingerprint('data:image/png;base64,one'), 'rgba:fresh-worker');
  assert.equal(workers.length, 2);
});

test('a suspended frame callback cannot keep a paint commit and undo waiting forever', { timeout: 3000 }, async () => {
  const { paintFrameOpportunity } = await import('../../../src/paint/frame-opportunity.js');
  const { trackPaintCommit, pendingPaintCommit } = await import('../../../src/paint/commit-order.js');
  const project = {};
  let canceled = 0,
    painted = false;
  const work = paintFrameOpportunity({
    requestFrame: () => 41,
    cancelFrame: (id) => {
      assert.equal(id, 41);
      canceled++;
    },
    maxWaitMs: 15
  });
  trackPaintCommit(
    project,
    work.then(() => {
      painted = true;
    })
  );
  await pendingPaintCommit(project);
  assert.equal(painted, true);
  assert.equal(canceled, 1);
  await paintFrameOpportunity({
    ownerDocument: { hidden: true },
    requestFrame() {
      throw Error('hidden window must not wait for RAF');
    }
  });
});

test('pending pixel proofs are bounded independently of the resolved-image cache', { timeout: 3000 }, async () => {
  const { createHistoryFingerprintClient } = await import('../../../src/project/history-fingerprint-client.js');
  const messages = [];
  const worker = {
    terminate() {},
    postMessage(message) {
      messages.push(message);
    }
  };
  const fingerprint = createHistoryFingerprintClient({
    available: () => true,
    maxPendingRequests: 2,
    maxPendingBytes: 256,
    createWorker: () => worker,
    timeoutMs: 1000
  });
  const one = fingerprint('data:image/png;base64,one'),
    two = fingerprint('data:image/png;base64,two');
  await assert.rejects(fingerprint('data:image/png;base64,three'), /queue is full/);
  assert.equal(messages.length, 2);
  worker.onmessage({ data: { id: messages[0].id, result: 'rgba:one' } });
  worker.onmessage({ data: { id: messages[1].id, result: 'rgba:two' } });
  await Promise.all([one, two]);
  await assert.rejects(fingerprint('data:image/png;base64,' + 'x'.repeat(256)), /queue is full/);
  const three = fingerprint('data:image/png;base64,three');
  worker.onmessage({ data: { id: messages[2].id, result: 'rgba:three' } });
  assert.equal(await three, 'rgba:three', 'settled proofs release capacity for subsequent history');
});

test(
  'terminating a real worker after a committed-but-unanswered write recovers exactly once',
  { timeout: 15000 },
  async () => {
    const workspaceRoot = path.resolve(__dirname, '../../..');
    const root = await fs.mkdtemp(path.join(workspaceRoot, '.journal-hang-worker-'));
    const workerFile = path.join(workspaceRoot, 'electron/journal/journal-worker.cjs');
    const journalFile = path.join(workspaceRoot, 'electron/journal/project-journal.cjs');
    const record = { directory: root, workerId: 'real-hang-recovery' };
    const content = (x) =>
      JSON.stringify({
        name: 'hang-recovery',
        groups: [],
        textures: [],
        elements: [{ uid: 'cube', type: 'cube', position: [x, 0, 0], size: [2, 2, 2] }]
      });
    let created = 0;
    const transport = new JournalWorkerTransport({
      requestTimeoutMs: 700,
      createWorker: () => {
        if (created++) return new Worker(workerFile);
        return new Worker(
          `
      const { ProjectJournal } = require(${JSON.stringify(journalFile)});
      const commit = ProjectJournal.prototype.commit;
      ProjectJournal.prototype.commit = async function(...args) {
        await commit.apply(this, args);
        return new Promise(() => {});
      };
      require(${JSON.stringify(workerFile)});
    `,
          { eval: true }
        );
      }
    });
    try {
      await transport.request(record, 'initialize', [content(0)]);
      const args = [content(9), 'core.element.move', 'move', [], 'lost-reply-request'];
      await assert.rejects(transport.request(record, 'commit', args), { code: 'JOURNAL_WORKER_TIMEOUT' });
      const retried = await transport.request(record, 'commit', args);
      assert.equal(retried.result.sequence, 2, 'a committed request is not recorded twice after restart');
      assert.equal(record.state.activeHead, 2);
      const undone = await transport.request(record, 'navigate', ['undo']);
      assert.equal(JSON.parse(undone.result.content).elements[0].position[0], 0);
      const redone = await transport.request(record, 'navigate', ['redo']);
      assert.equal(JSON.parse(redone.result.content).elements[0].position[0], 9);
      assert.equal((await fs.readdir(path.join(root, 'transactions'))).length, 2);
    } finally {
      await transport.request(record, 'dispose', []);
      assert.equal(path.dirname(root), workspaceRoot);
      await fs.rm(root, { recursive: true, force: true });
    }
  }
);
