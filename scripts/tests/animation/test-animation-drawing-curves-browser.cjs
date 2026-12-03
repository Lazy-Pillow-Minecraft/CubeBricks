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
  const { CubeBricksProject, Group, Cube } = await import('./model.js');
  const { transitionPlot, curvePlotCoordinates } = await import('./animation/ui/easing-curve.js');
  const { drawingDefinition } = await import('./animation/curves/drawing-curve.js');
  const checks = {},
    errors = [];
  window.addEventListener('error', (event) => errors.push(event.message));
  state.project = new CubeBricksProject({
    formatId: 'bedrock_entity',
    elements: [new Cube({ uid: 'cube' })],
    groups: [new Group({ uid: 'a', name: 'a', children: ['cube'] })],
    outliner: ['a'],
    animations: [
      {
        uid: 'drawing',
        name: 'drawing',
        fps: 24,
        length: 24,
        tracks: {
          a: {
            position: [
              { frame: 0, value: [10, 0, 10] },
              { frame: 24, value: [20, 0, 10] }
            ]
          }
        }
      }
    ]
  });
  state.activeAnimationUid = 'drawing';
  state.selectedUid = 'a';
  state.selectedUids = new Set(['a']);
  state.selectedAnimationKeys = [];
  $('.mode-tab[data-mode="animate"]').click();
  await wait(450);
  const root = $('#animationFrameProperties'),
    timeline = $('#animationTimeline');
  const curve = () => state.project.animations[0].tracks.a.transitions.position[0].curve;
  const svg = () => root.querySelector('[data-animation-easing-curve] svg');
  const pointer = (type, target, point, modifiers = {}) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 35,
        button: 0,
        clientX: point.x,
        clientY: point.y,
        ...modifiers
      })
    );
  const at = (x, y) => {
    const point = curvePlotCoordinates(transitionPlot(svg()), x, y);
    return new DOMPoint(...point).matrixTransform(svg().getScreenCTM());
  };
  const selectLine = () => {
    const line = timeline.querySelector('[data-animation-channel="position"] .animation-segment');
    const bounds = line.getBoundingClientRect(),
      point = { x: bounds.left + bounds.width / 2, y: bounds.top + 8 };
    pointer('pointerdown', line, point);
    pointer('pointerup', window, point);
  };
  selectLine();
  checks.modeSelectorOnlyCustom = !root.querySelector('.animation-custom-modes');
  root.querySelector('[data-easing-family="custom"]').click();
  await wait(40);
  const field = root.querySelector('[data-animation-curve-function]');
  field.focus();
  field.value = 'x*x';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.blur();
  await wait(30);
  const modes = root.querySelector('.animation-custom-modes'),
    highlight = modes.querySelector('.animation-custom-mode-highlight');
  const choose = async (mode) => {
    modes.querySelector(`[data-curve-mode="${mode}"]`).click();
    await wait(35);
  };
  const connectorIcon = () =>
    getComputedStyle(timeline.querySelector('[data-animation-channel="position"] .animation-segment-icon')).maskImage;
  checks.functionConnectorUsesMolangIcon = connectorIcon().includes('easing-molang.svg');
  const customButtonIcon = getComputedStyle(
    root.querySelector('[data-easing-family="custom"] .animation-easing-icon')
  ).maskImage;
  checks.threeModesInOneRow =
    modes.querySelectorAll('button').length === 3 &&
    getComputedStyle(modes).gridTemplateColumns.split(' ').length === 3;
  await choose('bezier');
  checks.bezierConnectorUsesOwnIcon = connectorIcon().includes('easing-bezier.svg');
  checks.bezierHasTwoHandles = root.querySelectorAll('[data-drawing-control]').length === 2;
  checks.sharedGraphIsNormalizedThemeCurve =
    transitionPlot(svg()).endpoints[0][0] === 0 &&
    transitionPlot(svg()).endpoints[1][0] === 1 &&
    transitionPlot(svg()).timeRange[1] === 1 &&
    svg().querySelectorAll('.animation-curve-series').length === 1 &&
    !svg().querySelector('[data-curve-series]') &&
    !svg().querySelector('.animation-curve-controls').className.baseVal.includes('axis-');
  checks.greyFitBehindColoredOriginal =
    svg().querySelectorAll('[data-curve-fit-series]').length === 1 &&
    Boolean(
      svg()
        .querySelector('[data-curve-fit-series]')
        .compareDocumentPosition(svg().querySelector('.animation-curve-series')) & Node.DOCUMENT_POSITION_FOLLOWING
    ) &&
    getComputedStyle(svg().querySelector('[data-curve-fit-series]')).stroke !==
      getComputedStyle(svg().querySelector('.animation-curve-series')).color;
  const pane = root.querySelector('.animation-curve-panel'),
    options = root.querySelector('[data-fourier-options]');
  checks.fitParametersInsideExtendedFrame =
    pane.contains(options) &&
    !options.hidden &&
    pane.getBoundingClientRect().height > svg().getBoundingClientRect().height + 50;
  const divider = root.querySelector('.animation-fourier-divider').getBoundingClientRect(),
    paneBounds = pane.getBoundingClientRect();
  checks.dividerInsetsBothSides =
    divider.left > paneBounds.left + 5 &&
    divider.right < paneBounds.right - 5 &&
    divider.top >= svg().getBoundingClientRect().bottom - 1;
  checks.sharingControlsAboveGraph =
    root.querySelector('.animation-custom-function-options').getBoundingClientRect().bottom <=
    svg().getBoundingClientRect().top;
  checks.standardNumericParameters = [...options.querySelectorAll('input')].every(
    (input) => input.classList.contains('numeric-control') && getComputedStyle(input).appearance === 'textfield'
  );
  checks.localMolangDoesNotToggleProject =
    !state.project.formatData.animationMolangPreview &&
    root.querySelector('[data-animation-molang-preview]').disabled &&
    root.querySelector('[data-animation-molang-preview]').getAttribute('aria-pressed') === 'true';
  const before = JSON.stringify(curve()),
    history = state.history.length;
  const handle = svg().querySelector('[data-drawing-control="0"]'),
    circle = handle.querySelector('circle:last-child');
  const start = new DOMPoint(Number(circle.getAttribute('cx')), Number(circle.getAttribute('cy'))).matrixTransform(
    svg().getScreenCTM()
  );
  const end = { x: start.x + 12, y: start.y - 28 };
  pointer('pointerdown', handle, start);
  pointer('pointermove', window, end);
  checks.handleUpdatesLive =
    drawingDefinition(curve()).handles[0][1] > 0 && svg().querySelectorAll('[data-curve-fit-series]').length === 1;
  pointer('pointerup', window, end);
  checks.handleOneUndo = state.history.length === history + 1;
  const edited = JSON.stringify(curve());
  const undo = (shiftKey) =>
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey, bubbles: true, cancelable: true })
    );
  undo(false);
  await wait(40);
  checks.handleUndoExact = JSON.stringify(curve()) === before;
  undo(true);
  await wait(40);
  checks.handleRedoExact = JSON.stringify(curve()) === edited;
  const sourceBox = root.querySelector('[data-drawing-source]'),
    sourceInput = () => root.querySelector('[data-drawing-molang]');
  checks.readonlySourceBelowGraph =
    !sourceBox.hidden &&
    sourceBox.getBoundingClientRect().top >= pane.getBoundingClientRect().bottom &&
    sourceInput().tagName === 'INPUT' &&
    sourceInput().readOnly &&
    sourceInput().value.includes('q.key_frame_lerp_time');
  const originalSource = sourceInput().value,
    viewHistory = state.history.length;
  sourceInput().focus();
  sourceInput().setSelectionRange(0, 4);
  sourceInput().dispatchEvent(new KeyboardEvent('keydown', { key: '(', bubbles: true, cancelable: true }));
  checks.readonlyCannotBeChangedByBracketShortcut = sourceInput().value === originalSource;
  sourceInput().dispatchEvent(new WheelEvent('wheel', { deltaY: 60, shiftKey: true, bubbles: true, cancelable: true }));
  checks.readonlyLineScrollsHorizontally =
    sourceInput().scrollLeft > 0 && Boolean(sourceBox.querySelector('[data-molang-scroll]:not([hidden])'));
  sourceBox.querySelector('[data-drawing-source-toggle]').click();
  await wait(30);
  checks.readonlySourceExpands =
    sourceInput().tagName === 'TEXTAREA' && sourceInput().readOnly && sourceInput().clientHeight >= 100;
  sourceBox.querySelector('[data-drawing-source-toggle]').click();
  await wait(20);
  checks.sourceExpansionDoesNotEditHistory =
    sourceInput().tagName === 'INPUT' && sourceInput().value === originalSource && state.history.length === viewHistory;
  sourceInput().blur();
  const resetMenu = () => [...$('#contextMenu').querySelectorAll(':scope > button')];
  const openReset = () => {
    const point = at(0.5, 0.5);
    svg().dispatchEvent(
      new MouseEvent('contextmenu', { clientX: point.x, clientY: point.y, bubbles: true, cancelable: true })
    );
  };
  openReset();
  checks.bezierResetMenuStyled = !$('#contextMenu').hidden && resetMenu().length === 1;
  resetMenu()[0].click();
  await wait(30);
  checks.bezierResetIsLinear = drawingDefinition(curve()).handles.every((point) => point[1] === 0);
  undo(false);
  await wait(30);
  checks.bezierResetUndoExact = JSON.stringify(curve()) === edited;
  for (const kind of ['horizontal', 'chord', 'mirror']) {
    const handle = svg().querySelector('[data-drawing-control="0"] circle:last-child');
    const start = new DOMPoint(Number(handle.getAttribute('cx')), Number(handle.getAttribute('cy'))).matrixTransform(
      svg().getScreenCTM()
    );
    const anchor = at(0, 0),
      opposite = at(1, 1),
      dx = opposite.x - anchor.x,
      dy = opposite.y - anchor.y,
      length = Math.hypot(dx, dy);
    const direction = kind === 'horizontal' ? [1, 0] : [dx / length, (kind === 'mirror' ? -dy : dy) / length];
    const target = { x: anchor.x + direction[0] * 70, y: anchor.y + direction[1] * 70 + 1 };
    pointer('pointerdown', handle, start);
    pointer('pointermove', window, target, { ctrlKey: true });
    pointer('pointerup', window, target, { ctrlKey: true });
    const [x, offset] = drawingDefinition(curve()).handles[0],
      actualY = x + offset;
    checks[`ctrlSnap-${kind}`] = Math.abs(actualY - (kind === 'horizontal' ? 0 : kind === 'mirror' ? -x : x)) < 1e-8;
    undo(false);
    await wait(20);
  }
  await choose('curve');
  checks.curveConnectorUsesOwnIcon = connectorIcon().includes('easing-curve.svg');
  checks.customSelectorKeepsOriginalIcon =
    customButtonIcon.includes('easing-custom.svg') &&
    getComputedStyle(root.querySelector('[data-easing-family="custom"] .animation-easing-icon')).maskImage ===
      customButtonIcon;
  undo(false);
  await wait(30);
  checks.undoRestoresConnectorModeIcon =
    curve().editorMode === 'bezier' && connectorIcon().includes('easing-bezier.svg');
  undo(true);
  await wait(30);
  checks.redoRestoresConnectorModeIcon = curve().editorMode === 'curve' && connectorIcon().includes('easing-curve.svg');
  const point = at(0.4, 0.4);
  pointer('pointerdown', svg().querySelector('.animation-curve-series path'), point);
  pointer('pointerup', window, point);
  checks.curveLineClickAddsPoint = drawingDefinition(curve()).points.length === 3;
  const blankPoint = at(0.6, 0.95);
  pointer('pointerdown', svg(), blankPoint);
  pointer('pointerup', window, blankPoint);
  checks.curveBackgroundStillAddsPoint = drawingDefinition(curve()).points.length === 4;
  undo(false);
  await wait(25);
  openReset();
  resetMenu()[0].click();
  await wait(20);
  checks.curveResetIsLinear = drawingDefinition(curve()).points.length === 2;
  undo(false);
  await wait(20);
  const control = svg().querySelector('[data-drawing-control="1"]');
  const deleteEvent = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    clientX: point.x,
    clientY: point.y
  });
  control.dispatchEvent(deleteEvent);
  await wait(30);
  checks.curveRightClickDeletesPoint = drawingDefinition(curve()).points.length === 2 && deleteEvent.defaultPrevented;
  undo(false);
  await wait(40);
  checks.curveDeleteUndo = drawingDefinition(curve()).points.length === 3;
  const shared = root.querySelector('[data-curve-shared]');
  shared.checked = false;
  shared.dispatchEvent(new Event('change', { bubbles: true }));
  await wait(30);
  checks.independentGraphUsesActualValues =
    transitionPlot(svg()).series.length === 3 &&
    transitionPlot(svg()).endpoints[0][0] === 10 &&
    transitionPlot(svg()).timeRange[1] === 24;
  const pathY = svg().querySelector('[data-curve-series="y"] path');
  const hit = pathY.getPointAtLength(pathY.getTotalLength() * 0.7).matrixTransform(svg().getScreenCTM());
  const previousYPoints = drawingDefinition(curve(), 1).points.length;
  pointer('pointerdown', pathY, hit);
  pointer('pointerup', window, hit);
  checks.independentAxisSelection =
    root.querySelector('[data-curve-axis-label]').textContent === 'Y' &&
    svg().querySelector('[data-curve-series="x"]').classList.contains('is-muted');
  checks.unselectedSingleCurveClickAlsoAddsPoint = drawingDefinition(curve(), 1).points.length === previousYPoints + 1;
  const oldX = JSON.stringify(drawingDefinition(curve(), 0)),
    oldY = JSON.stringify(drawingDefinition(curve(), 1));
  const yControl = svg().querySelector('[data-drawing-control="1"]'),
    yCircle = yControl.querySelector('circle:last-child');
  const yStart = new DOMPoint(Number(yCircle.getAttribute('cx')), Number(yCircle.getAttribute('cy'))).matrixTransform(
    svg().getScreenCTM()
  );
  const yEnd = { x: yStart.x, y: yStart.y + 18 };
  pointer('pointerdown', yControl, yStart);
  pointer('pointermove', window, yEnd);
  pointer('pointerup', window, yEnd);
  checks.independentEditOnlyOneAxis =
    JSON.stringify(drawingDefinition(curve(), 0)) === oldX && JSON.stringify(drawingDefinition(curve(), 1)) !== oldY;
  const parameter = root.querySelector('[data-fourier-setting="order"]');
  parameter.value = '12';
  parameter.dispatchEvent(new Event('input', { bubbles: true }));
  parameter.blur();
  await choose('function');
  checks.functionSourceSurvives =
    field.value === 'x*x' && !root.querySelector('.animation-custom-equation').hidden && options.hidden;
  checks.modeSwitchRestoresFunctionConnectorIcon = connectorIcon().includes('easing-molang.svg');
  checks.otherCurvesKeepPreviewState =
    !state.project.formatData.animationMolangPreview && !root.querySelector('[data-animation-molang-preview]').disabled;
  modes.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }));
  await wait(30);
  checks.wheelWrapsBackwards = curve().editorMode === 'curve';
  modes.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
  await wait(30);
  checks.wheelWrapsForwards = curve().editorMode === 'function';
  checks.independentAnimatedHighlight =
    modes.querySelector('.animation-custom-mode-highlight') === highlight &&
    getComputedStyle(highlight).transitionDuration === '0.2s' &&
    highlight.getBoundingClientRect().height > modes.getBoundingClientRect().height;
  await choose('curve');
  const savedCurve = structuredClone(curve()),
    saved = JSON.parse(state.project.serialize());
  $('.mode-tab[data-mode="edit"]').click();
  state.project = new CubeBricksProject(saved);
  $('.mode-tab[data-mode="animate"]').click();
  await wait(90);
  selectLine();
  await wait(30);
  checks.modesGeometryAndFitSettingsPersist =
    JSON.stringify(curve()) === JSON.stringify(savedCurve) &&
    root.querySelector('[data-fourier-setting="order"]').value === '12';
  const { createFunctionCurve } = await import('./animation/curves/function-curve.js');
  const { setDrawingMode, setDrawingDefinition, setDrawingShared } = await import(
    './animation/curves/drawing-curve.js'
  );
  const { numericBezierEndpoints, drawingBezierVector } = await import('./animation/curves/bezier-joints.js');
  const makeBezier = (handles) => setDrawingDefinition(setDrawingMode(createFunctionCurve(), 'bezier'), 0, { handles });
  const jointData = JSON.parse(state.project.serialize());
  jointData.animations = [
    {
      uid: 'joints',
      name: 'joints',
      fps: 24,
      length: 36,
      tracks: {
        a: {
          position: [
            { frame: 0, value: [0, 0, 0] },
            { frame: 12, value: [10, 0, 0] },
            { frame: 36, value: [5, 15, 0] }
          ],
          transitions: {
            position: [
              {
                from: 0,
                to: 12,
                type: 'custom',
                curve: makeBezier([
                  [0.2, 2],
                  [0.8, -1]
                ])
              },
              {
                from: 12,
                to: 36,
                type: 'custom',
                curve: makeBezier([
                  [0.2, -0.5],
                  [0.8, 0]
                ])
              }
            ]
          }
        }
      }
    }
  ];
  state.project = new CubeBricksProject(jointData);
  state.activeAnimationUid = 'joints';
  $('.mode-tab[data-mode="animate"]').click();
  await wait(80);
  selectLine();
  await wait(30);
  const segments = () => state.project.animations[0].tracks.a.transitions.position;
  const circlePoint = (circle) =>
    new DOMPoint(Number(circle.getAttribute('cx')), Number(circle.getAttribute('cy'))).matrixTransform(
      svg().getScreenCTM()
    );
  const clickJoint = (side) => {
    const joint = svg().querySelector(`[data-bezier-joint="${side}"]`),
      point = circlePoint(joint.querySelector('.joint-marker'));
    pointer('pointerdown', joint, point);
    pointer('pointerup', window, point);
  };
  checks.onlyAdjacentBezierEndpointInteractive =
    !svg().querySelector('[data-bezier-joint="0"]') && Boolean(svg().querySelector('[data-bezier-joint="1"]'));
  const jointHistory = state.history.length;
  clickJoint(1);
  checks.jointTogglePairsOneHistory =
    state.history.length === jointHistory + 1 &&
    drawingDefinition(segments()[0].curve, 0).links[1] &&
    drawingDefinition(segments()[1].curve, 0).links[0];
  checks.linkedJointHollowAndTick =
    svg().querySelector('[data-bezier-joint="1"]').classList.contains('is-linked') &&
    Boolean(svg().querySelector('.animation-bezier-joint-tick')) &&
    getComputedStyle(svg().querySelector('.joint-marker')).fill !==
      getComputedStyle(svg().querySelector('.animation-curve-controls')).color;
  checks.oppositeRayUsesStrongerThemeLineAndClips =
    getComputedStyle(svg().querySelector('.animation-bezier-opposite-ray')).stroke ===
      getComputedStyle(root.querySelector('.animation-fourier-divider')).borderTopColor &&
    getComputedStyle(svg()).overflow === 'hidden';
  const pairedBefore = JSON.stringify(segments()),
    pairedHistory = state.history.length;
  const endHandle = svg().querySelector('[data-drawing-control="1"]'),
    handlePoint = circlePoint(endHandle.querySelector('circle:last-child'));
  const handleEnd = { x: handlePoint.x, y: handlePoint.y - 22 };
  pointer('pointerdown', endHandle, handlePoint);
  pointer('pointermove', window, handleEnd);
  pointer('pointerup', window, handleEnd);
  const aligned = (axis) => {
    const track = state.project.animations[0].tracks.a,
      [left, right] = segments();
    const a = drawingBezierVector(left.curve, 1, numericBezierEndpoints(track, 'position', left), axis, left, true);
    const b = drawingBezierVector(right.curve, 0, numericBezierEndpoints(track, 'position', right), axis, right, true);
    return Math.abs(a[0] * b[1] - a[1] * b[0]) < 1e-7 && a[0] * b[0] + a[1] * b[1] < 0;
  };
  checks.handleDragUpdatesBothSegments =
    [0, 1, 2].every(aligned) &&
    JSON.stringify(segments()) !== pairedBefore &&
    state.history.length === pairedHistory + 1;
  const pairedAfter = JSON.stringify(segments());
  undo(false);
  await wait(35);
  checks.pairedUndoExact = JSON.stringify(segments()) === pairedBefore;
  undo(true);
  await wait(35);
  checks.pairedRedoExact = JSON.stringify(segments()) === pairedAfter;
  const selectJointSegment = (from, to) => {
    const line = timeline.querySelector(
      `[data-animation-channel="position"] [data-animation-from="${from}"][data-animation-to="${to}"]`
    );
    const bounds = line.getBoundingClientRect(),
      point = { x: bounds.left + bounds.width / 2, y: bounds.top + 8 };
    pointer('pointerdown', line, point);
    pointer('pointerup', window, point);
  };
  const linkedLeftShare = root.querySelector('[data-curve-shared]');
  linkedLeftShare.checked = false;
  linkedLeftShare.dispatchEvent(new Event('change', { bubbles: true }));
  checks.linkedMixedStatesHideInteraction = !svg().querySelector('[data-bezier-joint]');
  selectJointSegment(12, 36);
  const linkedRightShare = root.querySelector('[data-curve-shared]');
  linkedRightShare.checked = false;
  linkedRightShare.dispatchEvent(new Event('change', { bubbles: true }));
  checks.splittingLinkedProfilesComposesAllAxes = [0, 1, 2].every((axis) => {
    const track = state.project.animations[0].tracks.a,
      [left, right] = segments();
    const a = drawingBezierVector(left.curve, 1, numericBezierEndpoints(track, 'position', left), axis, left);
    const b = drawingBezierVector(right.curve, 0, numericBezierEndpoints(track, 'position', right), axis, right);
    return Math.abs(a[0] * b[1] - a[1] * b[0]) < 1e-7 && a[0] * b[0] + a[1] * b[1] < 0;
  });
  undo(false);
  await wait(20);
  undo(false);
  await wait(20);
  selectJointSegment(0, 12);
  checks.shareConversionUndoRestoresPair = JSON.stringify(segments()) === pairedAfter;
  clickJoint(1);
  checks.unlinkRemovesRayAndCounterpart =
    !svg().querySelector('.animation-bezier-opposite-ray') && !drawingDefinition(segments()[1].curve, 0).links[0];
  const leftShared = root.querySelector('[data-curve-shared]');
  leftShared.checked = false;
  leftShared.dispatchEvent(new Event('change', { bubbles: true }));
  checks.mixedSharingRemovesEndpointInteraction = !svg().querySelector('[data-bezier-joint]');
  const rightLine = timeline.querySelector(
    '[data-animation-channel="position"] [data-animation-from="12"][data-animation-to="36"]'
  );
  const lineBounds = rightLine.getBoundingClientRect(),
    linePoint = { x: lineBounds.left + lineBounds.width / 2, y: lineBounds.top + 8 };
  pointer('pointerdown', rightLine, linePoint);
  pointer('pointerup', window, linePoint);
  const rightShared = root.querySelector('[data-curve-shared]');
  rightShared.checked = false;
  rightShared.dispatchEvent(new Event('change', { bubbles: true }));
  checks.equalSharingRestoresEndpointInteraction = Boolean(svg().querySelector('[data-bezier-joint="0"]'));
  const unselectedBefore = JSON.stringify(segments()),
    otherPath = svg().querySelector('[data-curve-series="y"] path');
  const otherPoint = otherPath.getPointAtLength(0).matrixTransform(svg().getScreenCTM());
  pointer('pointerdown', otherPath, otherPoint);
  pointer('pointerup', window, otherPoint);
  checks.unselectedEndpointCannotToggle = JSON.stringify(segments()) === unselectedBefore;
  checks.endpointSelectionFollowsAxis = root.querySelector('[data-curve-axis-label]').textContent === 'Y';
  clickJoint(0);
  checks.independentEndpointTogglesOnlySelectedAxis =
    drawingDefinition(segments()[1].curve, 1).links[0] &&
    !drawingDefinition(segments()[1].curve, 0).links[0] &&
    !drawingDefinition(segments()[1].curve, 2).links[0];

  const overlapData = JSON.parse(state.project.serialize());
  const overlapCurve = setDrawingShared(setDrawingMode(createFunctionCurve(), 'curve'), false, [
    [0, 0, 0],
    [1, 1, 1]
  ]);
  overlapData.animations = [
    {
      uid: 'overlap',
      name: 'overlap',
      fps: 24,
      length: 24,
      tracks: {
        a: {
          position: [
            { frame: 0, value: [0, 0, 0] },
            { frame: 24, value: [1, 1, 1] }
          ],
          transitions: { position: [{ from: 0, to: 24, type: 'custom', curve: overlapCurve }] }
        }
      }
    }
  ];
  state.project = new CubeBricksProject(overlapData);
  state.activeAnimationUid = 'overlap';
  $('.mode-tab[data-mode="animate"]').click();
  await wait(80);
  selectLine();
  await wait(30);
  const overlapBefore = JSON.stringify(curve()),
    overlapHistory = state.history.length;
  const overlapAt = at(0.4, 0.4),
    overlapAxes = [];
  for (let i = 0; i < 4; i++) {
    pointer('pointerdown', svg().querySelector('[data-curve-series="z"] path'), overlapAt);
    checks.overlapPressDoesNotInsert = JSON.stringify(curve()) === overlapBefore;
    pointer('pointerup', window, overlapAt);
    overlapAxes.push(root.querySelector('[data-curve-axis-label]').textContent);
  }
  checks.overlapClickCyclesXYZ = overlapAxes.join(',') === 'X,Y,Z,X';
  checks.overlapClicksDoNotChangeCurveOrHistory =
    JSON.stringify(curve()) === overlapBefore && state.history.length === overlapHistory;
  pointer('pointerdown', svg(), overlapAt);
  pointer('pointerup', window, overlapAt);
  const overlapStart = at(0.55, 0.55),
    overlapEnd = at(0.62, 0.82);
  pointer('pointerdown', svg(), overlapStart);
  pointer('pointermove', window, overlapEnd);
  const insertedPoint = drawingDefinition(curve(), 1).points[1];
  checks.overlapDragAddsOnlySelectedAxis =
    drawingDefinition(curve(), 1).points.length === 3 &&
    drawingDefinition(curve(), 0).points.length === 2 &&
    drawingDefinition(curve(), 2).points.length === 2 &&
    root.querySelector('[data-curve-axis-label]').textContent === 'Y';
  checks.overlapNewPointFollowsPointerLive =
    Math.abs(insertedPoint[0] - 0.62) < 1e-6 && Math.abs(insertedPoint[0] + insertedPoint[1] - 0.82) < 1e-6;
  pointer('pointerup', window, overlapEnd);
  const overlapEdited = JSON.stringify(curve());
  checks.overlapInsertionAndDragOneUndo = state.history.length === overlapHistory + 1;
  undo(false);
  await wait(30);
  checks.overlapDragUndoExact = JSON.stringify(curve()) === overlapBefore;
  undo(true);
  await wait(30);
  checks.overlapDragRedoExact = JSON.stringify(curve()) === overlapEdited;
  const cancelledStart = at(0.3, 0.3),
    cancelledEnd = at(0.35, 0.65);
  pointer('pointerdown', svg(), cancelledStart);
  pointer('pointermove', window, cancelledEnd);
  pointer('pointercancel', window, cancelledEnd);
  checks.cancelledOverlapDragRestoresCurve = JSON.stringify(curve()) === overlapEdited;
  const cancelledClickHistory = state.history.length;
  pointer('pointerdown', svg(), at(0.2, 0.2));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  pointer('pointerup', window, at(0.2, 0.2));
  checks.cancelledOverlapClickDoesNotWrite =
    JSON.stringify(curve()) === overlapEdited && state.history.length === cancelledClickHistory;
  const existingStart = at(0.72, 0.72),
    existingEnd = at(0.75, 0.75);
  pointer('pointerdown', svg(), existingStart);
  pointer('pointermove', window, existingEnd);
  pointer('pointerup', window, existingEnd);
  const existingBefore = JSON.stringify(curve()),
    existingHistory = state.history.length;
  const existingPoint = circlePoint(svg().querySelector('[data-drawing-control="1"] circle:last-child'));
  for (let i = 0; i < 2; i++) {
    pointer('pointerdown', svg().querySelector('[data-drawing-control="1"]'), existingPoint);
    pointer('pointerup', window, existingPoint);
  }
  checks.overlapVertexClicksStillCycleAxes =
    root.querySelector('[data-curve-axis-label]').textContent === 'Z' &&
    JSON.stringify(curve()) === existingBefore &&
    state.history.length === existingHistory;
  pointer('pointerdown', svg(), existingPoint);
  pointer('pointerup', window, existingPoint);
  const existingTarget = at(0.7, 0.65),
    existingControl = svg().querySelector('[data-drawing-control="1"]');
  pointer('pointerdown', existingControl, existingPoint);
  pointer('pointermove', window, existingTarget);
  pointer('pointerup', window, existingTarget);
  checks.overlapExistingVertexDragsWithoutDuplicating =
    drawingDefinition(curve(), 0).points.length === 3 &&
    Math.abs(drawingDefinition(curve(), 0).points[1][0] - 0.7) < 1e-6 &&
    state.history.length === existingHistory + 1;
  undo(false);
  await wait(25);
  checks.overlapVertexDragUndoExact = JSON.stringify(curve()) === existingBefore;

  const { createAnimationTimeline } = await import('./animation/timeline/timeline-view.js');
  const host = document.createElement('div');
  host.className = 'animation-timeline';
  host.style.cssText = 'position:fixed;left:0;top:0;width:800px;height:240px';
  document.body.append(host);
  const iconState = {
    project: {},
    timelineFrame: 0,
    selectedUid: null,
    selectedUids: new Set(),
    selectedAnimationKeys: []
  };
  const iconTimeline = createAnimationTimeline({ state: iconState, $: () => host, escapeHtml: (value) => value });
  const iconClip = {
    uid: 'icons',
    length: 24,
    tracks: {
      icon: {
        position: [
          { frame: 0, value: [0, 0, 0] },
          { frame: 6, value: ['v.num_1', 0, 0] },
          { frame: 12, value: [1, 2, 3], pre: ['q.anim_time', 0, 0] },
          { frame: 18, value: [1, 2, 3] }
        ],
        rotation: [{ frame: 0, value: [0, 'math.sin(q.anim_time)', 0] }]
      }
    }
  };
  const marker = (frame, channel = null) =>
    host.querySelector(
      `[data-animation-bone-row="icon"]${channel ? `[data-animation-channel="${channel}"]` : ''} [data-animation-key="${frame}"]`
    );
  iconTimeline.render(iconClip, [{ node: { uid: 'icon', name: 'icon' } }]);
  checks.foldedMolangIconIncludesAnyChannel =
    marker(0).classList.contains('has-molang') &&
    marker(6).classList.contains('has-molang') &&
    !marker(18).classList.contains('has-molang');
  iconState.selectedUid = 'icon';
  iconState.selectedUids = new Set(['icon']);
  iconTimeline.refresh();
  await wait(40);
  checks.expandedMolangIconsAreChannelSpecific =
    !marker(0, 'position').classList.contains('has-molang') &&
    marker(0, 'rotation').classList.contains('has-molang') &&
    marker(12, 'position').classList.contains('has-molang') &&
    getComputedStyle(marker(6, 'position')).maskImage.includes('keyframe-molang.svg');
  iconClip.tracks.icon.position[0].value[0] = 'v.num_2';
  iconTimeline.refreshExpressions(iconClip, 1);
  iconTimeline.refresh();
  checks.molangIconRefreshesOnValueEdit = marker(0, 'position').classList.contains('has-molang');
  iconClip.tracks.icon.position[0].value[0] = 0;
  iconTimeline.refreshExpressions(iconClip, 2);
  iconTimeline.refresh();
  checks.numericValueRestoresOrdinaryIcon = !marker(0, 'position').classList.contains('has-molang');
  iconTimeline.previewKeyMove('icon', 6, 9, 'position');
  checks.dragPreviewPreservesMolangIcon = Boolean(marker(6, 'position')?.classList.contains('has-molang'));
  const image = new Image();
  image.src = new URL('./assets/ui-icons/keyframe-molang.svg', location.href).href;
  await image.decode();
  checks.molangFrameSvgLoads = image.naturalWidth > 0;
  checks.customConnectorSvgsLoad = (
    await Promise.all(
      ['easing-molang.svg', 'easing-bezier.svg', 'easing-curve.svg'].map(async (name) => {
        const image = new Image();
        image.src = new URL(`./assets/ui-icons/${name}`, location.href).href;
        await image.decode();
        return image.naturalWidth > 0;
      })
    )
  ).every(Boolean);
  iconTimeline.previewKeyMove(null);
  host.remove();
  checks.noUntranslatedLabels =
    !root.textContent.includes('ui.animation-fourier-') && !root.textContent.includes('ui.animation-custom-mode-');
  checks.noErrors = errors.length === 0;
  return { checks, errors };
}

const directory = path.resolve(
  process.env.CUBEBRICKS_DRAWING_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-drawing-curves-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-drawing-curves-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_DRAWING_PROFILE: directory };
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
    console.error('Drawing curve test timed out');
    app.exit(1);
  }, 60000);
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
      const result = await window.webContents.executeJavaScript(`(${runChecks.toString()})()`);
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
