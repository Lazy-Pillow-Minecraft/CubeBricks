const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const directory = path.resolve(
  process.env.CUBEBRICKS_ANIMATION_SMOKE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-animation-editing-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-animation-editing-')
)
  throw new Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_ANIMATION_SMOKE: directory };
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
  const failures = [],
    timeout = setTimeout(() => {
      console.error('Animation editing timed out');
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
      window.webContents.on('console-message', (_event, level, message) => {
        if (level >= 3 && !message.startsWith('Failed to load resource:')) failures.push(message);
      });
      await window.loadFile(path.resolve('src/index.html'));
      const result = await window.webContents.executeJavaScript(`(async () => {
      const $ = selector => document.querySelector(selector), wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      const until = performance.now() + 12000;
      while ($('#startupCover') && performance.now() < until) await wait(50);
      $('[data-home-format="bedrock_entity"]').click(); $('#newModelProjectForm').requestSubmit(); await wait(100);
      const { state } = await import('./editor/state.js');
      const { Cube, Group, CubeBricksProject } = await import('./model.js');
      const { WebGLSceneRenderer } = await import('./render/webgl-renderer.js');
      const { buildCameraState, projectScreenPoint } = await import('./render/viewport-math.js');
      const cube = new Cube({ uid: 'animated-cube', position: [-1, 2, -1], size: [2, 2, 2] });
      const child = new Group({ uid: 'animated-child', name: 'child', pivot: [0, 2, 0], children: [cube.uid] });
      const parent = new Group({ uid: 'animated-parent', name: 'parent', children: [child.uid] });
      state.project = new CubeBricksProject({ name: '电鳗发电机', formatId: 'bedrock_entity', elements: [cube], groups: [parent, child], outliner: [parent.uid] });
      state.selectedUid = null; state.selectedUids = new Set(); state.blockbenchControls = false;
      const canvas = $('#sceneCanvas'), gizmo = $('#transformGizmo');
      for (const target of [canvas, gizmo]) { target.setPointerCapture = () => {}; target.hasPointerCapture = () => false; }
      let uploads = 0, draws = 0, sceneRenderer;
      const upload = WebGLSceneRenderer.prototype.uploadBuffer, draw = WebGLSceneRenderer.prototype.drawBuffer;
      WebGLSceneRenderer.prototype.uploadBuffer = function(...args) { if (this.canvas === canvas) uploads++; return upload.apply(this, args); };
      WebGLSceneRenderer.prototype.drawBuffer = function(...args) { if (this.canvas === canvas) { draws++; sceneRenderer = this; } return draw.apply(this, args); };
      const animationButton = $('.mode-tab[data-mode="animate"]'); animationButton.click(); await wait(300);
      const result = { fiveTools: [...document.querySelectorAll('.tool[data-tool]')].filter(button => !button.hidden).map(button => button.dataset.tool).join(',') === 'move,resize,rotate,pivot,toolbox',
        noAnimationInitially: !state.project.animations.length };
      const rect = canvas.getBoundingClientRect(), camera = buildCameraState({ ...state, projection: state.projection }, rect.width / rect.height, rect.width, rect.height);
      const screen = projectScreenPoint([0, 3, 0], camera.matrix, rect.width, rect.height);
      const clickModel = shiftKey => {
        const options = { bubbles: true, cancelable: true, button: 0, pointerId: 4, clientX: rect.left + screen.x, clientY: rect.top + screen.y, shiftKey };
        canvas.dispatchEvent(new PointerEvent('pointerdown', options)); canvas.dispatchEvent(new PointerEvent('pointerup', options));
      };
      clickModel(false); await wait(50); result.nearestGroupPicked = state.selectedUid === child.uid;
      clickModel(true); await wait(50); result.shiftPicksParent = state.selectedUid === parent.uid;
      $('#outliner [data-uid="animated-child"]').click();
      const initial = JSON.stringify({ elements: state.project.elements, groups: state.project.groups });
      const dragAxis = (tool, dx = 35, dy = 0) => {
        $('.tool[data-tool="' + tool + '"]').click();
        const handle = gizmo.querySelector('.gizmo-control[data-axis="0"]');
        if (!handle) return false;
        const box = handle.getBoundingClientRect(), options = { bubbles: true, cancelable: true, button: 0, pointerId: 5, clientX: box.right - 3, clientY: box.top + box.height / 2 };
        handle.dispatchEvent(new PointerEvent('pointerdown', options));
        gizmo.dispatchEvent(new PointerEvent('pointermove', { ...options, clientX: options.clientX + dx, clientY: options.clientY + dy }));
        if (state.mode === 'animate' && state.project.animations.length && tool !== 'pivot' && (dx || dy)) {
          const channel = tool === 'move' ? 'position' : tool === 'resize' ? 'scale' : 'rotation';
          const animation = state.project.animations.find(clip => clip.uid === state.activeAnimationUid);
          const live = animation?.tracks[state.selectedUid]?.[channel]?.some(key => key.frame === Math.round(state.timelineFrame));
          result.toolsWriteBeforeRelease = result.toolsWriteBeforeRelease !== false && Boolean(live);
        }
        gizmo.dispatchEvent(new PointerEvent('pointerup', { ...options, clientX: options.clientX + dx, clientY: options.clientY + dy }));
        return true;
      };
      dragAxis('move'); result.noClipNoEdit = initial === JSON.stringify({ elements: state.project.elements, groups: state.project.groups }) && !state.project.animations.length;
      $('#animationCreate').click(); await wait(150); result.clipCreated = state.project.animations.length === 1;
      const clip = state.project.animations[0];
      result.defaultNameUsesRomanizedProject = clip.name === 'animation.dian_man_fa_dian_ji.animation_1';
      const fields = channel => [...document.querySelectorAll('#animationFrameProperties input' + (channel ? '[data-animation-channel="' + channel + '"]' : ''))];
      result.noUnselectedFrameProperties = fields().length === 0;
      result.noWarningWithoutIssues = $('#animationList .animation-molang-warning').hidden;
      result.animationSettingsSeparator = getComputedStyle($('#animationSettings')).borderTopWidth === '1px'
        && getComputedStyle($('#animationSettings')).borderTopStyle === 'solid';
      const propertyToggle = channel => $('#animationFrameProperties [data-animation-expand="' + channel + '"]');
      result.noAddKeyButtons = !$('#animationFrameProperties [data-animation-add-key]');
      const noMoveHistory = state.history.length;
      dragAxis('move', 0, 0);
      result.zeroDragNoKey = !Object.keys(clip.tracks).length && state.history.length === noMoveHistory;
      const timeline = $('#animationTimeline'), lead = parseFloat(getComputedStyle($('#animationTimeline')).getPropertyValue('--animation-time-origin')), labels = [...timeline.querySelectorAll('[data-animation-bone]')];
      const row = timeline.querySelector('[data-animation-bone-row]'), ruler = timeline.querySelector('[data-animation-ruler]');
      result.locatorAddBadge = $('[data-action="addLocator"] .panel-action-add')?.textContent === '+';
      result.flatTimelineGroups = labels.length === 2 && labels.every(label => label.getBoundingClientRect().left === labels[0].getBoundingClientRect().left && getComputedStyle(label).paddingLeft === '9px');
      result.fullHeightNames = timeline.querySelector('.animation-bone-column').getBoundingClientRect().height >= timeline.clientHeight;
      const groupHeader = timeline.querySelector('.animation-bone-header'), groupHeaderBounds = groupHeader.getBoundingClientRect();
      result.groupHeaderContinuesList = getComputedStyle(groupHeader).backgroundColor === getComputedStyle(timeline.querySelector('.animation-bone-column')).backgroundColor && !groupHeader.classList.contains('animation-ruler');
      timeline.style.maxHeight = '60px'; timeline.scrollTop = 24; timeline.scrollLeft = 90;
      result.groupHeaderLocked = Math.abs(groupHeader.getBoundingClientRect().top - groupHeaderBounds.top) < 1 && Math.abs(groupHeader.getBoundingClientRect().left - groupHeaderBounds.left) < 1;
      timeline.scrollLeft = 160; timeline.scrollTop = 16;
      const panStart = { left: timeline.scrollLeft, top: timeline.scrollTop, frame: state.timelineFrame, history: state.history.length,
        selection: JSON.stringify(state.selectedAnimationKeys), tracks: JSON.stringify(clip.tracks) };
      const panBounds = timeline.getBoundingClientRect(), panPointer = { bubbles: true, cancelable: true, button: 1, buttons: 4,
        pointerId: 46, clientX: panBounds.left + 350, clientY: panBounds.top + 35 };
      const panDown = new PointerEvent('pointerdown', panPointer); timeline.dispatchEvent(panDown);
      const nativePan = new MouseEvent('mousedown', panPointer); timeline.dispatchEvent(nativePan);
      window.dispatchEvent(new PointerEvent('pointermove', { ...panPointer, clientX: panPointer.clientX - 64, clientY: panPointer.clientY - 8 }));
      result.middlePanTracksPointer = timeline.scrollLeft === panStart.left + 64 && timeline.scrollTop === panStart.top + 8;
      const checker = getComputedStyle(timeline.querySelector('.animation-timeline-content'));
      result.timelineCheckerParallax = Math.abs(parseFloat(checker.backgroundPositionX) - timeline.scrollLeft * .25 % 24) < .01
        && Math.abs(parseFloat(checker.backgroundPositionY) - timeline.scrollTop * .25 % 24) < .01;
      result.middlePanSuppressesAutoscroll = panDown.defaultPrevented && nativePan.defaultPrevented && getComputedStyle(timeline).cursor === 'grabbing';
      const heldPanLeft = timeline.scrollLeft, heldPanTop = timeline.scrollTop;
      await wait(70);
      result.middlePanDoesNotDrift = timeline.scrollLeft === heldPanLeft && timeline.scrollTop === heldPanTop;
      window.dispatchEvent(new PointerEvent('pointermove', { ...panPointer, clientX: panPointer.clientX - 48, clientY: panPointer.clientY - 4 }));
      result.middlePanReversesImmediately = timeline.scrollLeft === panStart.left + 48 && timeline.scrollTop === panStart.top + 4;
      window.dispatchEvent(new PointerEvent('pointerup', { ...panPointer, buttons: 0, clientX: panPointer.clientX - 48, clientY: panPointer.clientY - 4 }));
      result.middlePanLeavesModelAndCursor = state.timelineFrame === panStart.frame && state.history.length === panStart.history
        && JSON.stringify(state.selectedAnimationKeys) === panStart.selection && JSON.stringify(clip.tracks) === panStart.tracks
        && !timeline.classList.contains('is-panning');
      timeline.dispatchEvent(new PointerEvent('pointerdown', panPointer));
      window.dispatchEvent(new PointerEvent('pointercancel', panPointer));
      result.middlePanCancelCleansUp = !timeline.classList.contains('is-panning');
      timeline.scrollTop = 0; timeline.scrollLeft = 0; timeline.style.maxHeight = '';
      result.centerLinesOnly = getComputedStyle(row).backgroundImage === 'none' && getComputedStyle(row).borderBottomWidth === '0px' && getComputedStyle(row, '::before').height === '1px';
      result.rulerGridOnly = ruler.querySelectorAll('.animation-ruler-ticks > i').length > 0;
      result.rulerPastEnd = [...ruler.querySelectorAll('.animation-ruler-ticks > span')].some(tick => Number(tick.textContent) > clip.length);
      const previousWidth = timeline.scrollWidth;
      timeline.scrollLeft = timeline.scrollWidth; timeline.dispatchEvent(new Event('scroll'));
      result.continuousTimeline = timeline.scrollWidth > previousWidth && ruler.children.length < 30;
      timeline.scrollLeft = 0; timeline.dispatchEvent(new Event('scroll'));
      const rulerBounds = ruler.getBoundingClientRect();
      ruler.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 8, clientX: rulerBounds.left + lead + 40 * 18, clientY: rulerBounds.top + 10 }));
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 8 }));
      result.scrubPastEnd = state.timelineFrame === 40 && clip.length === 24;
      const unused = { bubbles: true, cancelable: true, pointerId: 40, clientX: ruler.getBoundingClientRect().left + lead / 2, clientY: ruler.getBoundingClientRect().top + 10 };
      ruler.dispatchEvent(new PointerEvent('pointerdown', { ...unused, button: 0 }));
      window.dispatchEvent(new PointerEvent('pointerup', { ...unused, button: 0 }));
      ruler.dispatchEvent(new PointerEvent('pointerdown', { ...unused, button: 2 }));
      window.dispatchEvent(new PointerEvent('pointerup', { ...unused, button: 2 }));
      ruler.dispatchEvent(new MouseEvent('contextmenu', { ...unused, button: 2 }));
      result.leadInInactive = state.timelineFrame === 40 && clip.length === 24;
      result.zeroTickInset = parseFloat(ruler.querySelector('.animation-ruler-ticks > span').style.left) === lead && lead > 8;
      $('#animationStart').click();
      dragAxis('move'); await wait(100);
      result.dragWritesKey = clip.tracks[child.uid]?.position?.length === 1 && clip.tracks[child.uid].position[0].value.some(value => Math.abs(value) > .01);
      const zeroKey = timeline.querySelector('[data-animation-bone-row="animated-child"] [data-animation-key="0"]').getBoundingClientRect();
      result.zeroKeyNotClipped = zeroKey.left > timeline.querySelector('.animation-bone-column').getBoundingClientRect().right;
      result.dragPreservesModel = initial === JSON.stringify({ elements: state.project.elements, groups: state.project.groups });
      result.onlySelectedPositionProperties = fields().length === 3 && fields('position').every(input => input.value !== '');
      const initialHistory = state.history.length, beforeExpandTracks = JSON.stringify(clip.tracks);
      propertyToggle('position').click();
      const expandedRow = propertyToggle('position').closest('.animation-vector-row');
      const expandedFields = [...expandedRow.querySelectorAll('input[data-animation-channel]')];
      const labelBoxes = [...expandedRow.querySelectorAll('.axis-inputs > label')].map(label => label.getBoundingClientRect());
      result.expandedFullWidthRows = expandedFields.length === 3 && expandedRow.classList.contains('is-expanded')
        && labelBoxes[0].top < labelBoxes[1].top && labelBoxes[1].top < labelBoxes[2].top
        && labelBoxes.every(box => box.width > expandedRow.clientWidth - 5)
        && expandedRow.querySelector('.animation-channel-name').getBoundingClientRect().bottom <= labelBoxes[0].top;
      result.expandDoesNotCreateKeys = state.history.length === initialHistory && JSON.stringify(clip.tracks) === beforeExpandTracks;
      propertyToggle('position').click();
      result.collapseRestoresNumericFields = fields('position').length === 3 && fields('position').every(input => input.type === 'number');
      const track = $('#animationTimeline .animation-track'), trackBounds = track.getBoundingClientRect();
      timeline.querySelector('[data-animation-bone="animated-child"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
      track.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 6, clientX: trackBounds.left + lead + 12 * 18, clientY: trackBounds.top + 10 }));
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 6 })); await wait(50);
      result.frameSelected = state.timelineFrame === 12;
      result.unselectedTimeHasNoProperties = fields().length === 0;
      track.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 9, ctrlKey: true, clientX: trackBounds.left + lead + 12.4 * 18, clientY: trackBounds.top + 10 }));
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 9, ctrlKey: true, clientX: trackBounds.left + lead + 12.65 * 18, clientY: trackBounds.top - 200 }));
      result.ctrlFreePlayhead = Math.abs(state.timelineFrame - 12.65) < .001;
      timeline.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', ctrlKey: false, bubbles: true }));
      result.playheadSnapOnRelease = state.timelineFrame === 13;
      timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true, bubbles: true }));
      result.playheadFreeOnPress = Math.abs(state.timelineFrame - 12.65) < .001;
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9 }));
      track.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 10, clientX: trackBounds.left + lead + 12 * 18, clientY: trackBounds.top + 10 }));
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 10 }));
      dragAxis('resize', 30, -30); await wait(50);
      const scale = $('#animationFrameProperties [data-animation-channel="scale"][data-axis="1"]');
      if (!scale) throw Error(JSON.stringify({ stage: 'scale properties', tool: state.tool, frame: state.timelineFrame, keys: state.selectedAnimationKeys, tracks: clip.tracks, result }));
      scale.value = '1.5'; scale.dispatchEvent(new Event('input', { bubbles: true })); await wait(50);
      result.onlySelectedScaleProperties = fields().length === 3 && fields('scale').every(input => input.value !== '');
      dragAxis('rotate', 0, 25); await wait(50);
      const rotationBeforePropertyEdit = JSON.stringify(clip.tracks[child.uid].rotation[0].value);
      const rotation = $('#animationFrameProperties [data-animation-channel="rotation"][data-axis="2"]');
      if (!rotation) throw Error(JSON.stringify({ stage: 'rotation properties', tool: state.tool, keys: state.selectedAnimationKeys, result }));
      rotation.value = '45'; rotation.dispatchEvent(new Event('input', { bubbles: true })); await wait(50);
      result.propertiesWriteKeys = clip.tracks[child.uid]?.scale?.[0]?.frame === 12 && clip.tracks[child.uid]?.scale?.[0]?.value[1] === 1.5 && clip.tracks[child.uid]?.rotation?.[0]?.value[2] === 45;
      const channelRows = [...timeline.querySelectorAll('[data-animation-bone-row="animated-child"]')];
      result.selectedGroupExpandsChannels = channelRows.map(row => row.dataset.animationChannel).join(',') === 'position,scale,rotation';
      result.channelsHaveIndependentKeys = channelRows[0].querySelectorAll('[data-animation-key]').length === 1
        && channelRows[1].querySelector('[data-animation-key="12"]') !== channelRows[2].querySelector('[data-animation-key="12"]');
      const shadeDeadline = performance.now() + 800;
      while (channelRows.some(row => row.getAnimations().length) && performance.now() < shadeDeadline) await wait(20);
      const channelAccent = getComputedStyle(timeline).getPropertyValue('--accent-rgb').split(',').map(value => value.trim()).join(', ');
      result.expandedChannelsHaveThemeBackground = channelRows.every(row => getComputedStyle(row).backgroundColor === 'rgba(' + channelAccent + ', 0.18)');
      $('#outliner [data-uid="animated-parent"]').click(); await wait(30);
      const foldedChild = timeline.querySelector('[data-animation-bone-row="animated-child"]');
      result.foldedMarkersMergeChannels = !foldedChild.hasAttribute('data-animation-channel') && foldedChild.querySelectorAll('[data-animation-key]').length === 2;
      const foldedKey = foldedChild.querySelector('[data-animation-key="12"]'), foldedBox = foldedKey.getBoundingClientRect();
      const foldedPointer = { bubbles: true, cancelable: true, button: 0, pointerId: 48, clientX: foldedBox.left + 7, clientY: foldedBox.top + 7 };
      foldedKey.dispatchEvent(new PointerEvent('pointerdown', foldedPointer));
      window.dispatchEvent(new PointerEvent('pointerup', foldedPointer)); await wait(30);
      result.frameSelectsAndExpandsGroup = state.selectedUid === child.uid && state.selectedUids.has(child.uid)
        && timeline.querySelectorAll('[data-animation-bone-row="animated-child"][data-animation-channel]').length === 3
        && timeline.querySelector('[data-animation-bone="animated-child"]').classList.contains('active');
      const clickKey = (frame, ctrlKey = false) => {
        const key = timeline.querySelector('[data-animation-bone-row="animated-child"][data-animation-channel="rotation"] [data-animation-key="' + frame + '"]')
          || timeline.querySelector('[data-animation-bone-row="animated-child"] [data-animation-key="' + frame + '"]');
        const bounds = key.getBoundingClientRect(), options = { bubbles: true, cancelable: true, button: 0, pointerId: 14, ctrlKey, clientX: (bounds.left + bounds.right) / 2, clientY: bounds.top + 7 };
        key.dispatchEvent(new PointerEvent('pointerdown', options));
        window.dispatchEvent(new PointerEvent('pointerup', options));
      };
      clickKey(0);
      result.keySelectionKeepsPlayhead = state.timelineFrame === 12 && state.selectedAnimationKeys[0].frame === 0;
      clickKey(12, true);
      result.multiKeyPropertiesHidden = state.selectedAnimationKeys.length === 2 && !fields().length;
      clickKey(0, true);
      result.singleKeyPropertiesRestored = state.selectedAnimationKeys.length === 1 && fields('rotation')[2].value === '45' && state.timelineFrame === 12;
      canvas.focus();
      const undoProject = state.project, undoMesh = sceneRenderer.animationMeshes.source;
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })); await wait(120);
      result.undoKey = JSON.stringify(state.project.animations[0].tracks[child.uid].rotation[0].value) === rotationBeforePropertyEdit && state.project.animations[0].tracks[child.uid].scale[0].value[1] === 1.5;
      result.animationUndoRetainsMesh = state.project === undoProject && sceneRenderer.animationMeshes.source === undoMesh;
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })); await wait(120);
      result.redoKey = state.project.animations[0].tracks[child.uid].rotation[0].value[2] === 45;
      dragAxis('resize', 30, 0); await wait(70);
      result.resizeWritesMatrixScale = state.project.animations[0].tracks[child.uid].scale[0].value[0] !== 1;
      const beforeRotate = JSON.stringify(state.project.animations[0].tracks[child.uid].rotation[0].value);
      dragAxis('rotate', 0, 25); await wait(70);
      result.rotationDragWritesKey = JSON.stringify(state.project.animations[0].tracks[child.uid].rotation[0].value) !== beforeRotate;
      $('.tool[data-tool="toolbox"]').click();
      result.animationToolboxHasOnlyMirror = Boolean($('[data-toolbox-action="mirror-animation"]')) && !$('#toolboxOptions [data-toolbox-picker]') && $('#snapButton').hidden
        && gizmo.hasAttribute('hidden') && !gizmo.childElementCount;
      $('.mode-tab[data-mode="edit"]').click(); $('.tool[data-tool="toolbox"]').click();
      $('[data-toolbox-choice="category"][data-value="rotate"]').click();
      result.editToolboxRetainsExistingTools = Boolean($('[data-toolbox-action="rotate"][data-base="pivot"][data-axis="y"][data-angle="90"]'));
      const beforeToolbox = JSON.stringify(state.project.animations);
      $('.mode-tab[data-mode="animate"]').click(); $('.tool[data-tool="toolbox"]').click();
      result.animationToolboxKeepsAnimationToolsAfterCategoryChange = Boolean($('[data-toolbox-action="mirror-animation"]')) && !$('#toolboxOptions [data-toolbox-picker]') && gizmo.hasAttribute('hidden')
        && JSON.stringify(state.project.animations) === beforeToolbox;
      $('.mode-tab[data-mode="edit"]').click(); $('.tool[data-tool="toolbox"]').click();
      result.editToolboxRestoresCategory = state.toolboxCategory === 'rotate' && !$('[data-toolbox-category="rotate"]').hidden;
      $('.mode-tab[data-mode="animate"]').click();
      const beforeOrtho = JSON.stringify(state.project.animations[0].tracks[child.uid].position);
      state.projection = 'orthographic'; dragAxis('move', 30, 0); await wait(70);
      result.orthographicDragWritesKey = JSON.stringify(state.project.animations[0].tracks[child.uid].position) !== beforeOrtho;
      state.projection = 'perspective'; $('.tool[data-tool="move"]').click();
      await wait(250);
      const beforePlayUploads = uploads, beforePlayDraws = draws;
      $('#animationPlay').click(); await wait(1400);
      const selectionCursor = state.timelineFrame;
      clickKey(0);
      result.keySelectionKeepsPlayback = state.timelinePlaying && state.timelineFrame === selectionCursor;
      const playbackInfo = { playing: state.timelinePlaying, frame: state.timelineFrame, draws: draws - beforePlayDraws, uploads: uploads - beforePlayUploads };
      result.playing = state.timelinePlaying && state.timelineFrame !== 12 && draws > beforePlayDraws;
      result.matrixOnlyPlayback = uploads === beforePlayUploads;
      $('#animationPlay').click(); const paused = state.timelineFrame; await wait(70);
      result.pausedInPlace = !state.timelinePlaying && state.timelineFrame === paused;
      $('#animationEnd').click(); result.goToEnd = state.timelineFrame === clip.length;
      $('#animationStart').click(); result.goToStart = state.timelineFrame === 0;
      result.framesPreserveModel = initial === JSON.stringify({ elements: state.project.elements, groups: state.project.groups });
      result.serialization = new CubeBricksProject(JSON.parse(state.project.serialize())).animations[0].tracks[child.uid].scale[0].value[1] === 1.5;
      result.previewNotSerialized = !state.project.serialize().includes('_animationPose');
      const currentClip = () => state.project.animations[0];
      const setTimelineEnd = frame => {
        const header = timeline.querySelector('[data-animation-ruler]'), bounds = header.getBoundingClientRect();
        const width = parseFloat(getComputedStyle(timeline).getPropertyValue('--animation-frame-width'));
        const options = { bubbles: true, cancelable: true, button: 2, pointerId: 18, clientX: bounds.left + lead + frame * width, clientY: bounds.top + 10 };
        header.dispatchEvent(new PointerEvent('pointerdown', options));
        header.dispatchEvent(new MouseEvent('contextmenu', options));
        window.dispatchEvent(new PointerEvent('pointerup', options));
        timeline.dispatchEvent(new MouseEvent('contextmenu', options));
        result.rulerDoesNotOpenMenu = $('#contextMenu').hidden;
      };
      setTimelineEnd(20);
      result.rulerEndContext = currentClip().length === 20;
      const endMarker = timeline.querySelector('.animation-end-marker').getBoundingClientRect();
      const headerBounds = timeline.querySelector('[data-animation-ruler]').getBoundingClientRect();
      result.endBracketAligned = Math.abs(endMarker.right - 1 - headerBounds.left - lead - 20 * 18) < 1 && Math.abs(endMarker.top - headerBounds.top) < 1 && Math.abs(endMarker.bottom - headerBounds.bottom) < 1;
      result.afterEndDimmed = getComputedStyle(timeline.querySelector('.animation-ruler-after-end')).backgroundColor !== 'rgba(0, 0, 0, 0)';
      const keyAt = (frame, channel = null) => timeline.querySelector('[data-animation-bone-row="animated-child"]'
        + (channel ? '[data-animation-channel="' + channel + '"]' : '') + ' [data-animation-key="' + frame + '"]');
      result.onlyKeysChangeCursor = getComputedStyle(timeline.querySelector('[data-animation-bone-row]')).cursor === 'default' && getComputedStyle(keyAt(12)).cursor === 'grab';
      const zoomX = timeline.getBoundingClientRect().left + 580;
      const beforeAnchor = (timeline.scrollLeft + 400 - lead) / 18;
      timeline.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -180, clientX: zoomX }));
      const zoomedWidth = parseFloat(getComputedStyle(timeline).getPropertyValue('--animation-frame-width'));
      result.ctrlDensityZoom = zoomedWidth > 18 && Math.abs((timeline.scrollLeft + 400 - lead) / zoomedWidth - beforeAnchor) < .05;
      timeline.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: 180, clientX: zoomX }));
      timeline.scrollLeft = 0;
      const endHeader = timeline.querySelector('[data-animation-ruler]'), endBounds = endHeader.getBoundingClientRect();
      const endOptions = { bubbles: true, cancelable: true, button: 2, pointerId: 25, clientX: endBounds.left + lead + 30 * 18, clientY: endBounds.top + 10 };
      endHeader.dispatchEvent(new PointerEvent('pointerdown', endOptions));
      endHeader.dispatchEvent(new MouseEvent('contextmenu', endOptions));
      window.dispatchEvent(new PointerEvent('pointermove', { ...endOptions, clientX: endBounds.left + lead + 42 * 18, clientY: endBounds.top + 500 }));
      result.endDragPreviews = currentClip().length === 20 && parseFloat(timeline.querySelector('[data-animation-ruler]').style.getPropertyValue('--animation-end')) === lead + 42 * 18;
      window.dispatchEvent(new PointerEvent('pointerup', { ...endOptions, clientX: endBounds.left + lead + 42 * 18, clientY: endBounds.top + 500 }));
      result.endDragIgnoresHeight = currentClip().length === 42;
      timeline.dispatchEvent(new MouseEvent('contextmenu', { ...endOptions, clientX: endBounds.left + lead + 60 * 18 }));
      result.endReleaseNoSecondAction = currentClip().length === 42 && $('#contextMenu').hidden;
      canvas.focus();
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })); await wait(100);
      result.endDragSingleUndo = currentClip().length === 20;
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })); await wait(100);
      result.endDragRedo = currentClip().length === 42;
      setTimelineEnd(20);
      const endInput = $('#animationSettings [data-animation-info="length"]');
      endInput.value = '3'; endInput.dispatchEvent(new Event('change', { bubbles: true }));
      result.endInputClamped = currentClip().length === 12;
      setTimelineEnd(20);
      const keyDrag = (from, to, shiftKey = false, channel = null) => {
        const key = keyAt(from, channel), bounds = key.getBoundingClientRect();
        const x = (bounds.left + bounds.right) / 2, y = (bounds.top + bounds.bottom) / 2;
        const width = parseFloat(getComputedStyle(timeline).getPropertyValue('--animation-frame-width'));
        const options = { bubbles: true, cancelable: true, button: 0, pointerId: 19, clientX: x, clientY: y };
        key.dispatchEvent(new PointerEvent('pointerdown', options));
        const source = JSON.stringify(currentClip().tracks);
        const cursor = state.timelineFrame;
        window.dispatchEvent(new PointerEvent('pointermove', { ...options, clientX: x + (to - from) * width, clientY: y - 500 }));
        result.dragOnlyPreviews = source === JSON.stringify(currentClip().tracks);
        result.dragStaysInRow = key.closest('[data-animation-bone-row]').dataset.animationBoneRow === child.uid;
        window.dispatchEvent(new PointerEvent('pointerup', { ...options, clientX: x + (to - from) * width, clientY: y - 500, shiftKey }));
        result.retimingKeepsPlayhead = state.timelineFrame === cursor;
      };
      keyDrag(12, 36, false, 'scale');
      result.keyDragExtendsEnd = currentClip().length === 36 && currentClip().tracks[child.uid].scale.some(key => key.frame === 36)
        && currentClip().tracks[child.uid].rotation.some(key => key.frame === 12) && !currentClip().tracks[child.uid].rotation.some(key => key.frame === 36);
      const siblingChannels = JSON.stringify([currentClip().tracks[child.uid].position, currentClip().tracks[child.uid].rotation]);
      timeline.focus(); timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })); await wait(40);
      result.deleteOnlySelectedChannel = !currentClip().tracks[child.uid].scale.some(key => key.frame === 36)
        && JSON.stringify([currentClip().tracks[child.uid].position, currentClip().tracks[child.uid].rotation]) === siblingChannels;
      canvas.focus(); canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })); await wait(80);
      result.channelDeletionUndo = currentClip().tracks[child.uid].scale.some(key => key.frame === 36);
      setTimelineEnd(20);
      result.endCannotPrecedeLastKey = currentClip().length === 36;
      keyDrag(0, 60, true);
      result.shiftDropInsideEnd = currentClip().length === 36 && keyAt(36) && !keyAt(60);
      timeline.scrollLeft = 0;
      const edgeKey = keyAt(36), edgeBounds = edgeKey.getBoundingClientRect(), edgeX = timeline.getBoundingClientRect().right + 30;
      edgeKey.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 21, clientX: (edgeBounds.left + edgeBounds.right) / 2, clientY: edgeBounds.top + 7 }));
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 21, clientX: edgeX, clientY: edgeBounds.top - 500 }));
      const scrollDeadline = performance.now() + 1800;
      while (!timeline.scrollLeft && performance.now() < scrollDeadline) await wait(50);
      result.edgeAutoScroll = timeline.scrollLeft > 0;
      window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 21 }));
      result.cancelKeyDrag = Boolean(keyAt(36)) && !timeline.classList.contains('is-key-dragging');
      $('#animationCreate').click(); await wait(80);
      const futureUid = state.activeAnimationUid, futureClip = () => state.project.animations.find(clip => clip.uid === futureUid);
      timeline.scrollLeft = 0;
      const futureRuler = timeline.querySelector('[data-animation-ruler]'), futureBounds = futureRuler.getBoundingClientRect();
      futureRuler.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 31, clientX: futureBounds.left + lead + 8 * 18, clientY: futureBounds.top + 10 }));
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 31 }));
      const beforeFutureHistory = state.history.length;
      dragAxis('resize', 30, -30); await wait(80);
      const futureTrack = futureClip().tracks[child.uid];
      if (!futureTrack) throw new Error(JSON.stringify({ stage: 'future', tracks: Object.keys(futureClip().tracks), selection: [...state.selectedUids], mode: state.mode, tool: state.tool, frame: state.timelineFrame, result }));
      result.defaultStartCreated = ['position', 'rotation', 'scale'].every(channel => JSON.stringify(futureTrack[channel].find(key => key.frame === 0)?.value) === JSON.stringify(channel === 'scale' ? [1, 1, 1] : [0, 0, 0]));
      result.defaultAndDragOneHistory = state.history.length === beforeFutureHistory + 1;
      result.futureScalePropertiesOnly = fields().length === 3 && fields('scale').every(input => input.value !== '');
      canvas.focus(); canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })); await wait(100);
      result.defaultStartUndo = !Object.keys(futureClip().tracks).length;
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })); await wait(100);
      result.defaultStartRedo = futureClip().tracks[child.uid].scale.some(key => key.frame === 8) && futureClip().tracks[child.uid].scale.filter(key => key.frame === 0).length === 1;
      const futureCard = document.querySelector('[data-animation-select="' + futureUid + '"]');
      futureCard.focus(); futureCard.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })); await wait(80);
      timeline.scrollLeft = 0;
      const releaseRuler = timeline.querySelector('[data-animation-ruler]'), releaseBounds = releaseRuler.getBoundingClientRect();
      releaseRuler.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, ctrlKey: true, pointerId: 32, clientX: releaseBounds.left + lead + 8.65 * 18, clientY: releaseBounds.top + 10 }));
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 32 }));
      $('.tool[data-tool="rotate"]').click();
      const releaseHandle = gizmo.querySelector('.gizmo-control[data-axis="0"]'), releaseBox = releaseHandle.getBoundingClientRect();
      const releaseOptions = { bubbles: true, cancelable: true, button: 0, pointerId: 33, clientX: releaseBox.right - 3, clientY: releaseBox.top + releaseBox.height / 2 };
      releaseHandle.dispatchEvent(new PointerEvent('pointerdown', releaseOptions));
      gizmo.dispatchEvent(new PointerEvent('pointermove', { ...releaseOptions, clientY: releaseOptions.clientY + 25 }));
      const previewRotation = [...state.project.getNode(child.uid)._animationPose.rotation];
      const previewVertices = sceneRenderer.getWorldVertices(state.project, cube.uid).map(entry => [...entry.point]);
      const previewKeys = JSON.stringify(currentClip().tracks[child.uid]);
      gizmo.dispatchEvent(new PointerEvent('pointerup', { ...releaseOptions, clientY: releaseOptions.clientY + 25 }));
      const releasedRotation = state.project.getNode(child.uid)._animationPose.rotation;
      result.fractionalRotationRelease = previewRotation.every((value, axis) => Math.abs(value - releasedRotation[axis]) < 1e-8);
      result.fractionalMeshRelease = sceneRenderer.getWorldVertices(state.project, cube.uid).every((entry, i) => entry.point.every((value, axis) => Math.abs(value - previewVertices[i][axis]) < 1e-7));
      result.rotationReleaseKeepsValues = previewKeys === JSON.stringify(currentClip().tracks[child.uid]);
      const editorCache = sceneRenderer.staticCache;
      $('.mode-tab[data-mode="edit"]').click(); await wait(80);
      result.editorMeshRetained = sceneRenderer.staticCache === editorCache;
      animationButton.click(); await wait(120);
      result.animationMeshRetained = sceneRenderer.animationMeshes.ready(state.project, editorCache);
      $('.tool[data-tool="pivot"]').click(); dragAxis('pivot', 35, 0); await wait(80);
      result.pivotEditsModel = initial !== JSON.stringify({ elements: state.project.elements, groups: state.project.groups });
      const importedDocument = { format_version: '1.8.0', animations: { 'animation.test.imported': {
        animation_length: .3, loop: 'hold_on_last_frame', bones: { [state.project.getNode(child.uid).name]: {
          rotation: { '0.1250': [0, 0, 'q.anim_time * 720'] }, position: ['query.anim_time', 2, 'q.unavailable_preview_query']
        } }, sound_effects: { '0.2': { effect: 'step' } }
      } } };
      const beforeImportHistory = state.history.length, beforeImportCount = state.project.animations.length;
      const unselectedDocument = { animations: { 'animation.test.unselected': {
        animation_length: .5, bones: { [state.project.getNode(child.uid).name]: {
          position: { '0': [0, 0, 0], '0.25': [0, 'q.unselected_issue', 0] }
        } }
      } } };
      const transfer = new DataTransfer(); transfer.items.add(new File([JSON.stringify(importedDocument)], 'sample.animation.json', { type: 'application/json' }));
      transfer.items.add(new File([JSON.stringify(unselectedDocument)], 'unselected.animation.json', { type: 'application/json' }));
      $('#animationImportInput').files = transfer.files;
      $('#animationImportInput').dispatchEvent(new Event('change', { bubbles: true })); await wait(120);
      const importedUid = state.activeAnimationUid, importedClip = () => state.project.animations.find(clip => clip.uid === importedUid);
      result.nativeImportAppends = state.project.animations.length === beforeImportCount + 2 && importedClip().loop === 'hold';
      result.importCollectsOnlyCustomFields = state.project.molangVariables.length === 2
        && state.project.molangVariables.some(row => row.field === 'query.unavailable_preview_query')
        && state.project.molangVariables.some(row => row.field === 'query.unselected_issue')
        && state.project.molangVariables.every(row => row.name && row.value === 0);
      result.nativeImportSingleHistory = state.history.length === beforeImportHistory + 1;
      // Remove the discovered test inputs to exercise missing-data diagnostics.
      for (const button of [...document.querySelectorAll('#molangVariablesList [data-variable-remove]')]) {
        const uid = button.dataset.variableRemove;
        $('#molangVariablesList [data-variable-remove="' + uid + '"]').click(); await wait(20);
      }
      const warningFor = uid => document.querySelector('#animationList [data-animation-row="' + uid + '"] .animation-molang-warning');
      const unselectedClip = state.project.animations.find(clip => clip.name === 'animation.test.unselected');
      result.unselectedWarningWithoutOpening = state.activeAnimationUid === importedUid && !warningFor(unselectedClip.uid).hidden
        && warningFor(unselectedClip.uid).title.includes('query.unselected_issue')
        && !warningFor(clip.uid).title.includes('query.unselected_issue') && warningFor(clip.uid).hidden;
      result.nativeImportFractional = importedClip().tracks[child.uid].rotation.length === 1 && importedClip().tracks[child.uid].rotation[0].frame === 3;
      const importedKey = timeline.querySelector('[data-animation-bone-row="animated-child"] [data-animation-key="0"]');
      const importedBox = importedKey.getBoundingClientRect();
      const importedPointer = { bubbles: true, cancelable: true, button: 0, pointerId: 40, clientX: importedBox.left + 4, clientY: importedBox.top + 4 };
      importedKey.dispatchEvent(new PointerEvent('pointerdown', importedPointer));
      window.dispatchEvent(new PointerEvent('pointerup', importedPointer)); await wait(50);
      result.expressionFieldEditable = !fields('position')[0].readOnly && fields('position')[0].value.includes('query.anim_time');
      const changeInfo = (name, value) => {
        const input = $('#animationSettings [data-animation-info="' + name + '"]');
        input.value = value; input.dispatchEvent(new Event('change', { bubbles: true }));
      };
      state.timelineFrame = 1.5;
      changeInfo('fps', '48'); await wait(50);
      result.fpsPreservesSeconds = importedClip().tracks[child.uid].rotation[0].frame === 6 && Math.abs(state.timelineFrame - 3) < 1e-8 && importedClip().length === .3 * 48;
      result.molangUpdatesModel = Math.abs(state.project.getNode(child.uid)._animationPose.position[0] + .0625) < 1e-8
        && Math.abs(state.project.getNode(child.uid)._animationPose.rotation[2] - 45) < 1e-8;
      result.molangMissingQueryVisible = !warningFor(importedUid).hidden
        && warningFor(importedUid).title.includes('query.unavailable_preview_query');
      const warning = warningFor(importedUid);
      const warningImage = warning.querySelector('img');
      result.warningBesideListName = warning.closest('[data-animation-select]')?.parentElement.dataset.animationRow === importedUid
        && warning.previousElementSibling.classList.contains('animation-list-name')
        && warning.getBoundingClientRect().left >= warning.previousElementSibling.getBoundingClientRect().right
        && !$('#animationSettings .animation-molang-warning');
      await warningImage.decode();
      result.warningUsesOriginalSvg = warningImage.src.endsWith('/assets/ui-icons/warning.svg')
        && getComputedStyle(warningImage).filter === 'none' && getComputedStyle(warningImage).maskImage === 'none';
      result.noMolangNoticeParagraphs = !$('#animationSettings p:not(.animation-unbound)');
      const { ConfigKey, configRegistry } = await import('./common/config/app-config.js');
      const previousLanguage = configRegistry.get(ConfigKey.LANGUAGE);
      configRegistry.set(ConfigKey.LANGUAGE, 'en'); await wait(60);
      result.molangEnglishTooltip = warningFor(importedUid).title.includes('Missing query data: query.unavailable_preview_query');
      configRegistry.set(ConfigKey.LANGUAGE, 'zh-Hans'); await wait(60);
      result.molangChineseTooltip = warningFor(importedUid).title.includes('缺少查询数据：query.unavailable_preview_query');
      configRegistry.set(ConfigKey.LANGUAGE, previousLanguage); await wait(60);
      const oldDesktop = window.cubeBricksDesktop; let captured;
      window.cubeBricksDesktop = { exportProject: async payload => { captured = JSON.parse(payload.modelContent); return { filePath: 'test.animation.json' }; } };
      $('#animationExport').click(); await wait(30);
      $('.app-prompt-dialog .app-prompt-actions button').click();
      const exportDeadline = performance.now() + 1800;
      while (!captured && performance.now() < exportDeadline) await wait(50);
      const ordered = value => Array.isArray(value) ? value.map(ordered) : value && typeof value === 'object'
        ? Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])])) : value;
      result.nativeExportCurrent = JSON.stringify(ordered(captured)) === JSON.stringify(ordered(importedDocument));
      if (!result.nativeExportCurrent) throw new Error(JSON.stringify({ captured, expected: importedDocument, toast: $('#toast')?.textContent, dialogs: [...document.querySelectorAll('dialog[open]')].map(dialog => dialog.textContent), desktop: Boolean(window.cubeBricksDesktop?.exportProject) }));
      window.cubeBricksDesktop = oldDesktop;
      const originalExpression = importedClip().tracks[child.uid].position[0].value[0];
      const otherAxes = JSON.stringify(importedClip().tracks[child.uid].position[0].value.slice(1));
      propertyToggle('position').click();
      const expressionInput = $('#animationFrameProperties .animation-property-fields input[data-animation-channel="position"][data-axis="0"]');
      expressionInput.focus();
      const expressionHistory = state.history.length;
      const typeExpression = text => {
        expressionInput.value = text; expressionInput.setSelectionRange(text.length, text.length);
        expressionInput.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
      };
      typeExpression('math.s');
      const completions = $('#molang-completions');
      result.molangCompletionShown = !completions.hidden && completions.querySelectorAll('[role="option"]').length >= 2;
      expressionInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      result.molangCompletionArrows = completions.children[1].getAttribute('aria-selected') === 'true';
      expressionInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
      expressionInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      result.molangTabCompletes = expressionInput.value === 'math.sin()' && expressionInput.selectionStart === 9
        && document.activeElement === expressionInput && completions.hidden;
      const editedSource = 'v.offset = 2; return math.sin(q.anim_time * 180) * 10 + v.offset;';
      typeExpression(editedSource); await wait(60);
      const mirror = expressionInput.closest('.molang-editor').querySelector('[data-molang-mirror]');
      result.molangSyntaxColors = ['function', 'query', 'variable', 'number', 'keyword', 'operator'].every(kind => mirror.querySelector('.molang-' + kind))
        && new Set([...mirror.querySelectorAll('span')].map(span => getComputedStyle(span).color)).size >= 5;
      result.molangEditVerbatim = importedClip().tracks[child.uid].position[0].value[0] === editedSource
        && JSON.stringify(importedClip().tracks[child.uid].position[0].value.slice(1)) === otherAxes
        && state.project.serialize().includes(editedSource);
      result.molangEditLive = Math.abs(state.project.getNode(child.uid)._animationPose.position[0] - (Math.sin(3 / 48 * Math.PI) * 10 + 2)) < 1e-8;
      result.molangFocusedUndoBatch = state.history.length === expressionHistory + 1;
      expressionInput.blur(); propertyToggle('position').click();
      result.molangCollapseKeepsSource = fields('position')[0].value === editedSource && !fields('position')[0].readOnly;
      canvas.focus();
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })); await wait(100);
      result.molangEditUndo = importedClip().tracks[child.uid].position[0].value[0] === originalExpression;
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })); await wait(100);
      result.molangEditRedo = importedClip().tracks[child.uid].position[0].value[0] === editedSource;
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })); await wait(100);
      const { formatMolang, inlineMolang } = await import('./common/molang/format.js');
      const linkedHistory = state.history.length;
      const inlineField = axis => $('#animationFrameProperties .animation-property-fields [data-animation-channel="position"][data-axis="' + axis + '"]');
      // Inactive hidden windows update activeElement without emitting focusin.
      inlineField(0).focus();
      inlineField(0).dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      const linked = $('#animationFrameProperties [data-animation-detail]');
      const valueResult = $('#animationFrameProperties .animation-value-result');
      result.linkedEditorSelectsField = !linked.closest('.animation-value-detail').hidden
        && linked.value === formatMolang(originalExpression) && inlineField(0).classList.contains('is-property-target');
      if (!result.linkedEditorSelectsField) throw Error(JSON.stringify({ detailHidden: linked.closest('.animation-value-detail').hidden,
        value: linked.value, expected: formatMolang(originalExpression), focused: document.activeElement.outerHTML,
        field: inlineField(0).outerHTML, selected: [...state.selectedUids], keys: state.selectedAnimationKeys, detail: linked.outerHTML }));
      result.selectingFieldDoesNotEdit = state.history.length === linkedHistory
        && importedClip().tracks[child.uid].position[0].value[0] === originalExpression;
      result.linkedResultReadonly = valueResult.tagName === 'OUTPUT' && !valueResult.isContentEditable
        && !valueResult.hidden && Math.abs(Number(valueResult.textContent.replace('=', '')) + .0625) < 1e-8;
      const longSource = 'v.amount=2;loop(2,{v.amount=v.amount+1;});return math.sin(q.anim_time*180)*v.amount;';
      inlineField(0).value = longSource;
      inlineField(0).dispatchEvent(new InputEvent('input', { bubbles: true })); await wait(50);
      result.linkedEditorFormatsOnLoad = linked.value === formatMolang(longSource) && linked.value.includes('\\n  ')
        && importedClip().tracks[child.uid].position[0].value[0] === longSource;
      const inline = inlineField(0), scrollTrack = inline.closest('.molang-editor').querySelector('[data-molang-scroll]');
      result.originalFieldStaysSingleLine = inline.tagName === 'INPUT' && getComputedStyle(inline).height === '27px'
        && !scrollTrack.hidden;
      inline.scrollLeft = 0;
      const wheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, shiftKey: true, deltaY: 90 });
      inline.dispatchEvent(wheel);
      result.inlineShiftWheelScrolls = wheel.defaultPrevented && inline.scrollLeft > 0
        && importedClip().tracks[child.uid].position[0].value[0] === longSource;
      scrollTrack.scrollLeft = 20; scrollTrack.dispatchEvent(new Event('scroll')); await wait(20);
      result.inlineScrollbarLinked = Math.abs(inline.scrollLeft - scrollTrack.scrollLeft) < 1;
      linked.focus(); linked.value = linked.value.replace('v.amount = 2', 'v.amount = 3');
      linked.setSelectionRange(linked.value.length, linked.value.length);
      linked.dispatchEvent(new InputEvent('input', { bubbles: true })); await wait(50);
      result.linkedEditPreservesMultiline = importedClip().tracks[child.uid].position[0].value[0] === linked.value
        && inlineField(0).value === inlineMolang(linked.value)
        && JSON.stringify(importedClip().tracks[child.uid].position[0].value.slice(1)) === otherAxes;
      result.linkedResultUpdates = Math.abs(Number(valueResult.textContent.replace('=', '')) - Math.sin(3 / 48 * Math.PI) * 5) < 1e-6;
      linked.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      linked.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      result.linkedTabIndents = linked.value.endsWith('\\n  ') && document.activeElement === linked;
      linked.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
      result.linkedShiftTabOutdents = linked.value.endsWith('\\n') && !linked.value.endsWith('\\n  ');
      inlineField(1).focus();
      inlineField(1).dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      result.linkedNumericSelection = linked.value === '2' && valueResult.hidden;
      linked.focus(); linked.value = '7.5'; linked.dispatchEvent(new InputEvent('input', { bubbles: true })); await wait(30);
      result.linkedNumericEdit = importedClip().tracks[child.uid].position[0].value[1] === 7.5 && inlineField(1).value === '7.5' && valueResult.hidden;
      canvas.focus();
      for (let i = 0; i < 4 && state.history.length > linkedHistory; i++) {
        canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })); await wait(80);
      }
      result.linkedEditsUndo = state.history.length === linkedHistory
        && importedClip().tracks[child.uid].position[0].value[0] === originalExpression
        && importedClip().tracks[child.uid].position[0].value[1] === 2;
      clickKey(6, true); await wait(30);
      result.linkedHiddenForMultiKey = $('#animationFrameProperties .animation-value-detail').hidden;
      clickKey(6, true); await wait(30);
      const variablesTab = $('[data-panel="outliner"] [data-stack-panel="variables"]');
      result.variablesUsesDockStack = Boolean(variablesTab) && $('[data-panel="variables"]').classList.contains('is-stacked');
      variablesTab.click();
      const beforeVariables = state.history.length;
      $('#molangVariableAdd').click(); await wait(30);
      const variableRow = $('#molangVariablesList [data-variable-row]');
      const variableUid = variableRow.dataset.variableRow;
      result.variablesDefaultNameAndType = state.project.molangVariables[0].name === 'variable_1'
        && variableRow.querySelector('[data-variable-type]').value === 'variable'
        && variableRow.querySelector('[data-variable-prop="field"]').placeholder === 'move_turn';
      const setVariable = (prop, value) => {
        const input = $('#molangVariablesList [data-variable-row="' + variableUid + '"] [data-variable-prop="' + prop + '"]');
        input.value = value; input.dispatchEvent(new InputEvent('input', { bubbles: true }));
      };
      setVariable('field', 'q.unavailable_preview_query'); setVariable('name', '测试查询');
      setVariable('description', '来自外部运行环境'); setVariable('value', '9'); await wait(60);
      result.variablesResolveRuntime = Math.abs(state.project.getNode(child.uid)._animationPose.position[2] - 9) < 1e-8;
      result.variablesClearOnlyOwnWarnings = warningFor(importedUid).hidden && !warningFor(unselectedClip.uid).hidden;
      const storedVariables = JSON.parse(state.project.serialize()).molangVariables;
      result.variablesPersistMetadata = storedVariables[0].field === 'q.unavailable_preview_query'
        && storedVariables[0].name === '测试查询' && storedVariables[0].description === '来自外部运行环境' && storedVariables[0].value === 9;
      const typeSelect = variableRow.querySelector('[data-variable-type]');
      result.variablesTypeSelectStyled = getComputedStyle(typeSelect).appearance === 'base-select'
        && getComputedStyle(typeSelect, '::picker(select)').appearance === 'base-select'
        && getComputedStyle(typeSelect, '::picker-icon').color === 'rgb(' + getComputedStyle(typeSelect).getPropertyValue('--accent-rgb').split(',').map(value => value.trim()).join(', ') + ')';
      result.variablesNoYellowNote = !variableRow.querySelector('.molang-variable-error');
      result.variablesQueryTestNotice = typeSelect.value === 'query'
        && !variableRow.querySelector('.molang-variable-preview-note').hidden
        && variableRow.querySelector('.molang-variable-preview-note').textContent.includes('.cbmodel')
        && variableRow.querySelector('[data-variable-prop="value"]').type === 'number';
      setVariable('value', 'math.sin(90)');
      result.variablesQueryRejectsExpressions = state.project.molangVariables[0].value === 9;
      const variableSnapshot = JSON.stringify(state.project), variableHistory = state.history.length;
      variableRow.querySelector('[data-variable-toggle]').click(); await wait(30);
      const summary = variableRow.querySelector('.molang-variable-summary');
      result.variablesCollapseSummary = variableRow.querySelector('.molang-variable-body').hidden
        && variableRow.querySelector('[data-variable-prop="name"]').hidden
        && variableRow.querySelector('.molang-variable-name').textContent === '测试查询'
        && summary.querySelector('code').textContent === 'q.unavailable_preview_query'
        && summary.querySelector('output').textContent === '9';
      result.variablesCollapseIsViewOnly = state.history.length === variableHistory && JSON.stringify(state.project) === variableSnapshot;
      result.variablesSummaryAlignment = summary.querySelector('code').getBoundingClientRect().left < summary.querySelector('output').getBoundingClientRect().left;
      const foldedName = variableRow.querySelector('.molang-variable-name').getBoundingClientRect();
      const foldedField = summary.querySelector('code').getBoundingClientRect(), foldedValue = summary.querySelector('output').getBoundingClientRect();
      result.variablesSummarySingleLine = Math.max(foldedName.top, foldedField.top, foldedValue.top) < Math.min(foldedName.bottom, foldedField.bottom, foldedValue.bottom)
        && foldedName.right <= foldedField.left && foldedField.right <= foldedValue.left;
      variableRow.querySelector('[data-variable-toggle]').click();
      typeSelect.value = 'variable'; typeSelect.dispatchEvent(new Event('change', { bubbles: true })); await wait(20);
      result.variablesTypeSwitch = state.project.molangVariables[0].field === 'variable.unavailable_preview_query'
        && variableRow.querySelector('.molang-variable-preview-note').hidden;
      const variableExpression = variableRow.querySelector('textarea[data-variable-prop="value"]');
      result.variableUsesWrappedEditor = Boolean(variableExpression)
        && variableExpression.hasAttribute('data-molang-multiline')
        && getComputedStyle(variableExpression).whiteSpace === 'pre-wrap'
        && getComputedStyle(variableExpression).backgroundImage === 'none'
        && !variableExpression.classList.contains('numeric-control');
      variableExpression.focus(); variableExpression.value = 'math.s'; variableExpression.setSelectionRange(6, 6);
      variableExpression.dispatchEvent(new InputEvent('input', { bubbles: true }));
      variableExpression.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      result.variableMolangCompletion = variableExpression.value === 'math.sin()' && variableExpression.selectionStart === 9;
      const variableSource = 'math.sin(query.anim_time * 180) * 10';
      variableExpression.value = variableSource; variableExpression.dispatchEvent(new InputEvent('input', { bubbles: true })); await wait(30);
      const valueWheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 100 });
      variableExpression.dispatchEvent(valueWheel);
      result.variableExpressionNotWheelEditable = !valueWheel.defaultPrevented && state.project.molangVariables[0].value === variableSource;
      variableRow.querySelector('[data-variable-toggle]').click(); await wait(30);
      result.variableExpressionCalculated = Math.abs(Number(summary.querySelector('output').textContent) - Math.sin(state.timelineFrame / importedClip().fps * Math.PI) * 10) < 1e-8;
      result.collapsedVariableDescriptionTooltip = variableRow.title === '来自外部运行环境' && !summary.querySelector('code').hasAttribute('title');
      variableRow.querySelector('[data-variable-toggle]').click();
      result.expandedVariableNoDescriptionTooltip = !variableRow.hasAttribute('title');
      typeSelect.value = 'temp'; typeSelect.dispatchEvent(new Event('change', { bubbles: true })); await wait(30);
      result.temporaryVariableType = state.project.molangVariables[0].field === 'temp.unavailable_preview_query'
        && Boolean(variableRow.querySelector('textarea[data-variable-prop="value"]'))
        && variableRow.querySelector('.molang-variable-preview-note').hidden;
      typeSelect.value = 'query'; typeSelect.dispatchEvent(new Event('change', { bubbles: true })); await wait(30);
      result.queryKeepsNumericEditor = variableRow.querySelector('[data-variable-prop="value"]').type === 'number'
        && variableRow.querySelector('[data-variable-prop="value"]').classList.contains('numeric-control')
        && state.project.molangVariables[0].value === 0;
      setVariable('field', 'v.preview_amount');
      setVariable('value', '9');
      importedClip().tracks[child.uid].position[0].value[2] = 'v.preview_amount = q.anim_time * 48 + 7; return v.preview_amount;';
      $('#animationStart').click();
      variableRow.querySelector('[data-variable-toggle]').click(); await wait(30);
      result.variablesCurrentFrameValue = summary.querySelector('output').textContent === '7'
        && state.project.molangVariables[0].value === 9;
      $('#animationEnd').click(); await wait(30);
      result.variablesValueFollowsFrame = Math.abs(Number(summary.querySelector('output').textContent) - (state.timelineFrame + 7)) < 1e-8;
      variableRow.querySelector('[data-variable-toggle]').click();
      importedClip().tracks[child.uid].position[0].value[2] = 'q.unavailable_preview_query';
      $('#animationStart').click();
      setVariable('field', 'q.unavailable_preview_query');
      setVariable('field', 'q.anim_time'); await wait(40);
      result.variablesProtectClock = variableRow.querySelector('[data-variable-prop="field"]').getAttribute('aria-invalid') === 'true' && !warningFor(importedUid).hidden;
      setVariable('field', 'q.unavailable_preview_query'); await wait(40);
      $('#molangVariablesList [data-variable-remove]').click(); await wait(40);
      result.variablesRemoveBinding = !state.project.molangVariables.length && !warningFor(importedUid).hidden;
      canvas.focus();
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })); await wait(80);
      result.variablesUndo = state.project.molangVariables.length === 1 && warningFor(importedUid).hidden;
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })); await wait(80);
      result.variablesRedo = !state.project.molangVariables.length && !warningFor(importedUid).hidden;
      $('[data-panel="variables"] [data-stack-panel="outliner"]').click();
      inlineField(0).focus(); inlineField(0).dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      linked.focus(); linked.value = 'v.a = 1;\\n    math.s'; linked.setSelectionRange(linked.value.length, linked.value.length);
      linked.dispatchEvent(new InputEvent('input', { bubbles: true })); await wait(30);
      // Showing the evaluated-result row may scroll the panel and dismiss the
      // first popup. Reopen after layout settles before measuring its caret anchor.
      if ($('#molang-completions').hidden) { linked.dispatchEvent(new InputEvent('input', { bubbles: true })); await wait(30); }
      const caretMenu = $('#molang-completions').getBoundingClientRect(), codeBox = linked.getBoundingClientRect();
      const codeStyle = getComputedStyle(linked), measure = document.createElement('canvas').getContext('2d');
      measure.font = codeStyle.font;
      const caretX = codeBox.left + parseFloat(codeStyle.paddingLeft) + parseFloat(codeStyle.borderLeftWidth)
        + measure.measureText('    math.s').width - linked.scrollLeft;
      result.completionFollowsCaret = Math.abs(caretMenu.left - caretX) < 3 && caretMenu.left > codeBox.left + 25;
      linked.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      canvas.focus();
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })); await wait(80);
      importedClip().native.animation.blend_weight = .5;
      changeInfo('name', importedClip().name); await wait(50);
      $('.tool[data-tool="move"]').click();
      const weightedHandle = gizmo.querySelector('.gizmo-control[data-axis="0"]'), weightedBox = weightedHandle.getBoundingClientRect();
      const weightedPointer = { bubbles: true, cancelable: true, button: 0, pointerId: 43, clientX: weightedBox.right - 3, clientY: weightedBox.top + weightedBox.height / 2 };
      weightedHandle.dispatchEvent(new PointerEvent('pointerdown', weightedPointer));
      gizmo.dispatchEvent(new PointerEvent('pointermove', { ...weightedPointer, clientX: weightedPointer.clientX + 40 }));
      const weightedBase = state.dragging.base.get(child.uid).position;
      const weightedPreview = [...state.project.getNode(child.uid)._animationPose.position];
      const visibleAmount = weightedPreview.map((value, axis) => value - weightedBase[axis])
        .reduce((best, value) => Math.abs(value) > Math.abs(best) ? value : best, 0);
      result.weightedGizmoMatchesDrag = Math.abs(visibleAmount - parseFloat($('#transformTooltip').textContent)) < .001;
      gizmo.dispatchEvent(new PointerEvent('pointerup', { ...weightedPointer, clientX: weightedPointer.clientX + 40 }));
      result.weightedGizmoReleaseStable = state.project.getNode(child.uid)._animationPose.position.every((value, axis) => Math.abs(value - weightedPreview[axis]) < 1e-8);
      importedClip().native.animation.blend_weight = 1;
      changeInfo('name', importedClip().name);
      for (const mode of ['hold', 'once', 'loop']) {
        for (let cycle = 0; importedClip().loop !== mode && cycle < 3; cycle++) document.querySelector('[data-animation-loop="' + importedUid + '"]').click();
        $('#animationStart').click(); $('#animationPlay').click();
        if (mode === 'loop') {
          await wait(1400); result.loopKeepsPlaying = state.timelinePlaying && state.timelineFrame < importedClip().length;
          $('#animationPlay').click();
        } else {
          const deadline = performance.now() + Math.max(1800, importedClip().length / importedClip().fps * 1000 + 300);
          while (performance.now() < deadline && state.timelinePlaying) await wait(25);
          const terminal = state.timelineFrame; await wait(70);
          result[mode + 'StopsOnCompletion'] = !state.timelinePlaying && state.timelineFrame === terminal
            && terminal === (mode === 'hold' ? importedClip().length : 0);
        }
      }
      $('.mode-tab[data-mode="edit"]').click(); await wait(100);
      result.restoredEdit = state.mode === 'edit' && state.project.groups.every(group => !group._animationPose);
      return { checks: result, playbackInfo, uploads, draws };
    })()`);
      console.log(JSON.stringify({ result, failures }));
      clearTimeout(timeout);
      if (process.env.CUBEBRICKS_MOLANG_CAPTURE) {
        await window.webContents.executeJavaScript(`(async () => {
        const $ = selector => document.querySelector(selector);
        $('.mode-tab[data-mode="animate"]').click();
        await new Promise(resolve => setTimeout(resolve, 80));
        const toggle = $('#animationFrameProperties [data-animation-expand="position"]');
        if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
        const input = $('#animationFrameProperties .animation-property-fields input[data-animation-channel="position"][data-axis="0"]');
        input.focus(); input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        const code = $('#animationFrameProperties [data-animation-detail]');
        const { formatMolang } = await import('./common/molang/format.js');
        code.focus(); code.value = formatMolang('v.offset=2;loop(3,{v.offset=v.offset+1;});return math.sin(q.anim_time*180)*10+v.offset;');
        code.setSelectionRange(code.value.length, code.value.length);
        code.dispatchEvent(new InputEvent('input', { bubbles: true }));
        await new Promise(resolve => setTimeout(resolve, 100));
      })()`);
        await fs.mkdir(path.resolve('build/performance'), { recursive: true });
        await fs.writeFile(
          path.resolve('build/performance/molang-editor.png'),
          (await window.webContents.capturePage()).toPNG()
        );
      }
      if (process.env.CUBEBRICKS_RULER_CAPTURE) {
        const bounds = await window.webContents.executeJavaScript(`(async () => {
        const { createAnimationTimeline } = await import('./animation/timeline/timeline-view.js');
        const timeline = document.createElement('div');
        timeline.className = 'animation-timeline';
        timeline.style.cssText = 'position:fixed;left:0;top:0;width:940px;height:80px;z-index:100000;';
        document.body.append(timeline);
        const view = createAnimationTimeline({ state: { timelineFrame: 10 }, $: () => timeline, escapeHtml: value => value });
        view.render({ length: 24, tracks: {} }, []);
        const rect = timeline.getBoundingClientRect();
        view.zoom(-750, rect.left + 400);
        const width = parseFloat(getComputedStyle(timeline).getPropertyValue('--animation-frame-width'));
        timeline.scrollLeft = width * 7; view.refresh();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const ruler = timeline.querySelector('[data-animation-ruler]').getBoundingClientRect();
        return { x: Math.ceil(rect.left + 180), y: Math.ceil(ruler.top), width: 760, height: 80 };
      })()`);
        await fs.writeFile(
          path.resolve('build/animation-ruler-zoom.png'),
          (await window.webContents.capturePage(bounds)).toPNG()
        );
      }
      app.exit(Object.values(result.checks).every(Boolean) && !failures.length ? 0 : 1);
    })
    .catch((error) => {
      clearTimeout(timeout);
      console.error(error, failures);
      app.exit(1);
    });
}
