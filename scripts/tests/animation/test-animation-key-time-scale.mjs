import assert from 'node:assert/strict';
import { captureKeyTimeScale, projectKeyTimeScale } from '../../../src/animation/timeline/key-time-scale.js';

const key = (frame) => ({ frame, value: [frame, 2, 'variable.turn'], pre: [frame - 1, 0, 0], uniform: false });
const at = (uid, frame, channel = 'position') => ({ clipUid: 'scale', uid, frame, channel });
const freeze = (value) => {
  if (!value || typeof value !== 'object') return value;
  Object.values(value).forEach(freeze);
  return Object.freeze(value);
};
const clip = freeze({
  uid: 'scale',
  length: 24,
  tracks: {
    a: {
      position: [0, 5, 10, 20].map(key),
      scale: [0, 20].map(key),
      rotation: [0, 10].map(key),
      transitions: {
        position: [
          { from: 5, to: 10, type: 'easeinback', args: [2] },
          { from: 10, to: 20, type: 'easeoutquad', args: [] }
        ]
      }
    },
    b: { position: [0, 5, 20].map(key), scale: [], rotation: [] }
  }
});
const selection = [at('a', 20), at('a', 5), at('a', 10), at('a', 10, 'rotation'), at('b', 20)];
const plan = captureKeyTimeScale(clip, selection, 'a', 10, 'position'),
  original = JSON.stringify(clip);
assert.equal(plan.anchor, 5, 'anchor is earliest selected time, independent of selection order');
assert.equal(captureKeyTimeScale(clip, selection, 'a', 5, 'position'), null);
assert.equal(captureKeyTimeScale(clip, [at('a', 10)], 'a', 10, 'position'), null);
assert.equal(captureKeyTimeScale(clip, selection, 'a', 0, 'position'), null);
assert.equal(captureKeyTimeScale(null, [], 'a', 0), null);
const grown = projectKeyTimeScale(plan, 15);
assert.deepEqual(
  grown.tracks.a.position.map((key) => key.frame),
  [0, 5, 15, 35]
);
assert.deepEqual(
  grown.tracks.a.rotation.map((key) => key.frame),
  [0, 15]
);
assert.deepEqual(
  grown.tracks.b.position.map((key) => key.frame),
  [0, 5, 35]
);
assert.deepEqual(grown.tracks.a.scale, clip.tracks.a.scale, 'unselected channels stay untouched');
assert.equal(grown.length, 35, 'end extends to the last scaled key, not only the dragged key');
assert.deepEqual(grown.tracks.a.position.at(-1).value, clip.tracks.a.position.at(-1).value);
assert.deepEqual(grown.tracks.a.position.at(-1).pre, clip.tracks.a.position.at(-1).pre);
assert.equal(grown.tracks.a.transitions.position.find((segment) => segment.from === 5).to, 15);
assert.equal(grown.tracks.a.transitions.position.find((segment) => segment.from === 5).type, 'easeinback');
assert.equal(grown.tracks.a.transitions.position.find((segment) => segment.from === 15).to, 35);
for (const target of [6, 40, 8, 15, 100, 9, 10]) projectKeyTimeScale(plan, target);
assert.deepEqual(projectKeyTimeScale(plan, 15), grown, 'back-and-forth preview never accumulates rounding');
assert.equal(projectKeyTimeScale(plan, 10).changed, false, 'returning to the start is a no-op');
assert.equal(JSON.stringify(clip), original, 'preview never writes source data or cached transitions');
const bounded = projectKeyTimeScale(plan, 40, true);
assert.equal(bounded.tracks.a.position.at(-1).frame, 24);
assert.equal(bounded.length, 24);
assert.equal(bounded.tracks.a.position[1].frame, 5);
assert.equal(bounded.tracks.a.position[2].frame, 5 + (5 * (24 - 5)) / 15);

const collisionClip = {
  uid: 'scale',
  length: 10,
  tracks: { a: { position: [0, 1, 2, 3, 6].map(key), scale: [], rotation: [] } }
};
const collisionPlan = captureKeyTimeScale(
  collisionClip,
  [6, 0, 3, 1, 2].map((frame) => at('a', frame)),
  'a',
  6,
  'position'
);
const packed = projectKeyTimeScale(collisionPlan, 1);
assert.deepEqual(
  packed.tracks.a.position.map((key) => key.frame),
  [0, 1]
);
assert.deepEqual(
  packed.tracks.a.position.map((key) => key.value[0]),
  [2, 6],
  'later original frames win collisions'
);
assert.deepEqual(packed.selection.map((key) => key.frame).sort(), [0, 1]);
const collapsed = projectKeyTimeScale(collisionPlan, -10);
assert.deepEqual(
  collapsed.tracks.a.position.map((key) => [key.frame, key.value[0]]),
  [[0, 6]]
);
const fractional = {
  uid: 'scale',
  length: 30,
  preserveStarts: ['a'],
  tracks: { a: { position: [0.25, 10.5, 20.75].map(key) } }
};
const fractionalPlan = captureKeyTimeScale(
  fractional,
  [0.25, 10.5, 20.75].map((frame) => at('a', frame)),
  'a',
  10.5,
  'position'
);
const precise = projectKeyTimeScale(fractionalPlan, 15.5);
assert.equal(precise.tracks.a.position[0].frame, 0.25, 'fractional anchor never moves');
assert.equal(precise.tracks.a.position[1].frame, 15.5, 'grabbed key follows its exact drag position');
assert.equal(projectKeyTimeScale(fractionalPlan, 10.5).changed, false);
assert.deepEqual(projectKeyTimeScale(fractionalPlan, 10.5).tracks.a.position, fractional.tracks.a.position);
const residue = { uid: 'scale', length: 24, tracks: { a: { position: [0, 5, 10.000000001].map(key) } } };
const residuePlan = captureKeyTimeScale(
  residue,
  [0, 5, 10.000000001].map((frame) => at('a', frame)),
  'a',
  10.000000001,
  'position'
);
const merged = projectKeyTimeScale(residuePlan, 1.000000001);
assert.deepEqual(
  merged.tracks.a.position.map((key) => key.frame),
  [0, 1.000000001]
);
assert.equal(
  merged.tracks.a.position[1].value[0],
  10.000000001,
  'floating-point residue cannot create overlapping duplicate keys'
);
console.log(
  'Proportional keyframe time scaling: immutable preview, fixed anchor, channels, transitions, collisions, limits and subframes passed.'
);
