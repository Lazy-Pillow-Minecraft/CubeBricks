// Hidden cover rendering/recovery check. Source snapshots are read-only;
// generated images stay in the workspace, never in the real user profile.
const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const profile = path.resolve(
  process.env.CUBEBRICKS_COVER_TEST_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-cover-test-'))
);
if (path.dirname(profile) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('cubebricks-cover-test-'))
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_COVER_TEST_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = require('node:child_process').spawn(
    require('electron'),
    ['--no-sandbox', __filename, ...process.argv.slice(2)],
    { env, windowsHide: true, stdio: 'inherit' }
  );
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
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  const timeout = setTimeout(() => {
    console.error('Cover rendering timed out');
    app.exit(1);
  }, 60000);
  app
    .whenReady()
    .then(async () => {
      const window = new BrowserWindow({
        show: false,
        width: 1200,
        height: 800,
        webPreferences: { backgroundThrottling: false }
      });
      await window.loadFile(path.resolve('src/index.html'));
      await window.webContents.executeJavaScript(`(async () => {
      while (document.querySelector('#startupCover')) await new Promise(resolve => setTimeout(resolve, 30));
      const { WebGLSceneRenderer } = await import('./render/webgl-renderer.js');
      const fit = WebGLSceneRenderer.prototype.fitCameraToVisibleModel;
      WebGLSceneRenderer.prototype.fitCameraToVisibleModel = function(...args) {
        return this.canvas.id === 'sceneCanvas' ? null : fit.apply(this, args);
      };
      window.__testCover = null;
      window.__testCoverProjects = new Map();
      window.cubeBricksDesktop = {
        initProjectJournal: async payload => { window.__testCoverProjects.set(payload.journalId, JSON.parse(payload.content).name); return { persistent: true }; },
        commitProjectJournal: async () => ({ sequence: 1 }),
        saveProjectCover: async payload => {
          if (window.__testCoverProjects.get(payload.journalId) === window.__testCoverName) window.__testCover = payload.dataUrl;
          return true;
        }
      };
    })()`);
      const sources = process.argv.slice(1).filter((file) => file.toLowerCase().endsWith('.json'));
      const fixtures = sources.length
        ? await Promise.all(
            sources.map(async (file) => ({
              name: path.basename(file, '.json'),
              content: await fs.readFile(file, 'utf8')
            }))
          )
        : [
            {
              name: 'cover-regression',
              content: JSON.stringify({
                name: 'Cover regression',
                formatId: 'bedrock_entity',
                elements: [
                  { uid: 'cover-cube', type: 'cube', position: [12, 0, -4], size: [8, 16, 8], pivot: [12, 0, -4] }
                ],
                groups: [],
                outliner: ['cover-cube']
              })
            }
          ];
      const output = path.resolve('.tmp/project-cover-recovery');
      await fs.mkdir(output, { recursive: true });
      for (const fixture of fixtures) {
        const result = await window.webContents.executeJavaScript(`(async () => {
        window.__testCover = null;
        window.__testCoverName = ${JSON.stringify(JSON.parse(fixture.content).name)};
        const transfer = new DataTransfer(); transfer.items.add(new File([${JSON.stringify(fixture.content)}], 'cover.cbmodel'));
        const input = document.querySelector('#fileInput'); input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        const until = performance.now() + 20000;
        while (!window.__testCover && performance.now() < until) await new Promise(resolve => setTimeout(resolve, 80));
        if (!window.__testCover) throw Error('No cover saved: ' + document.querySelector('#toast')?.textContent);
        const image = new Image(); image.src = window.__testCover; await image.decode();
        const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
        const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let opaque = 0; for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) opaque++;
        if (image.width !== 256 || image.height !== 160 || !opaque) throw Error('Invalid or empty cover');
        return { data: window.__testCover, width: image.width, height: image.height, opaque };
      })()`);
        const file = path.join(output, fixture.name + '.png');
        await fs.writeFile(file, Buffer.from(result.data.split(',')[1], 'base64'));
        console.log(JSON.stringify({ file, width: result.width, height: result.height, opaque: result.opaque }));
      }
      clearTimeout(timeout);
      window.destroy();
      app.quit();
    })
    .catch((error) => {
      console.error(error);
      clearTimeout(timeout);
      app.exit(1);
    });
}
