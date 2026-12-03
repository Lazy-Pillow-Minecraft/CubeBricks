const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');

async function runChecks() {
  const $ = (s) => document.querySelector(s),
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const until = performance.now() + 12000;
  while ($('#startupCover') && performance.now() < until) await wait(30);
  $('[data-home-format="bedrock_entity"]').click();
  $('#newModelProjectForm').requestSubmit();
  await wait(150);
  const { state } = await import('./editor/state.js');
  const { Cube, Group, Locator, CubeBricksProject } = await import('./model.js');
  const { WebGLSceneRenderer } = await import('./render/webgl-renderer.js');
  const { BedrockParticleSystem } = await import('./particles/system.js');
  const { loadVanillaParticles } = await import('./particles/resources.js');
  const { createAnimationAssets } = await import('./animation/io/assets-controller.js');
  const { normalizeAnimations } = await import('./animation/model.js');
  const vanilla = await loadVanillaParticles();
  const cube = new Cube({ uid: 'particle-cube', position: [-1, 0, -1], size: [2, 2, 2] });
  const locator = new Locator({ uid: 'particle-locator', name: 'tip', position: [0, 8, 0] });
  const group = new Group({ uid: 'particle-bone', name: 'body', children: [cube.uid, locator.uid] });
  const effect = {
    particle_effect: {
      description: {
        identifier: 'test:red',
        basic_render_parameters: { texture: 'textures/particle/pixel', material: 'particles_blend' }
      },
      components: {
        'minecraft:emitter_rate_instant': { num_particles: 1 },
        'minecraft:emitter_lifetime_once': { active_time: 0 },
        'minecraft:particle_lifetime_expression': { max_lifetime: 5 },
        'minecraft:particle_appearance_billboard': { size: [0.2, 0.2], facing_camera_mode: 'lookat_xyz' },
        'minecraft:particle_appearance_tinting': { color: [1, 0, 0, 1] }
      }
    }
  };
  state.project = new CubeBricksProject({
    formatId: 'bedrock_entity',
    elements: [cube, locator],
    groups: [group],
    outliner: [group.uid],
    formatData: { particleResources: { effects: { 'test:red': effect }, aliases: { puff: 'test:red' } } },
    animations: normalizeAnimations([
      {
        uid: 'particles',
        name: 'particles',
        fps: 24,
        length: 48,
        native: {
          animation: {
            particle_effects: {
              0: { effect: 'puff', locator: 'tip' },
              0.5: { effect: 'minecraft:basic_flame_particle', locator: 'tip' }
            }
          }
        }
      }
    ])
  });
  state.selectedUid = null;
  state.selectedUids = new Set();
  state.activeAnimationUid = 'particles';
  state.timelineFrame = 0;
  let renderer;
  const draw = WebGLSceneRenderer.prototype.drawBuffer;
  WebGLSceneRenderer.prototype.drawBuffer = function (...args) {
    if (this.canvas === $('#sceneCanvas')) renderer = this;
    return draw.apply(this, args);
  };
  $('.mode-tab[data-mode="animate"]').click();
  await wait(700);
  const checks = {
    libraryLoaded: Object.keys(vanilla.effects).length === 192,
    nativeEventCreatesParticle: renderer.particlePreview.system.particleCount === 1,
    attachedAtLocator: [...renderer.particlePreview.particles()][0].position[1] === 0.5,
    renderedInMainScene: Boolean(renderer.particleRenderer?.textures.size),
    noManagementUI: !document.querySelector('[data-panel="particles"]')
  };
  const textureLoads = await Promise.all(
    [...new Set(Object.values(vanilla.textures))].map(async (path) => {
      const image = new Image();
      image.src = new URL(`./assets/bedrock-particles/${path}`, location.href).href;
      try {
        await image.decode();
        return image.width > 0 && image.height > 0;
      } catch {
        return false;
      }
    })
  );
  checks.allBundledTexturesDecode = textureLoads.length === 36 && textureLoads.every(Boolean);
  const before = JSON.stringify(state.project);
  const preview = renderer.particlePreview;
  preview.update({ project: state.project, clip: state.project.animations[0], frame: 18, revision: 30, budget: 1000 });
  checks.manualVanillaEventEmits = preview.system.particleCount === 2;
  const after = JSON.stringify(state.project);
  checks.previewDoesNotChangeProject = before === after;

  // Test actual transparent framebuffer pixels and every orientation against the
  // same shader/depth path used by animation. No visible application control.
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'width:256px;height:256px;position:fixed;left:0;top:0';
  document.body.append(canvas);
  const r = new WebGLSceneRenderer(canvas),
    s = new BedrockParticleSystem({ resolve: () => effect });
  s.spawn('test:red', {
    frame: {
      position: [0, 0.5, 0],
      basis: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1]
      ]
    }
  });
  const texture = new URL('./assets/bedrock-particles/textures/particle/pixel.png', location.href).href;
  const particles = { system: s, particles: () => s.visibleParticles(), texture: () => texture, onReady: () => {} };
  r.particlePreview = particles;
  const camera = {
    ...state,
    mode: 'animate',
    projection: 'perspective',
    yaw: 0.5,
    pitch: 0.3,
    zoom: 1.5,
    panX: 0,
    panY: 0,
    target: [0, 8, 0],
    selectedUids: new Set(),
    captureModelOnly: true,
    renderMode: 'textured',
    cubeBirthMs: 0,
    cubeDeathMs: 0
  };
  const empty = new CubeBricksProject({
    formatId: 'bedrock_entity',
    groups: [new Group({ uid: 'empty', children: [] })],
    outliner: ['empty']
  });
  r.render(empty, null, camera);
  await wait(350);
  r.render(empty, null, camera);
  await wait(150);
  r.render(empty, null, camera);
  const pixels = new Uint8Array(canvas.width * canvas.height * 4),
    gl = r.gl;
  gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  let red = 0,
    transparent = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i] > 200 && pixels[i + 1] < 15 && pixels[i + 2] < 15 && pixels[i + 3] > 200) red++;
    if (!pixels[i + 3]) transparent++;
  }
  checks.gpuDrawsTexturedRedBillboard = red > 100;
  checks.transparentBackgroundPreserved = transparent > pixels.length / 8;
  checks.noWebglErrors = gl.getError() === gl.NO_ERROR;
  const p = s.emitters[0].particles[0];
  checks.allFacingModesRenderWithoutGlErrors = true;
  for (const mode of [
    'rotate_xyz',
    'rotate_y',
    'lookat_xyz',
    'lookat_y',
    'lookat_direction',
    'direction_x',
    'direction_y',
    'direction_z',
    'emitter_transform_xy',
    'emitter_transform_xz',
    'emitter_transform_yz'
  ]) {
    p.appearance.mode = mode;
    r.render(empty, null, camera);
    checks.allFacingModesRenderWithoutGlErrors &&= gl.getError() === gl.NO_ERROR;
  }
  const fakeInput = document.createElement('input'),
    fakeButton = document.createElement('button');
  const importedState = {
    project: new CubeBricksProject({
      formatId: 'bedrock_entity',
      groups: [group],
      elements: [cube, locator],
      outliner: [group.uid]
    })
  };
  let imports = 0;
  const assets = createAnimationAssets({
    state: importedState,
    $: (s) => (s === '#animationImportInput' ? fakeInput : fakeButton),
    activeClip: () => null,
    onImported: () => {
      imports++;
    },
    onResourcesImported: (resources) => {
      importedState.project.formatData.particleResources = resources;
    },
    toast: () => {}
  });
  assets.importDocument(effect);
  checks.resourcesCanBeImportedAlone =
    imports === 0 && Boolean(importedState.project.formatData.particleResources.effects['test:red']);
  canvas.remove();
  return { checks, red, transparent, particleIssues: preview.diagnostics() };
}

const directory = path.resolve(
  process.env.CUBEBRICKS_PARTICLE_TEST_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-particles-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-particles-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_PARTICLE_TEST_PROFILE: directory };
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
    console.error('Particle browser test timed out');
    app.exit(1);
  }, 30000);
  app
    .whenReady()
    .then(async () => {
      const window = new BrowserWindow({
        show: false,
        width: 1200,
        height: 800,
        webPreferences: { backgroundThrottling: false, offscreen: true }
      });
      await window.loadFile(path.resolve('src/index.html'));
      const result = await window.webContents.executeJavaScript(`(${runChecks.toString()})()`);
      console.log(JSON.stringify(result));
      clearTimeout(timer);
      app.exit(Object.values(result.checks).every(Boolean) ? 0 : 1);
    })
    .catch((error) => {
      clearTimeout(timer);
      console.error(error);
      app.exit(1);
    });
}
