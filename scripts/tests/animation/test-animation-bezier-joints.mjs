import assert from 'node:assert/strict';
import {
  setDrawingMode,
  setDrawingDefinition,
  drawingDefinition,
  drawingShared,
  setDrawingShared
} from '../../../src/animation/curves/drawing-curve.js';
import {
  adjacentBezier,
  numericBezierEndpoints,
  bezierHandleVector,
  editBezierJoint
} from '../../../src/animation/curves/bezier-joints.js';
import { setAnimationKey, moveAnimationKey } from '../../../src/animation/model.js';
import { syncTrackTransitions } from '../../../src/animation/keys/transitions.js';

const normalizedBezier = (handles) => setDrawingDefinition(setDrawingMode({}, 'bezier'), 0, { handles });
const bezier = (handles) => setDrawingShared(normalizedBezier(handles), false);
const left = {
  from: 0,
  to: 10,
  type: 'custom',
  curve: bezier([
    [0.2, 2],
    [0.8, -1]
  ])
};
const right = {
  from: 10,
  to: 30,
  type: 'custom',
  curve: bezier([
    [0.2, -0.5],
    [0.8, 0]
  ])
};
const clip = {
  uid: 'joins',
  length: 30,
  tracks: {
    a: {
      position: [
        { frame: 0, value: [0, 0, 0] },
        { frame: 10, value: [10, 0, 0] },
        { frame: 30, value: [5, 15, 0] }
      ],
      transitions: { position: [left, right] }
    }
  }
};
const context = (segment) => ({
  clip,
  selection: { uid: 'a', channel: 'position', from: segment.from, to: segment.to }
});
const endpoints = (segment) => numericBezierEndpoints(clip.tracks.a, 'position', segment);
const apply = (segment, result) => {
  segment.curve = result.curve;
  for (const update of result.neighbors)
    clip.tracks.a.transitions.position.find((item) => item.from === update.from && item.to === update.to).curve =
      update.curve;
};
const check = () => {
  const [a, b] = clip.tracks.a.transitions.position;
  for (let axis = 0; axis < 3; axis++) {
    const x = bezierHandleVector(drawingDefinition(a.curve, axis), 1, endpoints(a), axis, a);
    const y = bezierHandleVector(drawingDefinition(b.curve, axis), 0, endpoints(b), axis, b);
    assert.ok(Math.abs(x[0] * y[1] - x[1] * y[0]) < 1e-8, 'tangents are collinear in actual time/value coordinates');
    assert.ok(x[0] * y[0] + x[1] * y[1] < 0, 'handles face opposite directions');
  }
};
const snapshot = JSON.stringify(clip),
  lengths = [0, 1, 2].map((axis) =>
    Math.hypot(...bezierHandleVector(drawingDefinition(right.curve, axis), 0, endpoints(right), axis, right))
  );
const linked = editBezierJoint(context(left), left.curve, 0, 1, { toggle: true, endpoints });
assert.equal(JSON.stringify(clip), snapshot, 'planning a paired edit never mutates history data');
apply(left, linked);
for (const axis of [1, 2])
  apply(left, editBezierJoint(context(left), left.curve, axis, 1, { toggle: true, endpoints }));
check();
assert.equal(drawingShared(right.curve), false, 'independent neighbors remain independent');
for (let axis = 0; axis < 3; axis++) {
  assert.equal(drawingDefinition(left.curve, axis).links[1], true);
  assert.equal(drawingDefinition(right.curve, axis).links[0], true);
  assert.ok(
    Math.abs(
      Math.hypot(...bezierHandleVector(drawingDefinition(right.curve, axis), 0, endpoints(right), axis, right)) -
        lengths[axis]
    ) < 1e-9,
    'lengths remain independent'
  );
}
const changedRight = setDrawingDefinition(right.curve, 1, {
  ...drawingDefinition(right.curve, 1),
  handles: [
    [0.3, 6],
    [0.8, 0]
  ]
});
apply(right, editBezierJoint(context(right), changedRight, 1, 0, { endpoints }));
check();
assert.equal(drawingShared(left.curve), false);
const rightBefore = JSON.stringify(right.curve);
apply(left, editBezierJoint(context(left), left.curve, 1, 1, { toggle: true, endpoints }));
assert.equal(drawingDefinition(left.curve, 1).links[1], false);
assert.equal(drawingDefinition(right.curve, 1).links[0], false);
assert.equal(drawingDefinition(right.curve, 0).links[0], true, 'independent axes keep their own flags');
assert.notEqual(JSON.stringify(right.curve), rightBefore);
apply(left, editBezierJoint(context(left), left.curve, 1, 1, { toggle: true, endpoints }));
check();
syncTrackTransitions(clip.tracks.a);
setAnimationKey(clip, 'a', 'position', 10, [13, -4, 2]);
check();
moveAnimationKey(clip, 'a', 10, 14, false, 'position');
check();
assert.deepEqual(
  JSON.parse(JSON.stringify(clip)).tracks.a.transitions.position[0].curve.drawings.bezier.axes.map(
    (value) => value.links
  ),
  [
    [false, true],
    [false, true],
    [false, true]
  ],
  'joint flags persist with per-axis geometry'
);
assert.equal(adjacentBezier(clip.tracks.a, 'position', 0, 14, 0), null);
clip.tracks.a.transitions.position[1].curve = setDrawingMode(right.curve, 'curve');
assert.equal(adjacentBezier(clip.tracks.a, 'position', 0, 14, 1), null, 'non-Bezier neighbors cannot be linked');
const normalized = structuredClone(clip);
const [first, second] = normalized.tracks.a.transitions.position;
first.curve = normalizedBezier([
  [0.2, 0.3],
  [0.8, -0.1]
]);
second.curve = normalizedBezier([
  [0.25, -0.2],
  [0.8, 0]
]);
const normalizedContext = {
  clip: normalized,
  selection: { uid: 'a', channel: 'position', from: first.from, to: first.to }
};
const paired = editBezierJoint(normalizedContext, first.curve, 0, 1, { toggle: true });
assert.equal(drawingShared(paired.curve), true);
assert.equal(drawingShared(paired.neighbors[0].curve), true, 'shared joins never split axes');
const unit = [
  [0, 0, 0],
  [1, 1, 1]
];
const a = bezierHandleVector(drawingDefinition(paired.curve), 1, unit, 0, first);
const b = bezierHandleVector(drawingDefinition(paired.neighbors[0].curve), 0, unit, 0, second);
assert.ok(Math.abs(a[0] * b[1] - a[1] * b[0]) < 1e-9, 'shared tangent alignment uses normalized values');
second.curve = setDrawingShared(second.curve, false);
assert.equal(
  adjacentBezier(normalized.tracks.a, 'position', first.from, first.to, 1),
  null,
  'mixed sharing states cannot be linked'
);
assert.deepEqual(editBezierJoint(normalizedContext, first.curve, 0, 1, { toggle: true }).neighbors, []);
console.log(
  'Bezier joints: actual-time orientation, independent lengths/axes, bidirectional edits, value/time changes and inactive neighbors passed.'
);
