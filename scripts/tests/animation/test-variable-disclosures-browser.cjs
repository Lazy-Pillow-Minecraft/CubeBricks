const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');

async function runChecks(savedProject = null) {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    deadline = performance.now() + 12000;
  while (document.querySelector('#startupCover') && performance.now() < deadline) await wait(25);
  const { createMolangVariablesPanel } = await import('./animation/ui/variables-panel.js');
  const { CubeBricksProject } = await import('./model.js');
  const state = {
    project: new CubeBricksProject(
      savedProject
        ? JSON.parse(savedProject)
        : {
            molangVariables: [
              { uid: 'first', name: 'First', field: 'v.first', value: 1 },
              { uid: 'second', name: 'Second', field: 'v.second', value: 2 }
            ]
          }
    )
  };
  let snapshots = 0,
    changes = 0;
  const mount = () => {
    const root = document.createElement('section');
    root.innerHTML =
      '<button data-fixture-add>+</button><button data-fixture-extract>Extract</button><input data-fixture-digits value="5"><div data-fixture-list></div>';
    document.body.append(root);
    const elements = {
      '#molangVariablesPanel': root,
      '#molangVariablesList': root.querySelector('[data-fixture-list]'),
      '#molangVariableAdd': root.querySelector('[data-fixture-add]'),
      '#molangConstantExtract': root.querySelector('[data-fixture-extract]'),
      '#molangConstantDigits': root.querySelector('[data-fixture-digits]')
    };
    const panel = createMolangVariablesPanel({
      state,
      $: (selector) => elements[selector],
      escapeHtml: (value) => value,
      snapshot: () => snapshots++,
      onChanged: () => changes++
    });
    panel.refresh();
    return { root, panel };
  };
  let fixture = mount();
  const row = (uid) => fixture.root.querySelector(`[data-variable-row="${uid}"]`);
  const folded = (uid) =>
    row(uid).classList.contains('is-collapsed') && row(uid).querySelector('.molang-variable-body').hidden;
  const toggle = (uid) => row(uid).querySelector('[data-variable-toggle]').click();
  const checks = {},
    key = 'cubebricks.variable-disclosures.v1.' + state.project.projectUuid;
  const unchanged = JSON.stringify(state.project);
  if (!savedProject) {
    toggle('first');
    checks.collapseSavesImmediately =
      folded('first') && !folded('second') && JSON.parse(localStorage.getItem(key)).includes('first');
    checks.collapseDoesNotEditModelOrHistory =
      JSON.stringify(state.project) === unchanged && snapshots === 0 && changes === 0;
    const firstProject = state.project;
    state.project = new CubeBricksProject({ molangVariables: structuredClone(firstProject.molangVariables) });
    fixture.panel.refresh();
    checks.projectsKeepSeparateDisclosures = !folded('first');
    toggle('second');
    state.project = firstProject;
    fixture.panel.refresh();
    checks.projectSwitchRestoresDisclosure = folded('first') && !folded('second');
    state.project = new CubeBricksProject(JSON.parse(unchanged));
    fixture.panel.refresh();
    checks.undoObjectReplacementPreservesDisclosure = folded('first');
    const variables = state.project.molangVariables;
    state.project.molangVariables = variables.filter((variable) => variable.uid !== 'first');
    fixture.panel.refresh();
    state.project.molangVariables = variables;
    fixture.panel.refresh();
    checks.restoredVariableKeepsDisclosure = folded('first');
  } else {
    checks.pageReloadRestoresDisclosure = folded('first') && !folded('second');
    toggle('first');
    checks.expandingClearsSavedDisclosure = !folded('first') && localStorage.getItem(key) === null;
    fixture.root.remove();
    fixture = mount();
    checks.freshPanelRestoresExpandedState = !folded('first') && !folded('second');
    checks.restoreAndToggleRemainViewOnly =
      JSON.stringify(state.project) === unchanged && snapshots === 0 && changes === 0;
    localStorage.setItem(key, '{invalid');
    fixture.root.remove();
    fixture = mount();
    checks.damagedPreferenceDefaultsToExpanded = !folded('first') && !folded('second');
    localStorage.removeItem(key);
  }
  fixture.root.remove();
  return { checks, project: JSON.stringify(state.project) };
}

const directory = path.resolve(
  process.env.CUBEBRICKS_DISCLOSURES_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-variable-disclosures-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-variable-disclosures-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_DISCLOSURES_PROFILE: directory };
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
  const timer = setTimeout(() => {
    console.error('Variable disclosure browser test timed out');
    app.exit(1);
  }, 30000);
  app
    .whenReady()
    .then(async () => {
      const window = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
      const page = path.resolve('src/index.html');
      await window.loadFile(page);
      const first = await window.webContents.executeJavaScript(`(${runChecks.toString()})()`);
      await window.loadFile(page);
      const restored = await window.webContents.executeJavaScript(
        `(${runChecks.toString()})(${JSON.stringify(first.project)})`
      );
      const checks = { ...first.checks, ...restored.checks };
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
