const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const directory = path.resolve(
  process.env.CUBEBRICKS_BRUSH_CONNECTION_TEST ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-brush-connection-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-brush-connection-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_BRUSH_CONNECTION_TEST: directory };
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
  const failures = [],
    timeout = setTimeout(() => {
      console.error('Brush connection timed out');
      app.exit(1);
    }, 45000);
  app.whenReady().then(async () => {
    try {
      const window = new BrowserWindow({
        show: false,
        width: 1440,
        height: 1000,
        webPreferences: { backgroundThrottling: false, offscreen: true }
      });
      window.webContents.on('paint', () => {});
      window.webContents.on('console-message', (event) => {
        if (event.level === 'error' && !event.message.startsWith('Failed to load resource:'))
          failures.push(event.message);
      });
      await window.loadFile(path.resolve('src/index.html'));
      const result = await window.webContents.executeJavaScript(`(async () => {
        const $ = s => document.querySelector(s), wait = ms => new Promise(resolve => setTimeout(resolve, ms));
        const assert = (value, message) => { if (!value) throw Error(message); };
        async function until(fn, message) { for (let i = 0; i < 160; i++) { if (await fn()) return; await wait(25); } throw Error(message + '; ' + $('#toast').textContent); }
        await until(() => !$('#startupCover'), 'startup');
        $('[data-home-format="bedrock_entity"]').click(); $('#newModelProjectForm').requestSubmit(); await wait(100);
        const { state } = await import('./editor/state.js');
        const { pendingPaintCommit } = await import('./paint/commit-order.js');
        const { loadRaster } = await import('./common/core/texture-features.js');
        const { rasterBrushLine, brushLinePixels } = await import('./paint/brush-line-raster.js');
        const { brushPixelOffsets } = await import('./paint/brush-footprint.js');
        const { WebGLSceneRenderer } = await import('./render/webgl-renderer.js');
        let renderer, camera;
        const render = WebGLSceneRenderer.prototype.render;
        WebGLSceneRenderer.prototype.render = function(project, selection, options) {
          if (this.canvas.id === 'sceneCanvas') { renderer = this; camera = options; }
          return render.call(this, project, selection, options);
        };
        const scene = $('#sceneCanvas'), preview = $('#texturePreview');
        for (const target of [scene, preview]) { target.setPointerCapture = () => {}; target.hasPointerCapture = () => false; }
        scene.focus(); scene.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }));
        $('[data-action="createTexture"]').click(); $('#textureCreateType').value = 'solid';
        $('#textureCreateWidth').value = '32'; $('#textureCreateHeight').value = '32'; $('#textureCreateColor').value = '#444444';
        $('#textureCreateForm').requestSubmit();
        await until(() => state.textureAssets.length === 1 && $('#textureCanvas').width === 32, 'texture');
        const asset = state.textureAssets[0], cube = state.project.elements[0];
        cube.faces = Object.fromEntries(['north', 'south', 'east', 'west', 'up', 'down'].map(name => [name, { texture: asset._uid, uv: [0, 0, 32, 32] }]));
        cube.uvMode = 'face';
        Object.assign(state, { paintBrushSize: 4, paintBrushShape: 'circle', paintBrushAa: true,
          paintBrushDepth: 0, paintIgnoreTransparent: false, alphaLock: false, paintBrushOpacity: 100, paintColor: '#ee2200' });
        $('.mode-tab[data-mode="paint"]').click(); $('[data-tool="brush"]').click(); await wait(100);
        const pointer = (target, type, x, y, extra = {}) => target.dispatchEvent(new PointerEvent(type,
          { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 12, pointerType: 'mouse', button: 0,
            buttons: type === 'pointerdown' ? 1 : 0, ...extra }));
        const image = () => loadRaster(asset.source).then(canvas => canvas.getContext('2d').getImageData(0, 0, 32, 32).data);
        const position = (x, y) => { const r = $('#textureCanvas').getBoundingClientRect(); return [r.left + x / 32 * r.width, r.top + y / 32 * r.height]; };
        async function dab(target, xy, extra = {}) {
          pointer(target, 'pointerdown', ...xy, extra); pointer(target, 'pointerup', ...xy, extra);
          await pendingPaintCommit(state.project); await wait(25);
        }
        function checkComposite(before, after, samples, color, label) {
          const expected = new Uint8ClampedArray(before);
          for (const [x, y, coverage] of samples) {
            if (x < 0 || y < 0 || x >= 32 || y >= 32) continue;
            const alpha = Math.round(coverage * 255) / 255, index = (y * 32 + x) * 4;
            for (let channel = 0; channel < 3; channel++) expected[index + channel] = Math.round(color[channel] * alpha + before[index + channel] * (1 - alpha));
          }
          for (let i = 0; i < expected.length; i++) assert(Math.abs(expected[i] - after[i]) <= 1,
            label + ' pixel mismatch at byte ' + i + ': ' + expected[i] + ' vs ' + after[i]);
        }
        await dab(preview, position(5.2, 8.8));
        const before = await image(), beforeSource = asset.source, history = state.paintHistory.length;
        state.paintColor = '#1144ee';
        const target = position(24.8, 18.2);
        pointer(preview, 'pointermove', ...target);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true, bubbles: true }));
        await until(() => {
          const d = $('#textureBrushCursor path')?.getAttribute('d') || '';
          return (d.match(/M/g) || []).length === 17;
        }, '2D Shift hover line appears without a click');
        const last = [...$('#textureBrushCursor path').getAttribute('d').matchAll(/M([^L]+)L([^M]+)/g)].at(-1);
        const lineCoordinates = [...last[1].split(','), ...last[2].split(',')].map(Number);
        const r = $('#textureCanvas').getBoundingClientRect(), p = preview.getBoundingClientRect();
        const center = (x, y) => [r.left - p.left - preview.clientLeft + (x + .5) * r.width / 32,
          r.top - p.top - preview.clientTop + (y + .5) * r.height / 32];
        const expectedLine = [...center(5, 8), ...center(24, 18)];
        assert(lineCoordinates.every((value, i) => Math.abs(value - expectedLine[i]) < 1e-7), '2D guide ends at pixel centers');
        assert(asset.source === beforeSource && state.paintHistory.length === history, 'guide is read-only');
        await dab(preview, target, { shiftKey: true });
        assert(state.paintHistory.length === history + 1, 'the connected line is one undo operation');
        const afterSource = asset.source;
        checkComposite(before, await image(), brushLinePixels(rasterBrushLine([5, 8], [24, 18], { size: 4, shape: 'circle', aa: true })), [17, 68, 238], '2D unified AA');
        $('[data-action="undo"]').click(); await until(() => asset.source === beforeSource, 'one undo restores the entire line');
        $('[data-action="redo"]').click(); await until(() => asset.source === afterSource, 'redo restores the entire line');
        pointer(preview, 'pointerleave', ...target); window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', bubbles: true }));

        const northPoint = (u, v) => [1 - 2 * u / 32, 2 - 2 * v / 32, -1];
        const screen = point => { const p = renderer.projectPoint(point), box = scene.getBoundingClientRect(); return [box.left + p.x, box.top + p.y]; };
        state.paintColor = '#22ee44';
        await dab(scene, screen(northPoint(9.2, 10.8)));
        const before3d = await image(), source3d = asset.source;
        state.paintColor = '#ee1188';
        const end3d = screen(northPoint(21.8, 19.2));
        pointer(scene, 'pointermove', ...end3d, { shiftKey: true });
        await until(() => camera.editorOverlayLines.some(line => Math.hypot(...line.start.map((n, i) => n - line.end[i])) > .1), '3D Shift hover line');
        const guide = camera.editorOverlayLines.at(-1);
        const startWorld = northPoint(9.5, 10.5), endWorld = northPoint(21.5, 19.5);
        assert([0, 1].every(axis => Math.abs(guide.start[axis] - startWorld[axis]) < 1e-7 && Math.abs(guide.end[axis] - endWorld[axis]) < 1e-7), '3D guide also uses texel centers');
        assert(guide.width === 2 && guide.color.every(channel => channel === 1), 'guide shares the brush outline style');
        assert(asset.source === source3d, '3D guide does not paint');
        await dab(scene, end3d, { shiftKey: true });
        checkComposite(before3d, await image(), brushLinePixels(rasterBrushLine([9, 10], [21, 19], { size: 4, shape: 'circle', aa: true })), [238, 17, 136], '3D unified AA');
        const west = screen([-1, 1, 0]);
        pointer(scene, 'pointermove', ...west, { shiftKey: true }); await wait(75);
        assert(camera.editorOverlayLines.every(line => Math.hypot(...line.start.map((n, i) => n - line.end[i])) < .1), 'another face has no connector');
        return { textureLine: true, sceneLine: true, pixelCenters: true, wholeLineAa: true, oneUndo: true, crossFaceRejected: true };
      })()`);
      if (failures.length) throw Error(failures.join('\n'));
      console.log('Brush connection browser:', JSON.stringify(result));
      clearTimeout(timeout);
      app.exit(0);
    } catch (error) {
      console.error(error);
      if (failures.length) console.error(failures.join('\n'));
      clearTimeout(timeout);
      app.exit(1);
    }
  });
}
