const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');

async function runChecks() {
  const $ = (selector) => document.querySelector(selector),
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const deadline = performance.now() + 12000;
  while ($('#startupCover') && performance.now() < deadline) await wait(25);
  $('[data-home-format="bedrock_entity"]').click();
  $('#newModelProjectForm').requestSubmit();
  await wait(100);
  const { state } = await import('./editor/state.js');
  const { Cube, Group, CubeBricksProject } = await import('./model.js');
  const { expandAnimationKeySelection } = await import('./animation/timeline/selection.js');
  const cubes = ['a', 'b', 'c'].map(
    (uid, index) => new Cube({ uid: `cube-${uid}`, position: [index * 3, 0, 0], size: [2, 2, 2] })
  );
  const groups = ['a', 'b', 'c'].map((uid, index) => new Group({ uid, name: uid, children: [cubes[index].uid] }));
  const frames = () => [0, 6, 12].map((frame) => ({ frame, value: [0, 0, 0] }));
  state.project = new CubeBricksProject({
    formatId: 'bedrock_entity',
    elements: cubes,
    groups,
    outliner: ['a', 'b', 'c'],
    animations: [
      {
        uid: 'selection-clip',
        name: 'selection',
        fps: 24,
        length: 24,
        tracks: {
          a: { position: frames(), scale: frames(), rotation: frames() },
          b: { position: frames() },
          c: { position: frames() }
        }
      }
    ]
  });
  state.activeAnimationUid = state.project.animations[0].uid;
  state.selectedUid = 'a';
  state.selectedUids = new Set(['a']);
  state.selectedAnimationKeys = [];
  $('.mode-tab[data-mode="animate"]').click();
  await wait(450);
  const timeline = $('#animationTimeline'),
    checks = {},
    clip = state.project.animations[0];
  const settleTimeline = async () => {
    const deadline = performance.now() + 1800;
    while (
      timeline.getAnimations({ subtree: true }).some((animation) => animation.playState === 'running') &&
      performance.now() < deadline
    )
      await wait(20);
  };
  timeline.setPointerCapture = () => {};
  timeline.hasPointerCapture = () => false;
  const data = JSON.stringify(clip),
    history = state.history.length,
    initialTime = state.timelineFrame;
  const row = (uid, channel = null) =>
    timeline.querySelector(
      `[data-animation-bone-row="${uid}"]${channel ? `[data-animation-channel="${channel}"]` : ''}`
    );
  const expanded = (uid) => timeline.querySelectorAll(`[data-animation-bone-row="${uid}"]`).length === 3;
  const backgroundAlpha = (element) =>
    Number(getComputedStyle(element).backgroundColor.split(',').at(-1).replace(')', ''));
  const selected = (uid, frame, channel = null) =>
    state.selectedAnimationKeys.some(
      (key) => key.uid === uid && key.frame === frame && (!channel || !key.channel || key.channel === channel)
    );
  const pointer = (type, target, point, modifiers = {}) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 88,
        clientX: point.x,
        clientY: point.y,
        ...modifiers
      })
    );
  const point = (uid, channel, frame, dy = 0) => {
    const bounds = row(uid, channel).getBoundingClientRect(),
      track = timeline.querySelector('.animation-track-column').getBoundingClientRect();
    const style = getComputedStyle(timeline);
    return {
      x:
        track.left +
        parseFloat(style.getPropertyValue('--animation-time-origin')) +
        frame * parseFloat(style.getPropertyValue('--animation-frame-width')),
      y: bounds.top + bounds.height / 2 + dy
    };
  };
  const clickKey = (uid, channel, frame, modifiers = {}) => {
    const key = row(uid, channel).querySelector(`[data-animation-key="${frame}"]`),
      bounds = key.getBoundingClientRect();
    const at = { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
    pointer('pointerdown', key, at, modifiers);
    pointer('pointerup', window, at, modifiers);
  };
  const box = (uid, channel, from, to, modifiers = {}, inspect = () => {}) => {
    const start = point(uid, channel, from, -10),
      end = point(uid, channel, to, 10);
    pointer('pointerdown', row(uid, channel), start, modifiers);
    pointer('pointermove', window, end, modifiers);
    inspect();
    pointer('pointerup', window, end, modifiers);
  };
  const properties = () => [
    ...document.querySelectorAll('#animationFrameProperties .animation-property-fields [data-animation-channel]')
  ];
  checks.noSelectedKeyHasNoPropertyFields = properties().length === 0;
  for (const [tool, channel] of [
    ['move', 'position'],
    ['resize', 'scale'],
    ['rotate', 'rotation']
  ]) {
    clickKey('b', expanded('b') ? 'position' : null, 0);
    $(`.tool[data-tool="${tool}"]`).click();
    clickKey('a', null, 6);
    checks[`foldedSingleClickPrefers-${tool}`] =
      state.selectedAnimationKeys.length === 1 &&
      state.selectedAnimationKeys[0].channel === channel &&
      properties().length === 3 &&
      properties().every((field) => field.dataset.animationChannel === channel);
  }
  clickKey('b', null, 0);
  checks.missingToolChannelChoosesTopRow =
    state.selectedAnimationKeys[0].channel === 'position' && properties().length === 3;
  box('a', null, 5, 7);
  checks.singleCollapsedBoxSelectsAllChannels =
    state.selectedAnimationKeys.length === 1 &&
    expandAnimationKeySelection(state.selectedAnimationKeys, clip).length === 3 &&
    properties().length === 0;
  clickKey('b', null, 0);
  clickKey('a', null, 6, { ctrlKey: true });
  checks.foldedMultiClickSelectsEveryContainedChannel =
    expandAnimationKeySelection(state.selectedAnimationKeys, clip).filter((key) => key.uid === 'a' && key.frame === 6)
      .length === 3 &&
    properties().length === 0 &&
    state.selectedUid === 'b';
  $('.tool[data-tool="move"]').click();
  clickKey('a', null, 0);
  const detail = $('#animationFrameProperties .animation-value-detail'),
    field = properties()[0];
  field.focus();
  field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  checks.selectedValueEditorCanOpen = !detail.hidden;
  clickKey('a', 'rotation', 6);
  checks.switchingChannelsHidesOldValueEditor =
    detail.hidden &&
    properties().length === 3 &&
    properties().every((input) => input.dataset.animationChannel === 'rotation');
  clickKey('a', 'position', 0);
  clickKey('a', 'position', 12, { shiftKey: true });
  checks.shiftRowSelectsInclusiveRange =
    state.selectedAnimationKeys.length === 3 && [0, 6, 12].every((frame) => selected('a', frame, 'position'));
  clickKey('a', 'rotation', 12, { shiftKey: true });
  checks.shiftColumnIncludesIntermediateChannel =
    state.selectedAnimationKeys.length === 5 && selected('a', 12, 'scale') && selected('a', 12, 'rotation');
  clickKey('a', 'position', 6, { ctrlKey: true });
  checks.ctrlClickRemovesOnlyOneKey = !selected('a', 6, 'position') && state.selectedAnimationKeys.length === 4;
  clickKey('b', null, 6, { ctrlKey: true });
  checks.additionalKeyKeepsFirstGroupExpanded =
    state.selectedUid === 'a' && expanded('a') && !expanded('b') && selected('b', 6);
  clickKey('b', null, 6, { ctrlKey: true });
  checks.ctrlClickTogglesSingleKey = !selected('b', 6) && state.selectedAnimationKeys.length === 4;
  clickKey('a', 'position', 0);
  const beforeBox = JSON.stringify(state.selectedAnimationKeys);
  box('a', 'position', 3, 13, {}, () => {
    checks.marqueePreviewsWithoutChangingLayout =
      Boolean(timeline.querySelector('.animation-key-marquee')) &&
      JSON.stringify(state.selectedAnimationKeys) === beforeBox &&
      expanded('a');
  });
  checks.boxReplacesSelectionAndKeepsCursor =
    state.selectedAnimationKeys.length === 2 &&
    selected('a', 6, 'position') &&
    selected('a', 12, 'position') &&
    state.timelineFrame === initialTime;
  checks.marqueeDisappearsOnRelease = !timeline.querySelector('.animation-key-marquee');
  box('b', null, -0.6, 7, { shiftKey: true });
  checks.shiftBoxAddsWithoutExpandingOtherGroup =
    state.selectedAnimationKeys.length === 4 && selected('b', 0) && selected('b', 6) && expanded('a') && !expanded('b');
  box('a', 'position', 3, 13, { ctrlKey: true });
  checks.ctrlBoxRemovesAndFocusesRemainingFirstGroup =
    state.selectedAnimationKeys.length === 2 && state.selectedUid === 'b' && expanded('b') && !expanded('a');
  await wait(450);
  clickKey('a', null, 0);
  clickKey('c', null, 0, { shiftKey: true });
  checks.shiftColumnAcrossGroupsSelectsBetweenEndpoints =
    selected('a', 0) &&
    selected('b', 0) &&
    selected('c', 0) &&
    state.selectedUid === 'a' &&
    expanded('a') &&
    !expanded('b') &&
    !expanded('c');
  const toggle = timeline.querySelector('[data-animation-expand-all]'),
    beforeExpandAll = JSON.stringify(state.selectedAnimationKeys);
  toggle.click();
  await settleTimeline();
  const expandedGroups = new Set();
  const collectExpanded = () =>
    timeline
      .querySelectorAll('[data-animation-bone].is-expanded')
      .forEach((label) => expandedGroups.add(label.dataset.animationBone));
  collectExpanded();
  timeline.scrollTop = timeline.scrollHeight;
  timeline.dispatchEvent(new Event('scroll'));
  collectExpanded();
  checks.headerToggleExpandsEveryGroup =
    toggle.getAttribute('aria-pressed') === 'true' && ['a', 'b', 'c'].every((uid) => expandedGroups.has(uid));
  timeline.scrollTop = 0;
  timeline.dispatchEvent(new Event('scroll'));
  checks.expandAllKeepsOnlyCurrentHighlight =
    [...timeline.querySelectorAll('.is-active-group')].every((row) => row.dataset.groupUid === 'a') &&
    Math.abs(backgroundAlpha(row('b', 'position')) - 0.09) < 0.001 &&
    !timeline.querySelector('[data-animation-bone="b"]').classList.contains('active');
  checks.expandAllPreservesSelection = JSON.stringify(state.selectedAnimationKeys) === beforeExpandAll;
  clickKey('b', 'position', 6);
  await settleTimeline();
  checks.expandAllHighlightFollowsCurrentGroup =
    state.selectedUid === 'b' &&
    getComputedStyle(row('a', 'position')).backgroundColor === 'rgba(0, 0, 0, 0)' &&
    Math.abs(backgroundAlpha(row('b', 'position')) - 0.18) < 0.001;
  clickKey('a', 'position', 0);
  await settleTimeline();
  toggle.click();
  await settleTimeline();
  checks.headerToggleRestoresSingleExpandedGroup = expanded('a') && !expanded('b') && !expanded('c');
  const cancelStart = point('a', 'position', 3, -10),
    cancelEnd = point('a', 'position', 13, 10),
    beforeCancel = JSON.stringify(state.selectedAnimationKeys);
  pointer('pointerdown', row('a', 'position'), cancelStart);
  pointer('pointermove', window, cancelEnd);
  pointer('pointercancel', window, cancelEnd);
  checks.cancelBoxRestoresSelection =
    JSON.stringify(state.selectedAnimationKeys) === beforeCancel && !timeline.querySelector('.animation-key-marquee');
  pointer('pointerdown', row('a', 'position'), cancelStart);
  pointer('pointermove', window, cancelEnd);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  checks.escapeCancelsBox =
    JSON.stringify(state.selectedAnimationKeys) === beforeCancel && !timeline.querySelector('.animation-key-marquee');
  const ruler = timeline.querySelector('[data-animation-ruler]'),
    bounds = ruler.getBoundingClientRect(),
    rulerPoint = point('a', 'position', 18);
  rulerPoint.y = bounds.top + 10;
  pointer('pointerdown', ruler, rulerPoint);
  pointer('pointerup', window, rulerPoint);
  checks.onlyRulerScrubsTime = state.timelineFrame === 18;
  box('a', 'position', 3, 13);
  checks.bodyDragDoesNotScrub = state.timelineFrame === 18;
  checks.selectionNeverEditsModelOrHistory = JSON.stringify(clip) === data && state.history.length === history;
  // Scale a frozen multi-selection, including folded groups and independent channels.
  const sourceData = JSON.parse(state.project.serialize());
  const scaleKey = (frame) => ({ frame, value: [frame, 0, 0] });
  sourceData.animations = [
    {
      uid: 'scale-ui',
      name: 'scale',
      fps: 24,
      length: 16,
      tracks: {
        a: {
          position: [0, 4, 8, 12].map(scaleKey),
          scale: [0, 12].map(scaleKey),
          rotation: [0, 8].map(scaleKey),
          transitions: {
            position: [
              { from: 4, to: 8, type: 'easeinquad', args: [] },
              { from: 8, to: 12, type: 'easeoutquad', args: [] }
            ]
          }
        },
        b: { position: [0, 4, 8, 12].map(scaleKey) }
      }
    }
  ];
  state.project = new CubeBricksProject(sourceData);
  state.activeAnimationUid = 'scale-ui';
  const live = () => state.project.animations[0];
  const selectScaleKeys = () => {
    state.selectedAnimationKeys = [
      [12, 'position'],
      [4, 'position'],
      [8, 'position'],
      [8, 'rotation'],
      [12, 'scale']
    ].map(([frame, channel]) => ({ clipUid: 'scale-ui', uid: 'a', frame, channel }));
    state.selectedAnimationKeys.push({ clipUid: 'scale-ui', uid: 'b', frame: 12, channel: 'position' });
    $('.mode-tab[data-mode="animate"]').click();
  };
  selectScaleKeys();
  await settleTimeline();
  const frozen = JSON.stringify(live()),
    initialScaleHistory = state.history.length,
    pickedCount = state.selectedAnimationKeys.length;
  const scaleStart = point('a', 'position', 8),
    scaleEnd = { ...scaleStart, x: point('a', 'position', 16).x, y: scaleStart.y + 500 };
  const scaleMarker = () => row('a', 'position').querySelector('[data-animation-key="8"]');
  pointer('pointerdown', scaleMarker(), scaleStart, { ctrlKey: true });
  checks.ctrlScalePressPreservesMultiSelection = state.selectedAnimationKeys.length === pickedCount;
  pointer('pointermove', window, scaleEnd, { ctrlKey: true });
  checks.scalePreviewDoesNotWriteSourceOrHistory =
    JSON.stringify(live()) === frozen && state.history.length === initialScaleHistory;
  checks.scalePreviewAnchorsEarliestAndMovesAllKeys =
    Boolean(row('a', 'position').querySelector('[data-animation-key="4"]')) &&
    Boolean(row('a', 'position').querySelector('[data-animation-key="16"]')) &&
    Boolean(row('a', 'position').querySelector('[data-animation-key="28"]')) &&
    !row('a', 'position').querySelector('[data-animation-key="8"]');
  checks.scalePreviewUpdatesFoldedGroups =
    Boolean(row('b').querySelector('[data-animation-key="28"]')) &&
    !row('b').querySelector('[data-animation-key="12"]') &&
    !expanded('b');
  checks.scalePreviewRetimesEasingLines =
    Boolean(row('a', 'position').querySelector('[data-animation-from="4"][data-animation-to="16"]')) &&
    Boolean(row('a', 'position').querySelector('[data-animation-from="16"][data-animation-to="28"]'));
  pointer('pointermove', window, scaleStart, { ctrlKey: true });
  pointer('pointermove', window, scaleEnd, { ctrlKey: true });
  checks.scalePreviewBackAndForthKeepsAnchor =
    Boolean(row('a', 'position').querySelector('[data-animation-key="4"]')) && JSON.stringify(live()) === frozen;
  pointer('pointerup', window, scaleEnd, { ctrlKey: true });
  checks.scaleCommitsOnRelease =
    JSON.stringify(live().tracks.a.position.map((key) => key.frame)) === '[0,4,16,28]' &&
    JSON.stringify(live().tracks.a.position.map((key) => key.value[0])) === '[0,4,8,12]';
  checks.scaleKeepsChannelIndependence =
    JSON.stringify(live().tracks.a.rotation.map((key) => key.frame)) === '[0,16]' &&
    JSON.stringify(live().tracks.a.scale.map((key) => key.frame)) === '[0,28]';
  checks.scaleExtendsEndToLastProjectedFrame = live().length === 28;
  checks.scaleCreatesOneHistoryEntry = state.history.length === initialScaleHistory + 1;
  checks.scaleKeepsSelectionAndFirstGroup =
    state.selectedAnimationKeys.length === pickedCount && state.selectedUid === 'a' && !expanded('b');
  const undoKey = (shiftKey = false) =>
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey, bubbles: true, cancelable: true })
    );
  undoKey();
  await wait(30);
  checks.scaleUndoRestoresExactAnimation = JSON.stringify(live()) === frozen;
  undoKey(true);
  await wait(30);
  checks.scaleRedoRestoresAllChannels =
    JSON.stringify(live().tracks.a.position.map((key) => key.frame)) === '[0,4,16,28]' && live().length === 28;
  undoKey();
  await wait(30);
  selectScaleKeys();
  await settleTimeline();
  const cancelHistory = state.history.length;
  const again = point('a', 'position', 8),
    farther = { ...again, x: point('a', 'position', 16).x };
  pointer('pointerdown', scaleMarker(), again, { ctrlKey: true });
  pointer('pointermove', window, farther, { ctrlKey: true });
  pointer('pointercancel', window, farther, { ctrlKey: true });
  checks.cancelScaleDiscardsPreview =
    JSON.stringify(live()) === frozen &&
    state.history.length === cancelHistory &&
    Boolean(row('a', 'position').querySelector('[data-animation-key="8"]')) &&
    !row('a', 'position').querySelector('[data-animation-key="28"]');
  pointer('pointerdown', scaleMarker(), again, { ctrlKey: true });
  pointer('pointermove', window, farther, { ctrlKey: true });
  pointer('pointermove', window, again, { ctrlKey: true });
  pointer('pointerup', window, again, { ctrlKey: true });
  checks.scaleBackToStartDoesNotCreateUndo =
    JSON.stringify(live()) === frozen && state.history.length === cancelHistory;
  pointer('pointerdown', scaleMarker(), again, { ctrlKey: true });
  pointer('pointerup', window, again, { ctrlKey: true });
  checks.ctrlClickStillTogglesOneKey =
    state.selectedAnimationKeys.length === pickedCount - 1 && !selected('a', 8, 'position');
  state.selectedAnimationKeys = [0, 4, 8, 12].map((frame) => ({
    clipUid: 'scale-ui',
    uid: 'a',
    frame,
    channel: 'position'
  }));
  $('.mode-tab[data-mode="animate"]').click();
  await settleTimeline();
  const collideStart = point('a', 'position', 12),
    collideEnd = point('a', 'position', 1);
  pointer('pointerdown', row('a', 'position').querySelector('[data-animation-key="12"]'), collideStart, {
    ctrlKey: true
  });
  pointer('pointermove', window, collideEnd, { ctrlKey: true });
  checks.scaleCollisionPreviewShowsWinningKeys =
    row('a', 'position').querySelectorAll('[data-animation-key]').length === 2;
  pointer('pointerup', window, collideEnd, { ctrlKey: true });
  checks.scaleCollisionUsesLaterOriginalKey =
    JSON.stringify(live().tracks.a.position.map((key) => [key.frame, key.value[0]])) === '[[0,4],[1,12]]';
  // Ordinary dragging preserves and translates a selection across channels
  // and folded groups, with the same immutable preview as Ctrl time scaling.
  state.project = new CubeBricksProject(sourceData);
  selectScaleKeys();
  await settleTimeline();
  const moveBaseline = JSON.stringify(live()),
    moveHistory = state.history.length;
  const moveStart = point('a', 'position', 8),
    moveEnd = { ...point('a', 'position', 20), y: moveStart.y + 450 };
  const marker = () => row('a', 'position').querySelector('[data-animation-key="8"]');
  pointer('pointerdown', marker(), moveStart);
  checks.movePressPreservesMultiSelection = state.selectedAnimationKeys.length === pickedCount;
  pointer('pointermove', window, moveEnd);
  checks.movePreviewIsImmutable = JSON.stringify(live()) === moveBaseline && state.history.length === moveHistory;
  checks.movePreviewKeepsSpacingAndRows =
    [16, 20, 24].every((frame) => row('a', 'position').querySelector(`[data-animation-key="${frame}"]`)) &&
    Boolean(row('a', 'rotation').querySelector('[data-animation-key="20"]')) &&
    Boolean(row('b').querySelector('[data-animation-key="24"]')) &&
    !expanded('b');
  checks.movePreviewRetimesEasing = Boolean(
    row('a', 'position').querySelector('[data-animation-from="16"][data-animation-to="20"]')
  );
  pointer('pointerup', window, moveEnd);
  checks.moveCommitsAllChannels =
    JSON.stringify(live().tracks.a.position.map((key) => key.frame)) === '[0,16,20,24]' &&
    JSON.stringify(live().tracks.a.rotation.map((key) => key.frame)) === '[0,20]' &&
    live().tracks.b.position.at(-1).frame === 24;
  checks.moveExtendsEndAndKeepsSelection = live().length === 24 && state.selectedAnimationKeys.length === pickedCount;
  checks.moveOneHistoryTransaction = state.history.length === moveHistory + 1;
  undoKey();
  await wait(30);
  checks.moveUndoExact = JSON.stringify(live()) === moveBaseline;
  undoKey(true);
  await wait(30);
  checks.moveRedoExact = live().tracks.a.position.at(-1).frame === 24 && live().tracks.b.position.at(-1).frame === 24;
  undoKey();
  await wait(30);
  selectScaleKeys();
  await settleTimeline();
  const originalMoveHistory = state.history.length;
  pointer('pointerdown', marker(), moveStart);
  pointer('pointermove', window, moveEnd);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  checks.moveEscapeRestoresPreview =
    JSON.stringify(live()) === moveBaseline && Boolean(marker()) && state.history.length === originalMoveHistory;
  pointer('pointerdown', marker(), moveStart);
  pointer('pointermove', window, moveEnd);
  pointer('pointermove', window, moveStart);
  pointer('pointerup', window, moveStart);
  checks.moveBackToStartIsNoOp =
    JSON.stringify(live()) === moveBaseline && state.history.length === originalMoveHistory;
  pointer('pointerdown', marker(), moveStart);
  pointer('pointermove', window, moveEnd, { shiftKey: true });
  pointer('pointerup', window, moveEnd, { shiftKey: true });
  checks.moveShiftClampsWholeBlock =
    JSON.stringify(live().tracks.a.position.map((key) => key.frame)) === '[0,8,12,16]' &&
    live().length === 16 &&
    live().tracks.b.position.at(-1).frame === 16;
  undoKey();
  await wait(30);
  selectScaleKeys();
  await settleTimeline();
  pointer('pointerdown', marker(), moveStart);
  pointer('pointerup', window, moveStart);
  checks.multiClickStillSelectsSingleKey = state.selectedAnimationKeys.length === 1 && selected('a', 8, 'position');
  const preferenceHistory = state.history.length;
  const expansionToggle = timeline.querySelector('[data-animation-expand-all]');
  if (expansionToggle.getAttribute('aria-pressed') !== 'true') expansionToggle.click();
  checks.expandAllSavedAsPreference =
    JSON.parse(localStorage.getItem('cubebricks.config')).values['animation.expand-all-groups'] === true;
  checks.expandAllDoesNotRecordHistory = state.history.length === preferenceHistory;
  return checks;
}

async function restoredExpansion(expected) {
  const { createAnimationTimeline } = await import('./animation/timeline/timeline-view.js');
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const host = document.createElement('div');
  host.className = 'animation-timeline';
  host.style.cssText = 'position:fixed;left:0;top:0;width:800px;height:400px';
  document.body.append(host);
  const state = {
    project: {},
    timelineFrame: 0,
    selectedUid: 'a',
    selectedUids: new Set(['a']),
    selectedAnimationKeys: []
  };
  const timeline = createAnimationTimeline({ state, $: () => host, escapeHtml: (value) => value });
  timeline.render(
    { uid: 'reopened', length: 24, tracks: {} },
    ['a', 'b'].map((uid) => ({ node: { uid, name: uid } }))
  );
  const toggle = host.querySelector('[data-animation-expand-all]');
  const restored =
    toggle.getAttribute('aria-pressed') === String(expected) &&
    host.querySelectorAll('[data-animation-bone-row="b"]').length === (expected ? 3 : 1);
  if (expected) toggle.click();
  const deadline = performance.now() + 1800;
  while (
    host.getAnimations({ subtree: true }).some((animation) => animation.playState === 'running') &&
    performance.now() < deadline
  )
    await wait(20);
  const offSaved =
    JSON.parse(localStorage.getItem('cubebricks.config')).values['animation.expand-all-groups'] === false;
  host.remove();
  return restored && offSaved;
}

const directory = path.resolve(
  process.env.CUBEBRICKS_SELECTION_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-animation-selection-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-animation-selection-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_SELECTION_PROFILE: directory };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = require('node:child_process').spawn(require('electron'), ['--no-sandbox', __filename], {
    env,
    windowsHide: true,
    stdio: 'inherit'
  });
  child.once('error', (error) => {
    console.error(error);
    process.exitCode = 1;
  });
  child.once('exit', async (code) => {
    await fs.rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    process.exitCode = code ?? 1;
  });
} else {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', directory);
  app.setPath('sessionData', directory);
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  const timer = setTimeout(() => {
    console.error('Animation selection browser test timed out');
    app.exit(1);
  }, 30000);
  app
    .whenReady()
    .then(async () => {
      const window = new BrowserWindow({
        show: false,
        width: 1440,
        height: 1000,
        webPreferences: { backgroundThrottling: false, offscreen: true }
      });
      await window.loadFile(path.resolve('src/index.html'));
      const checks = await window.webContents.executeJavaScript(`(${runChecks.toString()})()`);
      const reload = () =>
        new Promise((resolve) => {
          window.webContents.once('did-finish-load', resolve);
          window.webContents.reload();
        });
      await reload();
      checks.expandAllRestoredAfterReload = await window.webContents.executeJavaScript(
        `(${restoredExpansion.toString()})(true)`
      );
      await reload();
      checks.collapseRestoredAfterReload = await window.webContents.executeJavaScript(
        `(${restoredExpansion.toString()})(false)`
      );
      console.log(JSON.stringify(checks));
      clearTimeout(timer);
      app.exit(Object.values(checks).every(Boolean) ? 0 : 1);
    })
    .catch((error) => {
      clearTimeout(timer);
      console.error(error);
      app.exit(1);
    });
}
