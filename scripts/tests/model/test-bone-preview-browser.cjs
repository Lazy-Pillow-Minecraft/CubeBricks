const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');

async function runChecks() {
  const $ = (selector) => document.querySelector(selector),
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const until = performance.now() + 12000;
  while ($('#startupCover') && performance.now() < until) await wait(30);
  $('[data-home-format="bedrock_entity"]').click();
  $('#newModelProjectForm').requestSubmit();
  await wait(100);
  const { state } = await import('./editor/state.js');
  const { BoneElement, Cube, CubeBricksProject, exportBlockbench } = await import('./model.js');
  const { WebGLSceneRenderer } = await import('./render/webgl-renderer.js');
  const bone = new BoneElement({ uid: 'bone-preview', name: 'bone' });
  let renderer;
  const draw = WebGLSceneRenderer.prototype.drawBuffer;
  WebGLSceneRenderer.prototype.drawBuffer = function (...args) {
    if (this.canvas === $('#sceneCanvas')) renderer = this;
    return draw.apply(this, args);
  };
  const projectData = {
    formatId: 'bedrock_entity',
    name: 'bone-preview',
    elements: [bone],
    groups: [],
    outliner: [bone.uid]
  };
  // Open from the actual workspace card. Direct state assignment misses the
  // session's automatic initial selection and the complete inspector refresh.
  window.cubeBricksDesktop = {
    listWorkspaceProjects: async () => [{ journalId: 'bone-test-workspace', name: 'bone-preview', persistent: true }],
    recoverProjectJournal: async () => ({
      content: JSON.stringify(projectData),
      journalId: 'bone-test-workspace',
      persistent: true,
      dirty: false
    })
  };
  $('#newProjectTab').click();
  await wait(100);
  $('[data-home-project="bone-test-workspace"]').click();
  await wait(300);
  const openMessage = $('#toast').textContent;
  const openedWithoutError = !/失[败敗]|failed|reading/i.test(openMessage);
  const initialSelectionSafe = state.selectedUid === null && state.selectedUids.size === 0;
  // Continue rendering diagnostics after recording an opening failure.
  if (!initialSelectionSafe) {
    state.selectedUid = null;
    state.selectedUids = new Set();
  }
  $('.mode-tab[data-mode="paint"]').click();
  $('.mode-tab[data-mode="edit"]').click();
  await wait(200);
  await renderer.boneRenderer.ready;
  await wait(100);
  const checks = {
    workspaceOpenWithoutError: openedWithoutError,
    workspaceDoesNotSelectBone: initialSelectionSafe,
    hydratedAsBone: state.project.elements[0] instanceof BoneElement,
    appLoadsBothObjMeshes:
      renderer.boneRenderer.meshes.body.triangles.length === 60 &&
      renderer.boneRenderer.meshes.joint.triangles.length === 240,
    combinedMeshUsesOwnBuffer: renderer.boneRenderer.buffers.get(bone.uid)?.count === 540,
    noSurfaceFaces: !renderer.staticCache.faces.some((face) => face.uid === bone.uid),
    selectableOutlinerRow:
      Boolean($('.outliner-item[data-uid="bone-preview"]')) &&
      !$('.outliner-item[data-uid="bone-preview"] [data-action]'),
    noExportGeometry: exportBlockbench(state.project).elements.length === 0
  };
  checks.boneControlVisibleForAnimationFormats = !$('#boneRenderControl').hidden;
  $('#boneRenderModeButton').click();
  $('[data-bone-render-mode="above"]').click();
  checks.boneControlSelectsMode =
    state.boneRenderMode === 'above' &&
    $('#boneRenderModeMenu').hidden &&
    $('[data-bone-render-mode="above"]').getAttribute('aria-checked') === 'true' &&
    !$('#boneRenderModeLabel').textContent.startsWith('ui.');
  const skeletonIcon = $('#boneRenderModeButton .bone-render-icon');
  checks.skeletonIconReplacesBoneLabel =
    Boolean(skeletonIcon) &&
    getComputedStyle(skeletonIcon).maskImage.includes('skeleton.svg') &&
    skeletonIcon.getBoundingClientRect().width === 18 &&
    !/骨骼|骨架|Bones:/.test($('#boneRenderModeLabel').textContent);
  checks.boneIconAssetsAreDrawable = true;
  for (const name of ['bone', 'skeleton']) {
    const icon = new Image();
    icon.src = new URL(`./assets/ui-icons/${name}.svg`, location.href).href;
    await icon.decode();
    const iconCanvas = document.createElement('canvas');
    iconCanvas.width = iconCanvas.height = 24;
    const iconContext = iconCanvas.getContext('2d');
    iconContext.drawImage(icon, 0, 0, 24, 24);
    checks.boneIconAssetsAreDrawable &&= iconContext
      .getImageData(0, 0, 24, 24)
      .data.some((value, index) => index % 4 === 3 && value > 0);
  }
  $('[data-bone-render-mode="normal"]').click();
  const boneControl = $('#boneRenderControl'),
    boneButton = $('#boneRenderModeButton');
  const wheel = (deltaY, target = boneButton) => {
    const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  boneButton.blur();
  boneControl.dispatchEvent(new PointerEvent('pointerenter'));
  checks.boneWheelRequiresHoverDelay = wheel(100) && state.boneRenderMode === 'normal';
  await wait(220);
  wheel(100);
  checks.boneWheelChangesWithoutFocus = state.boneRenderMode === 'below' && document.activeElement !== boneButton;
  wheel(-100);
  wheel(-100);
  checks.boneWheelDoesNotRestartDelay = state.boneRenderMode === 'above';
  wheel(-100);
  checks.boneWheelClampsAtLastOption = state.boneRenderMode === 'above';
  boneControl.dispatchEvent(new PointerEvent('pointerleave'));
  boneControl.dispatchEvent(new PointerEvent('pointerenter'));
  wheel(100);
  checks.boneWheelDelayResetsOnLeave = state.boneRenderMode === 'above';
  await wait(220);
  boneButton.click();
  wheel(100, $('[data-bone-render-mode="below"]'));
  checks.boneWheelWorksOverOpenMenu = state.boneRenderMode === 'normal' && !$('#boneRenderModeMenu').hidden;
  for (let i = 0; i < 4; i++) wheel(10);
  checks.boneWheelAccumulatesTrackpadMotion = state.boneRenderMode === 'below';
  $('[data-bone-render-mode="normal"]').click();
  boneControl.dispatchEvent(new PointerEvent('pointerleave'));
  const animationFormat = state.project.formatId;
  checks.boneControlHiddenForUnsupportedFormats = true;
  for (const formatId of ['java_block_item', 'bedrock_block', 'minecraft_skin']) {
    state.project.formatId = formatId;
    $('.mode-tab[data-mode="edit"]').click();
    checks.boneControlHiddenForUnsupportedFormats &&= $('#boneRenderControl').hidden;
  }
  state.project.formatId = animationFormat;
  $('.mode-tab[data-mode="edit"]').click();
  checks.boneControlRestoresAfterFormatSwitch = !$('#boneRenderControl').hidden;
  // The preview's transparent canvas must expose the same theme checker as
  // the viewport, including when no model is currently selected.
  const { DARK_THEME_PRESETS, LIGHT_THEME_PRESETS } = await import('./screen/theme/presets.js');
  const preview = $('.skin-picker-preview'),
    viewport = $('#sceneCanvas').closest('.viewport');
  const originalViewportColor = document.documentElement.style.getPropertyValue('--viewport');
  const backgrounds = new Set();
  checks.skinCheckerFollowsAllThemeVariants = true;
  viewport.dataset.backgroundMode = 'grid';
  for (const presets of [DARK_THEME_PRESETS, LIGHT_THEME_PRESETS])
    for (const colors of Object.values(presets)) {
      document.documentElement.style.setProperty('--viewport', colors['--viewport']);
      const skinBackground = getComputedStyle(preview).backgroundImage;
      backgrounds.add(skinBackground);
      checks.skinCheckerFollowsAllThemeVariants &&=
        skinBackground.includes('conic-gradient') && skinBackground === getComputedStyle(viewport).backgroundImage;
    }
  checks.skinCheckerActuallyChangesColor = backgrounds.size > 6;
  document.documentElement.style.setProperty('--viewport', originalViewportColor);
  $('.outliner-item[data-uid="bone-preview"]').click();
  document.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', ctrlKey: true, bubbles: true, cancelable: true })
  );
  checks.outlinerSelectsBoneAndExposesEditor =
    state.selectedUid === bone.uid && Boolean($('#inspector .bone-edit-toggle'));
  const previewProject = new CubeBricksProject(projectData);
  const fileInput = $('#fileInput'),
    transfer = new DataTransfer();
  transfer.items.add(
    new File([JSON.stringify({ ...projectData, name: 'bone-file-reopen' })], 'bone-preview.cbmodel', {
      type: 'application/json'
    })
  );
  fileInput.files = transfer.files;
  fileInput.dispatchEvent(new Event('change', { bubbles: true }));
  await wait(150);
  checks.fileReopensWithoutSelectingBone =
    state.project.name === 'bone-file-reopen' &&
    state.selectedUid === null &&
    !/失[败敗]|failed|reading/i.test($('#toast').textContent);
  const cube = new Cube({ uid: 'cube-after-bone', position: [4, 0, 0], size: [2, 2, 2] });
  const mixedData = { ...projectData, name: 'mixed-bone-cube', elements: [bone, cube], outliner: [bone.uid, cube.uid] };
  window.cubeBricksDesktop.listWorkspaceProjects = async () => [
    { journalId: 'mixed-test-workspace', name: 'mixed-bone-cube', persistent: true }
  ];
  window.cubeBricksDesktop.recoverProjectJournal = async () => ({
    content: JSON.stringify(mixedData),
    journalId: 'mixed-test-workspace',
    persistent: true,
    dirty: false
  });
  $('#newProjectTab').click();
  await wait(80);
  $('[data-home-project="mixed-test-workspace"]').click();
  await wait(150);
  checks.mixedProjectSelectsEditableCube =
    state.project.name === 'mixed-bone-cube' &&
    state.selectedUid === cube.uid &&
    !/失[败敗]|failed|reading/i.test($('#toast').textContent);
  const boneIcon = $('.outliner-item[data-uid="bone-preview"] .object-icon'),
    cubeIcon = $(`[data-uid="${cube.uid}"] .object-icon`);
  checks.boneElementIconUsesStandardElementStyle =
    Boolean(boneIcon && cubeIcon) &&
    getComputedStyle(boneIcon).maskImage.includes('/bone.svg') &&
    getComputedStyle(boneIcon).width === getComputedStyle(cubeIcon).width &&
    getComputedStyle(boneIcon).height === getComputedStyle(cubeIcon).height;
  // A stale/older session can still carry a bone selection. The inspector must
  // remain safe without fabricating Cube/group properties for that helper.
  state.selectedUid = bone.uid;
  state.selectedUids = new Set([bone.uid]);
  $('.mode-tab[data-mode="paint"]').click();
  $('.mode-tab[data-mode="edit"]').click();
  await wait(100);
  checks.restoredBoneSelectionHasEditor =
    Boolean($('#inspector .bone-edit-toggle')) && !$('#inspector').textContent.includes('undefined');
  state.selectedUid = null;
  state.selectedUids = new Set();
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'width:512px;height:512px;position:fixed;left:0;top:0';
  document.body.append(canvas);
  const r = new WebGLSceneRenderer(canvas);
  r.setSelectionOutline('#b49ada');
  let stage = 'initial';
  const capture = r.captureImageCanvas.bind(r);
  r.captureImageCanvas = () => {
    const error = r.gl.getError();
    if (error !== r.gl.NO_ERROR) throw Error(`Bone ${stage}: WebGL error ${error}`);
    return capture();
  };
  const camera = {
    ...state,
    boneRenderMode: 'normal',
    mode: 'edit',
    yaw: 0.65,
    pitch: 0.25,
    zoom: 3.3,
    panX: 0,
    panY: 0,
    target: [0, 2.900589, 0],
    projection: 'orthographic',
    selectedUids: new Set(),
    showGrid: false,
    renderMode: 'solid',
    cubeBirthMs: 0,
    cubeDeathMs: 0
  };
  // Suppress grid only in the isolated preview image, not in application code.
  r.drawGrid = () => {};
  r.render(previewProject, null, camera);
  await r.boneRenderer.ready;
  r.render(previewProject, null, camera);
  const image = r.captureImageCanvas(),
    context = image.getContext('2d'),
    pixels = context.getImageData(0, 0, image.width, image.height).data;
  let opaque = 0;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) opaque++;
  checks.drawsActualBonePixels = opaque > 1000;
  checks.noGlErrors = r.gl.getError() === r.gl.NO_ERROR;
  const alphaCount = () => {
    const frame = r.captureImageCanvas(),
      pixels = frame.getContext('2d').getImageData(0, 0, frame.width, frame.height).data;
    let count = 0;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) count++;
    return count;
  };
  checks.cachedHoverKeepsBone = true;
  for (let i = 0; i < 8; i++) {
    stage = `hover ${i}`;
    r.render(previewProject, null, camera);
    checks.cachedHoverKeepsBone &&= redrawHover({ ...camera, lockedHoverStrength: i / 8 }) && alphaCount() === opaque;
  }
  checks.renderModesKeepBone = true;
  for (const renderMode of ['wireframe', 'normal', 'textured', 'solid']) {
    stage = renderMode;
    r.render(previewProject, null, { ...camera, renderMode });
    checks.renderModesKeepBone &&= alphaCount() === opaque && r.gl.getError() === r.gl.NO_ERROR;
  }
  previewProject.renderType = 'cutout_smooth';
  stage = 'smooth';
  const smoothCamera = { ...camera, renderMode: 'textured' };
  r.render(previewProject, null, smoothCamera);
  const smoothCount = alphaCount();
  checks.smoothHoverKeepsBone = redrawHover(smoothCamera) && alphaCount() === smoothCount && smoothCount > 1000;
  previewProject.renderType = 'cutout';
  r.animationMeshes?.invalidate();
  stage = 'animation warmup';
  r.render(previewProject, null, { ...camera, mode: 'animate' });
  checks.animationWarmupKeepsBone = alphaCount() === opaque;
  await wait(150);
  stage = 'animation mesh';
  r.render(previewProject, null, { ...camera, mode: 'animate' });
  checks.animationMeshKeepsBone = alphaCount() === opaque && r.gl.getError() === r.gl.NO_ERROR;
  const emptyProject = new CubeBricksProject({ formatId: 'bedrock_entity', elements: [], groups: [], outliner: [] });
  stage = 'empty project';
  r.render(emptyProject, null, camera);
  checks.projectSwitchReleasesBoneBuffer = !r.boneRenderer.buffers.size && alphaCount() === 0;
  stage = 'restored project';
  r.render(previewProject, null, camera);
  checks.projectSwitchRestoresBone = alphaCount() === opaque;
  const straightCamera = { ...camera, yaw: 0, pitch: 0 };
  const centerPixel = () => [...r.captureImageCanvas().getContext('2d').getImageData(256, 256, 1, 1).data].join(',');
  function redrawHover(camera) {
    return !r.lastOverlayState || r.redrawLockedOverlay(camera);
  }
  const samples = {};
  checks.depthModesKeepCachedHover = true;
  checks.normalDepthSurvivesDiscardedDrawingBuffer = true;
  checks.depthModesKeepGeometryBuffers = true;
  for (const locked of [false, true])
    for (const z of [4, -6]) {
      const blocker = new Cube({ uid: 'occluder', position: [-2, -2, z], size: [4, 11, 2], color: '#164fdb', locked });
      const overlap = new CubeBricksProject({
        ...projectData,
        elements: [bone, blocker],
        outliner: [bone.uid, blocker.uid]
      });
      let buffer;
      for (const boneRenderMode of ['normal', 'above', 'below']) {
        stage = `depth ${boneRenderMode} z=${z} locked=${locked}`;
        const settings = { ...straightCamera, boneRenderMode };
        r.render(overlap, null, settings);
        const sample = centerPixel();
        samples[`${locked}:${z}:${boneRenderMode}`] = sample;
        const currentBuffer = r.boneRenderer.buffers.get(bone.uid).buffer;
        checks.depthModesKeepGeometryBuffers &&= !buffer || buffer === currentBuffer;
        buffer = currentBuffer;
        checks.depthModesKeepCachedHover &&= redrawHover(settings) && centerPixel() === sample;
        if (boneRenderMode === 'normal') {
          // The real canvas uses preserveDrawingBuffer:false. A presentation is
          // allowed to discard depth, while hover restores only cached colour.
          r.gl.depthMask(true);
          r.gl.clear(r.gl.DEPTH_BUFFER_BIT);
          checks.normalDepthSurvivesDiscardedDrawingBuffer &&= redrawHover(settings) && centerPixel() === sample;
        }
      }
    }
  checks.normalDepthRespectsFrontAndBack = true;
  checks.aboveAndBelowIgnoreModelDepth = true;
  for (const locked of [false, true]) {
    const sample = (z, mode) => samples[`${locked}:${z}:${mode}`];
    checks.normalDepthRespectsFrontAndBack &&=
      sample(4, 'normal') === sample(4, 'below') &&
      sample(4, 'normal') !== sample(4, 'above') &&
      sample(-6, 'normal') === sample(-6, 'above');
    checks.aboveAndBelowIgnoreModelDepth &&=
      sample(4, 'above') === sample(-6, 'above') &&
      sample(4, 'below') === sample(-6, 'below') &&
      sample(-6, 'below') !== sample(-6, 'normal');
  }
  checks.fadedModelBlendsOverNormalBone = true;
  checks.fadedDepthSurvivesPresentedFrames = true;
  checks.fadedReferencesBehindBoneStayBehind = true;
  checks.fadeOpacityContinuouslyRevealsBone = true;
  for (const projection of ['orthographic', 'perspective'])
    for (const renderType of ['cutout', 'cutout_smooth'])
      for (const z of [4, -6]) {
        const blocker = new Cube({ uid: 'faded-occluder', position: [-2, -2, z], size: [4, 11, 2], color: '#164fdb' });
        const overlap = new CubeBricksProject({
          ...projectData,
          renderType,
          elements: [bone, blocker],
          outliner: [bone.uid, blocker.uid]
        });
        const byOpacity = new Map();
        for (const opacity of [0, 35, 65, 100]) {
          const samples = {};
          for (const boneRenderMode of ['normal', 'above', 'below']) {
            const settings = {
              ...straightCamera,
              projection,
              zoom: projection === 'perspective' ? 1.5 : straightCamera.zoom,
              renderMode: 'textured',
              mode: 'edit',
              boneRenderMode,
              boneEditOwnerUid: bone.uid,
              lockedDefaultAlpha: opacity,
              lockedHoverFade: false
            };
            r.render(overlap, null, settings);
            samples[boneRenderMode] = centerPixel();
            if (boneRenderMode === 'normal') {
              r.gl.depthMask(true);
              r.gl.clear(r.gl.DEPTH_BUFFER_BIT);
              checks.fadedDepthSurvivesPresentedFrames &&= redrawHover(settings) && centerPixel() === samples.normal;
            }
          }
          byOpacity.set(opacity, samples);
          checks.fadedModelBlendsOverNormalBone &&=
            z > 0 ? samples.normal === samples.below : samples.normal === samples.above;
          checks.fadedReferencesBehindBoneStayBehind &&= z > 0 || samples.normal === samples.above;
        }
        const color = (opacity) => byOpacity.get(opacity).normal.split(',').map(Number);
        for (const opacity of [35, 65])
          checks.fadeOpacityContinuouslyRevealsBone &&= color(opacity).every(
            (v, i) => Math.abs(v - (color(0)[i] * (1 - opacity / 100) + (color(100)[i] * opacity) / 100)) <= 2
          );
        checks.fadeOpacityContinuouslyRevealsBone &&= z < 0 || byOpacity.get(65).normal !== byOpacity.get(65).above;
      }
  checks.depthReplayMatchesPresentedPerspectiveAndSmoothFrames = true;
  for (const projection of ['perspective', 'orthographic'])
    for (const renderType of ['cutout', 'cutout_smooth']) {
      const blocker = new Cube({
        uid: 'perspective-occluder',
        position: [-2, -2, 4],
        size: [4, 11, 2],
        color: '#164fdb'
      });
      const overlap = new CubeBricksProject({
        ...projectData,
        renderType,
        elements: [new BoneElement({ ...bone, locked: true }), blocker],
        outliner: [bone.uid, blocker.uid]
      });
      const settings = {
        ...straightCamera,
        projection,
        zoom: projection === 'perspective' ? 1.5 : straightCamera.zoom,
        renderMode: 'textured',
        boneRenderMode: 'normal'
      };
      stage = `${projection} ${renderType} discarded depth`;
      r.render(overlap, null, settings);
      const before = centerPixel(),
        staticGeometry = r.staticCache,
        selectedGeometry = r.selectedCache;
      await wait(25);
      for (let i = 0; i < 3; i++) {
        r.gl.depthMask(true);
        r.gl.clear(r.gl.DEPTH_BUFFER_BIT);
        checks.depthReplayMatchesPresentedPerspectiveAndSmoothFrames &&=
          redrawHover(settings) &&
          centerPixel() === before &&
          r.staticCache === staticGeometry &&
          r.selectedCache === selectedGeometry;
      }
    }
  checks.layeredBoneRendersWithoutModel = true;
  for (const boneRenderMode of ['above', 'below']) {
    stage = `standalone ${boneRenderMode}`;
    r.render(previewProject, null, { ...camera, boneRenderMode });
    checks.layeredBoneRendersWithoutModel &&= alphaCount() > 1000;
  }
  checks.layeredBoneSmoothHoverAndResize = true;
  checks.layeredBoneAnimation = true;
  for (const boneRenderMode of ['above', 'below']) {
    stage = `layered smooth ${boneRenderMode}`;
    previewProject.renderType = 'cutout_smooth';
    const settings = { ...camera, boneRenderMode, renderMode: 'textured' };
    r.render(previewProject, null, settings);
    const count = alphaCount();
    checks.layeredBoneSmoothHoverAndResize &&= redrawHover(settings) && alphaCount() === count;
    r.render(previewProject, null, { ...settings, capturePixelWidth: 384, capturePixelHeight: 384 });
    checks.layeredBoneSmoothHoverAndResize &&= alphaCount() > 1000;
    stage = `layered animation ${boneRenderMode}`;
    r.render(previewProject, null, { ...settings, mode: 'animate' });
    checks.layeredBoneAnimation &&= alphaCount() > 1000;
  }
  previewProject.renderType = 'cutout';
  stage = 'unsupported format';
  const unsupported = new CubeBricksProject({ ...projectData, formatId: 'java_block_item' });
  r.render(unsupported, null, { ...camera, boneRenderMode: 'above' });
  const unsupportedPixels = alphaCount();
  checks.unsupportedFormatReleasesBoneResources = !r.boneRenderer.buffers.size && !r.boneRenderer.layer;
  // Java's size-limit reference can still render, even without model geometry.
  r.render(
    new CubeBricksProject({ formatId: 'java_block_item', elements: [], groups: [], outliner: [] }),
    null,
    camera
  );
  checks.unsupportedFormatDoesNotDrawBones = alphaCount() === unsupportedPixels;
  const frameHash = () => {
    const frame = r.captureImageCanvas(),
      data = frame.getContext('2d').getImageData(0, 0, frame.width, frame.height).data;
    let hash = 2166136261;
    for (const value of data) hash = Math.imul(hash ^ value, 16777619) >>> 0;
    return hash;
  };
  stage = 'permanent bone face shading';
  r.render(previewProject, null, { ...camera, previewShade: true });
  const litBone = frameHash();
  r.render(previewProject, null, { ...camera, previewShade: false });
  checks.boneShadeCannotBeDisabled = frameHash() === litBone && r.previewShade === false;
  const cubeOnly = new CubeBricksProject({
    formatId: 'bedrock_entity',
    elements: [cube],
    groups: [],
    outliner: [cube.uid]
  });
  r.render(cubeOnly, null, { ...camera, previewShade: true });
  const litCube = frameHash();
  r.render(cubeOnly, null, { ...camera, previewShade: false });
  checks.forcedBoneShadeDoesNotAffectCubeSetting = frameHash() !== litCube;
  stage = 'whole bone selection';
  const selectedCamera = { ...camera, selectedUids: new Set([bone.uid]) };
  r.render(previewProject, bone.uid, selectedCamera);
  checks.selectedBoneHasHighlightAndOutline =
    r.boneRenderer.buffers.get(bone.uid).selected &&
    r.boneRenderer.buffers.get(bone.uid).outlineCount > 0 &&
    frameHash() !== litBone;
  stage = 'edit transfers highlight';
  r.render(previewProject, bone.uid, { ...selectedCamera, boneEditOwnerUid: bone.uid, boneEditJointUid: null });
  checks.enteringEditRemovesWholeBoneHighlight =
    !r.boneRenderer.buffers.get(bone.uid).selected &&
    r.boneRenderer.buffers.get(bone.uid).outlineCount === 0 &&
    frameHash() === litBone;
  r.render(previewProject, bone.uid, {
    ...selectedCamera,
    boneEditOwnerUid: bone.uid,
    boneEditJointUid: previewProject.elements[0].joints[0].uid
  });
  checks.selectedJointHasOwnHighlightAndOutline =
    !r.boneRenderer.buffers.get(bone.uid).selected &&
    r.boneRenderer.buffers.get(bone.uid).outlineCount > 0 &&
    r.boneRenderer.buffers.get(bone.uid).selectedJointUid === previewProject.elements[0].joints[0].uid &&
    frameHash() !== litBone;
  // Texture alpha must obey the same ordering, including outside Bone Editing.
  const savedTexture = r.texture,
    savedPixelSize = r.texturePixelSize;
  const texture = document.createElement('canvas');
  texture.width = texture.height = 1;
  texture.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray([20, 80, 220, 128]), 1, 1), 0, 0);
  r.texture = r.gl.createTexture();
  r.setTexture(texture);
  checks.translucentTextureBlendsInFrontOfBone = true;
  checks.translucentTextureBehindBoneStaysBehind = true;
  for (const projection of ['orthographic', 'perspective'])
    for (const renderType of ['translucent', 'translucent_smooth'])
      for (const locked of [false, true])
        for (const z of [4, -6]) {
          const blocker = new Cube({ uid: 'alpha-occluder', position: [-2, -2, z], size: [4, 11, 2], locked });
          blocker.faces = Object.fromEntries(
            ['north', 'south', 'east', 'west', 'up', 'down'].map((face) => [
              face,
              { texture: '#0', uv: [0, 0, 16, 16], rotation: 0 }
            ])
          );
          const overlap = new CubeBricksProject({
            ...projectData,
            renderType,
            elements: [bone, blocker],
            outliner: [bone.uid, blocker.uid]
          });
          const sample = {};
          for (const boneRenderMode of ['normal', 'above', 'below']) {
            r.render(overlap, null, {
              ...straightCamera,
              projection,
              zoom: projection === 'perspective' ? 1.5 : straightCamera.zoom,
              renderMode: 'textured',
              boneRenderMode,
              lockedDefaultAlpha: 100,
              lockedHoverFade: false
            });
            sample[boneRenderMode] = centerPixel();
          }
          checks.translucentTextureBlendsInFrontOfBone &&=
            z < 0 || (sample.normal === sample.below && sample.normal !== sample.above);
          checks.translucentTextureBehindBoneStaysBehind &&= z > 0 || sample.normal === sample.above;
        }
  r.gl.deleteTexture(r.texture);
  r.texture = savedTexture;
  r.texturePixelSize = savedPixelSize;
  const target = document.createElement('canvas');
  target.width = image.width;
  target.height = image.height;
  const ctx = target.getContext('2d');
  for (let y = 0; y < target.height; y += 16)
    for (let x = 0; x < target.width; x += 16) {
      ctx.fillStyle = ((x + y) / 16) % 2 ? '#211c29' : '#1b1722';
      ctx.fillRect(x, y, 16, 16);
    }
  ctx.drawImage(image, 0, 0);
  canvas.remove();
  return { checks, opaque, samples, openMessage, png: target.toDataURL('image/png') };
}

const directory = path.resolve(
  process.env.CUBEBRICKS_BONE_TEST_PROFILE || require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-bone-'))
);
if (path.dirname(directory) !== path.resolve(os.tmpdir()) || !path.basename(directory).startsWith('cubebricks-bone-'))
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_BONE_TEST_PROFILE: directory };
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
    console.error('Bone browser test timed out');
    app.exit(1);
  }, 30000);
  app
    .whenReady()
    .then(async () => {
      const window = new BrowserWindow({
        show: false,
        width: 1200,
        height: 800,
        webPreferences: { backgroundThrottling: false, offscreen: true }
      });
      await window.loadFile(path.resolve('src/index.html'));
      const result = await window.webContents.executeJavaScript(`(${runChecks.toString()})()`);
      await fs.writeFile(path.resolve('examples/bone-preview.png'), Buffer.from(result.png.split(',')[1], 'base64'));
      delete result.png;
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
