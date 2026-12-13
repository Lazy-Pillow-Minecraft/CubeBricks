const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const directory = path.resolve(
  process.env.CUBEBRICKS_BRUSH_PREVIEW_TEST ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-brush-preview-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-brush-preview-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_BRUSH_PREVIEW_TEST: directory };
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
      console.error('Brush preview timed out');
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
        if ((event.level === 'error' || event.level >= 3) && !event.message.startsWith('Failed to load resource:'))
          failures.push(event.message);
      });
      await window.loadFile(path.resolve('src/index.html'));
      const result = await window.webContents.executeJavaScript(`(async () => {
        const $ = s => document.querySelector(s), wait = ms => new Promise(resolve => setTimeout(resolve, ms));
        async function until(fn, message) { for (let i = 0; i < 160; i++) { if (fn()) return; await wait(25); } throw Error(message); }
        const assert = (value, message) => { if (!value) throw Error(message); };
        await until(() => !$('#startupCover'), 'startup');
        $('[data-home-format="bedrock_entity"]').click(); $('#newModelProjectForm').requestSubmit(); await wait(100);
        const { state } = await import('./editor/state.js');
        const { WebGLSceneRenderer } = await import('./render/webgl-renderer.js');
        let renderer, lastCamera, frames = 0, thickPreviewCalls = 0;
        const render = WebGLSceneRenderer.prototype.render;
        WebGLSceneRenderer.prototype.render = function(project, selection, camera) {
          if (this.canvas.id === 'sceneCanvas') { renderer = this; lastCamera = camera; frames++; }
          return render.call(this, project, selection, camera);
        };
        const draw = WebGLSceneRenderer.prototype.drawVertices;
        WebGLSceneRenderer.prototype.drawVertices = function(vertices, primitive, matrix, options) {
          if (this.canvas.id === 'sceneCanvas' && lastCamera?.editorOverlayLines?.some(line => line.width === 2)
            && primitive === this.gl.TRIANGLES && vertices.length === lastCamera.editorOverlayLines.length * 6 * 12) thickPreviewCalls++;
          return draw.call(this, vertices, primitive, matrix, options);
        };
        const scene = $('#sceneCanvas'); scene.focus();
        scene.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }));
        assert(state.project.elements.length === 1, 'create cube');
        $('[data-action="createTexture"]').click(); $('#textureCreateType').value = 'solid';
        $('#textureCreateWidth').value = '32'; $('#textureCreateHeight').value = '32'; $('#textureCreateColor').value = '#444444';
        $('#textureCreateForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await until(() => state.textureAssets.length === 1 && $('#textureCanvas').width === 32, 'texture');
        const asset = state.textureAssets[0], cube = state.project.elements[0];
        cube.faces = Object.fromEntries(['north', 'south', 'east', 'west', 'up', 'down'].map(name =>
          [name, { texture: asset._uid, uv: [0, 0, 32, 32] }]));
        cube.uvMode = 'face'; state.paintBrushSize = 4; state.paintBrushShape = 'square'; state.paintBrushDepth = 0;
        state.paintIgnoreTransparent = false; state.alphaLock = false;
        $('.mode-tab[data-mode="paint"]').click(); $('[data-tool="brush"]').click(); await wait(200);
        const texture = $('#textureCanvas'), preview = $('#texturePreview');
        const before = JSON.stringify(state.textureAssets), history = state.history.length;
        const pointer = (target, type, x, y, extra = {}) => target.dispatchEvent(new PointerEvent(type,
          { bubbles: true, clientX: x, clientY: y, pointerId: 11, buttons: 0, ...extra }));
        const box = texture.getBoundingClientRect(), textureX = box.left + 16.2 * box.width / 32, textureY = box.top + 16.2 * box.height / 32;
        texture.style.display = 'none';
        pointer(preview, 'pointerenter', textureX, textureY); await wait(50);
        assert($('#textureBrushCursor').hidden, 'preview waits for texture readiness');
        texture.style.display = '';
        window.dispatchEvent(new Event('cubebricks:texture-change'));
        await until(() => !$('#textureBrushCursor').hidden && $('#textureBrushCursor path'), '2D white footprint');
        const path = $('#textureBrushCursor path'), points = path.getAttribute('d').match(/-?\\d+(?:\\.\\d+)?/g).map(Number);
        const origin = preview.getBoundingClientRect().left + preview.clientLeft;
        assert(path.getAttribute('stroke') === 'white', 'white 2D contour');
        assert(path.getAttribute('stroke-width') === '2', '2D contour is twice as thick');
        assert(Math.abs(Math.min(...points.filter((_, i) => i % 2 === 0)) - (box.left + 15 * box.width / 32 - origin)) < .01, 'even footprint aligns to texels');
        pointer(preview, 'pointerleave', textureX, textureY); await wait(50);
        assert($('#textureBrushCursor').hidden && preview.style.cursor === '', '2D contour clears on leave');
        const center = renderer.projectPoint([0, 1, -1]), bounds = scene.getBoundingClientRect();
        const x = bounds.left + center.x, y = bounds.top + center.y;
        assert(renderer.pickDetailed(state.project, center.x, center.y, true)?.faceName, 'model under hover');
        const { layerRasterCache } = await import('./common/core/texture-features.js');
        const coldLayer = { uid: 'cold-hover-layer', source: asset.source };
        asset.layers = [coldLayer]; asset.activeLayerUid = coldLayer.uid;
        layerRasterCache.delete(coldLayer.uid);
        pointer(scene, 'pointerenter', x, y);
        await until(() => lastCamera.editorOverlayLines?.length > 0, '3D white footprint');
        assert(lastCamera.editorOverlayLines.every(line => line.color.every(channel => channel === 1)), 'white 3D contour');
        assert(lastCamera.editorOverlayLines.every(line => line.width === 2), '3D contour uses two-pixel quads');
        assert(thickPreviewCalls > 0, 'thick contour reaches WebGL as triangles rather than unsupported wide GL_LINES');
        assert(!layerRasterCache.has(coldLayer.uid), 'first 3D hover does not require a paint raster');
        delete asset.layers; delete asset.activeLayerUid;
        const count = lastCamera.editorOverlayLines.length;
        assert(count === 16, '4x4 brush draws its pixel boundary');
        await wait(200); const idleFrames = frames; await wait(400);
        assert(frames === idleFrames, 'stationary brush has no idle render loop');
        pointer(scene, 'pointermove', x, y, { ctrlKey: true });
        await until(() => lastCamera.editorOverlayLines?.length > 0 && lastCamera.editorOverlayLines.length !== count, 'screen-space footprint');
        const leaveFrames = frames;
        pointer(scene, 'pointerleave', x, y); await wait(300);
        assert(!lastCamera.editorOverlayLines.length, '3D contour clears on leave: ' + JSON.stringify({ before: leaveFrames, frames, lines: lastCamera.editorOverlayLines.length, drag: state.dragging?.type }));
        assert(state.history.length === history && JSON.stringify(state.textureAssets) === before, 'hover leaves pixels and history untouched');
        pointer(scene, 'pointermove', x, y); await wait(75);
        $('.mode-tab[data-mode="edit"]').click(); await wait(100);
        assert(!lastCamera.editorOverlayLines.length, 'contour clears when changing mode');
        const { Cube, CubeBricksProject } = await import('./model.js');
        const { buildCameraState, transform, cross, normalize, subtract } = await import('./render/viewport-math.js');
        const angleCanvas = document.createElement('canvas');
        angleCanvas.style.cssText = 'position:fixed;left:0;top:0;width:256px;height:256px'; document.body.append(angleCanvas);
        const angleRenderer = new WebGLSceneRenderer(angleCanvas), empty = new CubeBricksProject({ formatId: 'bedrock_entity' });
        const line = { start: [-1, 0, 0], end: [1, 1, 0], color: [1, 1, 1, 1], normal: [0, 0, 1], width: 2 };
        let options, angleCases = 0;
        const whitePixels = () => {
          const image = angleRenderer.captureImageCanvas(), rgba = image.getContext('2d').getImageData(0, 0, image.width, image.height).data;
          const result = [], sx = image.width / 256, sy = image.height / 256;
          for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
            const index = (y * image.width + x) * 4;
            if (rgba[index] > 230 && rgba[index + 1] > 230 && rgba[index + 2] > 230 && rgba[index + 3] > 10)
              result.push([(x + .5) / sx, (y + .5) / sy]);
          }
          return result;
        };
        for (const projection of ['perspective', 'orthographic']) for (const delta of [-.001, -.0001, 0, .0001, .001]) {
          options = { ...state, mode: 'paint', selectedUids: new Set(), selectedUvFaces: new Set(), selectedGenerated: null,
            grid: false, wire: false, playerReference: false, modifierResultGhost: false, paintPixelGrid: false,
            renderMode: 'solid', projection, zoom: 1, yaw: Math.PI / 2 + delta, pitch: .2, panX: 0, panY: 0,
            target: [0, 0, 0], editorOverlayLines: [line] };
          angleRenderer.render(empty, null, options);
          const a = angleRenderer.projectPoint(line.start), b = angleRenderer.projectPoint(line.end), pixels = whitePixels();
          assert(pixels.length > 0, 'a grazing brush line remains visible');
          assert(pixels.every(([x, y]) => x >= Math.min(a.x, b.x) - 3 && x <= Math.max(a.x, b.x) + 3
            && y >= Math.min(a.y, b.y) - 3 && y <= Math.max(a.y, b.y) + 3), 'GPU preview never expands outside its two-pixel band');
          angleCases++;
        }
        const frame = angleRenderer.getCameraFrame(), middle = frame.eye.map((n, i) => (n + frame.target[i]) / 2);
        const blocker = new Cube({ position: middle.map(n => n - 4), size: [8, 8, 8], color: '#202020' });
        angleRenderer.render(new CubeBricksProject({ formatId: 'bedrock_entity', elements: [blocker] }), null, options);
        assert(whitePixels().length === 0, 'grazing fallback still respects an opaque object in front');
        let seed = 29, offAxisCases = 0, visibleCases = 0;
        const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
        for (let index = 0; index < 200; index++) {
          options = { ...options, projection: index % 4 ? 'perspective' : 'orthographic',
            zoom: 2 ** (random() * 8 - 2), yaw: random() * 7, pitch: random() * 3 - 1.5,
            panX: random() * 600 - 300, panY: random() * 600 - 300,
            target: [random() * 32, random() * 32, random() * 32] };
          const camera = buildCameraState(options, 1, 256, 256);
          const depth = options.projection === 'perspective' ? 2 ** (random() * 9 - 8) : 4096;
          const extent = options.projection === 'perspective' ? .05 + depth : 8 / options.zoom;
          const offsetX = (random() - .5) * extent, offsetY = (random() - .5) * extent;
          const start = camera.eye.map((n, axis) => n + camera.forward[axis] * depth
            + camera.right[axis] * offsetX + camera.up[axis] * offsetY);
          const end = start.map(n => n + (random() - .5) * extent * 2);
          const normal = normalize(cross(subtract(end, start), [random() - .5, random() - .5, random() - .5]));
          options.editorOverlayLines = [{ start, end, normal, width: 2, color: [1, 1, 1, 1] }];
          angleRenderer.render(empty, null, options);
          const pixels = whitePixels();
          const [p, q] = [start, end].map(point => {
            const clip = transform(camera.matrix, [...point, 1]);
            return [(clip[0] + clip[3]) * 128, (clip[3] - clip[1]) * 128, clip[3]];
          });
          const equation = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
          const length = Math.hypot(equation[0], equation[1]);
          assert(pixels.every(([x, y]) => Math.abs((equation[0] * x + equation[1] * y + equation[2]) / length) < 2),
            'off-centre, near-camera GPU pixels stay inside the two-pixel contour');
          const cssArea = pixels.length * 256 * 256 / (angleCanvas.width * angleCanvas.height);
          assert(cssArea < 1600, 'a contour never becomes a large filled white face');
          if (pixels.length) visibleCases++;
          offAxisCases++;
        }
        assert(visibleCases > 40, 'the GPU sweep actually exercises visible clipped contours');
        // The helper flag must be reset for ordinary model triangles in the
        // next frame, not leak clip-space coordinates into model rendering.
        options = { ...options, projection: 'perspective', zoom: 1, yaw: .5, pitch: .3,
          panX: 0, panY: 0, target: [0, 0, 0], editorOverlayLines: [] };
        angleRenderer.render(new CubeBricksProject({ formatId: 'bedrock_entity', elements: [
          new Cube({ position: [-4, -4, -4], size: [8, 8, 8], color: '#ffffff' })] }), null, options);
        assert(whitePixels().length > 0, 'model rendering remains valid after the clip-space helper pass');
        angleCanvas.remove();
        $('.mode-tab[data-mode="paint"]').click(); $('[data-tool="brush"]').click(); await wait(120);
        // Synthetic pen events have no OS pointer to capture. Keep the real
        // paint/menu handlers, but emulate capture as in the stroke fixtures.
        for (const target of [preview, scene]) { target.setPointerCapture = () => {}; target.hasPointerCapture = () => false; }
        const { pendingPaintCommit } = await import('./paint/commit-order.js');
        for (const target of [preview, scene]) {
          const rectangle = texture.getBoundingClientRect();
          const p = target === preview ? [rectangle.left + rectangle.width / 2, rectangle.top + rectangle.height / 2] : [x, y];
          pointer(target, 'pointerdown', ...p, { pointerType: 'pen', button: 0, buttons: 1 });
          await wait(40);
          const penDrag = state.dragging;
          const menu = new PointerEvent('contextmenu', { bubbles: true, cancelable: true, pointerType: 'pen', pointerId: 11, button: 2, clientX: p[0], clientY: p[1] });
          const delivered = target.dispatchEvent(menu);
          assert(!delivered && $('#contextMenu').hidden, 'pen hold does not reach either paint menu: ' + JSON.stringify({target:target.id, mode:state.mode, delivered, hidden:$('#contextMenu').hidden, prevented:menu.defaultPrevented}));
          pointer(target, 'pointerup', ...p, { pointerType: 'touch', pointerId: 99 });
          if (target === scene) assert(penDrag && state.dragging === penDrag, 'a palm lift cannot terminate the pen stroke');
          pointer(target, 'pointerup', ...p, { pointerType: 'pen', button: 0 });
          await pendingPaintCommit(state.project);
          const delayed = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: p[0], clientY: p[1] });
          assert(!target.dispatchEvent(delayed) && $('#contextMenu').hidden, 'post-contact legacy menu is suppressed');
        }
        pointer(preview, 'pointerdown', textureX, textureY, { pointerType: 'mouse', button: 2, buttons: 2 });
        pointer(preview, 'pointerup', textureX, textureY, { pointerType: 'mouse', button: 2 });
        preview.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: textureX, clientY: textureY }));
        assert(!$('#contextMenu').hidden, 'intentional mouse right click still opens the texture menu');
        $('.mode-tab[data-mode="edit"]').click();
        state.blockbenchControls = false;
        const sceneRect = scene.getBoundingClientRect();
        const blank = [sceneRect.left + 45, sceneRect.top + 85];
        assert(!renderer.pickDetailed(state.project, 45, 85), 'pen navigation fixture begins on blank canvas');
        const pen = (type, point = blank, target = scene) => pointer(target, type, ...point, {
          pointerType: 'pen', button: 0, buttons: type === 'pointerup' ? 0 : 1
        });
        const moved = [blank[0] + 40, blank[1] + 21];
        const yaw = state.yaw;
        pen('pointerdown');
        assert(state.dragging?.type === 'selection-box', 'a single pen press uses the existing tool');
        pen('pointerup');
        pen('pointerdown');
        assert(state.dragging?.type === 'orbit', 'a second blank pen press begins orbit without waiting for release');
        pen('pointermove', moved);
        assert(state.yaw !== yaw, 'pen drag changes the view angle');
        pointer(scene, 'pointerup', ...moved, { pointerType: 'touch', pointerId: 99 });
        assert(state.dragging?.type === 'orbit', 'an unrelated touch cannot end the pen orbit');
        pen('pointerup', moved);
        assert(!state.dragging, 'pen lift ends orbit');

        const space = (type) => scene.dispatchEvent(new KeyboardEvent(type, { key: ' ', code: 'Space', bubbles: true }));
        const target = [...state.target], angle = state.yaw;
        space('keydown');
        pen('pointerdown', blank, $('#transformGizmo'));
        assert(state.dragging?.type === 'pan', 'pen plus Space takes priority over the gizmo');
        pen('pointermove', moved);
        assert(state.target.some((value, index) => value !== target[index]) && state.yaw === angle, 'Space + pen only pans');
        pen('pointerup', moved);
        for (let tap = 0; tap < 2; tap++) {
          pointer(scene, 'pointerdown', ...blank, { pointerType: 'mouse', button: 0, buttons: 1 });
          assert(state.dragging?.type === 'selection-box', 'pen navigation gestures do not claim mouse presses');
          pointer(scene, 'pointerup', ...blank, { pointerType: 'mouse', button: 0 });
        }
        space('keyup');
        pen('pointerdown');
        assert(state.dragging?.type === 'selection-box', 'releasing Space restores pen tool interaction');
        pen('pointerup');
        return { penContextMenus: true, penPointerOwnership: true, penNavigation: true, twoDimensional: true, threeDimensional: true, screenSpace: true, readOnly: true, idle: true,
          grazingAngles: angleCases, offAxisCases, visibleCases, occlusion: true };
      })()`);
      const { debugger: input } = window.webContents;
      const evaluate = (source) => window.webContents.executeJavaScript(source);
      const inspect = (source) => evaluate(`import('./editor/state.js').then(({ state }) => (${source}))`);
      input.attach('1.3');
      const pen = (type, { x, y }, buttons) =>
        input.sendCommand('Input.dispatchMouseEvent', {
          type, x, y, buttons, pointerType: 'pen',
          button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1
        });
      await evaluate(`document.querySelector('[data-action="addCube"]').click()`);
      const handlePoint = (selector) =>
        evaluate(`(() => {
          const hit = document.querySelector(${JSON.stringify(`#transformGizmo ${selector}`)});
          const rect = hit.getBoundingClientRect();
          return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
        })()`);
      const axisHandle = '[data-kind="axis"][data-axis="1"] .gizmo-hit-point';
      const unrelatedPenEvents = ({ x, y }) => evaluate(`(() => {
        const gizmo = document.querySelector('#transformGizmo');
        const send = (type, init) => gizmo.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, ...init
        }));
        send('pointermove', { pointerType: 'touch', pointerId: 99, clientY: ${y} - 65 });
        send('pointerup', { pointerType: 'touch', pointerId: 99 });
        const heldMenu = send('contextmenu', { pointerType: 'pen', button: 2 });
        return { heldMenu, hidden: document.querySelector('#contextMenu').hidden };
      })()`);
      const assert = require('node:assert/strict');
      const cubeValue = (property) => inspect(`state.project.getNode(state.selectedUid).${property}`);
      for (let attempt = 0; attempt < 2; attempt++) {
        const from = await handlePoint(axisHandle);
        const to = { x: from.x, y: from.y + 55 };
        const before = await cubeValue('position');
        await pen('mousePressed', from, 1);
        assert.equal(await inspect('state.dragging?.type'), 'transform', 'pen press starts the actual gizmo drag');
        const pointerId = await inspect('state.dragging.pointerId');
        if (attempt === 0) {
          const menu = await unrelatedPenEvents(from);
          assert.equal(await inspect('state.dragging?.pointerId'), pointerId, 'a palm lift cannot end a pen drag');
          assert.deepEqual(await cubeValue('position'), before, 'a palm move cannot move the gizmo');
          assert.deepEqual(menu, { heldMenu: false, hidden: true }, 'a pen hold cannot open a viewport menu during a drag');
        }
        await pen('mouseMoved', to, 1);
        if (attempt === 1) {
          await evaluate(`document.querySelector('#transformGizmo').releasePointerCapture(${pointerId})`);
          await pen('mouseMoved', { x: to.x, y: to.y + 30 }, 1);
          assert.equal(await inspect('state.dragging'), null, 'loss of capture clears the drag even away from the handle');
        }
        await pen('mouseReleased', to, 0);
        assert.equal(await inspect('state.dragging'), null, 'the pen drag is finished');
        assert.notDeepEqual(await cubeValue('position'), before, 'each consecutive pen drag moves the selected cube');
      }
      for (const [tool, property, handle] of [
        ['resize', 'size', axisHandle],
        ['rotate', 'rotation', '[data-kind="rotate"][data-axis="2"] .rotate-handle-hit']
      ]) {
        await evaluate(`document.querySelector('[data-tool="${tool}"]').click()`);
        const from = await handlePoint(handle);
        const center = await inspect(`(() => {
          const rect = document.querySelector('#transformGizmo').getBoundingClientRect();
          return { x: rect.left + state.gizmoCenter.x, y: rect.top + state.gizmoCenter.y };
        })()`);
        const dx = from.x - center.x, dy = from.y - center.y;
        const to = tool === 'resize'
          ? { x: Math.round(from.x + dx / 2), y: Math.round(from.y + dy / 2) }
          : { x: Math.round(center.x - dy), y: Math.round(center.y + dx) };
        const before = await cubeValue(property);
        await pen('mousePressed', from, 1);
        assert.equal(await inspect('state.dragging?.tool'), tool, `pen press starts the ${tool} handle`);
        await pen('mouseMoved', to, 1);
        await pen('mouseReleased', to, 0);
        assert.equal(await inspect('state.dragging'), null);
        assert.notDeepEqual(await cubeValue(property), before, `the pen ${tool} drag changes the cube`);
      }
      if (failures.length) throw Error(failures.join('\n'));
      result.penGizmoDragging = true;
      console.log('Brush preview browser:', JSON.stringify(result));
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
