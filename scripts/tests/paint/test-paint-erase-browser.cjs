const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const directory = path.resolve(
  process.env.CUBEBRICKS_ERASE_TEST_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-erase-'))
);
if (path.dirname(directory) !== path.resolve(os.tmpdir()) || !path.basename(directory).startsWith('cubebricks-erase-'))
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_ERASE_TEST_PROFILE: directory };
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
    console.error('Erasure shortcuts timed out');
    app.exit(1);
  }, 45000);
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
      const result = await window.webContents.executeJavaScript(`(async () => {
      const $ = selector => document.querySelector(selector), wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      const assert = (ok, message) => { if (!ok) throw Error(message); };
      async function until(fn, message) { for (let i = 0; i < 200; i++) { if (await fn()) return; await wait(25); } throw Error(message); }
      await until(() => !$('#startupCover'), 'startup');
      const { state } = await import('./editor/state.js');
      const { pendingPaintCommit } = await import('./paint/commit-order.js');
      const { loadRaster } = await import('./common/core/texture-features.js');
      const { WebGLSceneRenderer } = await import('./render/webgl-renderer.js');
      let renderer;
      const render = WebGLSceneRenderer.prototype.render;
      WebGLSceneRenderer.prototype.render = function(...args) {
        if (this.canvas.id === 'sceneCanvas') renderer = this;
        return render.apply(this, args);
      };
      $('[data-home-format="bedrock_entity"]').click(); $('#newModelProjectForm').requestSubmit();
      await until(() => !state.projectHomeActive, 'new project');
      const scene = $('#sceneCanvas'), texture = $('#texturePreview');
      const key = (type, key, flags = {}, target = scene) => target.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...flags }));
      scene.focus(); key('keydown', 'c');
      $('[data-action="createTexture"]').click(); $('#textureCreateType').value = 'solid';
      $('#textureCreateWidth').value = '32'; $('#textureCreateHeight').value = '32'; $('#textureCreateColor').value = '#ffffff';
      $('#textureCreateForm').requestSubmit();
      await until(() => state.textureAssets.length === 1 && $('#textureCanvas').width === 32, 'texture');
      const asset = state.textureAssets[0], cube = state.project.elements[0];
      cube.faces = Object.fromEntries(['north', 'south', 'east', 'west', 'up', 'down'].map(name => [name, { texture: asset._uid, uv: [0, 0, 32, 32] }]));
      cube.uvMode = 'face';
      Object.assign(state, { alphaLock: false, paintIgnoreTransparent: false, paintBrushSize: 1, paintBrushShape: 'square', paintBrushOpacity: 100, paintColor: '#ee2200' });
      $('.mode-tab[data-mode="paint"]').click(); await wait(75); scene.focus();
      for (const target of [scene, texture]) { target.setPointerCapture = () => {}; target.hasPointerCapture = () => false; }
      const eraseChecked = () => $('#paintEraseMode').checked;
      const pixel = async (x, y) => [...(await loadRaster(asset.source)).getContext('2d').getImageData(x, y, 1, 1).data];
      const texturePoint = (x, y) => { const r = $('#textureCanvas').getBoundingClientRect(); return [r.left + (x + .5) / 32 * r.width, r.top + (y + .5) / 32 * r.height]; };
      const dab = async (target, point) => {
        for (const type of ['pointerdown', 'pointerup']) target.dispatchEvent(new PointerEvent(type,
          { bubbles: true, cancelable: true, clientX: point[0], clientY: point[1], pointerId: 12, pointerType: 'mouse', button: 0, buttons: type === 'pointerdown' ? 1 : 0 }));
        await pendingPaintCommit(state.project); await wait(30);
      };
      key('keydown', 'e');
      assert(state.paintTemporaryErase && eraseChecked() && !state.paintBrushErase, 'E is an override, not a persistent toggle');
      await dab(texture, texturePoint(8, 8));
      assert((await pixel(8, 8))[3] === 0, 'E erases real texture pixels');
      key('keyup', 'e', { shiftKey: true });
      assert(!state.paintTemporaryErase && !eraseChecked(), 'release restores painting with changed modifiers');
      await dab(texture, texturePoint(8, 8));
      assert((await pixel(8, 8))[0] === 238 && (await pixel(8, 8))[3] === 255, 'release restores ordinary painting');
      scene.focus(); key('keydown', 'E', { shiftKey: true }); key('keydown', 'E', { shiftKey: true, repeat: true }); key('keyup', 'E', { shiftKey: true });
      assert(state.paintBrushErase && eraseChecked(), 'Shift+E stays enabled after release and ignores repeat');
      await dab(texture, texturePoint(12, 12));
      assert((await pixel(12, 12))[3] === 0, 'latched erasure changes real pixels');
      scene.focus(); key('keydown', 'e'); key('keyup', 'e');
      assert(state.paintBrushErase && eraseChecked(), 'temporary erasure preserves an already enabled setting');
      key('keydown', 'E', { shiftKey: true });
      assert(!state.paintBrushErase && !eraseChecked(), 'Shift+E disables erasure');
      key('keydown', 'e'); key('keydown', 'l');
      assert(state.tool === 'line' && eraseChecked() && !state.paintToolSettings.line.erase, 'held erasure follows supported tool switches');
      key('keyup', 'e'); assert(!eraseChecked(), 'release restores the new tool setting');
      key('keydown', 'E', { shiftKey: true });
      assert(state.paintToolSettings.line.erase && !state.paintBrushErase, 'toggle remains independent per tool');
      key('keydown', 'b');
      const input = document.createElement('input'); document.body.append(input); input.focus();
      key('keydown', 'e', {}, input); key('keydown', 'E', { shiftKey: true }, input);
      assert(!state.paintTemporaryErase && !state.paintBrushErase, 'text input does not change erasure'); input.remove(); scene.focus();
      key('keydown', 'e'); window.dispatchEvent(new Event('blur'));
      assert(!state.paintTemporaryErase && !eraseChecked(), 'window blur restores painting');
      key('keydown', 'e'); $('.mode-tab[data-mode="edit"]').click(); $('.mode-tab[data-mode="paint"]').click();
      assert(!state.paintTemporaryErase && !eraseChecked(), 'temporary erasure does not survive a mode switch');
      await wait(50); scene.focus();
      const p = renderer.projectPoint([1 - 2 * 16.5 / 32, 2 - 2 * 14.5 / 32, -1]), r = scene.getBoundingClientRect();
      key('keydown', 'e'); await dab(scene, [r.left + p.x, r.top + p.y]); key('keyup', 'e');
      assert((await pixel(16, 14))[3] === 0, 'E also erases through the 3D model');
      return { texturePixels: true, modelPixels: true, repeatGuard: true, independentTools: true, textGuard: true, blurRestore: true, modeRestore: true };
    })()`);
      console.log('Erasure shortcuts:', JSON.stringify(result));
      clearTimeout(timer);
      app.exit(0);
    })
    .catch((error) => {
      console.error(error);
      clearTimeout(timer);
      app.exit(1);
    });
}
