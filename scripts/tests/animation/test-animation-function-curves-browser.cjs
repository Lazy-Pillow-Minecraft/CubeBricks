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
  const { createAnimationPoseSampler } = await import('./animation/preview/pose-sampler.js');
  const { transitionCurveData, hitTransitionCurves } = await import('./animation/ui/easing-curve.js');
  const project = new CubeBricksProject({
    formatId: 'bedrock_entity',
    elements: [new Cube({ uid: 'cube' })],
    groups: [new Group({ uid: 'a', name: 'a', children: ['cube'] })],
    outliner: ['a'],
    animations: [
      {
        uid: 'functions',
        name: 'functions',
        fps: 24,
        length: 24,
        tracks: {
          a: {
            position: [
              { frame: 0, value: [10, 10, 10] },
              { frame: 24, value: [30, 30, 30] }
            ]
          }
        }
      }
    ]
  });
  const geometry = JSON.stringify([project.elements, project.groups]);
  state.project = project;
  state.activeAnimationUid = 'functions';
  state.selectedUid = 'a';
  state.selectedUids = new Set(['a']);
  state.selectedAnimationKeys = [];
  $('.mode-tab[data-mode="animate"]').click();
  await wait(450);
  const timeline = $('#animationTimeline'),
    root = $('#animationFrameProperties'),
    checks = {},
    errors = [];
  window.addEventListener('error', (event) => errors.push(event.message));
  const clip = () => state.project.animations[0];
  const segment = () => clip().tracks.a.transitions.position[0];
  const field = () => root.querySelector('[data-animation-curve-function]');
  const shared = () => root.querySelector('[data-curve-shared]');
  const axis = () => root.querySelector('[data-curve-axis-label]').textContent;
  const svg = () => root.querySelector('[data-animation-easing-curve] svg');
  const selection = { uid: 'a', channel: 'position', from: 0, to: 24 };
  const pointer = (type, target, at) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 35,
        clientX: at.x,
        clientY: at.y
      })
    );
  const selectLine = () => {
    const line = timeline.querySelector('[data-animation-channel="position"] .animation-segment');
    const rect = line.getBoundingClientRect(),
      at = { x: rect.left + rect.width / 2, y: rect.top + 8 };
    pointer('pointerdown', line, at);
    pointer('pointerup', window, at);
  };
  const enter = async (value) => {
    field().focus();
    field().value = value;
    field().dispatchEvent(new Event('input', { bubbles: true }));
    await wait(45);
  };
  const toggle = async (value) => {
    field().blur();
    shared().checked = value;
    shared().dispatchEvent(new Event('change', { bubbles: true }));
    await wait(45);
  };
  const clickCurve = (name, fraction = 0.65) => {
    const path = svg().querySelector(`[data-curve-series="${name}"] path`);
    const at = path.getPointAtLength(path.getTotalLength() * fraction).matrixTransform(svg().getScreenCTM());
    pointer('pointerdown', path, at);
    pointer('pointerup', window, at);
    return hitTransitionCurves(svg(), at.x, at.y);
  };
  selectLine();
  root.querySelector('[data-easing-family="custom"]').click();
  await wait(45);
  checks.customPresetStartsAtX = segment().type === 'custom' && field().value === 'x' && shared().checked;
  checks.localXHasOwnColour = field().previousElementSibling.querySelector('.molang-local')?.textContent === 'x';
  checks.functionHasNoNumericSpinner =
    !field().classList.contains('numeric-control') && !field().parentElement.querySelector('.numeric-step');
  checks.peakOffsetHiddenForDifferentEndpoints = root.querySelector('[data-curve-peak-offset]').parentElement.hidden;
  const prefix = root.querySelector('.animation-custom-equation-prefix'),
    prefixBounds = prefix.getBoundingClientRect(),
    inputBounds = field().getBoundingClientRect();
  checks.prefixIsFixedInsideInput =
    prefix.parentElement === field().parentElement &&
    prefix.textContent === 'y =' &&
    prefixBounds.left >= inputBounds.left &&
    prefixBounds.top >= inputBounds.top &&
    prefixBounds.right < inputBounds.left + parseFloat(getComputedStyle(field()).paddingLeft);
  const history = state.history.length;
  await enter('4 + x');
  await enter('4 + 2 * math.pow(x, 2)');
  checks.oneUndoForTypingSession = state.history.length === history + 1;
  checks.focusAndCaretPreserved = document.activeElement === field() && field().value === '4 + 2 * math.pow(x, 2)';
  const pose = createAnimationPoseSampler().sample(state.project, clip(), 'a', 6).position;
  checks.liveFunctionMapsToActualValues = pose.every((value) => Math.abs(value - 11.25) < 1e-8);
  const plot = transitionCurveData(clip(), selection, state.project);
  checks.plotShowsMovementInsteadOfEasing = plot.series.every(
    (line) => line.points[0][1] === 10 && line.points.at(-1)[1] === 30
  );
  await enter('x +');
  checks.invalidNormalizationReported = !root.querySelector('[data-curve-error]').hidden;
  await enter('4 + 2 * math.pow(x, 2)');
  checks.warningClearsWhenFixed = root.querySelector('[data-curve-error]').hidden;
  const commonFormula = field().value;
  await toggle(false);
  checks.firstSplitCopiesCommonFormula = segment().curve.expressions.every((value) => value === commonFormula);
  const selected = [];
  for (let i = 0; i < 3; i++) {
    clickCurve('x');
    selected.push(axis());
  }
  checks.overlapCyclesXYZ = selected.join('') === 'XYZ';
  await enter('x*x*x');
  clickCurve('y');
  clickCurve('y');
  checks.overlapBetweenTwoCurvesCycles = axis() === 'Y';
  await enter('math.sin(x*90)');
  clickCurve('x');
  checks.separateCurveSelection = axis() === 'X' && field().value === commonFormula;
  checks.otherAxesDim =
    svg().querySelectorAll('.animation-curve-series.is-muted').length === 2 &&
    svg().querySelector('[data-curve-series="x"]').classList.contains('is-selected');
  const blank = new DOMPoint(385, 170).matrixTransform(svg().getScreenCTM());
  checks.blankRegionDoesNotHitCurves = hitTransitionCurves(svg(), blank.x, blank.y).length === 0;
  const independent = [...segment().curve.expressions];
  await toggle(true);
  await enter('x*x*x*x');
  await toggle(false);
  checks.commonEditsKeepIndependentFunctions =
    JSON.stringify(segment().curve.expressions) === JSON.stringify(independent);
  await toggle(true);
  checks.commonFormulaAlsoRetained = field().value === 'x*x*x*x';
  await toggle(false);
  const shortcut = async (shiftKey) => {
    field().blur();
    timeline.focus();
    timeline.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey, bubbles: true, cancelable: true })
    );
    await wait(60);
  };
  await shortcut(false);
  checks.undoRestoresSharingMode = shared().checked && field().value === 'x*x*x*x';
  await shortcut(true);
  checks.redoRestoresIndependentFunctions =
    !shared().checked && JSON.stringify(segment().curve.expressions) === JSON.stringify(independent);
  const saved = state.project.serialize();
  $('.mode-tab[data-mode="edit"]').click();
  state.project = new CubeBricksProject(JSON.parse(saved));
  $('.mode-tab[data-mode="animate"]').click();
  await wait(250);
  selectLine();
  await wait(45);
  checks.projectRoundTripKeepsIndependentFunctions =
    !shared().checked && JSON.stringify(segment().curve.expressions) === JSON.stringify(independent);
  await toggle(true);
  checks.projectRoundTripKeepsCommonFunction = field().value === 'x*x*x*x';
  const shortHeight = field().getBoundingClientRect().height;
  const longSource = Array.from({ length: 35 }, (_, i) => `temp.part_${i} = x * ${i + 1};`).join('\n') + '\nreturn x;';
  await enter(longSource);
  await wait(45);
  const longHeight = field().getBoundingClientRect().height;
  checks.inputGrowsWithContent =
    longHeight > shortHeight + 200 &&
    field().scrollHeight <= field().clientHeight + 1 &&
    getComputedStyle(field()).overflowY === 'hidden';
  checks.outerCardOwnsScrolling =
    root.querySelector('.animation-property-fields').scrollHeight >
    root.querySelector('.animation-property-fields').clientHeight;
  checks.prefixNotPartOfEditableSource = field().value === longSource && prefix.textContent === 'y =';
  await enter('x');
  checks.inputShrinksAfterDeletion = field().getBoundingClientRect().height < longHeight - 200;
  await enter(longSource);
  const originalWidth = root.style.width;
  root.style.width = '200px';
  await wait(80);
  checks.resizingKeepsInputFullyExpanded = field().scrollHeight <= field().clientHeight + 1;
  root.style.width = originalWidth;
  await wait(80);
  checks.modelGeometryUnchanged = geometry === JSON.stringify([state.project.elements, state.project.groups]);
  const equalProject = new CubeBricksProject(JSON.parse(state.project.serialize()));
  equalProject.animations[0].tracks.a.position[1].value = [10, 30, 10];
  equalProject.animations[0].tracks.a.transitions.position[0].curve = {
    version: 2,
    expressions: ['x*(1-x)', 'x*(1-x)', 'x*(1-x)'],
    sharedExpression: 'x*(1-x)',
    shared: true
  };
  $('.mode-tab[data-mode="edit"]').click();
  state.project = equalProject;
  $('.mode-tab[data-mode="animate"]').click();
  await wait(200);
  selectLine();
  await wait(45);
  const offsetField = root.querySelector('[data-curve-peak-offset]');
  checks.equalEndpointsShowOffsetAfterSharing =
    !offsetField.parentElement.hidden && shared().parentElement.nextElementSibling === offsetField.parentElement;
  offsetField.focus();
  offsetField.value = '2';
  offsetField.dispatchEvent(new Event('input', { bubbles: true }));
  await wait(60);
  const offsetPose = createAnimationPoseSampler().sample(state.project, clip(), 'a', 12).position;
  checks.peakOffsetEditsLive = offsetPose.every((value, axis) => Math.abs(value - [12, 30, 12][axis]) < 1e-8);
  checks.offsetStoredInProject =
    JSON.parse(state.project.serialize()).animations[0].tracks.a.transitions.position[0].curve.peakOffset === 2;
  checks.closedFunctionHasNoError = root.querySelector('[data-curve-error]').hidden;
  const maximumLabel = svg().querySelector('.animation-curve-labels text:nth-child(2)'),
    labelBounds = maximumLabel.getBBox();
  checks.yLabelFitsInsidePlot = labelBounds.x >= 0 && labelBounds.x + labelBounds.width < 400;
  const firstPoint = svg().querySelector('.animation-curve-series path').getPointAtLength(0);
  checks.curveStaysBelowMaximumLabel = firstPoint.y > labelBounds.y + labelBounds.height;
  checks.fixedHorizontalPlotOrigin = firstPoint.x === 28;
  checks.closedCurveShowsVerticalFinalJump = [...svg().querySelectorAll('.animation-curve-series path')].some((path) =>
    /H386V/.test(path.getAttribute('d'))
  );
  checks.returningAxesHaveNoFinalJump = ['x', 'z'].every(
    (axis) => !/H386V/.test(svg().querySelector(`[data-curve-series="${axis}"] path`).getAttribute('d'))
  );
  checks.nonReturningAxisKeepsFinalJump = /H386V/.test(
    svg().querySelector('[data-curve-series="y"] path').getAttribute('d')
  );
  const editOffset = async (value) => {
    const input = root.querySelector('[data-curve-peak-offset]');
    input.focus();
    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(50);
  };
  await toggle(false);
  await editOffset(5);
  clickCurve('z', 0.5);
  checks.offsetFollowsSelectedAxis = axis() === 'Z' && root.querySelector('[data-curve-peak-offset]').value === '2';
  await editOffset(7);
  clickCurve('x', 0.5);
  checks.independentOffsetsHaveOneInput =
    root.querySelectorAll('[data-curve-peak-offset]').length === 1 &&
    root.querySelector('[data-curve-peak-offset]').value === '5';
  await toggle(true);
  checks.commonOffsetRetained = root.querySelector('[data-curve-peak-offset]').value === '2';
  await editOffset(20);
  await toggle(false);
  checks.commonOffsetEditsKeepXYZ =
    JSON.stringify(segment().curve.peakOffsets) === '[5,2,7]' &&
    root.querySelector('[data-curve-peak-offset]').value === '5';
  await enter('math.sqrt(math.sin(180*x))');
  const rootPlot = transitionCurveData(clip(), selection, state.project),
    rootPose = createAnimationPoseSampler().sample(state.project, clip(), 'a', 12).position;
  checks.sqrtTrigCurveRemainsBounded =
    rootPlot.maximum <= 30 &&
    rootPose.every((value, axis) => Math.abs(value - [15, 30, 17][axis]) < 1e-8) &&
    root.querySelector('[data-curve-error]').hidden;
  await enter('x');
  field().setSelectionRange(0, 1);
  field().dispatchEvent(new KeyboardEvent('keydown', { key: '(', shiftKey: true, bubbles: true, cancelable: true }));
  await wait(45);
  checks.bracketsWrapSelectionLive =
    field().value === '(x)' &&
    segment().curve.expressions[0] === '(x)' &&
    field().selectionStart === 1 &&
    field().selectionEnd === 2;
  field().dispatchEvent(new KeyboardEvent('keydown', { key: ']', bubbles: true, cancelable: true }));
  await wait(45);
  checks.squareBracketsPreserveSelection =
    field().value === '([x])' && field().selectionStart === 2 && field().selectionEnd === 3;
  field().dispatchEvent(new KeyboardEvent('keydown', { key: '{', shiftKey: true, bubbles: true, cancelable: true }));
  await wait(45);
  checks.bracesWrapSelection =
    field().value === '([{x}])' && field().selectionStart === 3 && field().selectionEnd === 4;
  await enter('x');
  const savedOffsets = JSON.parse(state.project.serialize());
  $('.mode-tab[data-mode="edit"]').click();
  state.project = new CubeBricksProject(savedOffsets);
  $('.mode-tab[data-mode="animate"]').click();
  await wait(200);
  selectLine();
  await wait(45);
  checks.offsetModesPersist =
    root.querySelector('[data-curve-peak-offset]').value === '5' &&
    segment().curve.peakOffset === 20 &&
    JSON.stringify(segment().curve.peakOffsets) === '[5,2,7]';
  const inlineHost = document.createElement('div');
  inlineHost.innerHTML =
    '<div class="molang-editor"><pre data-molang-mirror></pre><input type="text" data-molang-field value="a+b" /></div>';
  document.body.append(inlineHost);
  const { createMolangEditor } = await import('./screen/molang-editor/controller.js');
  createMolangEditor({
    root: inlineHost,
    escapeHtml: (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  });
  const inlineField = inlineHost.querySelector('input');
  inlineField.focus();
  inlineField.setSelectionRange(0, 3);
  inlineField.dispatchEvent(new KeyboardEvent('keydown', { key: '[', bubbles: true, cancelable: true }));
  checks.inlineMolangAlsoWrapsSelection =
    inlineField.value === '[a+b]' && inlineField.selectionStart === 1 && inlineField.selectionEnd === 4;
  inlineHost.remove();
  clickCurve('z', 0.5);
  await enter('math.abs(x - 0.5)');
  await editOffset(20);
  const troughPose = createAnimationPoseSampler().sample(state.project, clip(), 'a', 12).position;
  const troughPlot = transitionCurveData(clip(), selection, state.project);
  checks.absCurveMapsSelectedAxis = axis() === 'Z' && Math.abs(troughPose[2] + 10) < 1e-8;
  checks.absCurveShowsNegativeExcursion =
    troughPlot.series[2].points.some(([, value]) => value < -9.99) &&
    troughPlot.series[2].points[0][1] === 10 &&
    troughPlot.series[2].points.at(-1)[1] === 10;
  checks.troughKeepsSingleAxisOffsets =
    JSON.stringify(segment().curve.peakOffsets) === '[5,2,20]' &&
    root.querySelectorAll('[data-curve-peak-offset]').length === 1;
  checks.troughHasNoEvaluationErrors = root.querySelector('[data-curve-error]').hidden;
  checks.noInputErrors = errors.length === 0;
  return { checks, errors };
}

const directory = path.resolve(
  process.env.CUBEBRICKS_FUNCTION_CURVES_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-function-curves-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-function-curves-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_FUNCTION_CURVES_PROFILE: directory };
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
    console.error('Function curve test timed out');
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
