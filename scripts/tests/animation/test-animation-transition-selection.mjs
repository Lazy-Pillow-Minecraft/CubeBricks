import assert from 'node:assert/strict';
import { CubeBricksProject, Group } from '../../../src/model.js';
import { indexTimelineGroups, layoutTimelineGroups } from '../../../src/animation/timeline/timeline-layout.js';
import { selectedTransition, channelTransitions, setTransition } from '../../../src/animation/keys/transitions.js';
import {
  selectedAnimationTransitions,
  combineTransitionSelection,
  timelineTransitionRange,
  timelineTransitionsInBox
} from '../../../src/animation/timeline/transition-selection.js';
import {
  copyAnimationTransition,
  planAnimationTransitionPaste,
  pasteAnimationTransitions
} from '../../../src/animation/keys/transition-clipboard.js';
import { copyAnimationKeys, planAnimationKeyPaste, pasteAnimationKeys } from '../../../src/animation/keys/clipboard.js';

const key = (frame) => ({ frame, value: [frame, 'v.turn', 0], pre: [1, 2, 3] });
const project = new CubeBricksProject({
  formatId: 'bedrock_entity',
  elements: [],
  groups: ['a', 'b'].map((uid) => new Group({ uid, name: uid })),
  outliner: ['a', 'b'],
  animations: [
    {
      uid: 'clip',
      name: 'test',
      length: 24,
      tracks: Object.fromEntries(
        ['a', 'b'].map((uid) => [
          uid,
          { position: [0, 6, 12, 18].map(key), scale: [0, 6, 12, 18].map(key), rotation: [0, 6, 12, 18].map(key) }
        ])
      )
    }
  ]
});
const clip = project.animations[0],
  item = (uid, channel, from, to) => ({ clipUid: clip.uid, uid, channel, from, to });
const first = item('a', 'position', 0, 6),
  middle = item('a', 'position', 6, 12),
  last = item('a', 'position', 12, 18);
const state = {
  selectedAnimationTransition: first,
  selectedAnimationTransitions: [first, middle, first, { ...last, clipUid: 'other' }]
};
assert.deepEqual(selectedAnimationTransitions(state, clip), [first, middle]);
assert.equal(selectedTransition(state, clip), null, 'multiple lines do not masquerade as a single editable transition');
state.selectedAnimationTransition = last;
assert.deepEqual(selectedAnimationTransitions(state, clip), [last], 'legacy single-line selection stays compatible');
state.selectedAnimationTransition = null;
assert.deepEqual(selectedAnimationTransitions(state, clip), [], 'clearing the primary selection clears its batch too');
assert.deepEqual(combineTransitionSelection([first], [middle], 'add'), [first, middle]);
assert.deepEqual(combineTransitionSelection([first, middle], [first], 'toggle'), [middle]);
assert.deepEqual(combineTransitionSelection([first, middle], [middle], 'remove'), [first]);

const indexed = indexTimelineGroups(
    project.groups.map((node) => ({ node })),
    clip
  ),
  rows = layoutTimelineGroups(indexed, new Set(), true).rows;
assert.deepEqual(timelineTransitionRange(rows, first, last, clip.uid), [first, middle, last]);
assert.deepEqual(
  timelineTransitionRange(rows, first, item('a', 'rotation', 0, 6), clip.uid),
  ['position', 'scale', 'rotation'].map((channel) => item('a', channel, 0, 6))
);
assert.deepEqual(timelineTransitionRange(rows, first, item('b', 'position', 6, 12), clip.uid), [
  item('b', 'position', 6, 12)
]);
const box = (source, start, end) =>
  timelineTransitionsInBox(source, clip.uid, start, end, { centerAt: (_, index) => 48 + index * 32 });
assert.deepEqual(
  box(rows, { frame: 2, y: 46 }, { frame: 10, y: 50 }),
  [first, middle],
  'hit tests intersect the actual line interval'
);
assert.deepEqual(box(rows, { frame: 2, y: 57 }, { frame: 10, y: 60 }), [], 'empty space below a line is not the line');
assert.deepEqual(
  box(layoutTimelineGroups(indexed).rows, { frame: 0, y: 0 }, { frame: 20, y: 300 }),
  [],
  'folded rows never hit transitions'
);

setTransition(clip.tracks.a, 'position', 0, 6, {
  type: 'easeinoutelastic',
  args: ['v.spring+2'],
  custom: { fit: [1, 2] }
});
const packet = copyAnimationTransition(clip, [first]),
  baseline = JSON.stringify(clip);
assert.equal(packet.kind, 'transition');
assert.equal(packet.value.from, undefined);
assert.equal(packet.value.to, undefined);
assert.equal(copyAnimationTransition(clip, [first, middle]), null, 'only one transition can be copied');
assert.equal(copyAnimationTransition(clip, [{ ...first, to: 99 }]), null);
const targets = [middle, item('a', 'scale', 0, 6), item('b', 'rotation', 12, 18)];
const plan = planAnimationTransitionPaste(clip, packet, [...targets, targets[0]]);
assert.equal(plan.length, 3);
assert.equal(JSON.stringify(clip), baseline, 'planning a paste never edits animation data');
const keysBefore = JSON.stringify(
  Object.values(clip.tracks).map((track) => [track.position, track.scale, track.rotation])
);
pasteAnimationTransitions(clip, plan);
for (const target of targets) {
  const segment = channelTransitions(clip.tracks[target.uid], target.channel).find(
    (segment) => segment.from === target.from && segment.to === target.to
  );
  assert.equal(segment.type, packet.value.type);
  assert.deepEqual(segment.args, packet.value.args);
  assert.deepEqual(segment.custom, packet.value.custom);
}
clip.tracks.a.transitions.scale[0].custom.fit[0] = 99;
assert.deepEqual(packet.value.custom.fit, [1, 2], 'destinations and clipboard data remain independent');
assert.equal(
  JSON.stringify(Object.values(clip.tracks).map((track) => [track.position, track.scale, track.rotation])),
  keysBefore
);
assert.equal(clip.length, 24);
assert.deepEqual(planAnimationTransitionPaste(clip, packet, [middle]), [], 'identical pastes create no changes');
const keyPacket = copyAnimationKeys(
  project,
  clip,
  [0, 6].map((frame) => ({ clipUid: clip.uid, uid: 'a', channel: 'position', frame }))
);
pasteAnimationKeys(clip, planAnimationKeyPaste(project, keyPacket, { uid: 'b', frame: 24, channel: 'position' }));
assert.equal(
  channelTransitions(clip.tracks.b, 'position').find((segment) => segment.from === 24 && segment.to === 30).type,
  'easeinoutelastic',
  'copying both endpoint keys continues to carry the original transition'
);
console.log(
  'Transition selection and clipboard: ranges, line-only hit tests, single copy, batch paste, independent data and key clipboard compatibility passed.'
);
