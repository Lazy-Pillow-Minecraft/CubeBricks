const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { captureUvLayout, compareUvLayouts, isUvRemapOperation } = require('../../../src/texture/uv/uv-remap-record.js');
const source = fs.readFileSync(path.join(__dirname, '../../../src/app.js'), 'utf8');
const journalSource = fs.readFileSync(path.join(__dirname, '../../../src/project/journal-controller.js'), 'utf8');
const fileSource = fs.readFileSync(path.join(__dirname, '../../../src/project/file-controller.js'), 'utf8');
const faceDropSource = fs.readFileSync(path.join(__dirname, '../../../src/texture/uv/face-drop-controller.js'), 'utf8');

test('a transient journal failure recovers all captured operations in order before history opens', async () => {
  const snapshot = { sequence: null };
  const tab = {
    id: 'project_a',
    journalId: 'project_a',
    journalPending: 'core.texture.brush',
    journalReady: Promise.resolve(),
    session: {
      project: { historyLimit: null, serialize: () => JSON.stringify({ elements: [], groups: [] }) },
      textureGroups: [],
      textureAssets: []
    },
    recentModelHistory: {
      trim() {},
      push() {
        return snapshot;
      },
      reset() {}
    }
  };
  const calls = [],
    toastMessages = [];
  let available = false,
    requestNumber = 0,
    sequence = 1;
  const context = vm.createContext({
    Map,
    Promise,
    JSON,
    structuredClone,
    crypto: { randomUUID: () => `request-${++requestNumber}` },
    performanceMonitor: { enabled: false },
    journalTimers: new Map(),
    PIXEL_HISTORY_OPS: new Set(['core.texture.brush']),
    state: {},
    projectTabsController: { activeId: tab.id },
    projectTabById: () => tab,
    requireOperation: (id) => id,
    configRegistry: { get: () => 20 },
    ConfigKey: { HISTORY_LIMIT: 'historyLimit' },
    serializableTextureAssets: async (assets) => assets,
    serializeCbmodel: (_textures, model) => JSON.stringify(model),
    operationDefinition: (id) => ({ label: id }),
    operationIndex: () => [],
    syncActiveProjectTab() {},
    scheduleProjectCover() {},
    clearTimeout() {},
    setTimeout() {
      return 1;
    },
    CustomEvent: class {
      constructor(type) {
        this.type = type;
      }
    },
    toast: (message) => toastMessages.push(message),
    window: {
      dispatchEvent() {},
      cubeBricksDesktop: {
        commitProjectJournal: async (payload) => {
          calls.push(payload.requestId);
          if (!available) throw new Error('temporary disk failure');
          return { changed: true, sequence: ++sequence };
        },
        projectHistoryGraph: async () => ({ current: sequence, nodes: [] })
      }
    }
  });
  install(context, ['recoverFailedJournalWrite', 'flushProjectJournal', 'getProjectHistoryGraph']);
  assert.equal(await context.flushProjectJournal(tab), null);
  assert.equal(tab.journalFailedWrites.length, 1);
  assert.equal(tab.journalPending, null, 'the captured operation owns recovery');
  tab.journalPending = 'core.texture.brush';
  assert.equal(await context.flushProjectJournal(tab), null);
  assert.equal(tab.journalFailedWrites.length, 2);
  available = true;
  const graph = await context.getProjectHistoryGraph();
  assert.equal(graph.current, 3);
  assert.deepEqual(calls, ['request-1', 'request-1', 'request-1', 'request-1', 'request-1', 'request-2']);
  assert.equal(tab.journalFailedWrites.length, 0);
  assert.equal(snapshot.sequence, 3);
  assert.ok(toastMessages.some((message) => message.includes('temporary disk failure')));
});

test('failed paint work remains observable while subsequent gestures can continue', async () => {
  const { trackPaintCommit, pendingPaintCommit, consumePaintCommitError } = await import(
    '../../../src/paint/commit-order.js'
  );
  const project = {};
  const error = new Error('paint failed');
  const previousLog = console.error;
  console.error = () => {};
  try {
    await assert.rejects(trackPaintCommit(project, Promise.reject(error)), /paint failed/);
    await pendingPaintCommit(project);
    assert.equal(consumePaintCommitError(project), error);
    await trackPaintCommit(project, Promise.resolve());
    assert.equal(consumePaintCommitError(project), null);
  } finally {
    console.error = previousLog;
  }
});

function install(context, names) {
  Object.assign(context, { captureUvLayout, compareUvLayouts, isUvRemapOperation });
  context.CustomEvent ||= CustomEvent;
  if (context.window) context.window.dispatchEvent ||= () => {};
  for (const name of names) {
    // These fixtures evaluate individual controller functions with injected
    // dependencies. Match the closing brace at the declaration's indentation.
    const expression = new RegExp(
      `^([ \\t]*)(?:async )?function ${name}\\((?:[^\\r\\n]*\\) *\\{[^\\r\\n]*\\}$|[\\s\\S]*?^\\1\\})`,
      'm'
    );
    const match =
      journalSource.match(expression) ||
      fileSource.match(expression) ||
      faceDropSource.match(expression) ||
      source.match(expression);
    assert.ok(match, `missing function ${name}`);
    vm.runInContext(match[0], context);
  }
}

function setup() {
  class Project {
    constructor(data) {
      Object.assign(this, { formatData: {} }, data);
    }
    getNode(uid) {
      return this.elements.find((node) => node.uid === uid);
    }
  }
  const session = (number) => ({
    project: new Project({ elements: [{ uid: 'cube', position: [number, 0, 0] }] }),
    selectedUids: new Set(['cube']),
    selectedUid: 'cube',
    textureAssets: [],
    textureGroups: [],
    selectedCurveNodeIndex: null
  });
  const tabs = ['a', 'b'].map((id, index) => ({ id, journalId: id, session: session(index + 10) }));
  const state = { ...tabs[0].session };
  let finish;
  const context = vm.createContext({
    structuredClone,
    Set,
    Map,
    Promise,
    JSON,
    setTimeout,
    clearTimeout,
    palettesForCbmodel: (rows) => rows || [],
    paletteRows: [],
    pendingPaintCommit: () => null,
    consumePaintCommitError: () => null,
    finishActivePaintGesture() {},
    performanceMonitor: { enabled: false, record() {} },
    state,
    projectTabs: tabs,
    activeProjectTabId: 'a',
    suppressJournalRecording: false,
    subdivisionSession: null,
    PROJECT_SESSION_KEYS: Object.keys(state),
    CubeBricksProject: Project,
    isBezierElement: () => false,
    textureUid: (asset) => asset.uuid,
    normalizeTextureLayers: (asset) => structuredClone(asset.layers || []),
    releaseTextureRasters() {},
    releaseTextureSources() {},
    projectTabById: (id) => tabs.find((tab) => tab.id === id),
    flushProjectJournal: async () => {},
    syncActiveProjectTab() {
      tabs.find((tab) => tab.id === context.activeProjectTabId).session = { ...state };
    },
    toast() {},
    renderProjectTabs() {},
    restoreProjectTextureView() {},
    renderAll() {},
    scheduleProjectJournal() {},
    clearSubdivisionSession() {
      context.subdivisionSession = null;
    },
    markDirty(value, options) {
      assert.equal(options.constrain, false);
    },
    window: {
      cubeBricksDesktop: {
        projectJournalState: async () => ({ activeHead: 10 }),
        checkoutProjectJournal: (payload) =>
          payload.sequence
            ? Promise.resolve(result(payload.sequence))
            : new Promise((resolve) => {
                finish = resolve;
              })
      }
    }
  });
  context.projectTabsController = {
    tabs,
    get activeId() {
      return context.activeProjectTabId;
    }
  };
  context.RecentModelHistory = class {
    reset() {}
  };
  install(context, ['restoredProjectSession', 'applyJournalModel', 'navigateProjectJournal', 'serializeCbmodel']);
  return { context, tabs, state, finish: (result) => finish(result) };
}

const turn = () => new Promise((resolve) => setImmediate(resolve));
test('closed and replaced blob texture sources leave no permanent serialized PNG cache', () => {
  const context = vm.createContext({
    Set,
    blobTextureSourceCache: new Map([
      ['blob:closed', Promise.resolve('old png')],
      ['blob:live', Promise.resolve('current png')],
      ['blob:layer', Promise.resolve('layer png')]
    ])
  });
  install(context, ['releaseTextureSources']);
  context.releaseTextureSources([{ source: 'blob:live', layers: [{ source: 'blob:layer' }] }]);
  assert.deepEqual([...context.blobTextureSourceCache.keys()], ['blob:live', 'blob:layer']);
  context.releaseTextureSources([]);
  assert.equal(context.blobTextureSourceCache.size, 0);
});

test('tab disposal cancels autosave and drains writes before releasing the native journal', async () => {
  const { context, tabs } = setup();
  const tab = tabs[0],
    events = [];
  const timer = setTimeout(() => events.push('unexpected autosave'), 10);
  context.journalTimers = new Map([[tab.id, timer]]);
  context.flushProjectJournal = async () => {
    events.push('flush');
  };
  tab.journalWrites = Promise.resolve().then(() => events.push('write'));
  context.window.cubeBricksDesktop.releaseProjectJournal = async () => {
    events.push('release');
  };
  install(context, ['releaseProjectJournal']);
  await context.releaseProjectJournal(tab);
  assert.equal(tab.journalDisposed, true);
  assert.equal(context.journalTimers.size, 0);
  assert.equal(events.at(-1), 'release');
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.ok(!events.includes('unexpected autosave'));
  tab.journalPending = 'core.texture.brush';
  events.length = 0;
  await assert.rejects(context.releaseProjectJournal(tab), /未完成/);
  assert.ok(!events.includes('release'), 'a failed pending write retains the native journal for recovery');
});

test('browser texture resize undo and redo restore pixels, dimensions and model UVs together', async () => {
  const { captureResizeUvState, restoreResizeUvState } = await import('../../../src/texture/resize/resize-uv.js');
  const cube = { uid: 'cube', uvMode: 'face', faces: { north: { texture: 'texture', uv: [2, 2, 6, 6] } } };
  const project = { getNode: (uid) => (uid === cube.uid ? cube : null) };
  const oldUvs = captureResizeUvState(project, [{ uid: cube.uid }]);
  cube.faces.north.uv = [4, 4, 12, 12];
  const asset = { _uid: 'texture', source: 'large-pixels', uvWidth: 32, uvHeight: 32 };
  let redraws = 0;
  const context = vm.createContext({
    structuredClone,
    Object,
    captureResizeUvState,
    restoreResizeUvState,
    state: { project, textureAssets: [asset] },
    textureCanvas: { width: 32, height: 32 },
    renderTextureList() {},
    activateProjectTexture() {},
    rebuildTextureAtlas() {},
    markDirty() {},
    renderAll() {
      redraws++;
    }
  });
  install(context, ['restoreTexturePaintHistory']);
  const undo = [{ uid: asset._uid, source: 'small-pixels', width: 16, height: 16, textureResizeUvs: oldUvs }],
    redo = [];
  assert.equal(context.restoreTexturePaintHistory(undo, redo), true);
  assert.deepEqual([asset.source, asset.uvWidth, asset.uvHeight], ['small-pixels', 16, 16]);
  assert.deepEqual(cube.faces.north.uv, [2, 2, 6, 6]);
  assert.equal(context.restoreTexturePaintHistory(redo, undo), true);
  assert.deepEqual([asset.source, asset.uvWidth, asset.uvHeight], ['large-pixels', 32, 32]);
  assert.deepEqual(cube.faces.north.uv, [4, 4, 12, 12]);
  assert.equal(redraws, 2);
});

test('browser layer undo and redo preserve frame links alongside the layer identity graph', () => {
  const asset = {
    _uid: 'texture',
    source: 'new-pixels',
    layers: [{ uid: 'new-layer', source: 'new-pixels' }],
    activeLayerUid: 'new-layer',
    animation: { enabled: true, frames: [{ uid: 'frame', layerUids: ['new-layer'], paintLayerUid: 'new-layer' }] }
  };
  const state = { textureAssets: [asset] };
  const context = vm.createContext({
    structuredClone,
    Object,
    state,
    textureCanvas: { width: 4, height: 4 },
    renderTextureList() {},
    activateProjectTexture() {},
    rebuildTextureAtlas() {},
    markDirty() {}
  });
  install(context, ['restoreTexturePaintHistory']);
  const undo = [
    {
      uid: 'texture',
      source: 'old-pixels',
      layers: [{ uid: 'old-layer', source: 'old-pixels' }],
      activeLayerUid: 'old-layer',
      width: 4,
      height: 4,
      animation: { enabled: true, frames: [{ uid: 'frame', layerUids: ['old-layer'], paintLayerUid: 'old-layer' }] }
    }
  ];
  const redo = [];
  assert.equal(context.restoreTexturePaintHistory(undo, redo), true);
  assert.deepEqual(asset.animation.frames[0].layerUids, ['old-layer']);
  assert.equal(asset.animation.frames[0].paintLayerUid, asset.activeLayerUid);
  assert.equal(context.restoreTexturePaintHistory(redo, undo), true);
  assert.deepEqual(asset.animation.frames[0].layerUids, ['new-layer']);
  assert.equal(asset.animation.frames[0].paintLayerUid, asset.activeLayerUid);
});
const result = (number) => ({
  sequence: number,
  content: JSON.stringify({
    elements: [{ uid: 'cube', position: [number, 0, 0] }],
    textures: [],
    textureGroups: [{ uid: 'folder', name: 'Textures' }]
  })
});

test('asynchronous undo updates its original tab, never a newly active tab', async () => {
  const { context, tabs, state, finish } = setup();
  const pending = context.navigateProjectJournal('undo');
  await turn();
  context.activeProjectTabId = 'b';
  Object.assign(state, tabs[1].session);
  finish(result(5));
  await pending;
  assert.equal(state.project.elements[0].position[0], 11);
  assert.equal(tabs[0].session.project.elements[0].position[0], 5);
  assert.equal(tabs[0].session.selectedUid, 'cube');
  assert.equal(tabs[0].session.textureGroups[0].uid, 'folder');
});

test('undo keeps the existing atlas visible until replacement textures load', async () => {
  const { context, finish } = setup();
  let options;
  context.restoreProjectTextureView = (value) => {
    options = value;
  };
  const pending = context.navigateProjectJournal('undo');
  await turn();
  finish(result(5));
  await pending;
  assert.equal(options?.preserveAtlas, true);
});

test('geometry-only undo keeps the existing texture assets and atlas', async () => {
  const { context, tabs, finish } = setup();
  const assets = [{ _uid: 'texture_a', source: 'unchanged' }];
  tabs[0].session.textureAssets = assets;
  context.state.textureAssets = assets;
  context.restoreProjectTextureView = () => {
    throw new Error('unexpected atlas rebuild');
  };
  const pending = context.navigateProjectJournal('undo');
  await turn();
  finish({ ...result(5), textureChanged: false });
  await pending;
  assert.equal(context.state.textureAssets, assets);
  assert.equal(context.state.project.elements[0].position[0], 5);
});

test('undo restores model state while preserving the current project history-limit setting', async () => {
  const { context, state, finish } = setup();
  state.project.historyLimit = 300;
  const pending = context.navigateProjectJournal('undo');
  await turn();
  const previous = result(5),
    data = JSON.parse(previous.content);
  data.historyLimit = 10;
  finish({ ...previous, content: JSON.stringify(data) });
  await pending;
  assert.equal(state.project.historyLimit, 300);
  assert.equal(state.project.elements[0].position[0], 5);
});

test('rapid undo requests execute in order', async () => {
  const { context, state } = setup();
  let running = 0,
    maximum = 0,
    head = 10;
  context.window.cubeBricksDesktop.checkoutProjectJournal = async () => {
    running++;
    maximum = Math.max(maximum, running);
    await turn();
    running--;
    return result(--head);
  };
  await Promise.all([context.navigateProjectJournal('undo'), context.navigateProjectJournal('undo')]);
  assert.equal(maximum, 1);
  assert.equal(state.project.elements[0].position[0], 8);
});

test('desktop paint mode uses the same ordered undo and redo as model edits', async () => {
  const directions = [];
  const context = vm.createContext({
    state: { mode: 'paint', paintHistory: [{ uid: 'texture_a' }], paintFuture: [{ uid: 'texture_a' }] },
    window: { cubeBricksDesktop: { checkoutProjectJournal() {} } },
    finishActivePaintGesture() {},
    navigateProjectJournal: async (direction) => {
      directions.push(direction);
      return true;
    },
    restoreTexturePaintHistory: () => {
      throw new Error('paint-only history must not run on desktop');
    }
  });
  install(context, ['undo', 'redo']);
  await context.undo();
  await context.redo();
  assert.deepEqual(directions, ['undo', 'redo']);
});

test('desktop snapshots do not clone a second full model history', () => {
  const tab = { id: 'project_a', journalPending: null };
  const context = vm.createContext({
    state: { project: {}, history: [], future: [] },
    window: { cubeBricksDesktop: { checkoutProjectJournal() {} } },
    projectTabsController: { activeId: tab.id },
    projectTabById: () => tab,
    requireOperation: (id) => id,
    claimNumericSnapshot: () => true,
    compactProjectHistorySnapshot: () => {
      throw new Error('unexpected full model clone');
    }
  });
  install(context, ['snapshot']);
  context.snapshot('core.element.move');
  assert.equal(tab.journalPending, 'core.element.move');
  assert.equal(context.state.history.length, 0);
});

test('numeric scrubbing records one undo step even when the inspector replaces its input', async () => {
  const { beginNumericEdit, endNumericEdit, claimNumericSnapshot } = await import(
    '../../../src/common/core/numeric-edit-session.js'
  );
  const project = {},
    tab = { id: 'numeric', journalPending: null };
  let flushes = 0;
  const context = vm.createContext({
    state: { project },
    window: { cubeBricksDesktop: { checkoutProjectJournal() {} } },
    projectTabsController: { activeId: tab.id },
    projectTabById: () => tab,
    requireOperation: (id) => id,
    claimNumericSnapshot,
    flushProjectJournal: () => {
      flushes++;
    }
  });
  install(context, ['snapshot']);
  const edit = beginNumericEdit(project);
  try {
    for (let index = 0; index < 20; index++) context.snapshot('core.element.vector.position');
    assert.equal(tab.journalEditRevision, 1);
    assert.equal(flushes, 0);
  } finally {
    endNumericEdit(edit);
  }
  context.snapshot('core.element.vector.position');
  assert.equal(tab.journalEditRevision, 2, 'the next gesture owns a new snapshot');
  assert.equal(flushes, 1, 'previous edit is captured before the new mutation');
});

test('autosave waits until a numeric scrub has finished', async () => {
  const { beginNumericEdit, endNumericEdit, isNumericEditActive } = await import(
    '../../../src/common/core/numeric-edit-session.js'
  );
  const project = {},
    tab = { id: 'numeric', session: { project } };
  let wake,
    flushes = 0;
  const context = vm.createContext({
    window: { cubeBricksDesktop: { commitProjectJournal() {} } },
    state: { dragging: null },
    projectTabsController: { activeId: tab.id },
    journalTimers: new Map(),
    clearTimeout() {},
    setTimeout(callback) {
      wake = callback;
      return 1;
    },
    performanceMonitor: { mark() {} },
    pendingPaintCommit: () => null,
    isNumericEditActive,
    getTexturePaintDrag: () => null,
    getTextureUvDrag: () => null,
    referenceImages: { drag: null },
    flushProjectJournal() {
      flushes++;
    }
  });
  install(context, ['scheduleProjectJournal']);
  const edit = beginNumericEdit(project);
  try {
    context.scheduleProjectJournal(tab);
    wake();
    assert.equal(flushes, 0);
  } finally {
    endNumericEdit(edit);
  }
  wake();
  assert.equal(flushes, 1);
});

test('same-tool paint gestures flush independently while a multi-face gesture stays atomic', () => {
  const tab = { id: 'project_a', journalPending: null };
  const flushed = [];
  const context = vm.createContext({
    state: {},
    projectTabsController: { activeId: tab.id },
    projectTabById: () => tab,
    requireOperation: (id) => id,
    scheduleProjectJournal() {},
    flushProjectJournal(current) {
      flushed.push(current.journalPendingGroup);
      current.journalPending = null;
    }
  });
  install(context, ['noteJournalOperation']);
  context.noteJournalOperation('core.texture.brush', 'first');
  context.noteJournalOperation('core.texture.brush', 'first');
  assert.deepEqual(flushed, []);
  context.noteJournalOperation('core.texture.brush', 'second');
  assert.deepEqual(flushed, ['first']);
  assert.equal(tab.journalPendingGroup, 'second');
});

test('a held UV template cannot autosave a partially rearranged atlas', async () => {
  const tab = { id: 'uv', journalPending: 'core.texture.generate', journalUvHold: 1 };
  let scheduled = 0,
    commits = 0;
  const context = vm.createContext({
    window: {
      cubeBricksDesktop: {
        commitProjectJournal() {
          commits++;
        }
      }
    },
    projectTabsController: { activeId: tab.id },
    projectTabById: () => tab,
    scheduleProjectJournal() {
      scheduled++;
    }
  });
  install(context, ['flushProjectJournal']);
  assert.equal(await context.flushProjectJournal(tab), null);
  assert.equal(commits, 0);
  assert.equal(scheduled, 1);
  assert.equal(tab.journalPending, 'core.texture.generate');
});

test('UV generation releases its hold exactly once and captures the preceding edit first', () => {
  const tab = { id: 'uv', journalPending: 'core.element.create' },
    captured = [];
  const context = vm.createContext({
    projectTabsController: { activeId: tab.id },
    projectTabById: () => tab,
    flushProjectJournal(current) {
      captured.push(current.journalPending);
      current.journalPending = null;
    }
  });
  install(context, ['holdUvRepack']);
  const release = context.holdUvRepack();
  assert.deepEqual(captured, ['core.element.create']);
  assert.equal(tab.journalUvHold, 1);
  tab.journalPending = 'core.texture.generate';
  release();
  release();
  assert.equal(tab.journalUvHold, 0);
  assert.deepEqual(captured, ['core.element.create', 'core.texture.generate']);
});

test('new edit during checkout is not overwritten by its late result', async () => {
  const { context, tabs, state, finish } = setup();
  const pending = context.navigateProjectJournal('undo');
  await turn();
  state.project.elements[0].position[0] = 99;
  tabs[0].journalEditRevision = 1;
  finish(result(5));
  await pending;
  assert.equal(state.project.elements[0].position[0], 99);
  assert.equal(tabs[0].journalPending, 'core.element.property');
  assert.equal(tabs[0].journalHead, 10);
  assert.equal(tabs[0].journalWriteBlocked, false);
});

test('failed compensation blocks writes instead of committing a new edit on the undone branch', async () => {
  const { context, tabs, finish } = setup();
  const checkout = context.window.cubeBricksDesktop.checkoutProjectJournal;
  context.window.cubeBricksDesktop.checkoutProjectJournal = (payload) =>
    payload.sequence ? Promise.reject(new Error('restore failed')) : checkout(payload);
  const pending = context.navigateProjectJournal('undo');
  await turn();
  tabs[0].journalEditRevision = 1;
  finish(result(5));
  await pending;
  assert.equal(tabs[0].journalWriteBlocked, true);
});

test('a failed renderer restore cannot silently accept edits on a moved journal head', async () => {
  const { context, tabs, finish } = setup();
  context.renderAll = () => {
    throw new Error('render failed');
  };
  const pending = context.navigateProjectJournal('undo');
  await turn();
  finish(result(5));
  await pending;
  assert.equal(tabs[0].journalWriteBlocked, true);
});

test('recent model undo displays immediately while storage remains queued', async () => {
  const { context, tabs, state, finish } = setup();
  let releaseWrite;
  tabs[0].journalWrites = new Promise((resolve) => {
    releaseWrite = resolve;
  });
  tabs[0].recentModelHistory = {
    navigate: () => ({ data: JSON.parse(result(5).content), changedUids: ['cube'], matches: () => true }),
    reset() {}
  };
  const pending = context.navigateProjectJournal('undo');
  assert.equal(state.project.elements[0].position[0], 5, 'visible model does not await the storage queue');
  releaseWrite();
  await turn();
  finish({ ...result(5), textureChanged: false });
  await pending;
  assert.equal(tabs[0].journalHead, 5);
  assert.equal(tabs[0].journalPreviewCount, 0);
  assert.notEqual(tabs[0].journalWriteBlocked, true);
});

test('animation undo preserves the project, elements and mesh invalidation scope while storage is queued', async () => {
  const { reconcileAnimationState, applyAnimationStatePatch } = await import(
    '../../../src/animation/editing/restore-state.js'
  );
  const { RecentModelHistory } = await import('../../../src/project/recent-model-history.js');
  const { context, tabs, state, finish } = setup();
  context.reconcileAnimationState = reconcileAnimationState;
  context.applyAnimationStatePatch = applyAnimationStatePatch;
  const project = state.project,
    element = project.elements[0];
  project.animations = [{ uid: 'clip', tracks: { bone: { position: [{ frame: 0, value: [9, 0, 0] }] } } }];
  const animations = structuredClone(project.animations);
  animations[0].tracks.bone.position[0].value[0] = 2;
  let releaseWrite, renderedScope;
  tabs[0].journalWrites = new Promise((resolve) => {
    releaseWrite = resolve;
  });
  context.renderAll = (scope) => {
    renderedScope = scope;
  };
  const history = new RecentModelHistory({ ...JSON.parse(result(10).content), animations }, [], {
    fingerprint: (value) => value
  });
  history.push({ ...JSON.parse(result(10).content), animations: project.animations }, [], 'core.animation.key');
  const targetData = history.entries[0].data;
  tabs[0].recentModelHistory = history;
  const pending = context.navigateProjectJournal('undo');
  assert.equal(state.project, project);
  assert.equal(state.project.elements[0], element);
  assert.equal(state.project.animations[0].tracks.bone.position[0].value[0], 2);
  assert.equal(renderedScope, 'animation-journal');
  releaseWrite();
  await turn();
  finish({ ...result(10), content: JSON.stringify(targetData), textureChanged: false });
  await pending;
  assert.notEqual(tabs[0].journalWriteBlocked, true);
});

test('worker-prepared pixel undo displays while storage is blocked and preserves the model instance', async () => {
  const { context, tabs, state, finish } = setup();
  let releaseWrite, releasePixels;
  const project = state.project;
  tabs[0].journalWrites = new Promise((resolve) => {
    releaseWrite = resolve;
  });
  const data = {
    ...JSON.parse(result(10).content),
    textures: [
      {
        uuid: 'texture',
        source: 'old-pixels',
        layers: [{ uid: 'layer', source: 'old-pixels' }],
        active_layer_uid: 'layer'
      }
    ]
  };
  tabs[0].recentModelHistory = {
    navigate: () =>
      new Promise((resolve) => {
        releasePixels = resolve;
      }),
    reset() {}
  };
  const pending = context.navigateProjectJournal('undo');
  releasePixels({
    data,
    changedUids: [],
    textureChanged: true,
    modelChanged: false,
    geometryChanged: false,
    matches: async () => true
  });
  await turn();
  assert.equal(state.textureAssets[0].source, 'old-pixels', 'texture recovery does not await a queued commit');
  assert.equal(state.project, project, 'painting does not reconstruct geometry');
  releaseWrite();
  await turn();
  finish({ ...result(10), textureChanged: true });
  await pending;
  assert.notEqual(tabs[0].journalWriteBlocked, true);
  assert.equal(tabs[0].journalPreviewCount, 0);
});

test('an edit made during pixel proof cancels the stale local undo before disk checkout', async () => {
  const { context, tabs, state } = setup();
  let releasePixels,
    calls = 0;
  context.window.cubeBricksDesktop.checkoutProjectJournal = async () => {
    calls++;
    return result(5);
  };
  tabs[0].recentModelHistory = {
    navigate: () =>
      new Promise((resolve) => {
        releasePixels = resolve;
      }),
    reset() {}
  };
  const pending = context.navigateProjectJournal('undo');
  state.project.elements[0].position[0] = 99;
  tabs[0].journalEditRevision = 1;
  releasePixels({ data: JSON.parse(result(5).content), changedUids: ['cube'], matches: () => true });
  await pending;
  assert.equal(calls, 0);
  assert.equal(state.project.elements[0].position[0], 99);
  assert.notEqual(tabs[0].journalWriteBlocked, true);
});

test(
  'a pixel proof that never finishes cannot block durable undo or apply a late local preview',
  { timeout: 3000 },
  async () => {
    const { context, tabs, state } = setup();
    let releasePixels,
      checkouts = 0,
      resets = 0;
    tabs[0].recentModelHistory = {
      navigate: () =>
        new Promise((resolve) => {
          releasePixels = resolve;
        }),
      reset() {
        resets++;
      }
    };
    context.window.cubeBricksDesktop.checkoutProjectJournal = async () => {
      checkouts++;
      return result(5);
    };
    await context.navigateProjectJournal('undo');
    assert.equal(checkouts, 1);
    assert.equal(state.project.elements[0].position[0], 5);
    assert(resets > 0);
    releasePixels({ data: JSON.parse(result(99).content), changedUids: ['cube'], matches: () => true });
    await turn();
    assert.equal(
      state.project.elements[0].position[0],
      5,
      'late proof cannot overwrite the authoritative restored model'
    );
    assert.notEqual(tabs[0].journalWriteBlocked, true);
  }
);

test('pruning an offscreen history branch invalidates cached edges even without replacing the model', async () => {
  const { context, tabs } = setup();
  let resets = 0;
  tabs[0].recentModelHistory = {
    reset() {
      resets++;
    }
  };
  context.window.cubeBricksDesktop.pruneProjectHistoryBranch = async () => ({ sequence: 10, content: null });
  await context.navigateProjectJournal(null, { prune: true, sequence: 11 });
  assert.equal(resets, 1);
  assert.equal(tabs[0].journalHead, 10);
});

test('edits after a recent undo preview remain on the target branch without compensation', async () => {
  const { context, tabs, state, finish } = setup();
  let restores = 0;
  const checkout = context.window.cubeBricksDesktop.checkoutProjectJournal;
  context.window.cubeBricksDesktop.checkoutProjectJournal = (payload) => {
    if (payload.sequence) restores++;
    return checkout(payload);
  };
  tabs[0].recentModelHistory = {
    navigate: () => ({ data: JSON.parse(result(5).content), changedUids: ['cube'], matches: () => true }),
    reset() {}
  };
  const pending = context.navigateProjectJournal('undo');
  await turn();
  state.project.elements[0].position[0] = 99;
  tabs[0].journalEditRevision = 1;
  tabs[0].journalPending = 'core.element.move';
  finish({ ...result(5), textureChanged: false });
  await pending;
  assert.equal(state.project.elements[0].position[0], 99);
  assert.equal(tabs[0].journalHead, 5);
  assert.equal(restores, 0, 'new edits were made against the previewed target, not the old head');
});

test('recent undo preserves selection changed since the last saved tab session', async () => {
  const { context, tabs, state, finish } = setup();
  tabs[0].session.selectedUid = null;
  tabs[0].session.selectedUids = new Set();
  state.selectedUid = 'cube';
  state.selectedUids = new Set(['cube']);
  tabs[0].recentModelHistory = {
    navigate: () => ({ data: JSON.parse(result(5).content), changedUids: ['cube'], matches: () => true }),
    reset() {}
  };
  const pending = context.navigateProjectJournal('undo');
  await turn();
  assert.equal(state.selectedUid, 'cube');
  assert.equal(state.selectedUids.has('cube'), true);
  finish({ ...result(5), textureChanged: false });
  await pending;
});

test('preview mismatch blocks subsequent writes and preserves the visible work', async () => {
  const { context, tabs, state, finish } = setup();
  tabs[0].recentModelHistory = {
    navigate: () => ({ data: JSON.parse(result(5).content), changedUids: ['cube'], matches: () => false }),
    reset() {}
  };
  const pending = context.navigateProjectJournal('undo');
  await turn();
  finish({ ...result(4), textureChanged: false });
  await pending;
  assert.equal(state.project.elements[0].position[0], 5);
  assert.equal(tabs[0].journalWriteBlocked, true);
});

test('failed pending storage blocks a queued preview navigation', async () => {
  const { context, tabs, finish } = setup();
  let releaseWrite;
  tabs[0].journalWrites = new Promise((resolve) => {
    releaseWrite = resolve;
  });
  tabs[0].recentModelHistory = {
    navigate: () => ({ data: JSON.parse(result(5).content), changedUids: ['cube'], matches: () => true }),
    reset() {}
  };
  const pending = context.navigateProjectJournal('undo');
  tabs[0].journalWriteBlocked = true;
  releaseWrite();
  await pending;
  assert.equal(tabs[0].journalWriteBlocked, true);
  assert.equal(tabs[0].journalPreviewCount, 0);
});

test('dragging a texture onto multiple cube faces records one operation before mutations', () => {
  const cubes = [0, 1].map((index) => ({
    uid: `cube_${index}`,
    uvMode: 'per_face',
    autoUv: true,
    faces: { north: { uv: [1, 2, 5, 6], texture: 'old', enabled: false } }
  }));
  const records = [];
  const context = vm.createContext({
    CUBE_FACE_NAMES: ['north'],
    CULLED_FACE_TEXTURE_KEY: 'culledTexture',
    UV_FACE_LABELS: {},
    uvPreviewController: { uvPreviewProjectCache: {} },
    uvEditorController: { textureUvEntryCache: {} },
    textureDropCubes: () => cubes,
    faceTextureReference: () => 'new',
    snapshot(id) {
      records.push({ id, before: structuredClone(cubes) });
    },
    ensureCubeFaceRecord: (cube, name) => cube.faces[name],
    persistGeneratedPaintCube() {},
    markDirty() {},
    invalidateAllRenderGeometry() {},
    renderTextureList() {},
    renderOutliner() {},
    renderInspector() {},
    renderScene() {},
    updateTextureStageTransform() {},
    toast() {}
  });
  install(context, ['applyTextureAssetToFace']);
  assert.equal(context.applyTextureAssetToFace({ uuid: 'new' }, { faceName: 'north' }), true);
  assert.equal(records.length, 1);
  assert.equal(records[0].id, 'core.texture.assign');
  for (let index = 0; index < 2; index++) {
    assert.equal(records[0].before[index].faces.north.texture, 'old');
    assert.equal(records[0].before[index].autoUv, true);
    assert.equal(cubes[index].faces.north.texture, 'new');
    assert.equal(cubes[index].autoUv, false);
    assert.deepEqual(cubes[index].faces.north.uv, [1, 2, 5, 6]);
  }
});

test('project serialization records texture folders independently of active tab', () => {
  const { context } = setup();
  const data = JSON.parse(
    context.serializeCbmodel([], { elements: [], textureSize: [16, 16] }, [{ uid: 'folder_b', name: 'B' }])
  );
  assert.deepEqual(data.textureGroups, [{ uid: 'folder_b', name: 'B' }]);
});
