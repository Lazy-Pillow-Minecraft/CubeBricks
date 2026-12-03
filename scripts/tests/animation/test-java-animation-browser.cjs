const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');

async function runChecks() {
  const $ = (selector) => document.querySelector(selector),
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const deadline = performance.now() + 12000;
  while ($('#startupCover') && performance.now() < deadline) await wait(25);
  $('[data-home-format="modded_entity"]').click();
  await wait(100);
  const { state } = await import('./editor/state.js');
  const { CubeBricksProject, Cube, Group } = await import('./model.js');
  const { setDrawingMode, setDrawingDefinition, setDrawingSettings, sampleDrawing } = await import(
    './animation/curves/drawing-curve.js'
  );
  const { transitionPlot, curvePlotCoordinates } = await import('./animation/ui/easing-curve.js');
  let curve = setDrawingDefinition(setDrawingMode({ version: 2 }, 'bezier'), 0, {
    handles: [
      [0.15, 1],
      [0.8, -0.4]
    ]
  });
  curve = setDrawingSettings(curve, { order: 1, tolerance: 100 });
  state.project = new CubeBricksProject({
    formatId: 'modded_entity',
    elements: [new Cube({ uid: 'body' })],
    groups: [new Group({ uid: 'rig', name: 'rig', children: ['body'] })],
    outliner: ['rig'],
    molangVariables: [{ field: 'v.keep', value: 0, name: 'keep' }],
    animations: [
      {
        uid: 'native',
        name: 'native',
        fps: 24,
        length: 24,
        tracks: {
          rig: {
            position: [
              { frame: 0, value: [0, 0, 0] },
              { frame: 24, value: [10, 0, 0] }
            ],
            transitions: { position: [{ from: 0, to: 24, type: 'custom', curve }] }
          }
        }
      }
    ]
  });
  state.activeAnimationUid = 'native';
  state.selectedUid = 'rig';
  state.selectedUids = new Set(['rig']);
  state.selectedAnimationKeys = [];
  $('.mode-tab[data-mode="animate"]').click();
  await wait(250);
  const checks = {},
    errors = [],
    root = $('#animationFrameProperties'),
    timeline = $('#animationTimeline');
  window.addEventListener('error', (event) => errors.push(event.message));
  const pointer = (type, target, point) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 45,
        button: 0,
        clientX: point.x,
        clientY: point.y
      })
    );
  const selectLine = () => {
    const line = timeline.querySelector('[data-animation-channel="position"] [data-animation-segment]'),
      rect = line.getBoundingClientRect();
    const point = { x: rect.left + rect.width / 2, y: rect.top + 8 };
    pointer('pointerdown', line, point);
    pointer('pointerup', window, point);
  };
  const modeButtons = () => [...root.querySelectorAll('[data-curve-mode]')];
  const at = (x, y) => {
    const svg = root.querySelector('[data-animation-easing-curve] svg');
    return new DOMPoint(...curvePlotCoordinates(transitionPlot(svg), x, y)).matrixTransform(svg.getScreenCTM());
  };
  checks.variablesPanelHidden =
    $('#molangVariablesPanel').hidden && !document.querySelector('[data-stack-panel="variables"]');
  checks.molangDiagnosticsAvailable = Boolean($('#animationList .animation-molang-warning'));
  selectLine();
  await wait(35);
  checks.allCurveModes =
    modeButtons()
      .map((button) => button.dataset.curveMode)
      .join(',') === 'function,bezier,curve';
  checks.threeColumnModeSelector =
    getComputedStyle(root.querySelector('.animation-custom-modes')).gridTemplateColumns.split(' ').length === 3;
  checks.noFourierOrMolangControls =
    root.querySelector('[data-fourier-options]').hidden &&
    root.querySelector('[data-drawing-source]').hidden &&
    root.querySelector('.animation-custom-equation').hidden &&
    !root.querySelector('[data-animation-molang-preview]');
  const graph = transitionPlot(root.querySelector('[data-animation-easing-curve] svg'));
  checks.noApproximationLine =
    graph.fitted.length === 0 && graph.fits.length === 0 && !root.querySelector('[data-curve-fit-series]');
  const ruler = timeline.querySelector('[data-animation-ruler]'),
    rulerRect = ruler.getBoundingClientRect();
  const frameWidth = parseFloat(getComputedStyle(timeline).getPropertyValue('--animation-frame-width'));
  const seek = { x: rulerRect.left + 24 + 9 * frameWidth, y: rulerRect.top + 7 };
  pointer('pointerdown', ruler, seek);
  pointer('pointerup', window, seek);
  await wait(40);
  checks.modelUsesExactCurve =
    Math.abs(
      state.project.groups[0]._animationPose.position[0] -
        10 * (0.375 + sampleDrawing(curve.drawings.bezier.common, 'bezier', 0.375))
    ) < 1e-7;
  root.querySelector('[data-curve-mode="curve"]').click();
  checks.switchingNativeCurveWorks =
    state.project.animations[0].tracks.rig.transitions.position[0].curve.editorMode === 'curve';
  const point = at(0.4, 0.7),
    svg = root.querySelector('[data-animation-easing-curve] svg');
  pointer('pointerdown', svg, point);
  pointer('pointerup', window, point);
  checks.nativeCurvePointsAreEditable =
    state.project.animations[0].tracks.rig.transitions.position[0].curve.drawings.curve.common.points.length === 3;
  root.querySelector('[data-easing-family="linear"]').click();
  root.querySelector('[data-easing-family="custom"]').click();
  checks.newCustomDefaultsToFunction =
    state.project.animations[0].tracks.rig.transitions.position[0].curve.editorMode === undefined;
  checks.newCustomHasFunctionProgram =
    state.project.animations[0].tracks.rig.transitions.position[0].curve.expressions.length === 3;
  const key = timeline.querySelector('[data-animation-channel="position"] [data-animation-key="0"]'),
    keyRect = key.getBoundingClientRect();
  const keyPoint = { x: keyRect.left + 7, y: keyRect.top + 7 };
  pointer('pointerdown', key, keyPoint);
  pointer('pointerup', window, keyPoint);
  const field = root.querySelector('[data-animation-channel="position"][data-axis="0"]');
  field.focus();
  field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  field.type = 'text';
  field.value = 'q.anim_time + 2';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await wait(50);
  root.querySelector('[data-animation-channel="position"][data-axis="0"]').focus();
  root
    .querySelector('[data-animation-channel="position"][data-axis="0"]')
    .dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  await wait(30);
  checks.molangKeyProperties = field.hasAttribute('data-molang-field');
  checks.molangDetailPane = !root.querySelector('.animation-value-detail').hidden;
  checks.expressionKeyIcon = Boolean(timeline.querySelector('.has-molang'));
  let exported;
  window.cubeBricksDesktop = {
    exportProject: async (payload) => {
      exported = payload;
      return { filePath: 'test.java' };
    }
  };
  $('#animationExport').click();
  await wait(100);
  checks.javaExportUsesJavaExtension = exported?.extension === 'java';
  checks.javaExportTranslatesExpressions =
    exported?.modelContent.includes('public final class') && exported.modelContent.includes('c.read("query.anim_time"');
  delete window.cubeBricksDesktop;
  const transfer = new DataTransfer();
  transfer.items.add(
    new File(
      [
        JSON.stringify({
          animations: {
            'animation.imported.json': {
              loop: true,
              animation_length: 1,
              bones: { rig: { position: { '0': [0, 0, 0], '1': { vector: [8, 0, 0], easing: 'easeinquad' } } } }
            }
          }
        })
      ],
      'native.animation.json',
      { type: 'application/json' }
    )
  );
  $('#animationImportInput').files = transfer.files;
  $('#animationImportInput').dispatchEvent(new Event('change'));
  await wait(120);
  checks.jsonImportStillAvailable =
    state.project.animations.length === 2 && state.project.animations[1].name === 'animation.imported.json';
  checks.jsonRetainsEasing = state.project.animations[1].tracks.rig.transitions.position[0].type === 'easeinquad';
  checks.importDoesNotCreateVariables =
    state.project.molangVariables.length === 1 && state.project.molangVariables[0].field === 'v.keep';
  const data = JSON.parse(state.project.serialize());
  data.formatId = 'bedrock_entity';
  data.molangVariables[0].value = 0;
  $('.mode-tab[data-mode="edit"]').click();
  state.project = new CubeBricksProject(data);
  state.activeAnimationUid = 'native';
  $('.mode-tab[data-mode="animate"]').click();
  await wait(80);
  selectLine();
  await wait(30);
  root.querySelector('[data-curve-mode="bezier"]').click();
  await wait(50);
  checks.bedrockRestoresVariables =
    !$('#molangVariablesPanel').hidden && Boolean(document.querySelector('[data-stack-panel="variables"]'));
  checks.bedrockRestoresThreeModes =
    modeButtons()
      .map((button) => button.dataset.curveMode)
      .join(',') === 'function,bezier,curve';
  checks.bedrockRestoresFittingControls = !root.querySelector('[data-fourier-options]').hidden;
  checks.bedrockRestoresSource = !root.querySelector('[data-drawing-source]').hidden;
  checks.bedrockRestoresFittedLine = Boolean(root.querySelector('[data-curve-fit-series]'));
  checks.noErrors = errors.length === 0;
  return { checks, errors };
}

const directory = path.resolve(
  process.env.CUBEBRICKS_JAVA_ANIMATION_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-java-animation-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-java-animation-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_JAVA_ANIMATION_PROFILE: directory };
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
    console.error('Java animation test timed out');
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
