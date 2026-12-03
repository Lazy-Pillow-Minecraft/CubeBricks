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
    { CubeBricksProject, Group } = await import('./model.js');
  state.project = new CubeBricksProject({
    formatId: 'bedrock_entity',
    groups: [new Group({ uid: 'l', name: 'Arm_Left' }), new Group({ uid: 'r', name: 'Arm_Right' })],
    outliner: ['l', 'r'],
    animations: [
      {
        uid: 'clip',
        name: 'test',
        fps: 24,
        length: 24,
        loop: 'loop',
        tracks: {
          l: {
            position: [
              { frame: 0, value: [1, 2, 3] },
              { frame: 12, value: [7, 8, 9] }
            ],
            transitions: { position: [{ from: 0, to: 12, type: 'easeinoutquad' }] }
          },
          r: {
            position: [
              { frame: 0, value: [30, 40, 50] },
              { frame: 7, value: [3, 4, 5] }
            ]
          }
        }
      }
    ]
  });
  state.activeAnimationUid = 'clip';
  state.selectedUid = 'l';
  state.selectedUids = new Set(['l']);
  state.selectedAnimationKeys = [];
  $('.mode-tab[data-mode="animate"]').click();
  await wait(180);
  $('[data-tool="toolbox"]').click();
  await wait(60);
  const checks = {},
    errors = [],
    root = $('#toolboxOptions'),
    timeline = $('#animationTimeline');
  window.addEventListener('error', (event) => errors.push(event.message));
  const button = () => root.querySelector('[data-toolbox-action="mirror-animation"]');
  const clip = () => state.project.animations[0];
  const pointer = (target, ctrlKey = false) => {
    const r = target.getBoundingClientRect(),
      options = {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 72,
        ctrlKey,
        clientX: r.left + 7,
        clientY: r.top + 7
      };
    target.dispatchEvent(new PointerEvent('pointerdown', options));
    window.dispatchEvent(new PointerEvent('pointerup', options));
  };
  const cell = (frame) =>
    timeline.querySelector(
      `[data-animation-bone-row="l"][data-animation-channel="position"] [data-animation-key="${frame}"]`
    );
  checks.animationHasOwnTool = !root.hidden && Boolean(button()) && root.querySelectorAll('button').length === 1;
  checks.noSelectionDisablesTool = button().disabled;
  const icon = button().querySelector('.ui-mask-icon'),
    mask = getComputedStyle(icon).maskImage;
  checks.suppliedIconUsed = mask.includes('animation-mirror.svg') && icon.getBoundingClientRect().width > 0;
  const iconImage = new Image();
  iconImage.src = /url\(["']?(.*?)["']?\)/.exec(mask)[1];
  checks.svgLoads = await new Promise((resolve) => {
    iconImage.onload = () => resolve(true);
    iconImage.onerror = () => resolve(false);
  });
  pointer(cell(0));
  await wait(45);
  pointer(cell(12), true);
  await wait(45);
  checks.selectionEnablesTool = !button().disabled && state.selectedAnimationKeys.length === 2;
  const source = JSON.stringify(clip().tracks.l),
    geometry = JSON.stringify(state.project.groups),
    history = state.history.length;
  const prior = JSON.stringify(clip());
  button().click();
  await wait(80);
  checks.positionMirrored =
    JSON.stringify(clip().tracks.r.position.find((key) => key.frame === 12).value) === '[-7,8,9]';
  checks.sourceUnchanged = JSON.stringify(clip().tracks.l) === source;
  checks.existingUnselectedFrameSurvives = clip().tracks.r.position.some((key) => key.frame === 7);
  checks.originalTimesRetained = clip().tracks.r.position.some((key) => key.frame === 12);
  checks.oneUndoStep = state.history.length === history + 1;
  checks.modelRestPoseUnchanged = JSON.stringify(state.project.groups) === geometry;
  checks.copiesSelectedInCounterpart =
    state.selectedUid === 'r' &&
    state.selectedAnimationKeys.every((key) => key.uid === 'r' && key.channel === 'position');
  const shortcut = async (shiftKey) => {
    timeline.focus();
    for (const type of ['keydown', 'keyup'])
      timeline.dispatchEvent(
        new KeyboardEvent(type, { key: 'z', ctrlKey: true, shiftKey, bubbles: true, cancelable: true })
      );
    await wait(90);
  };
  await shortcut(false);
  checks.undoRestoresDestination = JSON.stringify(clip()) === prior;
  await shortcut(true);
  checks.redoRestoresMirror = clip().tracks.r.position.some((key) => key.frame === 12 && key.value[0] === -7);
  // The toolbox action must leave playback intent and the playhead alone.
  $('#animationPlay').click();
  await wait(35);
  const playing = state.timelinePlaying;
  if (button().disabled) throw Error('Mirror selection lost after redo');
  const time = state.timelineFrame;
  button().click();
  await wait(35);
  checks.mirroringKeepsPlayback = playing && state.timelinePlaying && state.timelineFrame >= time;
  $('#animationPlay').click();
  $('.mode-tab[data-mode="edit"]').click();
  $('[data-tool="toolbox"]').click();
  await wait(40);
  checks.editToolboxRetained = !button() && Boolean(root.querySelector('[data-toolbox-picker="category"]'));
  checks.noErrors = errors.length === 0;
  return { checks, errors };
}

const directory = path.resolve(
  process.env.CUBEBRICKS_ANIMATION_MIRROR_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-animation-mirror-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-animation-mirror-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_ANIMATION_MIRROR_PROFILE: directory };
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
    console.error('Animation mirror test timed out');
    app.exit(1);
  }, 45000);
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
