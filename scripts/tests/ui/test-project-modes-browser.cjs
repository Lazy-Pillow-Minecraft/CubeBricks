const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');

async function waitForStartup() {
  const deadline = performance.now() + 12000;
  while (document.querySelector('#startupCover') && performance.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 25));
}
async function runChecks() {
  const $ = (s) => document.querySelector(s),
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const { state } = await import('./editor/state.js');
  const { CubeBricksProject } = await import('./model.js');
  const checks = {};
  const activeTab = () => $('.project-tab.active').dataset.projectTab;
  const choose = async (mode) => {
    $(`.mode-tab[data-mode="${mode}"]`).click();
    await wait(30);
  };
  const activate = async (id) => {
    $(`[data-project-tab="${id}"]`).click();
    await wait(30);
  };
  const newProject = async () => {
    if (!state.projectHomeActive) $('#newProjectTab').click();
    $('[data-home-format="bedrock_entity"]').click();
    $('#newModelProjectForm').requestSubmit();
    await wait(50);
    return activeTab();
  };
  const openFile = async (content) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([content], 'mode-test.cbmodel', { type: 'application/json' }));
    $('#fileInput').files = transfer.files;
    $('#fileInput').dispatchEvent(new Event('change', { bubbles: true }));
    await wait(70);
    return activeTab();
  };
  const a = await newProject();
  checks.newProjectStartsEditing = state.mode === 'edit' && document.body.dataset.editorMode === 'edit';
  state.renderMode = 'solid';
  await choose('paint');
  checks.paintSelectedInFirstProject = state.mode === 'paint';
  const content = new CubeBricksProject({
    name: 'mode-test',
    formatId: 'bedrock_entity',
    elements: [],
    groups: [],
    outliner: []
  }).serialize();
  const b = await openFile(content);
  checks.openedProjectDoesNotInheritPaint =
    state.mode === 'edit' && document.body.dataset.editorMode === 'edit' && state.tool === 'move';
  state.renderMode = 'normal';
  await choose('paint');
  await activate(a);
  checks.firstProjectRemembersPaint =
    state.mode === 'paint' && $('.mode-tab[data-mode="paint"]').classList.contains('active');
  await choose('edit');
  checks.firstProjectRestoresItsOwnRenderStyle = state.renderMode === 'solid';
  await activate(b);
  checks.secondProjectRemembersPaint = state.mode === 'paint';
  await choose('edit');
  checks.secondProjectRestoresItsOwnRenderStyle = state.renderMode === 'normal';
  await choose('animate');
  state.timelinePlaying = true;
  const c = await newProject();
  checks.newProjectDoesNotInheritPlayback = !state.timelinePlaying;
  checks.newProjectDoesNotInheritAnimation =
    state.mode === 'edit' && $('.mode-tab[data-mode="edit"]').classList.contains('active');
  await choose('paint');
  await activate(a);
  checks.firstProjectRemembersEdit = state.mode === 'edit';
  await activate(b);
  checks.secondProjectRemembersAnimation = state.mode === 'animate' && document.body.dataset.editorMode === 'animate';
  checks.secondProjectRemembersPlayback = state.timelinePlaying;
  await activate(c);
  checks.thirdProjectKeepsItsPausedState = !state.timelinePlaying;
  checks.thirdProjectRemembersPaint = state.mode === 'paint';
  await activate(b);
  const savedContent = state.project.serialize();
  checks.playbackNotInProjectFile = !Object.hasOwn(JSON.parse(savedContent), 'timelinePlaying');
  checks.selectedModeNotInProjectFile = !Object.hasOwn(JSON.parse(savedContent), 'mode');
  $(`[data-close-project-tab="${b}"]`).click();
  await wait(80);
  checks.closedProjectTabRemoved = !$(`[data-project-tab="${b}"]`);
  await openFile(savedContent);
  checks.closedProjectReopensPaused = !state.timelinePlaying;
  checks.closedProjectReopensInEdit = state.mode === 'edit' && document.body.dataset.editorMode === 'edit';
  await choose('animate');
  return { checks, savedContent };
}

async function checkAfterRestart(content) {
  const { state } = await import('./editor/state.js');
  const initialEdit = state.mode === 'edit';
  const input = document.querySelector('#fileInput'),
    transfer = new DataTransfer();
  transfer.items.add(new File([content], 'mode-test.cbmodel', { type: 'application/json' }));
  input.files = transfer.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 100));
  return {
    restartedApplicationStartsInEdit: initialEdit,
    reopenedAfterRestartStartsInEdit: state.mode === 'edit' && document.body.dataset.editorMode === 'edit'
  };
}

const directory = path.resolve(
  process.env.CUBEBRICKS_MODE_TEST_PROFILE || require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-mode-'))
);
if (path.dirname(directory) !== path.resolve(os.tmpdir()) || !path.basename(directory).startsWith('cubebricks-mode-'))
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_MODE_TEST_PROFILE: directory };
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
    console.error('Project mode test timed out');
    app.exit(1);
  }, 30000);
  app
    .whenReady()
    .then(async () => {
      const window = new BrowserWindow({
        show: false,
        width: 1200,
        height: 800,
        webPreferences: { offscreen: true, backgroundThrottling: false }
      });
      await window.loadFile(path.resolve('src/index.html'));
      await window.webContents.executeJavaScript(`(${waitForStartup.toString()})()`);
      const result = await window.webContents.executeJavaScript(`(${runChecks.toString()})()`);
      const loaded = new Promise((resolve) => window.webContents.once('did-finish-load', resolve));
      window.webContents.reload();
      await loaded;
      await window.webContents.executeJavaScript(`(${waitForStartup.toString()})()`);
      Object.assign(
        result.checks,
        await window.webContents.executeJavaScript(
          `(${checkAfterRestart.toString()})(${JSON.stringify(result.savedContent)})`
        )
      );
      console.log(JSON.stringify(result.checks));
      clearTimeout(timer);
      app.exit(Object.values(result.checks).every(Boolean) ? 0 : 1);
    })
    .catch((error) => {
      console.error(error);
      clearTimeout(timer);
      app.exit(1);
    });
}
