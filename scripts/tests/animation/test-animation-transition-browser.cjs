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
  await wait(80);
  const { state } = await import('./editor/state.js');
  const { CubeBricksProject, Group, Cube } = await import('./model.js');
  const { channelTransitions } = await import('./animation/keys/transitions.js');
  const { selectedAnimationTransitions } = await import('./animation/timeline/transition-selection.js');
  const frames = (channel) =>
    [0, 6, 12, 18].map((frame) => ({ frame, value: channel === 'scale' ? [1, 1, 1] : [frame, 0, 0] }));
  state.project = new CubeBricksProject({
    formatId: 'bedrock_entity',
    elements: ['a', 'b'].map((uid) => new Cube({ uid: `cube-${uid}` })),
    groups: ['a', 'b'].map((uid) => new Group({ uid, name: uid, children: [`cube-${uid}`] })),
    outliner: ['a', 'b'],
    animations: [
      {
        uid: 'transitions',
        name: 'transitions',
        length: 120,
        loop: 'loop',
        tracks: Object.fromEntries(
          ['a', 'b'].map((uid) => [
            uid,
            {
              position: frames('position'),
              scale: frames('scale'),
              rotation: frames('rotation'),
              transitions: uid === 'a' ? { position: [{ from: 0, to: 6, type: 'easeoutback', args: [2] }] } : {}
            }
          ])
        )
      }
    ]
  });
  state.activeAnimationUid = 'transitions';
  state.selectedUid = 'a';
  state.selectedUids = new Set(['a']);
  state.selectedAnimationKeys = [];
  $('.mode-tab[data-mode="animate"]').click();
  await wait(400);
  const timeline = $('#animationTimeline'),
    checks = {},
    errors = [];
  timeline.setPointerCapture = () => {};
  timeline.hasPointerCapture = () => false;
  window.addEventListener('error', (event) => errors.push(event.message));
  const clip = () => state.project.animations[0],
    picked = () => selectedAnimationTransitions(state, clip());
  const row = (uid, channel = null) =>
    timeline.querySelector(
      `[data-animation-bone-row="${uid}"]${channel ? `[data-animation-channel="${channel}"]` : ''}`
    );
  const line = (uid, channel, from, to) =>
    row(uid, channel).querySelector(`[data-animation-from="${from}"][data-animation-to="${to}"]`);
  const segment = (uid, channel, from, to) =>
    channelTransitions(clip().tracks[uid], channel).find((item) => item.from === from && item.to === to);
  const pointer = (type, target, point, modifiers = {}) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 87,
        clientX: point.x,
        clientY: point.y,
        ...modifiers
      })
    );
  const point = (uid, channel, frame, dy = 0) => {
    const rect = row(uid, channel).getBoundingClientRect(),
      origin = timeline.querySelector('.animation-track-column').getBoundingClientRect();
    return {
      x: origin.left + 24 + frame * parseFloat(getComputedStyle(timeline).getPropertyValue('--animation-frame-width')),
      y: rect.top + rect.height / 2 + dy
    };
  };
  const clickLine = (uid, channel, from, to, modifiers = {}) => {
    const target = line(uid, channel, from, to),
      at = point(uid, channel, (from + to) / 2);
    pointer('pointerdown', target, at, modifiers);
    pointer('pointerup', window, at, modifiers);
  };
  const clickKey = (frame, modifiers = {}) => {
    const target = row('a', 'position').querySelector(`[data-animation-key="${frame}"]`),
      at = point('a', 'position', frame);
    pointer('pointerdown', target, at, modifiers);
    pointer('pointerup', window, at, modifiers);
  };
  const context = (uid, channel, from, to) => {
    const target = line(uid, channel, from, to),
      at = point(uid, channel, (from + to) / 2);
    target.dispatchEvent(
      new MouseEvent('contextmenu', { clientX: at.x, clientY: at.y, button: 2, bubbles: true, cancelable: true })
    );
    return [...$('#contextMenu').querySelectorAll(':scope > button')];
  };
  const shortcut = async (key, modifiers = {}) => {
    timeline.focus();
    timeline.dispatchEvent(
      new KeyboardEvent('keydown', {
        key,
        code: `Key${key.toUpperCase()}`,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
        ...modifiers
      })
    );
    await wait(35);
  };
  const box = (channel, from, to, modifiers = {}, inspect = () => {}) => {
    const start = point('a', channel, from, -3),
      end = point('a', channel, to, 3);
    pointer('pointerdown', row('a', channel), start, modifiers);
    pointer('pointermove', window, end, modifiers);
    inspect();
    pointer('pointerup', window, end, modifiers);
  };
  const settle = async () => {
    const until = performance.now() + 1500;
    while (
      timeline.getAnimations({ subtree: true }).some((animation) => animation.playState === 'running') &&
      performance.now() < until
    )
      await wait(20);
  };
  const keyData = () =>
    JSON.stringify(Object.values(clip().tracks).map((track) => [track.position, track.scale, track.rotation]));
  clickLine('a', 'position', 0, 6);
  checks.normalLineClickRetainsInspector =
    picked().length === 1 && Boolean($('#animationFrameProperties [data-animation-easing]'));
  let menu = context('a', 'position', 0, 6);
  checks.singleLineMenuOnlyCopiesAndPastes = menu.length === 2 && !menu[0].disabled;
  menu[0].click();
  const beforePaste = state.history.length,
    beforeKeys = keyData();
  menu = context('a', 'position', 6, 12);
  checks.rightClickSelectsUnselectedLine = picked().length === 1 && picked()[0].from === 6;
  menu[1].click();
  checks.singleLinePasteCopiesTypeAndArguments =
    segment('a', 'position', 6, 12).type === 'easeoutback' && segment('a', 'position', 6, 12).args[0] === 2;
  checks.linePasteKeepsKeysAndTimes = keyData() === beforeKeys && clip().length === 120;
  checks.linePasteHasOneUndo = state.history.length === beforePaste + 1;
  await shortcut('z');
  checks.linePasteUndo = segment('a', 'position', 6, 12).type === 'linear';
  await shortcut('z', { shiftKey: true });
  checks.linePasteRedo = segment('a', 'position', 6, 12).type === 'easeoutback';
  clickKey(0);
  clickKey(6, { shiftKey: true });
  await shortcut('c');
  const ruler = timeline.querySelector('[data-animation-ruler]'),
    r = ruler.getBoundingClientRect();
  const seek = { x: r.left + 24 + 24 * 18, y: r.top + 7 };
  pointer('pointerdown', ruler, seek);
  pointer('pointerup', window, seek);
  await shortcut('v');
  checks.keyCopyStillCarriesEasing = segment('a', 'position', 24, 30)?.type === 'easeoutback';
  await shortcut('z');
  clickKey(0);
  const beforeSelect = JSON.stringify(clip()),
    beforeSelectHistory = state.history.length;
  box('position', 1, 17, { altKey: true }, () => {
    checks.altMarqueePreviewsOnlyLines =
      timeline.querySelectorAll('.animation-segment.active').length === 3 &&
      !timeline.querySelector('.animation-key.active') &&
      state.selectedAnimationKeys.length === 1;
  });
  checks.altMarqueeSelectsOnlyLines = picked().length === 3 && state.selectedAnimationKeys.length === 0;
  checks.multiLineSelectionHidesSingleProperties =
    !$('#animationFrameProperties [data-animation-easing]') && !$('#animationFrameProperties [data-animation-channel]');
  checks.lineSelectionDoesNotEditHistory =
    JSON.stringify(clip()) === beforeSelect && state.history.length === beforeSelectHistory;
  clickLine('a', 'position', 0, 6);
  clickLine('a', 'position', 12, 18, { altKey: true, shiftKey: true });
  checks.altShiftSelectsInclusiveRowRange = picked().length === 3;
  clickLine('a', 'position', 6, 12, { altKey: true, ctrlKey: true });
  checks.altCtrlRemovesOneLine = picked().length === 2 && !picked().some((item) => item.from === 6);
  clickLine('a', 'position', 6, 12, { altKey: true, ctrlKey: true });
  checks.altCtrlAddsOneLine = picked().length === 3;
  clickLine('a', 'position', 0, 6);
  clickLine('a', 'rotation', 0, 6, { altKey: true, shiftKey: true });
  checks.altShiftSelectsColumnRange = picked().length === 3 && picked().every((item) => item.from === 0);
  box('scale', 1, 5, { altKey: true, ctrlKey: true });
  checks.altCtrlMarqueeSubtractsOnlyHitLines =
    picked().length === 2 && !picked().some((item) => item.channel === 'scale');
  box('scale', 7, 11, { altKey: true, shiftKey: true });
  checks.altShiftMarqueeAddsLines =
    picked().length === 3 && picked().some((item) => item.channel === 'scale' && item.from === 6);
  clickLine('a', 'position', 0, 6);
  context('a', 'position', 0, 6)[0].click();
  clickLine('a', 'position', 6, 12);
  clickLine('a', 'scale', 6, 12, { altKey: true, ctrlKey: true });
  clickLine('a', 'rotation', 6, 12, { altKey: true, ctrlKey: true });
  menu = context('a', 'scale', 6, 12);
  checks.batchMenuRetainsSelectionAndDisablesCopy = picked().length === 3 && menu[0].disabled && !menu[1].disabled;
  const batchHistory = state.history.length,
    batchKeys = keyData();
  menu[1].click();
  checks.batchPasteUpdatesEachChannel = ['position', 'scale', 'rotation'].every(
    (channel) => segment('a', channel, 6, 12).type === 'easeoutback' && segment('a', channel, 6, 12).args[0] === 2
  );
  checks.batchPasteKeepsKeysAndSelection = keyData() === batchKeys && picked().length === 3;
  checks.batchPasteIsOneUndo = state.history.length === batchHistory + 1;
  await shortcut('z');
  checks.batchPasteUndoRestoresAllTargets =
    segment('a', 'scale', 6, 12).type === 'linear' && segment('a', 'rotation', 6, 12).type === 'linear';
  await shortcut('z', { shiftKey: true });
  checks.batchPasteRedoRestoresAllTargets = segment('a', 'scale', 6, 12).type === 'easeoutback';
  clickKey(0);
  const cancelStart = point('a', 'position', 2, -3),
    cancelEnd = point('a', 'position', 10, 3);
  pointer('pointerdown', row('a', 'position'), cancelStart, { altKey: true });
  pointer('pointermove', window, cancelEnd, { altKey: true });
  pointer('pointercancel', window, cancelEnd, { altKey: true });
  checks.cancelAltMarqueeRestoresKeySelection =
    !picked().length &&
    state.selectedAnimationKeys.length === 1 &&
    Boolean(row('a', 'position').querySelector('.animation-key.active'));
  const label = timeline.querySelector('[data-animation-bone="b"]');
  pointer('pointerdown', label, {
    x: label.getBoundingClientRect().left + 15,
    y: label.getBoundingClientRect().top + 15
  });
  await settle();
  box(null, 1, 17, { altKey: true });
  checks.foldedRowsHaveNoLineHits = !row('a').querySelector('[data-animation-segment]') && picked().length === 0;
  checks.foldedThroughLineRemainsVisible = getComputedStyle(row('a'), '::before').height === '1px';
  $('[data-animation-expand-all]').click();
  await settle();
  clickLine('a', 'position', 0, 6);
  context('a', 'position', 0, 6)[0].click();
  clickLine('a', 'position', 6, 12);
  clickLine('b', 'position', 6, 12, { altKey: true, ctrlKey: true });
  checks.altSelectionSpansGroups =
    picked().length === 2 && picked().some((item) => item.uid === 'b') && state.selectedUid === 'a';
  context('b', 'position', 6, 12)[1].click();
  checks.batchPasteSpansGroups = segment('b', 'position', 6, 12).type === 'easeoutback';
  $('#animationPlay').click();
  await wait(50);
  clickLine('a', 'rotation', 12, 18);
  context('a', 'rotation', 12, 18)[1].click();
  await wait(30);
  checks.pastingLinesKeepsPlayback = state.timelinePlaying;
  $('#animationPlay').click();
  checks.noInputErrors = errors.length === 0;
  if (errors.length) throw Error(errors.join('\n'));
  return checks;
}

const directory = path.resolve(
  process.env.CUBEBRICKS_TRANSITION_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-transition-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-transition-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_TRANSITION_PROFILE: directory };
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
    console.error('Transition selection test timed out');
    app.exit(1);
  }, 45000);
  app
    .whenReady()
    .then(async () => {
      const window = new BrowserWindow({
        show: false,
        width: 1440,
        height: 1100,
        webPreferences: { backgroundThrottling: false, offscreen: true }
      });
      await window.loadFile(path.resolve('src/index.html'));
      const checks = await window.webContents.executeJavaScript(`(${runChecks.toString()})()`);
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
