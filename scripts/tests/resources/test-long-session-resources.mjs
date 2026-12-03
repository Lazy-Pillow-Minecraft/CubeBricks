import assert from 'node:assert/strict';
import { createFramePlayback } from '../../../src/texture/frames/frame-playback-controller.js';
import { ParticleRenderer } from '../../../src/particles/renderer.js';
import { AnimationParticlePreview } from '../../../src/particles/animation-preview.js';
import { createAnimationPoseSampler } from '../../../src/animation/preview/pose-sampler.js';
import { CubeBricksProject, Group } from '../../../src/model.js';
import { bindProjectHistoryProgress } from '../../../src/project/history-progress.js';

const saved = Object.fromEntries(
  ['document', 'window', 'Image', 'requestAnimationFrame', 'cancelAnimationFrame'].map((key) => [
    key,
    Object.getOwnPropertyDescriptor(globalThis, key)
  ])
);
try {
  const frames = new Map();
  let serial = 0;
  globalThis.requestAnimationFrame = (fn) => {
    frames.set(++serial, fn);
    return serial;
  };
  globalThis.cancelAnimationFrame = (id) => frames.delete(id);
  const element = () => ({
    children: [],
    attributes: new Map(),
    handlers: new Map(),
    style: {},
    classList: { toggle() {} },
    addEventListener(name, fn) {
      this.handlers.set(name, fn);
    },
    getAttribute(name) {
      return this.attributes.get(name);
    },
    setAttribute(name, value) {
      this.attributes.set(name, value);
    },
    replaceChildren() {
      this.children = [];
    },
    append(node) {
      this.children.push(node);
    },
    dataset: {}
  });
  globalThis.document = { createElement: element };
  const controls = new Map(
    ['Progress', 'Play', 'Position', 'PositionLabel', 'TotalLabel', 'Ticks'].map((name) => [
      '#textureFrame' + name,
      element()
    ])
  );
  let active;
  const assets = [],
    state = { textureAssets: assets, projectHomeActive: false };
  const playback = createFramePlayback({
    $: (key) => controls.get(key),
    state,
    activeTextureAsset: () => active,
    onChange() {}
  });
  for (let i = 0; i < 120; i++) {
    active = {
      _uid: 'asset_' + i,
      animation: { enabled: true, fps: 24, frames: [{ uid: 'frame_' + i, name: '', duration: 1 }] }
    };
    assets.push(active);
    controls.get('#textureFramePlay').handlers.get('click')();
    assert.equal(frames.size, 1);
    if (i % 2) active.animation.enabled = false;
    else active.animation.frames = [];
    const [id, callback] = frames.entries().next().value;
    frames.delete(id);
    callback(i * 20);
    assert.equal(frames.size, 0, 'disabled/empty texture animations cannot retain a perpetual RAF');
    assert.equal(playback.isPlaying(active), false);
  }

  const images = [],
    textures = new Set();
  globalThis.Image = class {
    constructor() {
      images.push(this);
    }
  };
  const noop = () => {};
  const gl = {
    getParameter: () => null,
    activeTexture: noop,
    bindTexture: noop,
    pixelStorei: noop,
    texImage2D: noop,
    texParameteri: noop,
    createTexture: () => {
      const texture = {};
      textures.add(texture);
      return texture;
    },
    deleteTexture: (texture) => assert.ok(textures.delete(texture), 'GPU texture released exactly once')
  };
  const renderer = new ParticleRenderer({ gl });
  for (let cycle = 0; cycle < 80; cycle++) {
    const uuid = 'project_' + cycle;
    renderer.draw({ project: { projectUuid: uuid } });
    renderer.texture('ready_' + cycle);
    images.at(-1).onload();
    renderer.texture('pending_' + cycle);
    const pending = images.at(-1),
      staleLoad = pending.onload;
    renderer.forgetProject(uuid);
    assert.equal(textures.size, 0);
    assert.equal(renderer.textures.size, 0);
    assert.equal(pending.onload, null);
    assert.equal(pending.onerror, null);
    assert.equal(pending.src, '');
    staleLoad();
    assert.equal(textures.size, 0, 'late image callbacks cannot recreate a closed project texture');
  }
  renderer.draw({ project: { projectUuid: 'cache' } });
  for (let i = 0; i < 200; i++) renderer.texture('pending_cache_' + i);
  assert.ok(renderer.textures.size <= 64);
  assert.equal(images.filter((image) => image.onload).length, 64, 'eviction also cancels pending image work');
  renderer.forgetProject('cache');
  assert.equal(images.filter((image) => image.onload).length, 0);

  const label = {},
    bar = {},
    status = { querySelector: (name) => (name === 'span' ? label : bar) };
  let reportProgress;
  const open = new Set();
  globalThis.document.getElementById = () => status;
  globalThis.window = {
    cubeBricksDesktop: {
      onProjectHistoryProgress: (handler) => {
        reportProgress = handler;
      }
    }
  };
  const progress = bindProjectHistoryProgress({ isProjectOpen: (id) => open.has(id) });
  const warn = console.warn;
  try {
    console.warn = () => {};
    for (let i = 0; i < 80; i++) {
      const journalId = 'journal_' + i;
      reportProgress({ journalId, value: 0.5, total: 2, completed: 1 });
      assert.equal(status.hidden, false, 'import progress is visible before its new tab exists');
      open.add(journalId);
      reportProgress({ journalId, error: 'failed ' + i });
      assert.ok(status.title.includes('failed ' + i));
      open.delete(journalId);
      progress.forgetProject(journalId);
      reportProgress({ journalId, error: 'late error ' + i });
      assert.equal(status.hidden, true, 'closed projects and late errors leave no retained history progress');
    }
  } finally {
    console.warn = warn;
  }

  const group = new Group({ uid: 'group', children: [] });
  const project = new CubeBricksProject({
    formatId: 'bedrock_entity',
    groups: [group],
    outliner: [group.uid],
    animations: [
      {
        uid: 'clip',
        name: 'animation.test',
        fps: 24,
        length: 24,
        tracks: { group: { position: [{ frame: 0, value: ['query.anim_time', 0, 0] }] } }
      }
    ]
  });
  const sampler = createAnimationPoseSampler(),
    clip = project.animations[0];
  sampler.sampleAll(project, clip, 0, 0);
  assert.ok(sampler.runtime);
  sampler.release();
  assert.equal(sampler.runtime, null);
  sampler.sampleAll(project, clip, 0, 0);
  assert.ok(sampler.runtime, 'released sampler can start a new session');
  const preview = new AnimationParticlePreview({ loadLibrary: async () => ({}) });
  await preview.ready;
  preview.project = project;
  preview.clip = clip;
  preview.resources = { project };
  preview.system = { project };
  preview.forgetProject('other');
  assert.equal(preview.project, project);
  preview.forgetProject(project.projectUuid);
  for (const field of ['project', 'clip', 'resources', 'system', 'cachedPoses']) assert.equal(preview[field], null);
  assert.equal(preview.sampler.runtime, null);
} finally {
  for (const [key, descriptor] of Object.entries(saved)) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
}
console.log(
  'Long sessions: 120 disabled playback clocks, 80 particle projects, 200 pending textures, late callbacks and sampler release passed.'
);
