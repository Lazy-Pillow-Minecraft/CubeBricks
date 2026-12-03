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
  const { state } = await import('./editor/state.js'),
    { CubeBricksProject, Group } = await import('./model.js');
  const key = (frame, value = [frame, 0, 0]) => ({ frame, value });
  state.project = new CubeBricksProject({
    formatId: 'bedrock_entity',
    groups: ['Alpha', 'Beta', 'Delta'].map((name) => new Group({ uid: name, name })),
    outliner: ['Alpha', 'Beta', 'Delta'],
    animations: [
      {
        uid: 'clip',
        name: 'walk',
        fps: 24,
        length: 12,
        loop: 'loop',
        tracks: {
          Alpha: {
            position: [key(0), key(6, ['q.anim_time+6', 2, 3]), key(12)],
            scale: [key(0, [1, 1, 1]), key(6, [2, 2, 2])],
            rotation: [key(0), key(12, [0, 90, 0])]
          },
          Beta: { position: [key(0)], rotation: [key(0)] },
          Delta: { position: [key(0), key(3), key(10)] }
        }
      }
    ]
  });
  state.activeAnimationUid = 'clip';
  state.selectedUid = 'Alpha';
  state.selectedUids = new Set(['Alpha']);
  state.selectedAnimationKeys = [];
  $('.mode-tab[data-mode="animate"]').click();
  await wait(460);
  const checks = {},
    timeline = $('#animationTimeline'),
    original = () => state.project.animations.find((clip) => clip.uid === 'clip');
  const geometry = () => JSON.stringify({ elements: state.project.elements, groups: state.project.groups });
  const initialGeometry = geometry(),
    card = (uid) => $(`[data-animation-select="${uid}"]`);
  const press = async (target, key, modifiers = {}) => {
    target.focus({ preventScroll: true });
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ctrlKey: true, ...modifiers })
    );
    target.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, ctrlKey: true, ...modifiers }));
    await wait(70);
  };
  const context = (target) => {
    const rect = target.getBoundingClientRect();
    target.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rect.left + 7, clientY: rect.top + 7 })
    );
  };
  const menu = () => [...$('#contextMenu').querySelectorAll(':scope > button')];
  const pointer = (target) => {
    const rect = target.getBoundingClientRect(),
      options = {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 81,
        clientX: rect.left + 7,
        clientY: rect.top + 7
      };
    target.dispatchEvent(new PointerEvent('pointerdown', options));
    window.dispatchEvent(new PointerEvent('pointerup', options));
  };
  const group = async (uid) => {
    pointer($(`[data-animation-bone="${uid}"]`));
    await wait(450);
  };
  const marker = (uid, frame, channel) =>
    $(`[data-animation-bone-row="${uid}"][data-animation-channel="${channel}"] [data-animation-key="${frame}"]`);
  const seek = (frame) => {
    const ruler = timeline.querySelector('[data-animation-ruler]'),
      rect = ruler.getBoundingClientRect();
    const width = parseFloat(getComputedStyle(timeline).getPropertyValue('--animation-frame-width'));
    const options = {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerId: 82,
      clientX: rect.left + 24 + frame * width,
      clientY: rect.top + 10
    };
    ruler.dispatchEvent(new PointerEvent('pointerdown', options));
    window.dispatchEvent(new PointerEvent('pointerup', options));
  };
  checks.removeCrossAndDropdown =
    !$('[data-animation-remove]') && !$('#animationSettings [data-animation-info="loop"]');
  checks.threeLoopModes = true;
  for (const mode of ['once', 'hold', 'loop']) {
    $('[data-animation-loop="clip"]').click();
    const button = $('[data-animation-loop="clip"]');
    checks.threeLoopModes &&= original().loop === mode && button.dataset.loopMode === mode;
    if (mode === 'hold')
      checks.holdMirrorsOnceIcon = getComputedStyle(button.firstElementChild).transform === 'matrix(-1, 0, 0, 1, 0, 0)';
    const image = new Image();
    image.src = getComputedStyle(button.firstElementChild).maskImage.slice(5, -2);
    try {
      await image.decode();
    } catch {
      checks.threeLoopModes = false;
    }
  }
  context(card('clip'));
  checks.animationMenuHasFourActions = menu().length === 4 && !$('#contextMenu svg');
  menu()[1].click();
  const copiedAnimation = JSON.stringify(original().tracks),
    beforePasteCount = state.project.animations.length;
  checks.animationMenuCopyRestoresKeyboardFocus = document.activeElement === card('clip');
  await press(document.activeElement, 'v');
  checks.animationPasteCreatesIndependentClip =
    state.project.animations.length === beforePasteCount + 1 &&
    state.activeAnimationUid !== 'clip' &&
    JSON.stringify(state.project.animations.find((clip) => clip.uid === state.activeAnimationUid).tracks) ===
      copiedAnimation;
  const beforeDuplicate = state.project.animations.length;
  await press(card(state.activeAnimationUid), 'd');
  checks.animationCtrlDCreatesCopy = state.project.animations.length === beforeDuplicate + 1;
  context(card(state.activeAnimationUid));
  menu()[3].click();
  checks.animationInPlaceMenuDuplicates =
    state.project.animations.length === beforeDuplicate + 2 &&
    new Set(state.project.animations.map((clip) => clip.uid)).size === state.project.animations.length &&
    new Set(state.project.animations.map((clip) => clip.name)).size === state.project.animations.length;
  const beforeCutCount = state.project.animations.length;
  await press(card(state.activeAnimationUid), 'x');
  checks.animationCutRemovesOneClip = state.project.animations.length === beforeCutCount - 1;
  await press($('#animationList'), 'v');
  checks.animationCutCanPasteBack = state.project.animations.length === beforeCutCount;
  context(card(state.activeAnimationUid));
  menu()[0].click();
  checks.animationMenuDeletes = state.project.animations.length === beforeCutCount - 1;
  card('clip').click();
  await wait(70);
  await group('Alpha');
  pointer(marker('Alpha', 6, 'position'));
  await press(timeline, 'c');
  await group('Beta');
  pointer(marker('Beta', 0, 'rotation'));
  seek(30);
  const wrongHistory = state.history.length;
  await press(timeline, 'v');
  checks.wrongChannelPasteDoesNothing =
    !original().tracks.Beta.rotation.some((key) => key.frame === 30) && state.history.length === wrongHistory;
  pointer(marker('Beta', 0, 'position'));
  seek(30);
  await press(timeline, 'v');
  checks.framePasteUsesSelectedGroupAndCursor = original().tracks.Beta.position.some(
    (key) => key.frame === 30 && key.value[0] === 'q.anim_time+6'
  );
  checks.framePasteExtendsEndMarker =
    original().length === 30 &&
    parseFloat(timeline.querySelector('[data-animation-ruler]').style.getPropertyValue('--animation-end')) ===
      24 + 30 * 18;
  context(marker('Beta', 30, 'position'));
  checks.frameMenuHasThreeActions = menu().length === 3;
  menu()[1].click();
  await press(timeline, 'x');
  checks.frameCutRemovesOnlySelectedKey =
    !original().tracks.Beta.position.some((key) => key.frame === 30) && original().tracks.Beta.rotation.length === 1;
  await press(timeline, 'v');
  checks.frameCutCanPasteBack = original().tracks.Beta.position.some((key) => key.frame === 30);
  seek(40);
  const beforeDuplicateHistory = state.history.length;
  await press(timeline, 'd');
  checks.frameCtrlDUsesCursorAndOneUndoStep =
    original().tracks.Beta.position.some((key) => key.frame === 40) &&
    state.history.length === beforeDuplicateHistory + 1 &&
    original().length === 40;
  await press(timeline, 'z');
  checks.framePasteUndoRestoresEnd =
    !original().tracks.Beta.position.some((key) => key.frame === 40) && original().length === 30;
  await press(timeline, 'z', { shiftKey: true });
  checks.framePasteRedoRestoresEnd =
    original().tracks.Beta.position.some((key) => key.frame === 40) && original().length === 40;
  await group('Alpha');
  state.selectedAnimationKeys = [
    { clipUid: 'clip', uid: 'Alpha', channel: 'position', frame: 6 },
    { clipUid: 'clip', uid: 'Alpha', channel: 'scale', frame: 6 },
    { clipUid: 'clip', uid: 'Alpha', channel: 'rotation', frame: 12 }
  ];
  seek(50);
  await press(timeline, 'c');
  await group('Beta');
  seek(100);
  await press(timeline, 'v');
  checks.singleGroupMultichannelPaste =
    original().tracks.Beta.position.some((key) => key.frame === 100) &&
    original().tracks.Beta.scale.some((key) => key.frame === 100) &&
    original().tracks.Beta.rotation.some((key) => key.frame === 106) &&
    state.selectedAnimationKeys.length === 3 &&
    original().length === 106;
  await group('Alpha');
  state.selectedAnimationKeys = [
    { clipUid: 'clip', uid: 'Alpha', channel: 'position', frame: 6 },
    { clipUid: 'clip', uid: 'Delta', channel: 'position', frame: 3 }
  ];
  seek(150);
  await press(timeline, 'c');
  await group('Beta');
  seek(200);
  await press(timeline, 'v');
  checks.multipleGroupsMatchNames =
    original().tracks.Alpha.position.some((key) => key.frame === 203) &&
    original().tracks.Delta.position.some((key) => key.frame === 200) &&
    !original().tracks.Beta.position.some((key) => key.frame === 200);
  state.project.getNode('Delta').name = 'Renamed';
  seek(250);
  await press(timeline, 'v');
  checks.unmatchedGroupsSkippedAndCursorReanchored =
    original().tracks.Alpha.position.some((key) => key.frame === 250) &&
    !original().tracks.Delta.position.some((key) => key.frame === 250) &&
    state.selectedAnimationKeys.length === 1;
  state.project.getNode('Delta').name = 'Delta';
  timeline.scrollLeft = 250 * 18 - 200;
  timeline.dispatchEvent(new Event('scroll'));
  context(marker('Alpha', 250, 'position'));
  menu()[0].click();
  checks.frameContextDeleteWorks = !original().tracks.Alpha.position.some((key) => key.frame === 250);
  checks.clipboardNeverEditsGeometry = geometry() === initialGeometry;
  const beforeTextShortcut = JSON.stringify(state.project.animations);
  await press($('#animationSettings [data-animation-info="name"]'), 'd');
  checks.textFieldsKeepNativeShortcuts = JSON.stringify(state.project.animations) === beforeTextShortcut;
  return checks;
}

const directory = path.resolve(
  process.env.CUBEBRICKS_CLIPBOARD_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-animation-clipboard-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-animation-clipboard-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_CLIPBOARD_PROFILE: directory };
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
    console.error('Animation clipboard test timed out');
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
