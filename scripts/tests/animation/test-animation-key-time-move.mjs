import assert from 'node:assert/strict';
import { captureKeyTimeMove, projectKeyTimeMove } from '../../../src/animation/timeline/key-time-move.js';

const key = (frame) => ({ frame, value: [frame, 0, 'v.turn'], pre: [frame + 1, 2, 3] });
const pick = (uid, frame, channel = 'position') => ({ clipUid: 'move', uid, frame, channel });
const clip = {
  uid: 'move',
  length: 24,
  tracks: {
    a: {
      position: [0, 4, 8, 12].map(key),
      scale: [0, 12].map(key),
      rotation: [0, 8].map(key),
      transitions: {
        position: [
          { from: 4, to: 8, type: 'easeinquad', args: [] },
          { from: 8, to: 12, type: 'easeoutbounce', args: [0.75] }
        ]
      }
    },
    b: { position: [0, 4, 12].map(key) }
  }
};
const selected = [pick('a', 4), pick('a', 8), pick('a', 12), pick('a', 8, 'rotation'), pick('b', 12)];
const before = JSON.stringify(clip),
  plan = captureKeyTimeMove(clip, selected, 'a', 4, 'position');
const shifted = projectKeyTimeMove(plan, 10);
assert.equal(shifted.delta, 6, 'earliest selected key can be the grabbed key');
assert.deepEqual(
  shifted.tracks.a.position.map((key) => key.frame),
  [0, 10, 14, 18]
);
assert.deepEqual(
  shifted.tracks.a.rotation.map((key) => key.frame),
  [0, 14]
);
assert.deepEqual(
  shifted.tracks.b.position.map((key) => key.frame),
  [0, 4, 18]
);
assert.deepEqual(shifted.tracks.a.scale, clip.tracks.a.scale);
assert.deepEqual(shifted.tracks.a.position.at(-1).pre, clip.tracks.a.position.at(-1).pre);
assert.deepEqual(
  shifted.tracks.a.transitions.position.map((segment) => [segment.from, segment.to, segment.type]),
  [
    [0, 10, 'linear'],
    [10, 14, 'easeinquad'],
    [14, 18, 'easeoutbounce']
  ]
);
assert.deepEqual(
  shifted.selection.map((key) => key.frame),
  [10, 14, 18, 14, 18]
);
assert.deepEqual(
  projectKeyTimeMove(plan, 100, true).tracks.a.position.map((key) => key.frame),
  [0, 16, 20, 24],
  'Shift clamps the entire block'
);
assert.deepEqual(
  projectKeyTimeMove(plan, -100).tracks.a.position.map((key) => key.frame),
  [0, 4, 8],
  'frame zero clamps the entire block and moving key wins'
);
assert.equal(projectKeyTimeMove(plan, 100).length, 108, 'end extends to the final selected key');
for (const value of [100, 2, 15, 4, -50]) projectKeyTimeMove(plan, value);
assert.deepEqual(projectKeyTimeMove(plan, 10), shifted, 'preview never accumulates rounding');
assert.equal(projectKeyTimeMove(plan, 4).changed, false);
assert.equal(JSON.stringify(clip), before);
assert.equal(captureKeyTimeMove(clip, [selected[0]], 'a', 4, 'position'), null);
assert.equal(captureKeyTimeMove(clip, selected, 'b', 4), null);
const folded = captureKeyTimeMove(clip, [pick('a', 8, null), pick('b', 12)], 'a', 8);
assert.equal(folded.keys.length, 3, 'folded markers expand to their real independent channels');
console.log(
  'Collective keyframe dragging: frozen preview, independent channels, easing, collisions, boundaries and no-op passed.'
);
