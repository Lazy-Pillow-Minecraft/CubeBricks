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
  const { createAnimationPoseSampler } = await import('./animation/preview/pose-sampler.js');
  const { createFunctionCurve } = await import('./animation/curves/function-curve.js');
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
        uid: 'c',
        name: 'c',
        fps: 24,
        length: 24,
        tracks: {
          a: {
            position: [
              { frame: 0, value: [10, 0, 0] },
              { frame: 24, value: [30, 0, 0] }
            ],
            transitions: {
              position: [
                {
                  from: 0,
                  to: 24,
                  type: 'custom',
                  args: [],
                  curve: {
                    ...createFunctionCurve(),
                    sharedExpression: '0.123456789*x*x+0.123456789*x+0.987654321*x*x+0.987654321*x'
                  }
                }
              ]
            }
          }
        }
      }
    ]
  });
  state.activeAnimationUid = 'c';
  state.selectedUid = 'a';
  state.selectedUids = new Set(['a']);
  $('.mode-tab[data-mode="animate"]').click();
  await wait(450);
  const line = $('#animationTimeline [data-animation-channel="position"] .animation-segment'),
    bounds = line.getBoundingClientRect();
  const at = {
    clientX: bounds.left + bounds.width / 2,
    clientY: bounds.top + 8,
    pointerId: 25,
    button: 0,
    bubbles: true,
    cancelable: true
  };
  line.dispatchEvent(new PointerEvent('pointerdown', at));
  window.dispatchEvent(new PointerEvent('pointerup', at));
  $('[data-panel="outliner"] [data-stack-panel="variables"]').click();
  await wait(40);
  const digits = $('#molangConstantDigits'),
    extract = $('#molangConstantExtract'),
    list = $('#molangVariablesList');
  const current = () => state.project.animations[0],
    curve = () => current().tracks.a.transitions.position[0].curve;
  const original = state.project.serialize(),
    before = JSON.stringify(current()),
    history = state.history.length;
  const sampler = createAnimationPoseSampler(),
    expected = sampler.sample(state.project, current(), 'a', 9).position;
  checks.extractBesideAdd =
    extract.parentElement === $('#molangVariableAdd').parentElement && digits.parentElement === extract.parentElement;
  checks.defaultThresholdFive = digits.value === '5';
  const fixture = document.createElement('div');
  fixture.className = 'inspector-action-buttons';
  fixture.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none';
  fixture.innerHTML = '<button>Reference</button>';
  document.body.append(fixture);
  const docRoot = document.documentElement,
    originalThemeStyle = docRoot.getAttribute('data-theme-style');
  const matchesSkin = (a, b, properties) =>
    properties.every((key) => getComputedStyle(a)[key] === getComputedStyle(b)[key]);
  checks.standardButtonSkin = ['framed', 'blocks'].every((themeStyle) => {
    docRoot.dataset.themeStyle = themeStyle;
    return matchesSkin(extract, fixture.firstElementChild, [
      'backgroundColor',
      'borderColor',
      'borderRadius',
      'borderWidth',
      'color',
      'fontSize'
    ]);
  });
  checks.standardNumericSkin = ['framed', 'blocks'].every((themeStyle) => {
    docRoot.dataset.themeStyle = themeStyle;
    return matchesSkin(digits, $('.animation-settings input'), [
      'backgroundColor',
      'borderColor',
      'borderRadius',
      'borderWidth',
      'color',
      'fontSize'
    ]);
  });
  if (originalThemeStyle === null) docRoot.removeAttribute('data-theme-style');
  else docRoot.setAttribute('data-theme-style', originalThemeStyle);
  fixture.remove();
  checks.controlHeightsAligned =
    [digits, extract, $('#molangVariableAdd')].every((node) => node.getBoundingClientRect().height === 27) &&
    Math.abs(digits.getBoundingClientRect().top - extract.getBoundingClientRect().top) < 1;
  checks.standardNumericArrows =
    digits.classList.contains('numeric-control') && getComputedStyle(digits).appearance === 'textfield';
  const setDigits = (value) => {
    digits.value = String(value);
    digits.dispatchEvent(new Event('change', { bubbles: true }));
  };
  setDigits(20);
  extract.click();
  await wait(30);
  checks.noMatchesDoesNotWriteHistory =
    JSON.stringify(current()) === before &&
    state.history.length === history &&
    state.project.molangVariables.length === 0;
  setDigits(5);
  extract.click();
  await wait(70);
  checks.extractsTwoSharedNumbers =
    state.project.molangVariables.length === 2 && state.project.molangVariables.every((row) => row.exportConstant);
  checks.shortNamesAndReferences =
    JSON.stringify(state.project.molangVariables.map((row) => [row.name, row.field])) ===
    '[["num_1","v.num_1"],["num_2","v.num_2"]]';
  checks.generatedVariablesStartCollapsed = [...list.querySelectorAll('[data-variable-row]')].every((row) =>
    row.classList.contains('is-collapsed')
  );
  checks.collapsedNamesAndFieldsVisible =
    [...list.querySelectorAll('.molang-variable-name')].every(
      (node) => !node.hidden && /^num_\d+$/.test(node.textContent)
    ) &&
    [...list.querySelectorAll('.molang-variable-summary code')].every((node) => /^v\.num_\d+$/.test(node.textContent));
  checks.rewritesDisplayedCustomFunction =
    curve().sharedExpression.includes('v.num_') && !curve().sharedExpression.includes('0.123456789');
  checks.activeEditorRefreshes =
    $('#animationFrameProperties [data-animation-curve-function]').value.includes('v.num_') &&
    $('#animationFrameProperties [data-curve-error]').hidden;
  checks.numericConstantControls =
    list.querySelectorAll('[data-variable-prop="value"][type="number"]').length === 2 &&
    [...list.querySelectorAll('.molang-variable-preview-note')].every((node) => node.hidden);
  checks.extractionOneUndo = state.history.length === history + 1;
  checks.sameMovement = sampler
    .sample(state.project, current(), 'a', 9)
    .position.every((value, axis) => Math.abs(value - expected[axis]) < 1e-9);
  const undo = (shiftKey) =>
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey, bubbles: true, cancelable: true })
    );
  document.activeElement?.blur();
  undo(false);
  await wait(50);
  checks.undoRestoresFunctionsAndVariables =
    JSON.stringify(current()) === before && state.project.molangVariables.length === 0;
  undo(true);
  await wait(50);
  checks.redoRestoresBoth = state.project.molangVariables.length === 2 && curve().sharedExpression.includes('v.num_');
  checks.redoKeepsGeneratedRowsCollapsed = [...list.querySelectorAll('[data-variable-row]')].every((row) =>
    row.classList.contains('is-collapsed')
  );
  const noOpHistory = state.history.length;
  extract.click();
  await wait(30);
  checks.repeatIsNoOp = state.history.length === noOpHistory && state.project.molangVariables.length === 2;
  const saved = state.project.serialize();
  $('.mode-tab[data-mode="edit"]').click();
  state.project = new CubeBricksProject(JSON.parse(saved));
  $('.mode-tab[data-mode="animate"]').click();
  await wait(80);
  checks.projectRoundTripPreservesConstants =
    state.project.molangVariables.every((row) => row.exportConstant) && curve().sharedExpression.includes('v.num_');
  checks.roundTripPreservesCollapsedState = [...list.querySelectorAll('[data-variable-row]')].every((row) =>
    row.classList.contains('is-collapsed')
  );
  list.querySelector('[data-variable-toggle]').click();
  await wait(30);
  const first = list.querySelector('[data-variable-prop="value"]');
  first.value = '.25';
  first.dispatchEvent(new Event('input', { bubbles: true }));
  await wait(45);
  checks.constantEditableAndUndoable = state.project.molangVariables[0].value === 0.25;
  first.blur();
  undo(false);
  await wait(50);
  checks.undoConstantValue = state.project.molangVariables[0].value === 0.123456789;
  setDigits(8);
  checks.thresholdIsGlobalPreference = localStorage.getItem('cubebricks.molang-constant-digits.v1') === '8';
  checks.noErrors = errors.length === 0;
  return { checks, errors, originalLength: original.length };
}

const directory = path.resolve(
  process.env.CUBEBRICKS_CONSTANTS_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-constants-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-constants-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_CONSTANTS_PROFILE: directory };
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
    console.error('Constant extraction test timed out');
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
