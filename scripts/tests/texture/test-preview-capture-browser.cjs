const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const profile =
  process.env.CB_PREVIEW_CAPTURE_PROFILE ||
  require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cb-preview-capture-'));
if (
  path.dirname(path.resolve(profile)) !== path.resolve(os.tmpdir()) ||
  !path.basename(profile).startsWith('cb-preview-capture-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CB_PREVIEW_CAPTURE_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = require('node:child_process').spawn(require('electron'), ['--no-sandbox', __filename], {
    env,
    windowsHide: true,
    stdio: 'inherit'
  });
  child.on('exit', async (code) => {
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    process.exitCode = code ?? 1;
  });
} else {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  const timer = setTimeout(() => {
    console.error('Preview capture timed out');
    app.exit(1);
  }, 45000);
  app
    .whenReady()
    .then(async () => {
      const win = new BrowserWindow({
        show: false,
        width: 1360,
        height: 960,
        webPreferences: { offscreen: true, backgroundThrottling: false }
      });
      const errors = [];
      win.webContents.on('console-message', (event) => {
        if (event.level === 'error' && !event.message.startsWith('Failed to load resource:'))
          errors.push(event.message);
      });
      await win.loadFile(path.resolve('src/index.html'));
      const result = await win.webContents.executeJavaScript(`(async () => {
      const $ = selector => document.querySelector(selector), wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      const checks = [], check = (name, ok) => { if (!ok) throw Error(name + '; ' + $('#toast').textContent); checks.push(name); };
      const until = async (fn, name) => { for (let i = 0; i < 300; i++) { if (fn()) return; await wait(20); } throw Error(name + '; ' + $('#toast').textContent); };
      await until(() => !$('#startupCover'), 'startup');
      const { state } = await import('./editor/state.js');
      const { configRegistry, ConfigKey, translateUiKey: t } = await import('./common/config/app-config.js');
      const { renderTexturePreviewImage, texturePreviewDimensions } = await import('./texture/image/preview-capture.js');
      const { imageTileTurns } = await import('./texture/image/image-tiling.js');
      configRegistry.set(ConfigKey.LANGUAGE, 'en');
      const sample = document.createElement('canvas'); sample.width = 4; sample.height = 3;
      const input = sample.getContext('2d').createImageData(4, 3);
      for (let i = 0; i < 12; i++) input.data.set([i & 1 ? 255 : 0, i & 2 ? 255 : 0, i & 4 ? 255 : 0, i === 0 ? 0 : i === 1 ? 128 : 255], i * 4);
      sample.getContext('2d').putImageData(input, 0, 0);
      const source = sample.getContext('2d').getImageData(0, 0, 4, 3).data;
      const settings = [{ tiled: false, rotated: false }, { tiled: true, rotated: false }, { tiled: true, rotated: true }];
      const verify = (canvas, project) => {
        const tiled = project.formatData.imageEditor.tiled, cells = tiled ? 3 : 1;
        check('dimensions ' + JSON.stringify(project.formatData.imageEditor), canvas.width === 64 * cells && canvas.height === 48 * cells);
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
          const column = Math.floor(x / 64), row = Math.floor(y / 48), turns = imageTileTurns(project, column - (tiled ? 1 : 0), row - (tiled ? 1 : 0));
          const u = (x % 64 + .5) / 64, v = (y % 48 + .5) / 48;
          const p = turns === 1 ? [v, 1-u] : turns === 2 ? [1-u, 1-v] : turns === 3 ? [1-v, u] : [u, v];
          const expected = (Math.min(2, Math.floor(p[1]*3))*4 + Math.min(3, Math.floor(p[0]*4)))*4, actual = (y*canvas.width+x)*4;
          if (![0,1,2,3].every(c => pixels[actual+c] === source[expected+c])) throw Error('Nearest pixel/alpha mismatch at '+[x,y,turns]);
        }
        checks.push('every nearest pixel and alpha ' + JSON.stringify(project.formatData.imageEditor));
      };
      for (const options of settings) verify(renderTexturePreviewImage(sample, { formatId: 'image', formatData: { imageEditor: options } }), { formatId: 'image', formatData: { imageEditor: options } });
      let rejected = false;
      try { texturePreviewDimensions(100000, 100000, { formatId: 'image' }); } catch (error) { rejected = error.message === 'ui.texture-preview-too-large'; }
      check('oversized output rejected before allocation', rejected);
      $('[data-home-format="image"]').click(); $('#newModelTextureWidth').value = 4; $('#newModelTextureHeight').value = 3; $('#newModelProjectForm').requestSubmit();
      await until(() => state.project.formatId === 'image' && $('#textureCanvas').width === 4, 'new image'); await wait(120);
      const texture = $('#textureCanvas'), composite = $('#textureLayerComposite'), preview = $('#texturePreview'), asset = state.textureAssets[0];
      texture.getContext('2d').clearRect(0, 0, 4, 3); composite.width = 4; composite.height = 3;
      composite.getContext('2d').drawImage(sample, 0, 0); composite.hidden = false;
      asset.name = 'sample.png';
      let copied, saved;
      window.cubeBricksDesktop = { copyCaptureImage: async data => { copied = data; return true; }, saveCaptureImage: async data => { saved = data; return { filePath: 'preview.png' }; } };
      const readImage = async data => {
        const image = new Image(); image.src = data; await image.decode();
        const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight; canvas.getContext('2d').drawImage(image, 0, 0); return canvas;
      };
      for (const options of settings) {
        state.project.formatData.imageEditor = options;
        const before = JSON.stringify(state.project), history = state.history.length;
        preview.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 30, clientY: 180 }));
        await wait(20);
        const button = [...$('#contextMenu').querySelectorAll('button')].find(button => button.textContent === t('ui.texture-preview-export'));
        check('export entry on texture background', !!button); button.click();
        await until(() => $('#modelCaptureDialog').open && $('#modelCaptureImage').complete && $('#modelCaptureImage').naturalWidth, 'preview dialog');
        check('texture title and crop controls', $('#modelCaptureTitle').textContent === t('ui.texture-preview-export') && getComputedStyle($('#modelCaptureAutoCrop').closest('label')).display === 'none');
        verify(await readImage($('#modelCaptureImage').src), state.project);
        $('#modelCaptureCopy').click(); await until(() => !!copied, 'clipboard output'); verify(await readImage(copied), state.project);
        $('#modelCaptureSave').click(); await until(() => !!saved, 'file output');
        check('clipboard and file share exact PNG', copied === saved.dataUrl && saved.kind === 'texture' && saved.name === 'sample-preview.png');
        check('capture is read-only', before === JSON.stringify(state.project) && history === state.history.length);
        $('#modelCaptureDialog').close(); await until(() => !$('#modelCaptureImage').hasAttribute('src'), 'preview cleanup');
        check('closing releases the preview source', !$('#modelCaptureImage').hasAttribute('src'));
        copied = saved = null;
      }
      $('#newProjectTab').click(); $('[data-home-format="bedrock_entity"]').click(); $('#newModelProjectForm').requestSubmit(); await wait(100);
      const scene = $('#sceneCanvas'); scene.focus(); scene.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true })); await wait(80);
      $('#viewport').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 20, clientY: 180 })); await wait(20);
      const capture = [...$('#contextMenu').querySelectorAll('.context-menu-submenu > button')].find(button => button.textContent.trim() === t('ui.capture-model'));
      check('model capture entry retained', !!capture); capture.click(); capture.nextElementSibling.querySelector('button').click();
      await until(() => $('#modelCaptureDialog').open, 'model capture dialog');
      check('model capture restores its title and crop option', $('#modelCaptureTitle').textContent === t('ui.capture-model') && !$('#modelCaptureAutoCrop').closest('label').hidden);
      $('#modelCaptureAutoCrop').click(); check('model auto crop still works', !$('#modelCaptureCropOutline').hidden);
      $('#modelCaptureDialog').close();
      return checks;
    })()`);
      if (errors.length) throw Error(errors.join('\n'));
      console.log('Texture preview capture:', JSON.stringify(result));
      clearTimeout(timer);
      app.exit(0);
    })
    .catch((error) => {
      console.error(error);
      clearTimeout(timer);
      app.exit(1);
    });
}
