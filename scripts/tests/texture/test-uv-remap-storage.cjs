const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { ProjectJournal } = require('../../../electron/journal/project-journal.cjs');
const { registerUvRemapTools } = require('../../../electron/io/uv-remap-tools.cjs');
const { encodePng } = require('../../../electron/journal/texture-delta.cjs');

const model = (x) =>
  JSON.stringify({
    name: 'uv-test',
    formatVersion: 3,
    groups: [],
    outliner: ['cube'],
    elements: [{ uid: 'cube', type: 'cube', position: [x, 0, 0] }],
    textures: []
  });
const record = () => ({
  format: 'cubebricks-uv-remap',
  version: 1,
  sourceTextures: [{ uid: 'old', width: 4, height: 4 }],
  targetTextures: [{ uid: 'new', width: 4, height: 4 }],
  changes: [
    {
      key: 'cube:north',
      before: {
        textureUid: 'old',
        slots: [
          [0, 0],
          [4, 0],
          [0, 4],
          [4, 4]
        ]
      },
      after: {
        textureUid: 'new',
        slots: [
          [0, 0],
          [4, 0],
          [0, 4],
          [4, 4]
        ]
      }
    }
  ],
  added: [],
  removed: []
});
async function directory(t) {
  const parent = path.resolve(__dirname, '../../../.tmp');
  await fs.mkdir(parent, { recursive: true });
  const root = await fs.mkdtemp(path.join(parent, 'uv-remap-'));
  assert.equal(path.dirname(root), parent);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

test('UV files and history links commit together, survive retries, undo and archive exports', async (t) => {
  const root = await directory(t),
    journal = await new ProjectJournal(path.join(root, 'working')).initialize(model(0));
  const first = await journal.commit(
    model(1),
    'core.texture.generate',
    'Generate template',
    [],
    'uv-request',
    record()
  );
  const file = await journal.uvRemapFile(first.sequence);
  const saved = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(saved.projectUuid, journal.projectUuid);
  assert.deepEqual(saved.history, { sequence: 2, parent: 1 });
  assert.equal(
    (await journal.historyGraph()).nodes.find((node) => node.sequence === first.sequence).uvRemap.file,
    path.relative(journal.directory, file).replace(/\\/g, '/')
  );
  await journal.commit(model(1), 'core.texture.generate', 'Generate template', [], 'uv-request', record());
  assert.deepEqual(
    await fs.readdir(journal.file('uv_remaps')),
    [path.basename(file)],
    'IPC retry creates only one UV mapping'
  );
  await journal.checkout(1);
  assert.equal(
    await fs.readFile(file, 'utf8'),
    JSON.stringify(saved, null, 2),
    'undo leaves the independent mapping file intact'
  );
  await journal.checkout(2);
  for (const includeHistory of [true, false]) {
    const output = path.join(root, `archive-${includeHistory}.cbmodel`);
    await journal.archive(output, { includeHistory, markSaved: false });
    const reopened = await ProjectJournal.fromArchive(
      await fs.readFile(output),
      path.join(root, `import-${includeHistory}`)
    );
    const oldFile = await reopened.uvRemapFile(reopened.state.activeHead),
      oldContents = await fs.readFile(oldFile, 'utf8');
    assert.equal(JSON.parse(oldContents).changes.length, 1);
    const next = await reopened.commit(model(3), 'core.texture.generate', 'Generate template', [], 'new-uv', record());
    assert.notEqual(
      await reopened.uvRemapFile(next.sequence),
      oldFile,
      'restarted history numbering never reuses an old UV filename'
    );
    assert.equal(await fs.readFile(oldFile, 'utf8'), oldContents);
    assert.equal((await fs.readdir(reopened.file('uv_remaps'))).length, 2);
    await reopened.dispose();
  }
  await journal.commit(model(2), 'core.element.property');
  await journal.pruneHistoryBranch(2, { single: true });
  assert.equal(
    JSON.parse(await fs.readFile(file, 'utf8')).history.sequence,
    2,
    'history cleanup never deletes reusable UV records'
  );
  await assert.rejects(journal.uvRemapFile('../outside'));
  await journal.dispose();
});

test('invalid UV payloads do not start a journal transaction', async (t) => {
  const root = await directory(t),
    journal = await new ProjectJournal(path.join(root, 'working')).initialize(model(0));
  await assert.rejects(journal.commit(model(1), 'core.texture.generate', '', [], null, { format: 'bad' }));
  assert.equal((await new ProjectJournal(path.join(root, 'working')).load()).state.activeHead, 1);
  assert.equal(JSON.parse(await fs.readFile(journal.file('current_state'), 'utf8')).status, 'complete');
  await journal.dispose();
});

test('batch export grants are window-scoped and preserve existing files', async (t) => {
  const root = await directory(t),
    handlers = new Map(),
    sender = new EventEmitter();
  sender.id = 17;
  registerUvRemapTools({
    handleIpc: (name, handler) => handlers.set(name, handler),
    openFileDialog: async () => ({ canceled: false, filePaths: [root] })
  });
  const event = { sender },
    job = await handlers.get('uv-remap:begin-export')(event);
  const dataUrl = encodePng({ width: 1, height: 1, rgba: Buffer.from([12, 34, 56, 255]) });
  const write = (payload) => handlers.get('uv-remap:write-image')(event, { id: job.id, dataUrl, ...payload });
  assert.equal(await write({ name: 'texture.png' }), 'texture.png');
  assert.equal(await write({ name: 'texture.png' }), 'texture-2.png');
  const sanitized = await write({ name: '../../outside.png' });
  assert.equal(path.dirname(path.resolve(root, sanitized)), root);
  await assert.rejects(handlers.get('uv-remap:write-image')({ sender: { id: 99 } }, { id: job.id, dataUrl }));
  await assert.rejects(write({ dataUrl: 'data:image/png;base64,YmFk' }));
  handlers.get('uv-remap:end-export')(event, job.id);
  assert.equal(sender.listenerCount('destroyed'), 0);
  await assert.rejects(write({ name: 'late.png' }));
});
