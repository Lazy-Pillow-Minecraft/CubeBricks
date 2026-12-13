const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const mainFile = path.join(__dirname, '../../../electron/main.cjs');
const mainRequire = createRequire(mainFile);

async function application(root, options = {}) {
  const handlers = new Map();
  let closed = false;
  const profile = path.join(root, 'profile');
  await fs.mkdir(profile, { recursive: true });
  const electron = {
    app: {
      getPath: (name) => (name === 'userData' ? profile : root),
      requestSingleInstanceLock: () => true,
      commandLine: { appendSwitch() {} },
      once() {},
      on() {},
      whenReady: () => ({ then() {} })
    },
    BrowserWindow: {
      getAllWindows: () => [],
      fromWebContents: () => ({
        approveProjectClose() {
          closed = true;
        },
        isDestroyed: () => false,
        isFocused: () => options.focused !== false,
        getContentBounds: () => options.contentBounds || { x: 100, y: 200 }
      })
    },
    screen: { getCursorScreenPoint: () => options.cursorPoint || { x: 125, y: 235 } },
    dialog: {
      showOpenDialog: async () => ({
        canceled: !options.openFile,
        filePaths: options.openFile ? [options.openFile] : []
      }),
      showSaveDialog: async () => ({ canceled: !options.saveFile, filePath: options.saveFile || null }),
      showMessageBox: async (data) => {
        options.messages?.push(data);
        return { response: options.choice ?? 0, checkboxChecked: options.keepHistory !== false };
      }
    },
    ipcMain: { handle: (name, handler) => handlers.set(name, handler) }
  };
  const context = vm.createContext({
    require: (name) => (name === 'electron' ? electron : mainRequire(name)),
    __dirname: path.dirname(mainFile),
    process,
    Buffer,
    structuredClone,
    console,
    setTimeout
  });
  const loadMain = vm.compileFunction(
    `${await fs.readFile(mainFile, 'utf8')}\nreturn {\n  journalCount: () => journals.size,\n  release: () => journalOwnership.releaseAll()\n};`,
    [],
    { parsingContext: context, filename: mainFile }
  );
  const main = loadMain();
  const sender = {
    session: {
      flushStorageData() {
        options.storageFlushes = (options.storageFlushes || 0) + 1;
      }
    },
    isDestroyed: () => false,
    once() {},
    removeListener() {},
    send(channel, request) {
      if (channel !== 'app:prompt-request') return;
      options.messages?.push(request.options);
      queueMicrotask(() =>
        handlers.get('app:prompt-response')(
          { sender },
          {
            id: request.id,
            index: options.choice ?? 0,
            checked: options.keepHistory !== false
          }
        )
      );
    }
  };
  return {
    call: (name, payload) => handlers.get(name)({ sender }, payload),
    journalCount: main.journalCount,
    isClosed: () => closed,
    release: main.release
  };
}

test('closed project journals release memory and ownership while preserving workspace files and undo', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-release-test-'));
  const app = await application(root);
  const ids = Array.from({ length: 6 }, (_, i) => `project_12345678-1234-1234-1234-${String(i).padStart(12, '0')}`);
  const content = (name) => JSON.stringify({ name, elements: [], groups: [], textures: [], outliner: [] });
  try {
    for (const id of ids) {
      await app.call('project:journal-init', { journalId: id, content: content('before') });
      await app.call('project:journal-commit', {
        journalId: id,
        content: content('after'),
        operationId: 'core.element.property'
      });
      await app.call('project:journal-save', { journalId: id });
      assert.equal(app.journalCount(), 1);
      assert.equal(await app.call('project:journal-release', { journalId: id }), true);
      assert.equal(app.journalCount(), 0, 'a closed tab leaves no cached project journal');
    }
    const projects = await app.call('project:list-workspace', { includeCovers: false });
    assert.equal(
      projects.filter((project) => ids.includes(project.journalId)).length,
      ids.length,
      'release never deletes catalog entries'
    );
    const other = await application(root);
    try {
      const reopened = await other.call('project:journal-recover', { journalId: ids[0] });
      assert.equal(JSON.parse(reopened.content).name, 'after', 'another instance can acquire the released project');
      const undo = await other.call('project:journal-checkout', { journalId: ids[0], direction: 'undo' });
      assert.equal(JSON.parse(undo.content).name, 'before', 'full history survives memory release');
      await other.call('project:journal-release', { journalId: ids[0] });
    } finally {
      await other.release();
    }
    const reopening = await app.call('project:journal-recover', { journalId: ids[1] });
    assert.equal(JSON.parse(reopening.content).name, 'after');
    const release = app.call('project:journal-release', { journalId: ids[1] });
    await app.call('app:confirm-close', {});
    await release;
    assert.equal(app.journalCount(), 0, 'window closure drains any in-flight tab release');
    assert.equal(app.isClosed(), true);
  } finally {
    await app.release();
    assert.equal(path.dirname(root), path.resolve(__dirname, '../../..'));
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('appearance writes finish before closing and survive a new application instance', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.appearance-ipc-test-'));
  const options = {};
  const app = await application(root, options);
  try {
    assert.equal(await app.call('appearance:read'), null);
    const write = app.call('appearance:write', { preset: 'violet-blocks', mode: 'dark' });
    await app.call('app:confirm-close', {});
    await write;
    assert.equal(app.isClosed(), true);
    assert.equal(options.storageFlushes, 1);
    const reopened = await application(root);
    const saved = await reopened.call('appearance:read');
    assert.equal(saved.preset, 'violet-blocks');
    assert.equal(saved.mode, 'dark');
    await reopened.release();
  } finally {
    await app.release();
    assert.equal(path.dirname(root), path.resolve(__dirname, '../../..'));
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('dock layout writes finish on close and are restored by a fresh application instance', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.dock-layout-ipc-test-'));
  const app = await application(root);
  try {
    const layout = {
      version: 1,
      updatedAt: 123,
      zones: { left: true, right: false, bottom: true },
      layout: {
        texture: { dock: 'floating', order: 0, x: 430, y: 180, width: 360, height: 420, collapsed: false },
        inspector: {
          dock: 'right',
          order: 0,
          x: 80,
          y: 110,
          width: 292,
          height: 340,
          stackId: 'dock-stack-test',
          stackOrder: 1,
          stackActive: true
        }
      }
    };
    assert.equal(await app.call('dock-layout:read'), null);
    const write = app.call('dock-layout:write', layout);
    await app.call('app:confirm-close', {});
    await write;
    assert.equal(app.isClosed(), true);
    const reopened = await application(root);
    assert.deepEqual(await reopened.call('dock-layout:read'), layout);
    await reopened.release();
  } finally {
    await app.release();
    assert.equal(path.dirname(root), path.resolve(__dirname, '../../..'));
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('native cursor position is returned in the focused window client coordinates', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.cursor-ipc-test-'));
  const app = await application(root);
  try {
    const point = app.call('app:cursor-client-point');
    assert.equal(point.x, 25);
    assert.equal(point.y, 35);
    assert.ok(point.mainDurationMs >= 0);
    assert.ok(app.call('app:perf-start').startedAt > 0);
    await new Promise((resolve) => setTimeout(resolve, 25));
    const profile = app.call('app:perf-stop');
    assert.ok(profile.endedAt >= profile.startedAt);
    assert.ok(profile.cpuMs >= 0);
  } finally {
    await app.release();
    assert.equal(path.dirname(root), path.resolve(__dirname, '../../..'));
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('a supplied cbmodel path opens directly and its home cover stays outside the archive', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-cover-test-'));
  const app = await application(root);
  const id = 'project_12345678-1234-1234-1234-123456789077';
  const filePath = path.join(root, 'cover.cbmodel');
  const content = JSON.stringify({ name: 'cover-test', elements: [], groups: [], textures: [], outliner: [] });
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  try {
    await app.call('project:journal-init', { journalId: id, content });
    await app.call('project:cover-save', { journalId: id, dataUrl: `data:image/png;base64,${png}` });
    const listing = await app.call('project:list-workspace');
    assert.ok(listing.find((project) => project.journalId === id)?.cover?.startsWith('data:image/png;base64,'));
    assert.equal(
      (await app.call('project:list-workspace', { includeCovers: false })).find((project) => project.journalId === id)
        ?.cover,
      null
    );
    assert.equal(await app.call('project:cover-get', { journalId: id }), `data:image/png;base64,${png}`);
    await app.call('project:save', { journalId: id, filePath, content });
    const opened = await app.call('project:open', { filePath });
    assert.equal(opened.journalId, id);
    const { unpackArchive } = require('../../../electron/journal/archive-codec.cjs');
    assert.ok(![...unpackArchive(await fs.readFile(filePath)).keys()].some((name) => name.includes('cover')));
    // Empty captures preserve the existing cover; only project deletion removes it.
    assert.equal(await app.call('project:cover-save', { journalId: id, dataUrl: null }), false);
    assert.equal(
      (await app.call('project:list-workspace')).find((project) => project.journalId === id).cover,
      `data:image/png;base64,${png}`
    );
    assert.equal(await app.call('project:journal-discard', { journalId: id }), false);
    await app.call('project:delete-workspace', { journalId: id });
    assert.equal(
      await app.call('project:cover-save', { journalId: id, dataUrl: `data:image/png;base64,${png}` }),
      false
    );
    await assert.rejects(fs.stat(path.join(root, 'profile', 'project-covers', `${id}.png`)), { code: 'ENOENT' });
  } finally {
    await app.release();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('Molang preview settings survive a desktop save and fresh application instance', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.preview-setting-ipc-test-'));
  const apps = [],
    id = 'project_12345678-1234-1234-1234-123456789078';
  const filePath = path.join(root, 'preview.cbmodel');
  const content = JSON.stringify({
    name: 'preview',
    elements: [],
    groups: [],
    textures: [],
    formatData: {},
    outliner: []
  });
  try {
    const first = await application(root);
    apps.push(first);
    await first.call('project:journal-init', { journalId: id, content });
    const settings = await first.call('project:journal-settings', { journalId: id, animationMolangPreview: true });
    assert.equal(settings.animationMolangPreview, true);
    await first.call('project:save', { journalId: id, filePath, content });
    await first.release();
    const second = await application(root);
    apps.push(second);
    const opened = await second.call('project:open', { filePath });
    assert.equal(JSON.parse(opened.content).formatData.animationMolangPreview, true);
  } finally {
    await Promise.all(apps.map((app) => app.release()));
    assert.equal(path.dirname(root), path.resolve(__dirname, '../../..'));
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('saved retention survives reopen and rejects a stale automatic-discard request', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.retention-ipc-test-'));
  const apps = [];
  const id = 'project_12345678-1234-1234-1234-123456789066';
  const content = (x) =>
    JSON.stringify({
      name: 'saved',
      elements: [{ uid: 'cube_a', type: 'cube', position: [x, 0, 0] }],
      groups: [],
      textures: [],
      outliner: ['cube_a']
    });
  try {
    const first = await application(root);
    apps.push(first);
    await first.call('project:journal-init', { journalId: id, content: content(0) });
    await first.call('project:journal-save', { journalId: id });
    await first.call('project:journal-commit', {
      journalId: id,
      content: content(3),
      operationId: 'core.element.move'
    });
    assert.equal(await first.call('project:journal-discard', { journalId: id }), false);
    await first.call('app:confirm-close', { retained: [], discarded: [id] });
    const second = await application(root);
    apps.push(second);
    const restored = await second.call('project:journal-recover', { journalId: id });
    assert.equal(restored.persistent, true);
    assert.equal(JSON.parse(restored.content).elements[0].position[0], 3);
    const temporary = 'project_12345678-1234-1234-1234-123456789067';
    await second.call('project:journal-init', { journalId: temporary, content: content(0) });
    assert.equal(
      await second.call('project:journal-discard', { journalId: temporary }),
      true,
      'explicitly discarded never-saved projects can still be removed'
    );
  } finally {
    await Promise.all(apps.map((app) => app.release()));
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('cbmodel export offers full history or current-state snapshot without truncating the working journal', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-export-choice-test-'));
  const apps = [];
  const { ProjectJournal } = require('../../../electron/journal/project-journal.cjs');
  const id = 'project_12345678-1234-1234-1234-123456789099';
  const content = (x) =>
    JSON.stringify({
      name: 'export-choice',
      elements: [{ uid: 'cube_a', type: 'cube', position: [x, 0, 0] }],
      groups: [],
      textures: [],
      outliner: ['cube_a']
    });
  try {
    const messages = [];
    const snapshotPath = path.join(root, 'snapshot.cbmodel');
    const fullPath = path.join(root, 'full.cbmodel');
    const options = { saveFile: snapshotPath, keepHistory: false, messages };
    const app = await application(root, options);
    apps.push(app);
    await app.call('project:journal-init', { journalId: id, content: content(0) });
    await app.call('project:journal-commit', { journalId: id, content: content(1), operationId: 'core.element.move' });
    assert.equal(
      (
        await app.call('project:export', {
          journalId: id,
          filePath: snapshotPath,
          includeHistory: false
        })
      ).requiresContent,
      true,
      'cbmodel export waits for the selected format before requesting model content'
    );
    await assert.rejects(fs.stat(snapshotPath), { code: 'ENOENT' });
    const bbPath = path.join(root, 'deferred.bbmodel');
    assert.equal((await app.call('project:export', { journalId: id, filePath: bbPath })).requiresContent, true);
    await assert.rejects(fs.stat(bbPath), { code: 'ENOENT' });
    await app.call('project:export', {
      journalId: id,
      name: 'export-choice',
      cbmodelContent: content(1),
      bbmodelContent: '{}',
      includeHistory: false
    });
    const snapshot = await ProjectJournal.fromArchive(await fs.readFile(snapshotPath), path.join(root, 'snapshot'));
    assert.equal(snapshot.state.activeHead, 1);
    assert.equal(JSON.parse(await snapshot.content()).elements[0].position[0], 1);
    assert.equal((await app.call('project:journal-state', { journalId: id })).activeHead, 2);
    options.saveFile = fullPath;
    options.keepHistory = true;
    await app.call('project:export', {
      journalId: id,
      name: 'export-choice',
      cbmodelContent: content(1),
      bbmodelContent: '{}',
      includeHistory: true
    });
    const full = await ProjectJournal.fromArchive(await fs.readFile(fullPath), path.join(root, 'full'));
    assert.equal(full.state.activeHead, 2);
    assert.equal(JSON.parse((await full.navigate('undo')).content).elements[0].position[0], 0);
    assert.equal(messages.length, 0, 'the export choice is handled by the renderer');
  } finally {
    await Promise.all(apps.map((app) => app.release()));
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('opening the saved file still reuses a working copy after its saved ancestor was capped away', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-capped-open-test-'));
  const apps = [];
  const { ProjectJournal } = require('../../../electron/journal/project-journal.cjs');
  const content = (x) =>
    JSON.stringify({
      name: 'capped-open',
      elements: [{ uid: 'cube_a', type: 'cube', position: [x, 0, 0] }],
      groups: [],
      textures: [],
      outliner: ['cube_a']
    });
  try {
    const archive = path.join(root, 'model.cbmodel');
    const source = await new ProjectJournal(path.join(root, 'source')).initialize(content(0));
    await source.archive(archive);
    const app = await application(root, { openFile: archive });
    apps.push(app);
    const opened = await app.call('project:open');
    await app.call('project:journal-commit', {
      journalId: opened.journalId,
      content: content(1),
      operationId: 'core.element.move',
      historyLimit: 0
    });
    const reopened = await app.call('project:open');
    assert.equal(reopened.journalId, opened.journalId);
    assert.equal(JSON.parse(reopened.content).elements[0].position[0], 1);
  } finally {
    await Promise.all(apps.map((app) => app.release()));
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('IPC cannot recover or delete a journal already open in another application instance', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-ipc-test-'));
  const apps = [];
  const id = 'project_12345678-1234-1234-1234-123456789012';
  try {
    const first = await application(root),
      second = await application(root);
    apps.push(first, second);
    await first.call('project:journal-init', {
      journalId: id,
      content: JSON.stringify({
        name: 'test',
        elements: [{ uid: 'cube_a', type: 'cube', position: [0, 0, 0] }],
        groups: [],
        textures: [],
        outliner: ['cube_a']
      })
    });
    await assert.rejects(second.call('project:journal-recover', { journalId: id }), { code: 'JOURNAL_BUSY' });
    await assert.rejects(second.call('app:confirm-close', { discarded: [id], retained: [] }), /其他視窗/);
    assert.equal((await second.call('project:journal-list-recoverable')).length, 0);
    await first.call('app:confirm-close', { discarded: [], retained: [{ journalId: id, dirty: true, active: true }] });
    assert.equal(first.isClosed(), true);
    assert.equal((await second.call('app:retained-tabs')).length, 1);
    const recovered = await second.call('project:journal-recover', { journalId: id });
    assert.equal(JSON.parse(recovered.content).elements[0].uid, 'cube_a');
    // Changing workspace settings must not redirect a later deletion toward
    // an unrelated folder with the same session name.
    const movedRoot = path.join(root, 'different-workspace');
    await second.call('project:set-workspace-root', movedRoot);
    const decoy = path.join(movedRoot, id);
    await fs.mkdir(decoy);
    await fs.writeFile(path.join(decoy, 'keep.txt'), 'unrelated');
    await second.call('app:confirm-close', { discarded: [id], retained: [] });
    await fs.access(path.join(root, 'profile', 'working-projects', 'projects', id));
    assert.equal(await fs.readFile(path.join(decoy, 'keep.txt'), 'utf8'), 'unrelated');
  } finally {
    await Promise.all(apps.map((app) => app.release()));
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('legacy working journals move into projects while locked or conflicting folders stay intact', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-layout-test-'));
  const apps = [];
  const { ProjectJournal } = require('../../../electron/journal/project-journal.cjs');
  const { JournalOwnership } = require('../../../electron/journal/journal-ownership.cjs');
  const workspace = path.join(root, 'profile', 'working-projects');
  const movedId = 'project_11111111-1111-1111-1111-111111111111';
  const busyId = 'project_22222222-2222-2222-2222-222222222222';
  const conflictId = 'project_33333333-3333-3333-3333-333333333333';
  const owner = new JournalOwnership();
  try {
    await fs.mkdir(workspace, { recursive: true });
    for (const id of [movedId, busyId, conflictId]) {
      await new ProjectJournal(path.join(workspace, id)).initialize(
        JSON.stringify({
          name: id,
          elements: [],
          groups: [],
          textures: [],
          outliner: []
        })
      );
    }
    await fs.writeFile(path.join(workspace, `${movedId}.owner`), JSON.stringify({ pid: 99999999 }));
    await owner.acquire(path.join(workspace, busyId));
    const conflict = path.join(workspace, 'projects', conflictId);
    await fs.mkdir(conflict, { recursive: true });
    await fs.writeFile(path.join(conflict, 'keep.txt'), 'do not replace');
    const app = await application(root);
    apps.push(app);
    assert.equal(await app.call('project:workspace-root'), workspace);
    assert.ok((await fs.stat(path.join(workspace, 'projects', movedId))).isDirectory());
    await assert.rejects(fs.access(path.join(workspace, movedId)), { code: 'ENOENT' });
    assert.ok((await fs.stat(path.join(workspace, 'projects', `${movedId}.owner`))).isFile());
    assert.ok((await fs.stat(path.join(workspace, busyId))).isDirectory());
    assert.ok((await fs.stat(path.join(workspace, conflictId))).isDirectory());
    assert.equal(await fs.readFile(path.join(conflict, 'keep.txt'), 'utf8'), 'do not replace');
    assert.ok((await fs.stat(path.join(workspace, 'shapepacks'))).isDirectory());
    assert.equal(JSON.parse((await app.call('project:journal-recover', { journalId: movedId })).content).name, movedId);
  } finally {
    await owner.releaseAll();
    await Promise.all(apps.map((app) => app.release()));
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('workspace home uses its index until the user explicitly refreshes it', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-index-test-'));
  const apps = [];
  const id = 'project_44444444-4444-4444-4444-444444444444';
  try {
    const app = await application(root);
    apps.push(app);
    assert.equal((await app.call('project:list-workspace')).length, 0);
    const folder = path.join(root, 'profile', 'working-projects', 'projects', id);
    const { ProjectJournal } = require('../../../electron/journal/project-journal.cjs');
    await new ProjectJournal(folder).initialize(
      JSON.stringify({
        name: 'external',
        elements: [],
        groups: [],
        textures: [],
        outliner: []
      })
    );
    assert.equal(
      (await app.call('project:list-workspace')).length,
      0,
      'normal home navigation should not rescan every project folder'
    );
    const refreshed = await app.call('project:list-workspace', { refresh: true });
    assert.equal(refreshed.length, 1);
    assert.equal(refreshed[0].name, 'external');
  } finally {
    await Promise.all(apps.map((app) => app.release()));
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('project UUID survives archive reopening and the same file reuses its working directory', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-uuid-test-'));
  const apps = [];
  try {
    const { ProjectJournal } = require('../../../electron/journal/project-journal.cjs');
    const archive = path.join(root, 'model.cbmodel');
    const source = await new ProjectJournal(path.join(root, 'source')).initialize(
      JSON.stringify({
        name: 'model',
        elements: [{ uid: 'cube_a', type: 'cube', position: [0, 0, 0] }],
        groups: [],
        textures: [],
        outliner: ['cube_a']
      })
    );
    await source.archive(archive);
    const first = await application(root, { openFile: archive });
    apps.push(first);
    const opened = await first.call('project:open');
    assert.equal(JSON.parse(opened.content).projectUuid, source.projectUuid);
    assert.equal((await first.call('project:open')).journalId, opened.journalId);
    const changed = JSON.parse(opened.content);
    changed.elements[0].position[0] = 9;
    await first.call('project:journal-commit', {
      journalId: opened.journalId,
      content: JSON.stringify(changed),
      operationId: 'core.element.move'
    });
    const resumed = await first.call('project:open');
    assert.equal(resumed.journalId, opened.journalId);
    assert.equal(resumed.dirty, true);
    assert.equal(JSON.parse(resumed.content).elements[0].position[0], 9);
    await first.release();
    const second = await application(root, { openFile: archive });
    apps.push(second);
    assert.equal((await second.call('project:open')).journalId, opened.journalId);
    const folders = await fs.readdir(path.join(root, 'profile', 'working-projects', 'projects'), {
      withFileTypes: true
    });
    assert.equal(folders.filter((entry) => entry.isDirectory() && entry.name.startsWith('project_')).length, 1);
  } finally {
    await Promise.all(apps.map((app) => app.release()));
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('opening a newer archive preserves the previously saved working folder', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-newer-test-'));
  const apps = [];
  try {
    const { ProjectJournal } = require('../../../electron/journal/project-journal.cjs');
    const archive = path.join(root, 'model.cbmodel');
    const content = (position) =>
      JSON.stringify({
        name: 'model',
        elements: [{ uid: 'cube_a', type: 'cube', position: [position, 0, 0] }],
        groups: [],
        textures: [],
        outliner: ['cube_a']
      });
    const source = await new ProjectJournal(path.join(root, 'source')).initialize(content(0));
    await source.archive(archive);
    const first = await application(root, { openFile: archive });
    apps.push(first);
    const original = await first.call('project:open');
    await first.release();
    await source.commit(content(7), 'core.element.move');
    await source.archive(archive);
    const second = await application(root, { openFile: archive });
    apps.push(second);
    const reopened = await second.call('project:open');
    assert.notEqual(reopened.journalId, original.journalId);
    assert.equal(JSON.parse(reopened.content).projectUuid, source.projectUuid);
    assert.equal(JSON.parse(reopened.content).elements[0].position[0], 7);
    const folders = await fs.readdir(path.join(root, 'profile', 'working-projects', 'projects'), {
      withFileTypes: true
    });
    assert.equal(folders.filter((entry) => entry.isDirectory() && entry.name.startsWith('project_')).length, 2);
  } finally {
    await Promise.all(apps.map((app) => app.release()));
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('divergent history asks before replacing a working copy', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-divergent-test-'));
  const apps = [];
  try {
    const { ProjectJournal } = require('../../../electron/journal/project-journal.cjs');
    const archive = path.join(root, 'model.cbmodel');
    const messages = [];
    const options = { openFile: archive, messages, choice: 0 };
    const original = await new ProjectJournal(path.join(root, 'original')).initialize(
      JSON.stringify({
        name: 'model',
        elements: [{ uid: 'cube_a', type: 'cube', position: [0, 0, 0] }],
        groups: [],
        textures: [],
        outliner: ['cube_a']
      })
    );
    await original.archive(archive);
    const app = await application(root, options);
    apps.push(app);
    const first = await app.call('project:open');
    const divergent = await new ProjectJournal(path.join(root, 'divergent')).initialize(
      JSON.stringify({
        projectUuid: original.projectUuid,
        name: 'model',
        elements: [{ uid: 'cube_a', type: 'cube', position: [99, 0, 0] }],
        groups: [],
        textures: [],
        outliner: ['cube_a']
      })
    );
    await divergent.archive(archive);
    const separate = await app.call('project:open');
    assert.notEqual(separate.journalId, first.journalId);
    assert.equal(messages.length, 1);
    assert.equal(JSON.parse(separate.content).elements[0].position[0], 99);
    options.choice = 2;
    // Another divergent file is canceled without changing either open copy.
    const third = await new ProjectJournal(path.join(root, 'third')).initialize(
      JSON.stringify({
        projectUuid: original.projectUuid,
        name: 'model',
        elements: [{ uid: 'cube_a', type: 'cube', position: [101, 0, 0] }],
        groups: [],
        textures: [],
        outliner: ['cube_a']
      })
    );
    await third.archive(archive);
    assert.equal(await app.call('project:open'), null);
  } finally {
    await Promise.all(apps.map((app) => app.release()));
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('explicit overwrite replaces an idle divergent copy without touching the source file', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-overwrite-test-'));
  const apps = [];
  try {
    const { ProjectJournal } = require('../../../electron/journal/project-journal.cjs');
    const archive = path.join(root, 'model.cbmodel');
    const content = (uuid, position) =>
      JSON.stringify({
        projectUuid: uuid,
        name: 'model',
        elements: [{ uid: 'cube_a', type: 'cube', position: [position, 0, 0] }],
        groups: [],
        textures: [],
        outliner: ['cube_a']
      });
    const firstSource = await new ProjectJournal(path.join(root, 'first')).initialize(content(null, 0));
    await firstSource.archive(archive);
    const first = await application(root, { openFile: archive });
    apps.push(first);
    const opened = await first.call('project:open');
    await first.release();
    const replacement = await new ProjectJournal(path.join(root, 'replacement')).initialize(
      content(firstSource.projectUuid, 30)
    );
    await replacement.archive(archive);
    const second = await application(root, { openFile: archive, choice: 1 });
    apps.push(second);
    const result = await second.call('project:open');
    assert.notEqual(result.journalId, opened.journalId);
    assert.equal(JSON.parse(result.content).elements[0].position[0], 30);
    assert.equal(ProjectJournal.inspectArchive(await fs.readFile(archive)).projectUuid, firstSource.projectUuid);
    const folders = await fs.readdir(path.join(root, 'profile', 'working-projects', 'projects'), {
      withFileTypes: true
    });
    assert.equal(folders.filter((entry) => entry.isDirectory() && entry.name.startsWith('project_')).length, 1);
  } finally {
    await Promise.all(apps.map((app) => app.release()));
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('a shared transaction outside the active branch is still a divergence', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-branch-test-'));
  const apps = [];
  try {
    const { ProjectJournal } = require('../../../electron/journal/project-journal.cjs');
    const archive = path.join(root, 'model.cbmodel');
    const content = (position) =>
      JSON.stringify({
        name: 'model',
        elements: [{ uid: 'cube_a', type: 'cube', position: [position, 0, 0] }],
        groups: [],
        textures: [],
        outliner: ['cube_a']
      });
    const source = await new ProjectJournal(path.join(root, 'source')).initialize(content(0));
    await source.commit(content(1), 'core.element.move');
    await source.commit(content(2), 'core.element.move');
    await source.archive(archive);
    const messages = [];
    const app = await application(root, { openFile: archive, messages, choice: 2 });
    apps.push(app);
    const opened = await app.call('project:open');
    await app.call('project:journal-checkout', { journalId: opened.journalId, direction: 'undo' });
    await app.call('project:journal-commit', {
      journalId: opened.journalId,
      content: content(40),
      operationId: 'core.element.move'
    });
    assert.equal(await app.call('project:open'), null);
    assert.equal(messages.length, 1);
  } finally {
    await Promise.all(apps.map((app) => app.release()));
    await fs.rm(root, { recursive: true, force: true });
  }
});
