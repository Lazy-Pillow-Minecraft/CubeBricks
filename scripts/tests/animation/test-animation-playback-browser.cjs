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
  const { CubeBricksProject, Cube, Group } = await import('./model.js');
  const cube = new Cube({ uid: 'body', size: [2, 2, 2] });
  const group = new Group({ uid: 'rig', name: 'rig', children: [cube.uid] });
  state.project = new CubeBricksProject({
    formatId: 'bedrock_entity',
    elements: [cube],
    groups: [group],
    outliner: [group.uid],
    animations: [
      {
        uid: 'playback',
        name: 'playback',
        fps: 24,
        length: 1200,
        loop: 'loop',
        tracks: {
          rig: {
            position: [
              { frame: 0, value: [0, 0, 0] },
              { frame: 24, value: [2, 0, 0] }
            ]
          }
        }
      }
    ]
  });
  state.activeAnimationUid = 'playback';
  state.selectedUid = group.uid;
  state.selectedUids = new Set([group.uid]);
  $('.mode-tab[data-mode="animate"]').click();
  await wait(350);
  const errors = [],
    checks = {},
    timeline = $('#animationTimeline'),
    canvas = $('#sceneCanvas'),
    gizmo = $('#transformGizmo');
  window.addEventListener('error', (event) => errors.push(event.message));
  for (const target of [timeline, canvas, gizmo]) {
    target.setPointerCapture = () => {};
    target.hasPointerCapture = () => false;
  }
  const clip = () => state.project.animations.find((clip) => clip.uid === state.activeAnimationUid);
  const pointer = (type, target, point, button = 0) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 98,
        button,
        buttons: type === 'pointermove' ? 1 : 0,
        clientX: point.x,
        clientY: point.y
      })
    );
  const clickKey = (frame) => {
    const key = $(`[data-animation-bone-row="rig"][data-animation-channel="position"] [data-animation-key="${frame}"]`);
    const rect = key.getBoundingClientRect(),
      point = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    pointer('pointerdown', key, point);
    pointer('pointerup', window, point);
  };
  const shortcut = async (key, { shiftKey = false, ctrlKey = true, target = timeline } = {}) => {
    target.focus();
    target.dispatchEvent(
      new KeyboardEvent('keydown', {
        key,
        code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
        ctrlKey,
        shiftKey,
        bubbles: true,
        cancelable: true
      })
    );
    await wait(45);
  };
  $('#animationPlay').click();
  await wait(80);
  checks.explicitPlayStartsClock = state.timelinePlaying && state.timelineFrame > 0;
  clickKey(0);
  checks.selectingKeyKeepsPlaying = state.timelinePlaying;
  const field = $('#animationFrameProperties [data-animation-channel="position"][data-axis="0"]');
  field.value = '3';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await wait(45);
  checks.editingPropertyKeepsPlaying = state.timelinePlaying && clip().tracks.rig.position[0].value[0] === 3;
  await shortcut('c');
  await shortcut('v');
  checks.pasteKeysKeepsPlaying = state.timelinePlaying && clip().tracks.rig.position.length >= 3;
  await shortcut('x');
  checks.cutKeysKeepsPlaying = state.timelinePlaying;
  await shortcut('v');
  checks.repasteKeysKeepsPlaying = state.timelinePlaying;
  await shortcut('z');
  checks.undoKeepsPlaying = state.timelinePlaying;
  await shortcut('z', { shiftKey: true });
  checks.redoKeepsPlaying = state.timelinePlaying;
  const rulerPoint = (frame) => {
    const rect = timeline.querySelector('[data-animation-ruler]').getBoundingClientRect();
    const width = parseFloat(getComputedStyle(timeline).getPropertyValue('--animation-frame-width'));
    return { x: rect.left + 24 + frame * width, y: rect.top + 7 };
  };
  const ruler = timeline.querySelector('[data-animation-ruler]');
  pointer('pointerdown', ruler, rulerPoint(10));
  checks.scrubPressPausesPlayback = !state.timelinePlaying && state.timelineFrame === 10;
  pointer('pointermove', window, rulerPoint(15));
  await wait(70);
  checks.scrubbingStaysPausedAtTarget = !state.timelinePlaying && state.timelineFrame === 15;
  pointer('pointerup', window, rulerPoint(15));
  await wait(70);
  checks.scrubReleaseRemainsPaused = !state.timelinePlaying && !state.timelineScrubbing && state.timelineFrame === 15;
  pointer('pointerdown', ruler, rulerPoint(18));
  pointer('pointerup', window, rulerPoint(18));
  await wait(35);
  checks.scrubbingWhilePausedDoesNotStartPlayback = !state.timelinePlaying && state.timelineFrame === 18;
  $('#animationPlay').click();
  checks.explicitPlayResumesAfterScrub = state.timelinePlaying;
  $('#animationStart').click();
  checks.goToStartKeepsPlaying = state.timelinePlaying;
  $('#animationEnd').click();
  checks.goToEndKeepsPlaying = state.timelinePlaying;
  $('#animationStart').click();
  pointer('pointerdown', ruler, rulerPoint(60), 2);
  pointer('pointerup', window, rulerPoint(60), 2);
  await wait(35);
  checks.endFrameEditKeepsPlaying = state.timelinePlaying && clip().length === 60;
  $('.tool[data-tool="rotate"]').click();
  await wait(30);
  $('.tool[data-tool="move"]').click();
  await wait(40);
  checks.toolChangesKeepPlaying = state.timelinePlaying;
  const handle = gizmo.querySelector('[data-kind="free"]');
  if (!handle) throw Error('Missing standard animation Move handle');
  const polygon = handle.dataset.hitPoints
    .split('|')[0]
    .split(';')
    .map((point) => point.split(',').map(Number));
  const bounds = gizmo.getBoundingClientRect(),
    center = {
      x: bounds.left + polygon.reduce((sum, point) => sum + point[0], 0) / polygon.length,
      y: bounds.top + polygon.reduce((sum, point) => sum + point[1], 0) / polygon.length
    };
  pointer('pointerdown', handle, center);
  const editingFrame = state.timelineFrame;
  await wait(80);
  checks.gizmoDragKeepsSwitchOnAndHoldsTime =
    state.timelinePlaying && state.timelineFrame === editingFrame && state.dragging?.type === 'animation-transform';
  const moved = { x: center.x + 40, y: center.y - 10 };
  pointer('pointermove', gizmo, moved);
  await wait(30);
  checks.gizmoWritesWhileSwitchStaysOn = state.timelinePlaying && state.dragging?.recording;
  pointer('pointerup', gizmo, moved);
  await wait(80);
  checks.gizmoReleaseResumesClock = state.timelinePlaying && !state.dragging && state.timelineFrame !== editingFrame;
  $('.mode-tab[data-mode="paint"]').click();
  const suspended = state.timelineFrame;
  await wait(80);
  checks.leavingModeRetainsSwitch = state.timelinePlaying && state.timelineFrame === suspended;
  $('.mode-tab[data-mode="animate"]').click();
  await wait(80);
  checks.returningModeResumesClock = state.timelinePlaying && state.timelineFrame !== suspended;
  const fps = $('#animationSettings [data-animation-info="fps"]');
  fps.value = '30';
  fps.dispatchEvent(new Event('change', { bubbles: true }));
  checks.fpsEditKeepsPlaying = state.timelinePlaying;
  const beforeImport = state.project.animations.length;
  const transfer = new DataTransfer();
  transfer.items.add(
    new File(
      [
        JSON.stringify({
          format_version: '1.8.0',
          animations: {
            'animation.playback.imported': { loop: true, animation_length: 1, bones: { rig: { position: [0, 0, 0] } } }
          }
        })
      ],
      'playback.animation.json',
      { type: 'application/json' }
    )
  );
  $('#animationImportInput').files = transfer.files;
  $('#animationImportInput').dispatchEvent(new Event('change'));
  await wait(100);
  checks.importingClipKeepsPlaying = state.timelinePlaying && state.project.animations.length === beforeImport + 1;
  $('#animationCreate').click();
  await wait(45);
  checks.creatingClipKeepsPlaying = state.timelinePlaying && clip().uid !== 'playback';
  const card = $('[data-animation-select="playback"]');
  card.click();
  await wait(45);
  checks.switchingClipKeepsPlaying = state.timelinePlaying && clip().uid === 'playback';
  const menuCard = $('[data-animation-select="playback"]'),
    rect = menuCard.getBoundingClientRect();
  menuCard.dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rect.left + 10, clientY: rect.top + 10 })
  );
  checks.openingClipMenuKeepsPlaying = state.timelinePlaying && !$('#contextMenu').hidden;
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
  const beforeDuplicate = state.project.animations.length;
  await shortcut('d', { target: $('[data-animation-select="playback"]') });
  checks.duplicateClipKeepsPlaying = state.timelinePlaying && state.project.animations.length === beforeDuplicate + 1;
  while (state.project.animations.length) {
    await shortcut('Delete', { ctrlKey: false, target: $(`[data-animation-select="${state.activeAnimationUid}"]`) });
  }
  checks.deletingLastClipRetainsSwitch = state.timelinePlaying && !clip() && !$('#animationPlay').disabled;
  $('#animationPlay').click();
  checks.explicitPauseWorksWithEmptyList = !state.timelinePlaying;
  $('#animationCreate').click();
  await wait(30);
  checks.pausedStateStaysPausedAfterCreatingClip = !state.timelinePlaying;
  $('#animationPlay').click();
  await wait(50);
  $('#animationPlay').click();
  const paused = state.timelineFrame;
  await wait(60);
  checks.explicitPauseStopsClock = !state.timelinePlaying && state.timelineFrame === paused;
  const length = $('#animationSettings [data-animation-info="length"]');
  length.value = '6';
  length.dispatchEvent(new Event('change', { bubbles: true }));
  for (const mode of ['hold', 'once']) {
    for (let i = 0; clip().loop !== mode && i < 3; i++) $('[data-animation-loop="' + clip().uid + '"]').click();
    $('#animationStart').click();
    $('#animationPlay').click();
    const until = performance.now() + 1500;
    while (state.timelinePlaying && performance.now() < until) await wait(25);
    const final = state.timelineFrame;
    await wait(50);
    checks[mode + 'NaturallyStopsPlayback'] =
      !state.timelinePlaying && final === state.timelineFrame && final === (mode === 'hold' ? clip().length : 0);
    $('#animationStart').click();
    checks[mode + 'DoesNotRestartOnSeek'] = !state.timelinePlaying;
  }
  checks.noInputErrors = errors.length === 0;
  if (errors.length) throw Error(errors.join('\n'));
  return checks;
}

const directory = path.resolve(
  process.env.CUBEBRICKS_PLAYBACK_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-playback-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-playback-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_PLAYBACK_PROFILE: directory };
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
    console.error('Animation playback test timed out');
    app.exit(1);
  }, 45000);
  app
    .whenReady()
    .then(async () => {
      const window = new BrowserWindow({
        show: false,
        width: 1400,
        height: 950,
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
