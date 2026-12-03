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
  const { sampleGroup } = await import('./animation/model.js');
  const { channelTransitions } = await import('./animation/keys/transitions.js');
  const track = () => ({
    position: [0, 24, 48].map((frame) => ({ frame, value: [frame, frame / 4, 0] })),
    scale: [
      { frame: 0, value: [1, 1, 1] },
      { frame: 24, value: [3, 2, 1] }
    ],
    rotation: [0, 8, 16, 24].map((frame, i) => ({ frame, value: [[0, 60, -30, 90][i], 0, 0] })),
    transitions: {
      position: [{ from: 0, to: 24, type: 'easeinoutback', args: [2] }],
      scale: [{ from: 0, to: 24, type: 'easeinoutsine', args: [] }],
      rotation: [0, 8, 16].map((from) => ({ from, to: from + 8, type: 'catmullrom', args: [] }))
    }
  });
  state.project = new CubeBricksProject({
    formatId: 'bedrock_entity',
    elements: ['a', 'b'].map((uid) => new Cube({ uid: `cube-${uid}` })),
    groups: ['a', 'b'].map((uid) => new Group({ uid, name: uid, children: [`cube-${uid}`] })),
    outliner: ['a', 'b'],
    animations: [
      { uid: 'insert', name: 'insert', fps: 24, length: 48, loop: 'loop', tracks: { a: track(), b: track() } }
    ]
  });
  state.activeAnimationUid = 'insert';
  state.selectedUid = 'a';
  state.selectedUids = new Set(['a']);
  state.selectedAnimationKeys = [];
  $('.mode-tab[data-mode="animate"]').click();
  await wait(450);
  const timeline = $('#animationTimeline'),
    checks = {},
    errors = [];
  window.addEventListener('error', (event) => errors.push(event.message));
  const clip = () => state.project.animations[0];
  const label = (uid) => timeline.querySelector(`[data-animation-bone="${uid}"]`);
  const plus = (uid, channel) => label(uid).querySelector(`[data-animation-add-key="${channel}"]`);
  const key = (uid, channel, frame) => clip().tracks[uid][channel].find((key) => Math.abs(key.frame - frame) < 1e-8);
  const same = (a, b) => a.every((value, axis) => Math.abs(value - b[axis]) < 1e-7);
  const pointer = (type, target, at, modifiers = {}) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 35,
        clientX: at.x,
        clientY: at.y,
        ...modifiers
      })
    );
  const seek = (frame) => {
    const ruler = timeline.querySelector('[data-animation-ruler]'),
      bounds = ruler.getBoundingClientRect();
    const origin = timeline.querySelector('.animation-track-column').getBoundingClientRect();
    const at = {
      x: origin.left + 24 + frame * parseFloat(getComputedStyle(timeline).getPropertyValue('--animation-frame-width')),
      y: bounds.top + 10
    };
    pointer('pointerdown', ruler, at, { ctrlKey: true });
    pointer('pointerup', window, at, { ctrlKey: true });
  };
  const add = (uid, channel, shiftKey = false) =>
    plus(uid, channel).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey }));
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
    await wait(45);
  };
  const settle = async () => {
    const until = performance.now() + 1500;
    while (
      timeline.getAnimations({ subtree: true }).some((animation) => animation.playState === 'running') &&
      performance.now() < until
    )
      await wait(20);
  };
  checks.threeChannelPlusButtons = label('a').querySelectorAll('[data-animation-add-key]').length === 3;
  checks.plusFitsEachCaption = ['position', 'scale', 'rotation'].every((channel) => {
    const button = plus('a', channel);
    if (!button.previousElementSibling) throw Error(`Missing caption: ${button.parentElement.outerHTML}`);
    const caption = button.previousElementSibling.getBoundingClientRect(),
      bounds = button.getBoundingClientRect();
    return (
      bounds.width === 20 &&
      bounds.height === 20 &&
      bounds.left >= caption.right &&
      Math.abs(bounds.top + 10 - caption.top - caption.height / 2) < 1
    );
  });
  checks.noNestedButtons = !timeline.querySelector('button button');
  const times = Array.from({ length: 97 }, (_, index) => index / 2),
    expected = times.map((frame) => sampleGroup(clip(), 'a', frame).position);
  const original = JSON.stringify(clip().tracks.a.position),
    oldHistory = state.history.length;
  seek(9.5);
  const inherited = sampleGroup(clip(), 'a', 9.5).position;
  add('a', 'position');
  checks.insertsAtFractionalPlayhead = Boolean(key('a', 'position', 9.5)) && state.timelineFrame === 9.5;
  checks.inheritsCurrentOffset = same(key('a', 'position', 9.5).value, inherited);
  checks.onlyRequestedChannelSelected =
    state.selectedAnimationKeys.length === 1 && state.selectedAnimationKeys[0].channel === 'position';
  checks.motionPreserved = times.every((frame, index) =>
    same(sampleGroup(clip(), 'a', frame).position, expected[index])
  );
  checks.splitsBothCurves =
    channelTransitions(clip().tracks.a, 'position').filter((segment) => segment.to <= 24).length === 2 &&
    channelTransitions(clip().tracks.a, 'position')[0].type === 'easeinback' &&
    channelTransitions(clip().tracks.a, 'position')[1].type === 'custom';
  checks.singleUndoEntry = state.history.length === oldHistory + 1;
  add('a', 'position', true);
  checks.existingKeyNotOverwritten =
    same(key('a', 'position', 9.5).value, inherited) && state.history.length === oldHistory + 1;
  await shortcut('z');
  checks.undoRestoresKeysAndCurve =
    JSON.stringify(clip().tracks.a.position) === original &&
    channelTransitions(clip().tracks.a, 'position')[0].type === 'easeinoutback';
  await shortcut('z', { shiftKey: true });
  checks.redoRestoresCustomCurve =
    Boolean(key('a', 'position', 9.5)) && channelTransitions(clip().tracks.a, 'position')[1].type === 'custom';
  seek(18);
  add('a', 'position', true);
  checks.shiftMoveIsZero = same(key('a', 'position', 18).value, [0, 0, 0]);
  seek(12);
  add('a', 'scale', true);
  checks.shiftScaleIsOne = same(key('a', 'scale', 12).value, [1, 1, 1]);
  const oldNeighbour = sampleGroup(clip(), 'a', 4).rotation;
  add('a', 'rotation', true);
  checks.shiftRotationIsZero = same(key('a', 'rotation', 12).value, [0, 0, 0]);
  const splines = channelTransitions(clip().tracks.a, 'rotation');
  checks.uncutSplineTypesPreserved = splines[0].type === 'catmullrom' && splines.at(-1).type === 'catmullrom';
  checks.uncutSplineUsesNewControlPoint =
    !same(sampleGroup(clip(), 'a', 4).rotation, oldNeighbour) && splines.every((segment) => !segment.splineControls);
  timeline.scrollLeft = 0;
  timeline.dispatchEvent(new Event('scroll'));
  await wait(50);
  const line = timeline.querySelector(
    '[data-animation-channel="position"][data-animation-bone-row="a"] .animation-segment.is-custom'
  );
  const rect = line.getBoundingClientRect(),
    at = { x: rect.left + rect.width / 2, y: rect.top + 8 };
  pointer('pointerdown', line, at);
  pointer('pointerup', window, at);
  const canvas = document.createElement('canvas'),
    context = canvas.getContext('2d');
  const rgb = (color) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
  };
  const accent = rgb(getComputedStyle(line).getPropertyValue('--accent')),
    flipped = rgb(getComputedStyle(line).color),
    sum = Math.min(...accent) + Math.max(...accent);
  checks.customLineUsesInvertedHue =
    line.classList.contains('is-custom') && flipped.every((value, axis) => Math.abs(value - (sum - accent[axis])) <= 1);
  if (!line.querySelector('.animation-segment-icon')) throw Error(`Missing custom icon: ${line.outerHTML}`);
  checks.customLineUsesSuppliedIcon = getComputedStyle(
    line.querySelector('.animation-segment-icon')
  ).maskImage.includes('easing-molang.svg');
  checks.customCurvePlotted =
    $('#animationFrameProperties [data-animation-easing-curve] svg').querySelectorAll('.animation-curve-series path')
      .length === 3 && !/NaN|Infinity/.test($('#animationFrameProperties [data-animation-easing-curve] svg').innerHTML);
  checks.manualCustomCurveOption =
    $('#animationFrameProperties [data-easing-family="custom"]').getAttribute('aria-pressed') === 'true';
  const { configRegistry, ConfigKey, AppLanguage } = await import('./common/config/app-config.js');
  configRegistry.set(ConfigKey.LANGUAGE, AppLanguage.SIMPLIFIED_CHINESE);
  await wait(30);
  checks.customCurveChineseTooltip =
    line.title === '函数' && $('#animationFrameProperties [data-easing-family="custom"]').title === '自定义曲线';
  checks.plusChineseTooltip = plus('a', 'position').title === '在播放线位置新建关键帧（Shift：默认值）';
  configRegistry.set(ConfigKey.LANGUAGE, AppLanguage.ENGLISH);
  await wait(30);
  checks.customCurveEnglishTooltip =
    line.title === 'Function' && $('#animationFrameProperties [data-easing-family="custom"]').title === 'Custom curve';
  $('[data-animation-expand-all]').click();
  await settle();
  seek(15);
  const bValue = sampleGroup(clip(), 'b', 15).scale;
  add('b', 'scale');
  checks.otherExpandedGroupCanAdd =
    Boolean(key('b', 'scale', 15)) &&
    state.selectedUid === 'b' &&
    state.selectedAnimationKeys[0].uid === 'b' &&
    same(key('b', 'scale', 15).value, bValue);
  seek(18);
  add('b', 'position', true);
  checks.shiftFlatSegmentKeepsNativeEasing =
    channelTransitions(clip().tracks.b, 'position')[0].type === 'linear' &&
    same(key('b', 'position', 18).value, [0, 0, 0]);
  seek(60);
  add('b', 'position');
  checks.insertingBeyondEndExtendsIt = Boolean(key('b', 'position', 60)) && clip().length === 60;
  seek(20);
  $('#animationPlay').click();
  await wait(40);
  add('b', 'rotation');
  checks.insertionKeepsPlayback = state.timelinePlaying;
  $('#animationPlay').click();
  state.project.animations = [];
  $('.mode-tab[data-mode="edit"]').click();
  $('.mode-tab[data-mode="animate"]').click();
  await wait(80);
  checks.disabledWithoutAnimation = [...timeline.querySelectorAll('[data-animation-add-key]')].every(
    (button) => button.disabled
  );
  checks.noInputErrors = !errors.length;
  if (errors.length) throw Error(errors.join('\n'));
  return checks;
}

const directory = path.resolve(
  process.env.CUBEBRICKS_INSERT_KEY_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-insert-key-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-insert-key-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_INSERT_KEY_PROFILE: directory };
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
    console.error('Key insertion test timed out');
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
