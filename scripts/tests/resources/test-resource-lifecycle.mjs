import assert from 'node:assert/strict';
import { createSaveFingerprintClient } from '../../../src/texture/save/save-fingerprint-client.js';
import { AnimationMeshCache } from '../../../src/animation/preview/mesh-cache.js';
import { createTextureAtlasController } from '../../../src/texture/atlas-controller.js';

class Worker {
  sent = [];
  terminated = 0;
  postMessage(message) {
    this.sent.push(message);
  }
  terminate() {
    this.terminated++;
  }
  reply(result = 'proof') {
    this.onmessage?.({ data: { id: this.sent.at(-1).id, result } });
  }
}
const workers = [];
const client = createSaveFingerprintClient({
  createWorker: () => {
    const worker = new Worker();
    workers.push(worker);
    return worker;
  },
  timeoutMs: 30,
  maxRequests: 3,
  maxBytes: 20
});
const a = client.fingerprint('a'),
  b = client.fingerprint('bb'),
  c = client.fingerprint('ccc');
assert.equal(workers.length, 1);
assert.equal(workers[0].sent.length, 1, 'only one image enters the worker at a time');
await assert.rejects(client.fingerprint('d'), /queue is full/);
assert.equal(client.pendingCount, 3);
workers[0].reply('a');
assert.equal(await a, 'a');
workers[0].reply('b');
assert.equal(await b, 'b');
workers[0].reply('c');
assert.equal(await c, 'c');
assert.equal(client.pendingCount, 0);
assert.equal(client.pendingBytes, 0);
const large = client.fingerprint('a'.repeat(50));
await assert.rejects(client.fingerprint('b'), /queue is full/);
workers[0].reply();
await large;
const hung = [client.fingerprint('a'), client.fingerprint('b')];
const timeoutResults = await Promise.allSettled(hung);
assert.ok(timeoutResults.every((result) => result.status === 'rejected' && /timed out/.test(result.reason.message)));
assert.equal(workers[0].terminated, 1);
assert.equal(client.pendingBytes, 0);
const replacement = client.fingerprint('new');
workers[1].reply();
await replacement;
const broken = client.fingerprint('broken');
workers[1].onmessageerror();
await assert.rejects(broken, /could not be read/);
assert.equal(client.pendingCount, 0);
client.dispose();
const throwing = createSaveFingerprintClient({
  createWorker: () => ({
    terminate() {},
    postMessage() {
      throw Error('clone failed');
    }
  })
});
await assert.rejects(throwing.fingerprint('a'), /clone failed/);
assert.equal(throwing.pendingBytes, 0);

const saved = Object.fromEntries(
  [
    'requestIdleCallback',
    'cancelIdleCallback',
    'performance',
    'document',
    'window',
    'requestAnimationFrame',
    'cancelAnimationFrame'
  ].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
);
try {
  const idle = new Map();
  let id = 0,
    clock = 0;
  globalThis.requestIdleCallback = (callback) => {
    idle.set(++id, callback);
    return id;
  };
  globalThis.cancelIdleCallback = (handle) => idle.delete(handle);
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => (clock += 5) } });
  const live = new Set(),
    gl = {
      createBuffer: () => {
        const buffer = {};
        live.add(buffer);
        return buffer;
      },
      deleteBuffer: (buffer) => {
        if (buffer) assert.ok(live.delete(buffer), 'delete each GPU buffer exactly once');
      }
    };
  const project = { elements: [{ uid: 'a' }], getParentGroup: () => null };
  const source = {
    triangleRanges: new Map(),
    edgeRanges: new Map(),
    ownerPoints: new Map([['a', Array.from({ length: 2048 }, () => [0, 0, 0])]]),
    triangles: [],
    edges: []
  };
  const renderer = { gl, staticCache: source, uploadBuffer() {} },
    cache = new AnimationMeshCache(renderer);
  const step = () => {
    const [handle, callback] = idle.entries().next().value;
    idle.delete(handle);
    callback();
  };
  for (let i = 0; i < 60; i++) {
    cache.ensure(project, source);
    step();
    assert.equal(live.size, 0, 'partial group bounds never strand untracked buffers');
    cache.invalidate();
    assert.equal(idle.size, 0, 'invalidated idle jobs are canceled immediately');
  }
  cache.ensure(project, source);
  step();
  step();
  step();
  assert.equal(live.size, 2);
  cache.invalidate();
  assert.equal(live.size, 0);
  assert.equal(idle.size, 0);

  class Canvas {
    width = 2;
    height = 2;
    getContext() {
      return { drawImage() {}, clearRect() {}, fillRect() {} };
    }
  }
  globalThis.document = { createElement: () => new Canvas() };
  globalThis.window = { dispatchEvent() {} };
  const frames = new Map();
  globalThis.requestAnimationFrame = (callback) => {
    frames.set(++id, callback);
    return id;
  };
  globalThis.cancelAnimationFrame = (handle) => frames.delete(handle);
  const state = { project: { elements: [], textureSize: [2, 2] }, textureAssets: [{ _uid: 'a', source: 'source' }] };
  const decodes = [];
  let uploads = 0;
  const atlas = createTextureAtlasController({
    state,
    textureCanvas: new Canvas(),
    sceneRenderer: {
      setTexture() {},
      setTextureAtlas() {
        uploads++;
      }
    },
    uvPreviewRenderer: { setTexture() {} },
    uvPreviewController: {},
    CUBE_FACE_NAMES: [],
    animationRasterCache: new Map(),
    loadTextureAssetImage: () => new Promise((resolve) => decodes.push(resolve)),
    activeTextureAsset: () => null,
    scheduleSceneRender() {},
    refreshUvPreview() {}
  });
  const building = atlas.rebuildTextureAtlasNow();
  for (let i = 0; i < 100; i++) atlas.rebuildTextureAtlas();
  assert.equal(decodes.length, 1);
  assert.equal(frames.size, 0, 'one pending atlas replaces all newer requests');
  decodes[0](new Canvas());
  for (let i = 0; i < 10 && decodes.length < 2; i++) await Promise.resolve();
  assert.equal(decodes.length, 2);
  assert.equal(uploads, 0, 'superseded atlas is not published');
  decodes[1](new Canvas());
  await building;
  assert.equal(decodes.length, 2);
  assert.equal(uploads, 1);
  const changing = atlas.rebuildTextureAtlasNow();
  state.project = { formatId: 'image' };
  atlas.resetAtlas();
  decodes[2](new Canvas());
  await changing;
  assert.equal(decodes.length, 3);
  assert.equal(uploads, 1, 'departing model builds stop after entering the image editor');
} finally {
  for (const [key, descriptor] of Object.entries(saved)) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
}
console.log(
  'Resource lifecycle: bounded worker queues, failure recovery, canceled animation jobs, GPU buffer release and coalesced atlas builds passed.'
);
