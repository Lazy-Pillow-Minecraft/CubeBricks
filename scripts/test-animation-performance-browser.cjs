const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');

async function runChecks() {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const deadline = performance.now() + 12000;
  while (document.querySelector('#startupCover') && performance.now() < deadline) await wait(25);
  const { Cube, Group, CubeBricksProject } = await import('./model.js');
  const { WebGLSceneRenderer } = await import('./render/webgl-renderer.js');
  const { setGroupAnimationPose } = await import('./animation/model.js');
  const { createAnimationTimeline } = await import('./animation/timeline-view.js');
  const { state } = await import('./editor/state.js');
  const canvas = document.createElement('canvas'); canvas.style.cssText = 'position:fixed;width:256px;height:256px;left:0;top:0'; document.body.append(canvas);
  const renderer = new WebGLSceneRenderer(canvas), elements = [], groups = [];
  for (let i = 0; i < 96; i++) {
    const position = [(i % 12) * 2 - 12, Math.floor(i / 12) * 2, 0];
    const cube = new Cube({ uid: `cube${i}`, position, size: [1.5, 1.5, 1.5] }); elements.push(cube);
    groups.push(new Group({ uid: `group${i}`, pivot: position.map(value => value + .75), children: [cube.uid] }));
  }
  const project = new CubeBricksProject({ formatId: 'bedrock_entity', elements, groups, outliner: groups.map(group => group.uid), renderType: 'solid' });
  const camera = { ...state, projection: 'orthographic', renderMode: 'solid', captureModelOnly: true, selectedUids: new Set() };
  renderer.render(project, null, { ...camera, mode: 'edit' });
  const readyUntil = performance.now() + 5000;
  while (!renderer.animationMeshes?.ready(project, renderer.staticCache) && performance.now() < readyUntil) await wait(10);
  const cache = renderer.animationMeshes;
  if (!cache?.ready(project, renderer.staticCache) || !cache.batches.length) throw Error('Matrix palette cache did not initialize');
  project.groups.forEach((group, i) => setGroupAnimationPose(group, { position: [.25, 0, 0], rotation: [0, i % 4 * 13, 0], scale: [i % 3 ? 1 : -1, 1.2, .75] }));
  let calls = 0, uploads = 0;
  const draw = renderer.drawBuffer.bind(renderer), upload = renderer.uploadBuffer.bind(renderer);
  renderer.drawBuffer = (...args) => { calls++; return draw(...args); };
  renderer.uploadBuffer = (...args) => { uploads++; return upload(...args); };
  const pixels = () => {
    const gl = renderer.gl, data = new Uint8Array(canvas.width * canvas.height * 4);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, data); return data;
  };
  const checks = {}, comparisons = [];
  for (const mode of ['solid', 'normal', 'wireframe', 'textured', 'selected', 'culled']) {
    project.cullFaces = mode === 'culled';
    const options = { ...camera, mode: 'animate', renderMode: ['selected', 'culled'].includes(mode) ? 'solid' : mode,
      captureModelOnly: mode !== 'selected', grid: false,
      selectedUids: mode === 'selected' ? new Set(['group0', 'group95']) : new Set() };
    calls = 0; renderer.render(project, null, options); const actual = pixels(), batchCalls = calls;
    const batches = cache.batches; cache.batches = [];
    calls = 0; renderer.render(project, null, options); const expected = pixels(), ordinaryCalls = calls;
    cache.batches = batches;
    let difference = 0, visible = 0;
    for (let i = 0; i < actual.length; i++) { if (actual[i] !== expected[i]) difference++; if (i % 4 === 3 && actual[i]) visible++; }
    checks[`palette-${mode}`] = difference === 0 && visible > 100 && (mode === 'culled' ? batchCalls <= ordinaryCalls : batchCalls < ordinaryCalls / 4);
    comparisons.push({ mode, difference, visible, batchCalls, ordinaryCalls });
  }
  checks.noPlaybackVertexUploads = uploads === 0;
  project.renderType = 'translucent';
  let paletteDraws = 0;
  renderer.drawBuffer = (...args) => { if (args[4]?.animationBatch) paletteDraws++; return draw(...args); };
  renderer.render(project, null, { ...camera, mode: 'animate', renderMode: 'textured' });
  checks.translucentKeepsSurfaceOrder = paletteDraws === 0;
  canvas.remove();

  const host = document.createElement('div'); host.className = 'animation-timeline';
  host.style.cssText = 'position:fixed;left:0;top:0;width:800px;height:160px'; document.body.append(host);
  const timelineState = { timelineFrame: 0, selectedUids: new Set(), selectedAnimationKeys: [] };
  const timeline = createAnimationTimeline({ state: timelineState, $: () => host, escapeHtml: value => value });
  const rows = Array.from({ length: 500 }, (_, i) => ({ node: { uid: `row${i}`, name: `row${i}` } }));
  const clip = { uid: 'stress', length: 200, tracks: Object.fromEntries(rows.map(({ node }) => [node.uid,
    { position: Array.from({ length: 200 }, (_, frame) => ({ frame, value: [0, 0, 0] })) }])) };
  timeline.render(clip, rows);
  checks.virtualizedRows = host.querySelectorAll('[data-animation-bone]').length < 15;
  checks.virtualizedKeys = host.querySelectorAll('[data-animation-key]').length < 700;
  host.scrollLeft = 180 * 18; host.scrollTop = 495 * 32; host.dispatchEvent(new Event('scroll'));
  checks.scrolledWindow = Boolean(host.querySelector('[data-animation-bone="row499"]'))
    && Boolean(host.querySelector('[data-animation-key="195"]')) && !host.querySelector('[data-animation-bone="row0"]');
  host.remove();
  return { checks, comparisons };
}

const directory = path.resolve(process.env.CUBEBRICKS_ANIMATION_PERFORMANCE_PROFILE
  || require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-animation-performance-')));
if (path.dirname(directory) !== path.resolve(os.tmpdir()) || !path.basename(directory).startsWith('cubebricks-animation-performance-')) throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_ANIMATION_PERFORMANCE_PROFILE: directory }; delete env.ELECTRON_RUN_AS_NODE;
  const child = require('node:child_process').spawn(require('electron'), ['--no-sandbox', __filename], { env, windowsHide: true, stdio: 'inherit' });
  child.once('error', error => { console.error(error); process.exitCode = 1; });
  child.once('exit', async code => { await fs.rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); process.exitCode = code ?? 1; });
} else {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', directory); app.setPath('sessionData', directory); app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  const timer = setTimeout(() => { console.error('Animation optimization browser test timed out'); app.exit(1); }, 30000);
  app.whenReady().then(async () => {
    const window = new BrowserWindow({ show: false, width: 1200, height: 800, webPreferences: { backgroundThrottling: false } });
    await window.loadFile(path.resolve('src/index.html'));
    const result = await window.webContents.executeJavaScript(`(${runChecks.toString()})()`);
    console.log(JSON.stringify(result)); clearTimeout(timer);
    app.exit(Object.values(result.checks).every(Boolean) ? 0 : 1);
  }).catch(error => { clearTimeout(timer); console.error(error); app.exit(1); });
}
