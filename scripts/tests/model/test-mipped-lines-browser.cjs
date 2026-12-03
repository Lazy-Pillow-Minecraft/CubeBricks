const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');

async function runChecks() {
  const { Cube, Group, CubeBricksProject } = await import('./model.js');
  const { WebGLSceneRenderer } = await import('./render/webgl-renderer.js');
  const { state } = await import('./editor/state.js');
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;left:0;top:0;width:256px;height:256px';
  document.body.append(canvas);
  const renderer = new WebGLSceneRenderer(canvas),
    gl = renderer.gl;
  const project = new CubeBricksProject({
    formatId: 'bedrock_entity',
    renderType: 'solid',
    elements: [new Cube({ uid: 'c', position: [-4, 0, -4], size: [8, 8, 8] })],
    groups: [new Group({ uid: 'g', children: ['c'] })],
    outliner: ['g']
  });
  const camera = {
    ...state,
    mode: 'edit',
    projection: 'perspective',
    renderMode: 'textured',
    target: [0, 4, 0],
    selectedUids: new Set(['g']),
    grid: true,
    playerReference: false
  };
  renderer.render(project, null, camera);
  const until = performance.now() + 5000;
  while (!renderer.animationMeshes?.ready(project, renderer.staticCache) && performance.now() < until)
    await new Promise((resolve) => setTimeout(resolve, 10));
  if (!renderer.animationMeshes?.ready(project, renderer.staticCache)) throw Error('Animation mesh not ready');
  const checks = [],
    samples = [],
    lineTargets = [],
    draw = renderer.drawBuffer.bind(renderer);
  // Isolate line coverage from the deliberately different surface antialiasing.
  renderer.drawBuffer = (...args) => {
    if (args[2] !== gl.LINES) return;
    lineTargets.push({
      viewport: [...gl.getParameter(gl.VIEWPORT)],
      framebuffer: gl.getParameter(gl.FRAMEBUFFER_BINDING)
    });
    return draw(...args);
  };
  const pixels = () => {
    const data = new Uint8Array(canvas.width * canvas.height * 4);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return data;
  };
  const batches = renderer.animationMeshes.batches;
  for (const mode of ['edit', 'animate'])
    for (const palette of mode === 'edit' ? [true] : [true, false]) {
      renderer.animationMeshes.batches = palette ? batches : [];
      for (const type of ['solid', 'cutout', 'translucent'])
        for (const dpr of [1, 2])
          for (const grid of [true, false]) {
            const options = {
              ...camera,
              mode,
              grid,
              selectedUids: grid ? new Set() : new Set(['g']),
              capturePixelWidth: 256 * dpr,
              capturePixelHeight: 256 * dpr
            };
            project.renderType = type;
            renderer.render(project, null, options);
            const plain = pixels();
            project.renderType = `${type}_smooth`;
            lineTargets.length = 0;
            renderer.render(project, null, options);
            const smooth = pixels();
            let differences = 0,
              visible = 0;
            for (let i = 0; i < plain.length; i++) {
              if (plain[i] !== smooth[i]) differences++;
              if (i % 4 === 3 && smooth[i]) visible++;
            }
            const label = `${mode}/${palette ? 'palette' : 'ordinary'}/${type}/${dpr}x/${grid ? 'grid' : 'outline'}`;
            checks.push({
              label,
              equalCoverage: differences === 0 && visible > 30,
              nativeLines:
                lineTargets.length > 0 &&
                lineTargets.every((target) => target.framebuffer === null && target.viewport[2] === 256 * dpr)
            });
            samples.push({ label, differences, visible });
          }
    }
  renderer.animationMeshes.batches = batches;
  renderer.drawBuffer = draw;
  const enclosed = new CubeBricksProject({
    formatId: 'bedrock_entity',
    renderType: 'solid_smooth',
    elements: [
      new Cube({ uid: 'outer', position: [-8, -8, -8], size: [16, 16, 16] }),
      new Cube({ uid: 'inner', position: [-2, -2, -2], size: [4, 4, 4] })
    ],
    groups: [new Group({ uid: 'outside', children: ['outer'] }), new Group({ uid: 'inside', children: ['inner'] })],
    outliner: ['outside', 'inside']
  });
  const occlusionCamera = { ...camera, mode: 'edit', target: [0, 0, 0], grid: false, selectedUids: new Set() };
  renderer.render(enclosed, null, occlusionCamera);
  const readyUntil = performance.now() + 5000;
  while (!renderer.animationMeshes?.ready(enclosed, renderer.staticCache) && performance.now() < readyUntil)
    await new Promise((resolve) => setTimeout(resolve, 10));
  occlusionCamera.mode = 'animate';
  renderer.render(enclosed, null, occlusionCamera);
  const unselected = pixels();
  renderer.render(enclosed, null, { ...occlusionCamera, selectedUids: new Set(['inside']) });
  const selected = pixels();
  checks.push({
    label: 'mipped-outline-occluded-by-surfaces',
    equalCoverage: unselected.every((value, index) => value === selected[index]) && selected.some((value) => value > 0),
    nativeLines: true
  });
  if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL error');
  return { checks, samples };
}

const directory = path.resolve(
  process.env.CUBEBRICKS_MIPPED_LINES_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-mipped-lines-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-mipped-lines-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_MIPPED_LINES_PROFILE: directory };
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
    console.error('Mipped line test timed out');
    app.exit(1);
  }, 45000);
  app
    .whenReady()
    .then(async () => {
      const window = new BrowserWindow({
        show: false,
        width: 400,
        height: 400,
        webPreferences: { backgroundThrottling: false, offscreen: true }
      });
      await window.loadFile(path.resolve('src/index.html'));
      const result = await window.webContents.executeJavaScript(
        `(${runChecks.toString()})().catch(error => { throw new Error(error.stack); })`
      );
      const failed = result.checks.filter((check) => !check.equalCoverage || !check.nativeLines);
      console.log(
        JSON.stringify({
          comparisons: result.checks.length,
          failed,
          samples: failed.length ? result.samples : undefined
        })
      );
      clearTimeout(timer);
      app.exit(failed.length ? 1 : 0);
    })
    .catch((error) => {
      clearTimeout(timer);
      console.error(error);
      app.exit(1);
    });
}
