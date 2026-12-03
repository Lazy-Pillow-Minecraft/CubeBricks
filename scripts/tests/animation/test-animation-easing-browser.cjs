const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');

async function runChecks() {
  const $ = (selector) => document.querySelector(selector),
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const deadline = performance.now() + 12000;
  while ($('#startupCover') && performance.now() < deadline) await wait(25);
  const checks = {};
  $('[data-home-format="java_block_item"]').click();
  checks.newJavaHasNoGeckoOption = $('#newModelGeckoRow').hidden;
  $('[data-action="cancelNewModelProject"]').click();
  $('[data-home-format="bedrock_entity"]').click();
  checks.newEntityHasGeckoOption = !$('#newModelGeckoRow').hidden && !$('#newModelGecko').checked;
  const newIcon = $('#newModelGeckoRow .project-gecko-icon').getBoundingClientRect();
  const newCopy = $('#newModelGeckoRow .project-gecko-copy').getBoundingClientRect();
  checks.newGeckoIconIsLargerAndBesideText =
    newIcon.width === 40 && newIcon.height === 40 && newIcon.right < newCopy.left;
  $('#newModelGecko').checked = true;
  $('#newModelProjectForm').requestSubmit();
  await wait(100);
  const { state } = await import('./editor/state.js');
  checks.creationKeepsGeckoSetting = state.project.formatData.geckoLib === true;
  const { Cube, Group } = await import('./model.js');
  const { normalizeAnimations } = await import('./animation/model.js');
  const cube = new Cube({ uid: 'curve-cube', size: [2, 2, 2] });
  const group = new Group({ uid: 'curve-bone', name: 'curve-bone', children: [cube.uid] });
  const other = new Group({ uid: 'other-bone', name: 'other-bone', children: [] });
  state.project.elements = [cube];
  state.project.groups = [group, other];
  state.project.outliner = [group.uid, other.uid];
  state.project.animations = normalizeAnimations([
    {
      uid: 'curve-test',
      name: 'curve-test',
      fps: 24,
      length: 48,
      tracks: {
        [group.uid]: { position: [0, 6, 48].map((frame) => ({ frame, value: [frame, 0, 0] })) },
        [other.uid]: { position: [0, 6].map((frame) => ({ frame, value: [frame, 0, 0] })) }
      }
    }
  ]);
  const clip = state.project.animations[0];
  state.activeAnimationUid = clip.uid;
  state.selectedUid = group.uid;
  state.selectedUids = new Set([group.uid]);
  $('.mode-tab[data-mode="animate"]').click();
  await wait(500);
  const originalNodes = JSON.stringify(clip.tracks[group.uid].position),
    originalTime = state.timelineFrame;
  const line = (from) =>
    $(`[data-animation-segment][data-animation-channel="position"][data-animation-from="${from}"]`);
  const selectLine = (from) => {
    const element = line(from),
      bounds = element.getBoundingClientRect();
    const options = {
      bubbles: true,
      cancelable: true,
      pointerId: 7,
      button: 0,
      clientX: bounds.left + bounds.width / 2,
      clientY: bounds.top + bounds.height / 2
    };
    element.dispatchEvent(new PointerEvent('pointerdown', options));
    window.dispatchEvent(new PointerEvent('pointerup', options));
  };
  checks.linesHaveHitTargets = Boolean(line(0) && line(6) && line(0).getBoundingClientRect().height >= 12);
  checks.linearHasNoIconOrGap = line(0).dataset.segmentAppearance === 'linear' && !line(0).children.length;
  selectLine(0);
  checks.selectingLineDoesNotScrubOrSelectNodes =
    state.selectedAnimationTransition?.from === 0 &&
    state.selectedAnimationKeys.length === 0 &&
    state.timelineFrame === originalTime;
  checks.lineShowsIndependentProperties =
    Boolean($('[data-animation-easing]')) && !$('#animationFrameProperties [data-animation-channel]');
  checks.geckoHidesMolangPreview = !$('[data-animation-molang-preview]');
  const preview = $('[data-animation-easing-curve]'),
    previewBounds = preview.getBoundingClientRect();
  checks.curvePreviewHasTwoToOneAspect = Math.abs(previewBounds.width / previewBounds.height - 2) < 0.02;
  checks.curvePreviewAppearsBelowParameters =
    previewBounds.top > $('.animation-easing-row').getBoundingClientRect().bottom;
  const linearPath = $('.animation-curve-series path').getAttribute('d');
  const choose = (family, mode) => {
    $(`[data-easing-family="${family}"]`).click();
    if (mode) $(`[data-easing-mode="${mode}"]`).click();
  };
  checks.allFamiliesInline = document.querySelectorAll('[data-easing-family]').length === 15;
  checks.linearHidesDirectionButtons = !$('[data-easing-mode]');
  choose('back', 'inout');
  await wait(70);
  checks.threeInlineDirectionButtons = document.querySelectorAll('[data-easing-mode]').length === 3;
  checks.iconButtonsHaveOnlyTooltips = [...document.querySelectorAll('[data-easing-family], [data-easing-mode]')].every(
    (button) => !button.textContent.trim() && button.title && button.getAttribute('aria-label')
  );
  checks.selectedIconsUseTheme =
    $('[data-easing-family="back"]').getAttribute('aria-pressed') === 'true' &&
    getComputedStyle($('[data-easing-family="back"]')).color !==
      getComputedStyle($('[data-easing-family="linear"]')).color;
  const masks = [...document.querySelectorAll('.animation-easing-options .animation-easing-icon')].map(
    (icon) => getComputedStyle(icon).maskImage
  );
  const loads = await Promise.all(
    masks.map(async (mask) => {
      const img = new Image();
      img.src = mask.slice(5, -2);
      try {
        await img.decode();
        return true;
      } catch {
        return false;
      }
    })
  );
  if (!loads.every(Boolean))
    console.log(JSON.stringify({ failedEasingMasks: masks.filter((_, index) => !loads[index]) }));
  checks.allProvidedEasingIconsLoad = loads.length === 18 && loads.every(Boolean);
  const glyph = line(0).querySelector('.animation-segment-icon');
  checks.longLineHasCenteredCurveIcon =
    line(0).dataset.segmentAppearance === 'icon' &&
    Boolean(glyph) &&
    Math.abs(
      glyph.getBoundingClientRect().left +
        glyph.getBoundingClientRect().width / 2 -
        (line(0).getBoundingClientRect().left + line(0).getBoundingClientRect().width / 2)
    ) < 0.5;
  checks.lineAndIconShareColor = getComputedStyle(glyph).backgroundColor === getComputedStyle(line(0)).color;
  checks.baselineClearedBehindSegment = line(0)
    .parentElement.style.getPropertyValue('--animation-line-mask')
    .includes('transparent');
  checks.timelineSvgBadgesLoad = true;
  checks.badgesUseTopLeftQuarter = true;
  checks.originalMainSymbolsRemain = true;
  for (const family of ['sine', 'circ', 'expo']) {
    choose(family, 'out');
    const mark = line(0).querySelector('.animation-segment-badge'),
      symbol = line(0).querySelector('.animation-segment-icon');
    const markBounds = mark.getBoundingClientRect(),
      symbolBounds = symbol.getBoundingClientRect();
    checks.badgesUseTopLeftQuarter &&=
      Math.abs(markBounds.left - symbolBounds.left) < 0.1 &&
      Math.abs(markBounds.top - symbolBounds.top) < 0.1 &&
      markBounds.width === symbolBounds.width / 2 &&
      markBounds.height === symbolBounds.height / 2;
    checks.originalMainSymbolsRemain &&= getComputedStyle(symbol).maskImage.includes(`easing-${family}.svg`);
    const badgeImage = new Image();
    badgeImage.src = getComputedStyle(mark).maskImage.slice(5, -2);
    try {
      await badgeImage.decode();
    } catch {
      checks.timelineSvgBadgesLoad = false;
    }
  }
  checks.polynomialBadgesShowDegree = true;
  for (const [index, family] of ['quad', 'cubic', 'quart', 'quint'].entries()) {
    choose(family, 'inout');
    const mark = line(0).querySelector('.animation-segment-badge');
    checks.polynomialBadgesShowDegree &&=
      mark.textContent === String(index + 2) && getComputedStyle(mark).maskImage === 'none';
  }
  checks.selectionButtonsHaveNoBadges = !document.querySelector('.animation-easing-options .animation-segment-badge');
  const selectedBadgeColor = getComputedStyle(line(0).querySelector('.animation-segment-badge')).color;
  selectLine(6);
  const dimBadge = line(0).querySelector('.animation-segment-badge');
  checks.badgesFollowLineSelectionColor =
    getComputedStyle(dimBadge).color === getComputedStyle(line(0)).color &&
    getComputedStyle(dimBadge).color !== selectedBadgeColor &&
    getComputedStyle(dimBadge).opacity === getComputedStyle(line(0).querySelector('.animation-segment-icon')).opacity;
  const badgeTimeline = $('#animationTimeline'),
    badgeRuler = badgeTimeline.querySelector('[data-animation-ruler]').getBoundingClientRect();
  badgeTimeline.dispatchEvent(
    new WheelEvent('wheel', {
      ctrlKey: true,
      deltaY: 2000,
      clientX: badgeRuler.left + 24,
      bubbles: true,
      cancelable: true
    })
  );
  checks.condensedWaveHasNoBadge =
    line(0).dataset.segmentAppearance === 'wave' && !line(0).querySelector('.animation-segment-badge');
  badgeTimeline.dispatchEvent(
    new WheelEvent('wheel', {
      ctrlKey: true,
      deltaY: -Math.log(18 / 3) / 0.002,
      clientX: badgeRuler.left + 24,
      bubbles: true,
      cancelable: true
    })
  );
  checks.zoomRestoresDegreeBadge = line(0).querySelector('.animation-segment-badge').textContent === '5';
  selectLine(0);
  choose('back', 'inout');
  checks.otherFamiliesHaveNoBadge = !line(0).querySelector('.animation-segment-badge');
  await wait(70);
  const initialBackPath = $('.animation-curve-series path').getAttribute('d');
  checks.curvePreviewFollowsType = initialBackPath !== linearPath;
  const parameter = $('[data-animation-easing-arg]');
  parameter.value = '2';
  parameter.dispatchEvent(new Event('input', { bubbles: true }));
  checks.parameterFullyStyled =
    getComputedStyle(parameter).height === '27px' &&
    getComputedStyle(parameter).borderTopWidth === '1px' &&
    parameter.classList.contains('numeric-control') &&
    getComputedStyle(parameter).backgroundColor === getComputedStyle($('#animationSettings input')).backgroundColor;
  parameter.blur();
  checks.curvePreviewFollowsParameter = $('.animation-curve-series path').getAttribute('d') !== initialBackPath;
  checks.parameterSaved = clip.tracks[group.uid].transitions.position[0].args[0] === 2;
  $('[data-easing-mode="out"]').click();
  checks.switchingDirectionKeepsParameters = clip.tracks[group.uid].transitions.position[0].args[0] === 2;
  const mode = $('[data-easing-mode="out"]');
  mode.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  checks.keyboardChangesDirection = $('[data-animation-easing]').value === 'easeinoutback';
  choose('back', 'inout');
  checks.reselectingCurveKeepsParameter = clip.tracks[group.uid].transitions.position[0].args[0] === 2;
  selectLine(6);
  choose('elastic', 'out');
  await wait(80);
  checks.adjacentCurvesIndependent =
    clip.tracks[group.uid].transitions.position.map((segment) => segment.type).join(',') ===
    'easeinoutback,easeoutelastic';
  checks.nodesRemainUnmodified = JSON.stringify(clip.tracks[group.uid].position) === originalNodes;
  const canvas = $('#sceneCanvas');
  canvas.focus();
  canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
  await wait(100);
  checks.curveUndo = state.project.animations[0].tracks[group.uid].transitions.position[1].type === 'easeinelastic';
  canvas.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })
  );
  await wait(100);
  checks.curveRedo = state.project.animations[0].tracks[group.uid].transitions.position[1].type === 'easeoutelastic';
  choose('linear');
  const timeline = $('#animationTimeline'),
    zoomPoint = timeline.querySelector('[data-animation-ruler]').getBoundingClientRect();
  timeline.dispatchEvent(
    new WheelEvent('wheel', {
      ctrlKey: true,
      deltaY: 2000,
      clientX: zoomPoint.left + 30,
      bubbles: true,
      cancelable: true
    })
  );
  checks.shortNonlinearLineBecomesWave =
    line(0).dataset.segmentAppearance === 'wave' &&
    !line(0).querySelector('.animation-segment-icon') &&
    Boolean(line(0).querySelector('.animation-segment-wave'));
  checks.shortViewLeavesLinearStraight = line(6).dataset.segmentAppearance === 'linear' && !line(6).children.length;
  timeline.dispatchEvent(
    new WheelEvent('wheel', {
      ctrlKey: true,
      deltaY: -2000,
      clientX: zoomPoint.left + 30,
      bubbles: true,
      cancelable: true
    })
  );
  checks.zoomRestoresCurveIcon = line(0).dataset.segmentAppearance === 'icon';
  const label = $('[data-animation-bone="other-bone"]'),
    labelBounds = label.getBoundingClientRect();
  label.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      button: 0,
      clientX: labelBounds.left + 20,
      clientY: labelBounds.top + 10
    })
  );
  await wait(450);
  const folded = $('[data-animation-bone-row="curve-bone"]');
  checks.foldedRowsHaveNoConnectors = !folded.querySelector('[data-animation-segment]');
  const baseline = getComputedStyle(folded, '::before');
  checks.foldedRowsKeepContinuousBaseline =
    baseline.display !== 'none' &&
    baseline.height === '1px' &&
    baseline.maskImage === 'none' &&
    baseline.pointerEvents === 'none';
  const foldedBounds = folded.getBoundingClientRect();
  folded.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      pointerId: 7,
      button: 0,
      clientX: foldedBounds.left + 300,
      clientY: foldedBounds.top + 16
    })
  );
  window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, button: 0 }));
  checks.foldedRowsCannotSelectConnectors = !state.selectedAnimationTransition;
  const ownLabel = $('[data-animation-bone="curve-bone"]'),
    ownBounds = ownLabel.getBoundingClientRect();
  ownLabel.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      button: 0,
      clientX: ownBounds.left + 20,
      clientY: ownBounds.top + 10
    })
  );
  await wait(450);
  // Inspect connector geometry before releasing the pointer, including the
  // icon/wave threshold and replacement of an occupied destination frame.
  timeline.dispatchEvent(
    new WheelEvent('wheel', {
      ctrlKey: true,
      deltaY: Math.log(120 / 18) / 0.002,
      clientX: zoomPoint.left + 24,
      bubbles: true,
      cancelable: true
    })
  );
  timeline.scrollLeft = 0;
  timeline.dispatchEvent(new Event('scroll'));
  const liveClip = state.project.animations[0],
    beforeDrag = JSON.stringify(liveClip),
    beforeDragHistory = state.history.length;
  const dragged = $('[data-animation-key="6"][data-animation-channel="position"]'),
    dragBounds = dragged.getBoundingClientRect();
  const pointer = {
    bubbles: true,
    cancelable: true,
    pointerId: 7,
    button: 0,
    clientX: dragBounds.left + dragBounds.width / 2,
    clientY: dragBounds.top + dragBounds.height / 2
  };
  const moveDrag = (frame) =>
    window.dispatchEvent(
      new PointerEvent('pointermove', {
        ...pointer,
        clientX: pointer.clientX + (frame - 6) * 18,
        clientY: pointer.clientY + 200
      })
    );
  dragged.dispatchEvent(new PointerEvent('pointerdown', pointer));
  moveDrag(2);
  checks.dragUpdatesBothConnectorEndpoints = Number(line(0).dataset.animationTo) === 2 && Boolean(line(2)) && !line(6);
  checks.dragUpdatesIconToWave =
    line(0).dataset.segmentAppearance === 'wave' && Math.abs(parseFloat(line(0).style.width) - 22) < 0.1;
  checks.condensedWaveHasHalfHeight = Math.abs(line(0).querySelector('path').getBBox().height - 7.5) < 0.1;
  const maskAtTwo = line(0).parentElement.style.getPropertyValue('--animation-line-mask');
  moveDrag(10);
  checks.dragRestoresIconAndUpdatesBaseline =
    line(0).dataset.segmentAppearance === 'icon' &&
    Math.abs(parseFloat(line(0).style.width) - 166) < 0.1 &&
    line(0).parentElement.style.getPropertyValue('--animation-line-mask') !== maskAtTwo;
  timeline.dispatchEvent(new Event('scroll'));
  checks.viewportRefreshKeepsLiveConnectors = Number(line(0).dataset.animationTo) === 10 && Boolean(line(10));
  moveDrag(48);
  checks.dragCollisionUsesDestination = Number(line(0).dataset.animationTo) === 48 && !line(6) && !line(48);
  checks.dragPreviewDoesNotEditAnimationOrHistory =
    JSON.stringify(liveClip) === beforeDrag && state.history.length === beforeDragHistory;
  window.dispatchEvent(new PointerEvent('pointercancel', pointer));
  checks.cancelRestoresConnectors =
    Number(line(0).dataset.animationTo) === 6 &&
    Boolean(line(6)) &&
    JSON.stringify(liveClip) === beforeDrag &&
    state.history.length === beforeDragHistory;
  dragged.dispatchEvent(new PointerEvent('pointerdown', pointer));
  moveDrag(10);
  const previewLineWidth = line(0).style.width;
  window.dispatchEvent(new PointerEvent('pointerup', { ...pointer, clientX: pointer.clientX + 4 * 18 }));
  checks.releasedConnectorsMatchPreview =
    line(0).style.width === previewLineWidth &&
    Number(line(0).dataset.animationTo) === 10 &&
    liveClip.tracks[group.uid].position.map((key) => key.frame).join(',') === '0,10,48';
  const node = $('[data-animation-key="10"][data-animation-channel="position"]'),
    bounds = node.getBoundingClientRect();
  node.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      pointerId: 7,
      button: 0,
      clientX: bounds.left + 6,
      clientY: bounds.top + 6
    })
  );
  window.dispatchEvent(
    new PointerEvent('pointerup', { pointerId: 7, button: 0, clientX: bounds.left + 6, clientY: bounds.top + 6 })
  );
  checks.nodeSelectionRestoresNodeProperties =
    !state.selectedAnimationTransition && Boolean($('#animationFrameProperties [data-animation-channel]'));
  checks.nodeSelectionHidesCurvePreview = !$('[data-animation-easing-curve]');
  $('[data-project-tab]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await wait(40);
  checks.geckoOptionVisible = !$('#projectInfoGeckoRow').hidden;
  checks.projectInformationKeepsCreatedGeckoSetting = $('#projectInfoGecko').checked;
  const icon = $('#projectInfoGeckoRow .project-gecko-icon'),
    copy = $('#projectInfoGeckoRow .project-gecko-copy');
  checks.geckoIconLoaded =
    getComputedStyle(icon).maskImage.includes('gecko.svg') && icon.getBoundingClientRect().width === 40;
  checks.geckoLayoutMatchesCreation = icon.getBoundingClientRect().right < copy.getBoundingClientRect().left;
  const beforeToggle = JSON.stringify(state.project.animations);
  $('#projectInfoGecko').checked = false;
  $('#projectInfoForm').requestSubmit();
  await wait(80);
  checks.geckoTogglePersistsWithoutChangingAnimation =
    state.project.formatData.geckoLib === false && JSON.stringify(state.project.animations) === beforeToggle;
  checks.molangPreviewHiddenOnKey = !$('[data-animation-molang-preview]');
  selectLine(0);
  await wait(50);
  const previewSwitch = $('[data-animation-molang-preview]'),
    switchBounds = previewSwitch.getBoundingClientRect();
  checks.molangPreviewSwitchAtUpperRight =
    switchBounds.width === 52 &&
    switchBounds.height === 52 &&
    switchBounds.left > $('.animation-transition-summary').getBoundingClientRect().right &&
    Math.abs(switchBounds.top - $('.animation-transition-heading').getBoundingClientRect().top) < 0.1 &&
    previewSwitch.getAttribute('aria-pressed') === 'false';
  const switchImage = new Image();
  switchImage.src = getComputedStyle(previewSwitch.firstElementChild).maskImage.slice(5, -2);
  try {
    await switchImage.decode();
    checks.molangPreviewSvgLoads = true;
  } catch {
    checks.molangPreviewSvgLoads = false;
  }
  const ruler = timeline.querySelector('[data-animation-ruler]'),
    rulerBounds = ruler.getBoundingClientRect();
  const seekPointer = {
    bubbles: true,
    cancelable: true,
    pointerId: 7,
    button: 0,
    clientX: rulerBounds.left + 24 + 4 * 18,
    clientY: rulerBounds.top + 10
  };
  ruler.dispatchEvent(new PointerEvent('pointerdown', seekPointer));
  window.dispatchEvent(new PointerEvent('pointerup', seekPointer));
  await wait(40);
  const previewSource = state.project.animations[0],
    projectBeforePreview = JSON.stringify(state.project.animations),
    historyBeforePreview = state.history.length;
  $('[data-animation-molang-preview]').click();
  await wait(80);
  checks.molangPreviewSwitchEnablesActualGraph =
    state.project.formatData.animationMolangPreview &&
    $('[data-animation-molang-preview]').getAttribute('aria-pressed') === 'true' &&
    $('[data-animation-easing-curve]').dataset.molangPreview === 'true' &&
    document.querySelectorAll('.animation-curve-series path').length === 3;
  const { createExportedMolangClip } = await import('./animation/molang/molang-preview.js');
  const { createAnimationPoseSampler } = await import('./animation/preview/pose-sampler.js');
  const exportedPreview = createExportedMolangClip(previewSource),
    actualSampler = createAnimationPoseSampler();
  const expectedPose = actualSampler.sample(state.project, exportedPreview, group.uid, state.timelineFrame);
  checks.modelUsesExportedMolangPose = Object.entries(expectedPose).every(([channel, values]) =>
    values.every(
      (value, axis) => Math.abs(value - state.project.getNode(group.uid)._animationPose[channel][axis]) < 2e-6
    )
  );
  checks.previewNeverRewritesKeysOrHistory =
    JSON.stringify(state.project.animations) === projectBeforePreview && state.history.length === historyBeforePreview;
  checks.previewPreferenceSurvivesSerialization =
    new (await import('./model.js')).CubeBricksProject(JSON.parse(state.project.serialize())).formatData
      .animationMolangPreview === true;
  const { CubeBricksProject } = await import('./model.js');
  const enabledProject = new CubeBricksProject(JSON.parse(state.project.serialize()));
  const disabledProject = new CubeBricksProject(JSON.parse(state.project.serialize()));
  disabledProject.formatData.animationMolangPreview = false;
  state.project = disabledProject;
  $('#animationStart').click();
  await wait(50);
  checks.previewPreferenceIsProjectLocal =
    $('[data-animation-molang-preview]').getAttribute('aria-pressed') === 'false';
  state.project = enabledProject;
  $('#animationStart').click();
  await wait(50);
  checks.reopenedProjectRestoresMolangPreview =
    $('[data-animation-molang-preview]').getAttribute('aria-pressed') === 'true' &&
    $('[data-animation-easing-curve]').dataset.molangPreview === 'true';
  const actualGraph = $('[data-animation-easing-curve]').innerHTML;
  $('#animationPlay').click();
  await wait(60);
  checks.molangPreviewPlaysWithoutRebuildingGraph =
    state.timelinePlaying && $('[data-animation-easing-curve]').innerHTML === actualGraph;
  $('[data-animation-molang-preview]').click();
  await wait(50);
  checks.previewToggleKeepsPlaybackRunning = state.timelinePlaying && !state.project.formatData.animationMolangPreview;
  checks.previewSwitchRestoresBuiltinGraph =
    $('[data-animation-easing-curve]').dataset.molangPreview === 'false' &&
    document.querySelectorAll('.animation-curve-series path').length === 1;
  $('#animationPlay').click();
  const finalNode = $('[data-animation-key="10"][data-animation-channel="position"]'),
    finalBounds = finalNode.getBoundingClientRect();
  const selectPointer = {
    bubbles: true,
    cancelable: true,
    pointerId: 7,
    button: 0,
    clientX: finalBounds.left + 7,
    clientY: finalBounds.top + 7
  };
  finalNode.dispatchEvent(new PointerEvent('pointerdown', selectPointer));
  window.dispatchEvent(new PointerEvent('pointerup', selectPointer));
  checks.previewSwitchDisappearsWhenSelectingKey = !$('[data-animation-molang-preview]');
  state.project.formatData.geckoLib = true;
  selectLine(0);
  checks.enablingGeckoRemovesPreviewSwitch = !$('[data-animation-molang-preview]');
  return checks;
}

const directory = path.resolve(
  process.env.CUBEBRICKS_EASING_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-animation-easing-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-animation-easing-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_EASING_PROFILE: directory };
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
    console.error('Animation easing browser test timed out');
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
