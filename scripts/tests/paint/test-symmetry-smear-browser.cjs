const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const directory = path.resolve(
  process.env.CUBEBRICKS_SMEAR_TEST_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-smear-'))
);
if (path.dirname(directory) !== path.resolve(os.tmpdir()) || !path.basename(directory).startsWith('cubebricks-smear-'))
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_SMEAR_TEST_PROFILE: directory };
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
    console.error('Symmetry smear timed out');
    app.exit(1);
  }, 60000);
  app
    .whenReady()
    .then(async () => {
      const window = new BrowserWindow({
        show: false,
        width: 1600,
        height: 1100,
        webPreferences: { backgroundThrottling: false, offscreen: true }
      });
      const errors = [];
      window.webContents.on('console-message', (event) => {
        if (event.level === 'error' || event.level >= 3) errors.push(event.message);
      });
      await window.loadFile(path.resolve('src/index.html'));
      const result = await window.webContents.executeJavaScript(`(async () => {
      const $ = selector => document.querySelector(selector), wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      let checks = 0;
      const assert = (ok, message) => { if (!ok) throw Error(message); checks++; };
      const equal = (a, b, message) => assert(JSON.stringify(a) === JSON.stringify(b), message + ': ' + JSON.stringify(a));
      async function until(fn, message) { for (let i = 0; i < 200; i++) { if (await fn()) return; await wait(25); } throw Error(message); }
      await until(() => !$('#startupCover'), 'startup');
      const { state } = await import('./editor/state.js');
      const { pendingPaintCommit } = await import('./paint/commit-order.js');
      const { loadRaster, layerRasterCache, compositeLayers } = await import('./common/core/texture-features.js');
      const { rememberEditablePaintSource } = await import('./paint/canvas-layer-binding.js');
      const { paintSymmetryRelationCache } = await import('./paint/symmetry-relations.js');
      const { WebGLSceneRenderer } = await import('./render/webgl-renderer.js');
      let renderer, camera;
      const render = WebGLSceneRenderer.prototype.render;
      WebGLSceneRenderer.prototype.render = function(project, selection, options) {
        if (this.canvas.id === 'sceneCanvas') { renderer = this; camera = options; }
        return render.call(this, project, selection, options);
      };
      $('[data-home-format="bedrock_entity"]').click(); $('#newModelProjectForm').requestSubmit();
      await until(() => !state.projectHomeActive, 'new project');
      const scene = $('#sceneCanvas'), texture = $('#texturePreview');
      const key = (type, key, flags = {}) => scene.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...flags }));
      scene.focus(); key('keydown', 'c');
      $('[data-action="createTexture"]').click(); $('#textureCreateType').value = 'solid';
      $('#textureCreateWidth').value = '64'; $('#textureCreateHeight').value = '32'; $('#textureCreateColor').value = '#111111';
      $('#textureCreateForm').requestSubmit();
      await until(() => state.textureAssets.length === 1 && $('#textureCanvas').width === 64, 'texture');
      const asset = state.textureAssets[0], cube = state.project.elements[0];
      cube.uvMode = 'face';
      cube.faces = Object.fromEntries(['north', 'south', 'east', 'west', 'up', 'down'].map((name, index) => {
        const x = index % 4 * 16, y = Math.floor(index / 4) * 16;
        return [name, { texture: asset._uid, uv: [x, y, x + 16, y + 16] }];
      }));
      const operator = { uid: 'smear-symmetry', type: 'paint_symmetry', enabled: true, mode: 'axes', axes: { x: true, y: false, z: false },
        anchor: { position: [0, 1, 0], rotation: [0, 0, 0] } };
      const makeLayer = (uid, source, target) => {
        const canvas = document.createElement('canvas'); canvas.width = 64; canvas.height = 32;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = source; ctx.fillRect(3, 5, 1, 1); ctx.fillRect(4, 5, 1, 1);
        ctx.fillStyle = target; ctx.fillRect(12, 5, 1, 1); ctx.fillRect(11, 5, 1, 1); ctx.fillRect(11, 6, 1, 1);
        const layer = { uid, name: uid, type: 'image', visible: true, opacity: 100, blendMode: 'normal', source: canvas.toDataURL() };
        layerRasterCache.set(uid, { canvas, savedSource: layer.source }); return layer;
      };
      async function reset({ all = false, transparent = false, enabled = true, opacity = 100, size = 1 } = {}) {
        $('.mode-tab[data-mode="edit"]').click();
        asset.layers = [makeLayer('base', '#ee2200', '#22bb00'), makeLayer('top', '#0044ee', '#eecc00')];
        asset.activeLayerUid = 'base'; asset.source = compositeLayers(asset).toDataURL();
        cube.operators = enabled ? [operator] : [];
        paintSymmetryRelationCache.clear();
        Object.assign(state, { alphaLock: false, paintIgnoreTransparent: true, paintBrushSize: size, paintBrushShape: 'square',
          paintBrushDepth: 0, paintBrushAa: false, paintBrushOpacity: opacity, paintColor: '#ff00ff',
          paintSymmetryAllLayers: all, paintSymmetryIncludeTransparent: transparent });
        const editable = $('#textureCanvas'); editable.width = 64; editable.height = 32;
        editable.getContext('2d').drawImage(layerRasterCache.get('base').canvas, 0, 0);
        rememberEditablePaintSource(asset, editable, asset.layers[0]);
        $('.mode-tab[data-mode="paint"]').click(); $('[data-tool="symmetrySmear"]').click();
        await wait(80);
      }
      for (const target of [scene, texture]) { target.setPointerCapture = () => {}; target.hasPointerCapture = () => false; }
      const point = (x, y) => { const r = $('#textureCanvas').getBoundingClientRect(); return [r.left + (x + .5) / 64 * r.width, r.top + (y + .5) / 32 * r.height]; };
      const pixel = async (layer, x, y) => [...(await loadRaster(asset.layers[layer].source)).getContext('2d').getImageData(x, y, 1, 1).data];
      const pointer = (target, type, p, flags = {}) => target.dispatchEvent(new PointerEvent(type,
        { bubbles: true, cancelable: true, clientX: p[0], clientY: p[1], pointerId: 12, pointerType: 'mouse', button: 0,
          buttons: type === 'pointerup' ? 0 : 1, ...flags }));
      const dab = async (target, p, flags) => {
        pointer(target, 'pointerdown', p, flags); pointer(target, 'pointerup', p, flags);
        await pendingPaintCommit(state.project); await wait(35);
      };
      await reset({ enabled: false });
      const before = JSON.stringify(asset), history = state.paintHistory.length;
      await dab(texture, point(3, 5));
      assert(JSON.stringify(asset) === before && state.paintHistory.length === history, 'no operator is a true no-op');
      await reset();
      assert($('#paintEraseControl').hidden && !$('#paintSymmetryAllLayersControl').hidden && !$('#paintSymmetryIncludeTransparentControl').hidden, 'smear controls');
      assert(getComputedStyle($('[data-tool="symmetrySmear"]'), '::before').content !== 'none', 'smear SVG is rendered');
      scene.focus(); key('keydown', 'e'); key('keyup', 'e'); key('keydown', 'E', { shiftKey: true }); key('keyup', 'E', { shiftKey: true });
      assert(!state.paintTemporaryErase && !state.paintBrushErase, 'smear never erases with E shortcuts');
      await dab(texture, point(3, 5));
      equal(await pixel(0, 12, 5), [238, 34, 0, 255], 'UV smear copies existing source rather than paint color');
      equal(await pixel(0, 3, 5), [238, 34, 0, 255], 'source remains intact');
      equal(await pixel(1, 12, 5), [238, 204, 0, 255], 'normal mode leaves other layers intact');
      equal(await pixel(0, 11, 5), [34, 187, 0, 255], 'outside source footprint stays intact');
      assert(state.paintHistory.at(-1).group, 'stroke has a grouped undo snapshot');
      texture.focus(); texture.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
      await wait(150);
      equal(await pixel(0, 12, 5), [34, 187, 0, 255], 'undo restores copied pixel');
      await reset({ all: true }); await dab(texture, point(3, 5));
      equal(await pixel(1, 3, 5), [0, 68, 238, 255], 'all layers retains upper source');
      equal(await pixel(0, 12, 5), [238, 34, 0, 255], 'all layers copies lower layer');
      equal(await pixel(1, 12, 5), [0, 68, 238, 255], 'all layers copies upper layer independently');
      texture.focus(); texture.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
      await wait(150);
      equal(await pixel(0, 12, 5), [34, 187, 0, 255], 'all layers undo restores lower layer');
      equal(await pixel(1, 12, 5), [238, 204, 0, 255], 'all layers undo restores upper layer in the same step');
      await reset();
      pointer(texture, 'pointerdown', point(3, 5));
      pointer(texture, 'pointermove', point(12, 5));
      pointer(texture, 'pointerup', point(12, 5));
      await pendingPaintCommit(state.project); await wait(35);
      equal(await pixel(0, 3, 5), [34, 187, 0, 255], 'crossing both sides uses pre-stroke pixels without feedback');
      equal(await pixel(0, 12, 5), [238, 34, 0, 255], 'crossing both sides preserves the other original source');
      await reset(); await dab(texture, point(4, 6));
      equal(await pixel(0, 11, 6), [34, 187, 0, 255], 'transparent source skipped by default');
      await reset({ all: true, transparent: true }); await dab(texture, point(4, 6));
      assert((await pixel(0, 11, 6))[3] === 0 && (await pixel(1, 11, 6))[3] === 0, 'transparency propagates erasure per layer');
      await reset({ opacity: 50 }); await dab(texture, point(3, 5));
      equal(await pixel(0, 12, 5), [136, 111, 0, 255], 'opacity blends copied contents once per stroke');
      await reset({ size: 2 }); await dab(texture, point(3, 5));
      equal(await pixel(0, 11, 5), [238, 34, 0, 255], 'even footprint mirrors texel centers');
      await reset();
      const projected = renderer.projectPoint([1 - 2 * 3.5 / 16, 2 - 2 * 5.5 / 16, -1]), rect = scene.getBoundingClientRect();
      const modelPoint = [rect.left + projected.x, rect.top + projected.y];
      pointer(scene, 'pointermove', modelPoint, { buttons: 0 }); await wait(100);
      assert(camera.editorOverlayLines?.length === 4, '3D outline shows source footprint only');
      await dab(scene, modelPoint);
      equal(await pixel(0, 12, 5), [238, 34, 0, 255], '3D smear maps source to mirrored texel');
      await reset({ size: 2 }); await dab(scene, modelPoint, { ctrlKey: true });
      assert((await pixel(0, 12, 5))[0] === 238, 'screen-space smear works');
      $('[data-tool="eyedropper"]').click();
      assert($('#paintBrushSize').closest('label').hidden && $('#paintBrushOpacity').closest('label').hidden, 'eyedropper hides size and opacity');
      $('[data-tool="brush"]').click();
      assert(!$('#paintBrushSize').closest('label').hidden && !$('#paintBrushOpacity').closest('label').hidden, 'brush controls return after eyedropper');
      await reset({ all: true });
      pointer(texture, 'pointermove', point(3, 5), { buttons: 0 }); await wait(80);
      assert(!$('#textureBrushCursor').hidden, 'UV source outline visible');
      return { checks, layers: true, sourceSnapshot: true, transparency: true, undo: true, scene: true, screenSpace: true };
    })()`);
      if (errors.length) throw Error(errors.join('\n'));
      await fs.mkdir(path.resolve('build/symmetry-smear'), { recursive: true });
      await fs.writeFile(
        path.resolve('build/symmetry-smear/tool.png'),
        (await window.webContents.capturePage()).toPNG()
      );
      console.log('Symmetry smear:', JSON.stringify(result));
      clearTimeout(timer);
      app.exit(0);
    })
    .catch((error) => {
      console.error(error);
      clearTimeout(timer);
      app.exit(1);
    });
}
