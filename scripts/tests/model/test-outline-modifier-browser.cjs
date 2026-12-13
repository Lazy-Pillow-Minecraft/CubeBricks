const path = require('node:path');
const { spawnSync } = require('node:child_process');

if (!process.versions.electron) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(require('electron'), ['--no-sandbox', __filename], {
    env,
    stdio: 'inherit',
    windowsHide: true,
    timeout: 40000
  });
  if (run.error) console.error(run.error);
  process.exit(run.status ?? 1);
}

const { app, BrowserWindow } = require('electron');
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
app
  .whenReady()
  .then(async () => {
    const window = new BrowserWindow({
      show: false,
      width: 1280,
      height: 900,
      webPreferences: { offscreen: true, backgroundThrottling: false, partition: 'outline-test' }
    });
    await window.loadFile(path.resolve('src/index.html'));
    await window.webContents.executeJavaScript(`(async () => {
    const $ = (selector) => document.querySelector(selector);
    const check = (value, label) => { if (!value) throw Error(label); };
    const until = async (condition) => {
      for (let attempt = 0; attempt < 120; attempt++) {
        if (condition()) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw Error('Outline editor did not finish updating');
    };
    await until(() => !$('#startupCover'));
    $('[data-home-format="bedrock_entity"]').click();
    $('#newModelProjectForm').requestSubmit();
    await until(() => !document.body.classList.contains('project-home-active'));
    $('[data-action="addCube"]').click();
    $('[data-inspector-page="modifiers"]').click();
    const menu = $('[data-modifier-add-type]');
    menu.value = 'outline';
    menu.dispatchEvent(new Event('change', { bubbles: true }));
    $('[data-action="addModifier"]').click();
    await until(() => $('[data-modifier-field="thickness"]')?.classList.contains('numeric-control'));
    const thickness = $('[data-modifier-field="thickness"]');
    thickness.value = '0.5';
    thickness.dispatchEvent(new Event('input', { bubbles: true }));
    const { state } = await import('./editor/state.js');
    const owner = state.project.getNode(state.selectedUid);
    const modifier = owner.modifiers.find((entry) => entry.type === 'outline');
    check(modifier?.thickness === 0.5, 'thickness edits update the modifier live');
    owner.color = '#f0b040';
    const { WebGLSceneRenderer } = await import('./render/webgl-renderer.js');
    const renderer = new WebGLSceneRenderer(document.createElement('canvas'));
    const camera = {
      mode: 'edit', projection: 'orthographic', yaw: 0, pitch: 0, zoom: 1,
      target: owner.position.map((value, axis) => value + owner.size[axis] / 2),
      panX: 0, panY: 0, grid: false, wire: false, renderMode: 'solid', captureModelOnly: true,
      captureWidth: 320, captureHeight: 320, capturePixelWidth: 320, capturePixelHeight: 320,
      cubeBirthMs: 0, cubeDeathMs: 0
    };
    const pixels = () => {
      renderer.render(state.project, null, camera);
      const image = renderer.captureImageCanvas();
      return image.getContext('2d').getImageData(0, 0, image.width, image.height).data;
    };
    const before = pixels();
    const center = (320 * 160 + 160) * 4;
    check(before[center] > 160, 'negative hull leaves the original cube visible at its center: ' +
      JSON.stringify({ pixel: [...before.slice(center, center + 4)], position: owner.position, size: owner.size,
        captures: before.length, cache: renderer.outlineCache?.entries.length, viewport: renderer.lastViewport }));
    let border = 0;
    for (let i = 0; i < before.length; i += 4) if (before[i] === 23 && before[i + 1] === 20 && before[i + 2] === 28 && before[i + 3] > 200) border++;
    check(border > 100, 'the outline is visible in the viewport with project backface culling disabled');
    $('[data-modifier-bake="' + modifier.uid + '"]').click();
    check(state.project.getNode(state.selectedUid)?.outlineShell, 'the modifier card bakes a selectable Cube');
    renderer.invalidateGeometry();
    const after = pixels();
    const firstChange = before.findIndex((value, index) => value !== after[index]);
    check(firstChange === -1, 'baking preserves viewport pixels: ' + JSON.stringify({ firstChange,
      before: [...before.slice(firstChange, firstChange + 4)], after: [...after.slice(firstChange, firstChange + 4)],
      cachedCount: renderer.outlineCache.entries.length, baked: state.project.getNode(state.selectedUid) }));
    check(renderer.gl.getError() === renderer.gl.NO_ERROR, 'no WebGL errors');
  })()`);
    window.destroy();
    console.log('Outline browser: modifier card, live thickness, silhouette pixels and baked preview passed.');
    app.exit(0);
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
