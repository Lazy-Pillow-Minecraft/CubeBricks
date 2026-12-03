import assert from 'node:assert/strict';
import { MolangRuntime } from '../../../src/common/molang/runtime.js';
import { createAnimationPoseSampler } from '../../../src/animation/preview/pose-sampler.js';
import { sampleChannel } from '../../../src/animation/keys/keyframes.js';
import {
  reconcileAnimationState,
  applyAnimationStatePatch,
  animationStatePatch
} from '../../../src/animation/editing/restore-state.js';
import { RecentModelHistory, historyModelChange } from '../../../src/project/recent-model-history.js';
import { groupMatrix } from '../../../src/animation/preview/matrices.js';
import { AnimationMeshCache } from '../../../src/animation/preview/mesh-cache.js';
import { CubeBricksProject, Group } from '../../../src/model.js';
import { animationGroupPoint, setGroupAnimationPose } from '../../../src/animation/model.js';
import { identity, transform } from '../../../src/render/viewport-math.js';

const runtime = new MolangRuntime({ variables: { original: [1, 2] } });
runtime.evaluate('v.alias=v.original;return 0;');
const before = runtime.captureVariables();
assert.equal(runtime.evaluate('v.original[0]=9;v.alias[1]=8;v.new=5;return math.sqrt(-1);', { fallback: -1 }), -1);
assert.deepEqual(runtime.captureVariables(), before);
assert.equal(
  runtime.environment['variable.original'],
  runtime.environment['variable.alias'],
  'failed array writes preserve aliases'
);
const checkpoint = runtime.beginFrame();
runtime.evaluate('v.original[0]=4;v.extra=8;return 1;');
runtime.evaluate('v.original[0]=7;v.original[1]=9;return 1;');
runtime.rewindFrame(checkpoint);
assert.deepEqual(
  runtime.captureVariables(),
  before,
  'same-frame recomputation rewinds all writes without copying untouched variables'
);

const project = { groups: Array.from({ length: 600 }, (_, i) => ({ uid: `bone${i}` })) };
const clip = {
  uid: 'large',
  fps: 24,
  tracks: Object.fromEntries(
    project.groups
      .slice(0, 512)
      .map((group, i) => [
        group.uid,
        { position: [{ frame: 0, value: [`v.b${i}=v.b${i}+1;return v.b${i};`, 0, 0] }], rotation: [], scale: [] }
      ])
  )
};
const sampler = createAnimationPoseSampler();
const idle = sampler.sample(project, clip, 'bone599', 0, 0, { playing: true });
for (let frame = 1; frame < 5; frame++) {
  const pose = sampler.sample(project, clip, 'bone0', frame, 0, { playing: true, serial: frame });
  assert.equal(pose.position[0], frame + 1);
  assert.equal(sampler.sample(project, clip, 'bone599', frame, 0, { playing: true, serial: frame }), idle);
}
assert.equal(sampler.runtime.stats.compilations, 512, 'active programs survive the general LRU capacity');
assert.equal(sampler.sample(project, clip, 'bone0', 4, 1, { playing: true, serial: 4 }).position[0], 5);
assert.equal(sampler.runtime.stats.compilations, 512, 'editing a clip retains unchanged compiled programs');
const keys = Array.from({ length: 4096 }, (_, frame) => ({ frame, value: [frame, frame * 2, 0] }));
const cursor = { index: -1 };
for (const frame of [4000.5, 0, 2000.25, 2001.5, 4095, 9000])
  assert.deepEqual(sampleChannel(keys, frame, 'position', null, cursor), [
    Math.min(frame, 4095),
    Math.min(frame, 4095) * 2,
    0
  ]);
const discontinuous = { ...clip, tracks: { bone0: { position: [{ frame: 10, pre: [2, 0, 0], value: [7, 0, 0] }] } } };
assert.equal(sampler.sample(project, discontinuous, 'bone0', 0).position[0], 2);
assert.equal(sampler.sample(project, discontinuous, 'bone0', 10).position[0], 7);

for (const scale of [
  [2, 3, 0.5],
  [-2, 0, 4],
  [1, 1, 1]
]) {
  const group = new Group({ pivot: [3, -5, 7], rotation: [20, -45, 81] });
  setGroupAnimationPose(group, { position: [2, 4, -1], rotation: [-30, 17, 90], scale });
  for (const point of [
    [0, 0, 0],
    [1, -4, 9],
    [200, -700, 40]
  ]) {
    const actual = transform(groupMatrix(group), [...point, 1]);
    animationGroupPoint(point, group).forEach((value, axis) => assert.ok(Math.abs(value - actual[axis]) < 1e-9));
  }
}

const oldState = {
  elements: [{ uid: 'cube' }],
  groups: [],
  animations: [{ uid: 'clip', tracks: { bone: { position: keys.slice(0, 4) } } }]
};
const nextState = structuredClone(oldState);
nextState.animations[0].tracks.bone.position[3].value[0] = 9;
assert.deepEqual(historyModelChange(oldState, nextState), { modelChanged: true, animationOnly: true });
const restored = reconcileAnimationState(nextState.animations, oldState.animations);
assert.equal(restored[0].tracks.bone.position[0], oldState.animations[0].tracks.bone.position[0]);
assert.notEqual(restored[0].tracks.bone.position[3], oldState.animations[0].tracks.bone.position[3]);
assert.equal(oldState.animations[0].tracks.bone.position[3].value[0], 3);
const history = new RecentModelHistory(oldState, [], { fingerprint: (value) => value });
history.push(nextState, [], 'core.animation.key');
const undo = await history.navigate('undo', { textureOnlyData: true });
assert.equal(undo.animationOnly, true);
assert.equal(undo.geometryChanged, false);
assert.deepEqual(Object.keys(undo.data), ['animationPatch'], 'animation undo carries changed values only');
assert.deepEqual(applyAnimationStatePatch(nextState.animations, undo.data.animationPatch), oldState.animations);
const inserted = [...oldState.animations, { uid: 'new', tracks: {} }];
assert.equal(
  applyAnimationStatePatch(oldState.animations, animationStatePatch(oldState.animations, inserted))[0],
  oldState.animations[0]
);
for (const [previous, target] of [
  [inserted, oldState.animations],
  [[], inserted],
  [
    [{ uid: 'clip', native: { old: 1 }, tracks: {} }],
    [{ uid: 'clip', native: JSON.parse('{"__proto__":{"kept":1},"extra":2}'), tracks: {} }]
  ],
  [[{ uid: 'clip', frames: [] }], [{ uid: 'clip', frames: Array.from({ length: 12000 }, (_, index) => index) }]]
]) {
  const snapshot = structuredClone(previous),
    patch = animationStatePatch(previous, target);
  assert.deepEqual(applyAnimationStatePatch(previous, patch), target);
  assert.deepEqual(previous, snapshot, 'applying history never mutates the previous state');
}

const rig = new CubeBricksProject({
  groups: [new Group({ uid: 'parent', children: ['child'] }), new Group({ uid: 'child' }), new Group({ uid: 'other' })],
  outliner: ['parent', 'other']
});
const cache = new AnimationMeshCache({ gl: { TRIANGLES: 4, LINES: 1 }, drawBuffer() {} });
cache.project = rig;
cache.entries = rig.groups.map((group) => ({
  uid: group.uid,
  uids: new Set([`${group.uid}-cube`]),
  version: 0,
  inverseRest: identity(),
  triangleCount: 36,
  edgeCount: 24
}));
cache.updateMatrices();
const matrices = cache.entries.map((entry) => entry.matrix);
setGroupAnimationPose(rig.groups[0], { position: [2, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] });
cache.updateMatrices();
assert.notEqual(cache.entries[0].matrix, matrices[0]);
assert.notEqual(cache.entries[1].matrix, matrices[1]);
assert.equal(cache.entries[2].matrix, matrices[2], 'an unrelated subtree keeps its world matrix');
let membershipChecks = 0;
const ids = cache.entries.map((entry) => [...entry.uids][0]);
cache.source = {
  triangleRanges: new Map(ids.map((uid) => [uid, { start: 0, count: 36 }])),
  edgeRanges: new Map(ids.map((uid) => [uid, { start: 0, count: 24 }]))
};
cache.setInstances(Array.from({ length: 8 }, () => ({ sourceUids: ids, transform: identity() })));
for (const entry of cache.entries) {
  const has = entry.uids.has.bind(entry.uids);
  entry.uids.has = (uid) => {
    membershipChecks++;
    return has(uid);
  };
}
for (let frame = 0; frame < 8; frame++) cache.draw({ renderMode: 'solid', selectedUids: new Set() }, identity());
assert.equal(membershipChecks, 0, 'playback consumes the precomputed modifier membership index');
console.log(
  'Animation optimization: rollback aliases, retained programs, sparse poses, seeks, pre/post, matrices, history and modifier indices passed.'
);
