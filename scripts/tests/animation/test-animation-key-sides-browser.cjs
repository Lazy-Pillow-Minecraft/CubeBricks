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
  const { state } = await import('./editor/state.js'),
    { CubeBricksProject, Group, Cube } = await import('./model.js');
  const { createAnimationPoseSampler } = await import('./animation/preview/pose-sampler.js');
  const { insertAnimationKey } = await import('./animation/keys/insert-key.js');
  // Synthetic pointer events have no native capture slot.
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.hasPointerCapture = () => false;
  const data = {
    formatId: 'bedrock_entity',
    elements: [new Cube({ uid: 'cube', size: [4, 4, 4] })],
    groups: [new Group({ uid: 'g', name: 'g', children: ['cube'] })],
    outliner: ['g'],
    animations: [
      {
        uid: 'clip',
        name: 'test',
        fps: 24,
        length: 24,
        tracks: {
          g: {
            position: [
              { frame: 0, value: [0, 0, 0] },
              { frame: 24, value: [12, 0, 0] }
            ],
            rotation: [
              { frame: 0, value: [0, 0, 0] },
              { frame: 24, value: [20, 0, 0] }
            ],
            scale: [
              { frame: 0, value: [1, 1, 1] },
              { frame: 24, value: [2, 2, 2] }
            ],
            transitions: { position: [{ from: 0, to: 24, type: 'easeinoutquad' }] }
          }
        }
      }
    ]
  };
  const errors = [],
    checks = {};
  window.addEventListener('error', (event) => errors.push(event.message));
  const clip = () => state.project.animations[0],
    track = () => clip().tracks.g,
    key = (channel, frame = 24) => track()[channel].find((key) => key.frame === frame);
  const timeline = $('#animationTimeline'),
    root = $('#animationFrameProperties'),
    gizmo = $('#transformGizmo');
  const pointer = (type, target, p) =>
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 58, ...p }));
  const seek = async (frame) => {
    const ruler = timeline.querySelector('[data-animation-ruler]'),
      r = ruler.getBoundingClientRect(),
      width = parseFloat(getComputedStyle(timeline).getPropertyValue('--animation-frame-width'));
    const p = { clientX: r.left + 24 + frame * width, clientY: r.top + 8 };
    pointer('pointerdown', ruler, p);
    pointer('pointerup', window, p);
    await wait(50);
  };
  const select = async (channel, frame = 24) => {
    const node = timeline.querySelector(
        `[data-animation-bone-row="g"][data-animation-channel="${channel}"] [data-animation-key="${frame}"]`
      ),
      r = node.getBoundingClientRect();
    const p = { clientX: r.left + 7, clientY: r.top + 7 };
    pointer('pointerdown', node, p);
    pointer('pointerup', window, p);
    await wait(35);
  };
  const reset = async () => {
    $('.mode-tab[data-mode="edit"]').click();
    state.project = new CubeBricksProject(structuredClone(data));
    state.activeAnimationUid = 'clip';
    state.selectedUid = 'g';
    state.selectedUids = new Set(['g']);
    state.selectedAnimationKeys = [];
    $('.mode-tab[data-mode="animate"]').click();
    await wait(80);
    $('.tool[data-tool="move"]').click();
    await seek(24);
  };
  const input = (side, axis = 0) =>
    root.querySelector(`[data-animation-channel][data-animation-side="${side}"][data-axis="${axis}"]`);
  const write = async (side, value) => {
    const field = input(side);
    field.focus();
    field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    if (typeof value === 'string') field.type = 'text';
    field.value = String(value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(55);
  };
  const drag = async (tool, altKey = false) => {
    $(`.tool[data-tool="${tool}"]`).click();
    await wait(30);
    const handle = gizmo.querySelector('.gizmo-control[data-axis="0"]');
    if (!handle) throw Error(`Missing ${tool} handle`);
    const r = handle.getBoundingClientRect(),
      p = { altKey, clientX: r.right - 3, clientY: r.top + r.height / 2 };
    pointer('pointerdown', handle, p);
    const moved = {
      ...p,
      clientX: p.clientX + (tool === 'rotate' ? 0 : 60),
      clientY: p.clientY + (tool === 'rotate' ? 35 : -30)
    };
    pointer('pointermove', gizmo, moved);
    await wait(30);
    pointer('pointerup', gizmo, moved);
    await wait(60);
  };
  const marker = (channel) =>
    timeline.querySelector(
      `[data-animation-bone-row="g"][data-animation-channel="${channel}"] [data-animation-key="24"]`
    );
  await reset();
  await select('position');
  const toggle = () => root.querySelector('[data-animation-difference]');
  checks.toggleInHeading =
    Boolean(toggle()?.closest('.animation-group-heading')) && toggle().getAttribute('aria-pressed') === 'false';
  toggle().click();
  await wait(55);
  checks.enablingDuplicatesValues = JSON.stringify(key('position').pre) === JSON.stringify(key('position').value);
  checks.twoSideEditors =
    root.querySelectorAll('[data-animation-channel]').length === 6 &&
    root.querySelectorAll('.animation-key-side').length === 2;
  checks.altHintRightAligned = getComputedStyle(root.querySelector('.animation-key-alt-hint')).textAlign === 'right';
  checks.numericDifferenceIcon = getComputedStyle(marker('position')).maskImage.includes('keyframe-difference.svg');
  await write('pre', 6);
  checks.beforeIndependent = key('position').pre[0] === 6 && key('position').value[0] === 12;
  checks.beforePreviewMatches = Math.abs(state.project.groups[0]._animationPose.position[0] - 6) < 1e-6;
  await write('post', 18);
  checks.afterIndependent = key('position').pre[0] === 6 && key('position').value[0] === 18;
  checks.afterPreviewMatches = Math.abs(state.project.groups[0]._animationPose.position[0] - 18) < 1e-6;
  await write('pre', 'q.anim_time+5');
  checks.molangDifferenceIcon = getComputedStyle(marker('position')).maskImage.includes(
    'keyframe-difference-molang.svg'
  );
  checks.beforeMolangEvaluates = Math.abs(state.project.groups[0]._animationPose.position[0] - 6) < 1e-6;
  checks.linkedEditorKnowsSide = root.querySelector('[data-animation-detail]').dataset.animationSide === 'pre';
  const hint = root.querySelector('.animation-key-alt-hint'),
    sideHeading = hint.parentElement.getBoundingClientRect(),
    hintBox = hint.getBoundingClientRect();
  checks.hintTouchesHeadingRight = Math.abs(sideHeading.right - hintBox.right) < 1;
  const post = [...key('position').value],
    history = state.history.length;
  await drag('move');
  checks.normalMoveEditsBefore =
    typeof key('position').pre[0] === 'number' && JSON.stringify(key('position').value) === JSON.stringify(post);
  checks.dragOneUndo = state.history.length === history + 1;
  const pre = [...key('position').pre];
  await drag('move', true);
  checks.altMoveEditsAfter =
    JSON.stringify(key('position').pre) === JSON.stringify(pre) &&
    JSON.stringify(key('position').value) !== JSON.stringify(post);
  checks.releaseKeepsEditedSideVisible =
    Math.abs(state.project.groups[0]._animationPose.position[0] - key('position').value[0]) < 1e-6;
  const retainedPost = [...key('position').value];
  await select('position');
  toggle().click();
  await wait(40);
  checks.disablingKeepsBefore = !key('position').pre && JSON.stringify(key('position').value) === JSON.stringify(pre);
  toggle().click();
  await wait(40);
  checks.reenablingRestoresBothSides =
    JSON.stringify(key('position').pre) === JSON.stringify(pre) &&
    JSON.stringify(key('position').value) === JSON.stringify(retainedPost);

  await reset();
  await seek(12);
  const before = structuredClone(clip()),
    initial = createAnimationPoseSampler().sample(state.project, clip(), 'g', 12).position;
  const expected = structuredClone(clip());
  insertAnimationKey(expected, 'g', 'position', 12, initial);
  await drag('move', true);
  checks.altCreatesSplitAtInterpolatedFrame =
    Boolean(key('position', 12)?.pre) &&
    key('position', 12).pre.every((value, axis) => Math.abs(value - initial[axis]) < 1e-6);
  checks.splitBeforeMoveRetainsCurves =
    JSON.stringify(track().transitions.position) === JSON.stringify(expected.tracks.g.transitions.position);
  checks.incomingMotionPreserved =
    Math.abs(
      createAnimationPoseSampler().sample(state.project, clip(), 'g', 6).position[0] -
        createAnimationPoseSampler().sample(state.project, before, 'g', 6).position[0]
    ) < 1e-6;
  await seek(24);
  await drag('resize', true);
  checks.altResizeCreatesDifference =
    Boolean(key('scale').pre) &&
    JSON.stringify(key('scale').pre) === '[2,2,2]' &&
    key('scale').value.some((value) => value !== 2);
  const scalePost = [...key('scale').value];
  await drag('resize');
  checks.normalResizeEditsBefore =
    key('scale').pre.some((value) => value !== 2) && JSON.stringify(key('scale').value) === JSON.stringify(scalePost);
  await select('rotation');
  toggle().click();
  await wait(35);
  const rotatePost = [...key('rotation').value];
  await drag('rotate');
  checks.normalRotateEditsBefore =
    JSON.stringify(key('rotation').pre) !== JSON.stringify(rotatePost) &&
    JSON.stringify(key('rotation').value) === JSON.stringify(rotatePost);
  const rotatePre = [...key('rotation').pre];
  await drag('rotate', true);
  checks.altRotateEditsAfter =
    JSON.stringify(key('rotation').pre) === JSON.stringify(rotatePre) &&
    JSON.stringify(key('rotation').value) !== JSON.stringify(rotatePost);
  checks.noErrors = errors.length === 0;
  return { checks, errors };
}

const directory = path.resolve(
  process.env.CUBEBRICKS_ANIMATION_SIDES_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-animation-sides-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-animation-sides-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_ANIMATION_SIDES_PROFILE: directory };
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
    console.error('Animation key sides test timed out');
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
      const result = await window.webContents.executeJavaScript(
        `(${runChecks.toString()})().catch(error => { throw new Error(error.stack); })`
      );
      console.log(JSON.stringify(result));
      clearTimeout(timer);
      app.exit(Object.values(result.checks).every(Boolean) ? 0 : 1);
    })
    .catch((error) => {
      clearTimeout(timer);
      console.error(error);
      app.exit(1);
    });
}
