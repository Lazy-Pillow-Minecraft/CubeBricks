const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const profile =
  process.env.CUBEBRICKS_ACTION_ICONS_PROFILE ||
  require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-action-icons-'));
if (
  path.dirname(path.resolve(profile)) !== path.resolve(os.tmpdir()) ||
  !path.basename(profile).startsWith('cubebricks-action-icons-')
)
  throw Error('Invalid temporary icon test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_ACTION_ICONS_PROFILE: profile };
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
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    process.exitCode = code ?? 1;
  });
} else {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  app.disableHardwareAcceleration();
  const timeout = setTimeout(() => {
    console.error('Icon render test timed out');
    app.exit(1);
  }, 30000);
  app
    .whenReady()
    .then(async () => {
      const window = new BrowserWindow({
        show: false,
        width: 1280,
        height: 900,
        webPreferences: { offscreen: true, backgroundThrottling: false }
      });
      await window.loadFile(path.resolve('src/index.html'));
      await window.webContents.executeJavaScript(`(async () => {
      const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      for (let n = 0; document.querySelector('#startupCover') && n < 200; n++) await wait(25);
      document.querySelector('[data-home-format="bedrock_entity"]').click();
      document.querySelector('#newModelProjectForm').requestSubmit(); await wait(80);
      document.querySelector('.mode-tab[data-mode="animate"]').click(); await wait(80);
      document.querySelector('#animationCreate').click(); await wait(80);
    })()`);
      const results = [];
      for (const id of ['animationCreate', 'animationImport', 'animationExport', 'molangVariableAdd']) {
        const info = await window.webContents.executeJavaScript(`(async () => {
        const button = document.getElementById(${JSON.stringify(id)});
        if (${JSON.stringify(id)} === 'molangVariableAdd') {
          document.querySelector('[data-panel="outliner"] [data-stack-panel="variables"]').click();
          await new Promise(resolve => setTimeout(resolve, 40));
        }
        const icon = button.querySelector('.ui-mask-icon'), style = getComputedStyle(icon), bounds = icon.getBoundingClientRect();
        const url = style.maskImage.match(/url\\(["']?(.*?)["']?\\)/)?.[1];
        let loadError = '';
        try { const image = new Image(); image.src = url; await image.decode(); } catch (error) { loadError = error.message; }
        return { url, loadError, color: style.backgroundColor,
          bounds: { x: Math.floor(bounds.left), y: Math.floor(bounds.top), width: Math.ceil(bounds.width), height: Math.ceil(bounds.height) } };
      })()`);
        if (info.loadError || !info.bounds.width || !info.bounds.height) {
          results.push({ id, ...info, changedPixels: 0 });
          continue;
        }
        await new Promise((resolve) => setTimeout(resolve, 60));
        const visible = (await window.webContents.capturePage(info.bounds)).toBitmap();
        await window.webContents.executeJavaScript(
          `document.querySelector('#${id} .ui-mask-icon').style.visibility = 'hidden'`
        );
        await new Promise((resolve) => setTimeout(resolve, 60));
        const hidden = (await window.webContents.capturePage(info.bounds)).toBitmap();
        let changedPixels = 0;
        for (let i = 0; i < visible.length; i += 4)
          if (
            Math.abs(visible[i] - hidden[i]) +
              Math.abs(visible[i + 1] - hidden[i + 1]) +
              Math.abs(visible[i + 2] - hidden[i + 2]) >
            15
          )
            changedPixels++;
        results.push({ id, ...info, changedPixels });
        await window.webContents.executeJavaScript(
          `document.querySelector('#${id} .ui-mask-icon').style.visibility = ''`
        );
      }
      console.log(JSON.stringify(results));
      clearTimeout(timeout);
      app.exit(results.every((result) => !result.loadError && result.changedPixels > 12) ? 0 : 1);
    })
    .catch((error) => {
      console.error(error);
      clearTimeout(timeout);
      app.exit(1);
    });
}
