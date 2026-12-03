import assert from 'node:assert/strict';
import {
  indexTimelineGroups,
  layoutTimelineGroups,
  keyHasMolang
} from '../../../src/animation/timeline/timeline-layout.js';
import {
  expandAnimationKeySelection,
  matchesAnimationKey,
  selectedAnimationKeys
} from '../../../src/animation/timeline/selection.js';
import { moveAnimationKey } from '../../../src/animation/model.js';
import {
  combineTimelineSelection,
  timelineKeyRange,
  preferredTimelineChannel
} from '../../../src/animation/timeline/timeline-selection.js';
import { timelineSegmentAppearance, timelineSegmentMask } from '../../../src/animation/timeline/timeline-segment.js';
import { previewTimelineKeyMove } from '../../../src/animation/timeline/timeline-key-preview.js';

assert.equal(timelineSegmentAppearance({ from: 0, to: 6, type: 'easeoutquad' }, 18).kind, 'icon');
assert.equal(timelineSegmentAppearance({ from: 0, to: 6, type: 'easeoutquad' }, 3).kind, 'wave');
assert.equal(timelineSegmentAppearance({ from: 0, to: 6, type: 'linear' }, 3).kind, 'linear');
assert.equal(timelineSegmentAppearance({ from: 0, to: 6, type: 'linear' }, 18).kind, 'linear');
assert.ok(
  timelineSegmentMask([
    [10, 20],
    [30, 40]
  ]).includes('transparent 10px,transparent 20px')
);

const nodes = ['first', 'second', 'last'].map((uid) => ({ uid, name: uid, type: 'group' }));
const key = (frame) => ({ frame, value: [1, 2, 3] });
assert.equal(keyHasMolang({ value: ['v.num_1', 0, 0] }), true);
assert.equal(keyHasMolang({ value: [0, 0, 0], pre: ['math.sin(q.anim_time)', 0, 0] }), true);
assert.equal(
  keyHasMolang({ value: ['1.25', '', '  '] }),
  false,
  'plain numeric/empty strings do not need a Molang icon'
);
const clip = {
  uid: 'clip',
  length: 24,
  preserveStarts: ['first'],
  tracks: {
    first: {
      position: [key(0), key(6)],
      scale: [key(6)],
      rotation: [key(6), key(12)]
    }
  }
};
const indexed = indexTimelineGroups(
  nodes.map((node) => ({ node })),
  clip
);
assert.equal(preferredTimelineChannel(clip, 'first', 6, 'move'), 'position');
assert.equal(preferredTimelineChannel(clip, 'first', 6, 'resize'), 'scale');
assert.equal(preferredTimelineChannel(clip, 'first', 6, 'rotate'), 'rotation');
assert.equal(
  preferredTimelineChannel(clip, 'first', 0, 'rotate'),
  'position',
  'missing tool channel falls back to the first occupied row'
);
assert.equal(preferredTimelineChannel(clip, 'first', 12, 'resize'), 'rotation');
assert.equal(preferredTimelineChannel(clip, 'first', 6, 'pivot'), 'position');
assert.equal(
  preferredTimelineChannel(clip, 'first', 6, 'toolbox'),
  'position',
  'the empty animation toolbox has no channel preference'
);
const folded = layoutTimelineGroups(indexed);
assert.deepEqual(folded.rows[0].frames, [0, 6, 12], 'folded markers are the union of every channel');
const expanded = layoutTimelineGroups(indexed, new Set(['first']));
assert.deepEqual(
  expanded.rows.slice(0, 3).map((row) => row.channel),
  ['position', 'scale', 'rotation']
);
assert.equal(expanded.labels[1].first, 3, 'later groups follow all three channel rows');
assert.equal(expanded.rows[2].frames, indexed[0].channels.rotation, 'selection layout reuses indexed key arrays');
assert.equal(layoutTimelineGroups(indexed, new Set(['first', 'last'])).rows.length, 7);
const allExpanded = layoutTimelineGroups(indexed, new Set(['first']), true);
assert.equal(allExpanded.rows.length, 9);
assert.deepEqual(
  allExpanded.labels.filter((label) => label.active).map((label) => label.node.uid),
  ['first'],
  'expanding all does not highlight other groups'
);
const at = (uid, frame, channel) => ({ clipUid: 'clip', uid, frame, ...(channel ? { channel } : {}) });
assert.deepEqual(timelineKeyRange(expanded.rows, at('first', 0, 'position'), at('first', 6, 'position'), 'clip'), [
  at('first', 0, 'position'),
  at('first', 6, 'position')
]);
assert.deepEqual(
  timelineKeyRange(expanded.rows, at('first', 6, 'position'), at('first', 6, 'rotation'), 'clip'),
  ['position', 'scale', 'rotation'].map((channel) => at('first', 6, channel)),
  'same-column ranges include intermediate channel rows'
);
assert.deepEqual(
  timelineKeyRange(expanded.rows, at('first', 0, 'position'), at('first', 12, 'rotation'), 'clip'),
  [at('first', 12, 'rotation')],
  'diagonal shift-click adds only the endpoint'
);
let combined = combineTimelineSelection([at('first', 6)], [at('second', 0)], clip, 'add');
assert.equal(combined[0].uid, 'first');
combined = combineTimelineSelection(combined, [at('first', 6, 'position')], clip, 'remove');
assert.deepEqual(
  combined.slice(0, 2).map((key) => key.channel),
  ['scale', 'rotation']
);
assert.equal(combined[0].uid, 'first', 'partial removal preserves the first selected group');
assert.deepEqual(combineTimelineSelection([at('first', 6)], [at('first', 6)], clip, 'toggle'), []);
assert.deepEqual(combineTimelineSelection([at('first', 0)], [at('first', 6)], clip, 'replace'), [at('first', 6)]);

const state = {
  project: { getNode: (uid) => nodes.find((node) => node.uid === uid) },
  selectedAnimationKeys: [
    { clipUid: 'clip', uid: 'first', frame: 6, channel: 'position' },
    { clipUid: 'clip', uid: 'first', frame: 6, channel: 'rotation' },
    { clipUid: 'clip', uid: 'first', frame: 6, channel: 'rotation' },
    { clipUid: 'clip', uid: 'first', frame: 12, channel: 'scale' }
  ]
};
assert.equal(selectedAnimationKeys(state, clip).length, 2, 'same-time keys in distinct channels select independently');
assert.equal(matchesAnimationKey(state.selectedAnimationKeys[0], 'first', 6, 'rotation'), false);
assert.equal(
  matchesAnimationKey({ uid: 'first', frame: 6 }, 'first', 6, 'rotation'),
  true,
  'aggregate selection includes all channels'
);
assert.deepEqual(
  expandAnimationKeySelection([{ uid: 'first', frame: 6 }], clip).map((key) => key.channel),
  ['position', 'scale', 'rotation'],
  'a channel toggle can split an aggregate without deselecting its siblings'
);
const position = structuredClone(clip.tracks.first.position),
  scale = structuredClone(clip.tracks.first.scale);
assert.equal(moveAnimationKey(clip, 'first', 6, 18, false, 'rotation'), true);
assert.deepEqual(clip.tracks.first.position, position);
assert.deepEqual(clip.tracks.first.scale, scale);
assert.deepEqual(
  clip.tracks.first.rotation.map((key) => key.frame),
  [12, 18]
);
assert.equal(moveAnimationKey(clip, 'first', 6, 20), true, 'folded retiming retains aggregate behavior');
assert.deepEqual(
  clip.tracks.first.position.map((key) => key.frame),
  [0, 20]
);
assert.deepEqual(
  clip.tracks.first.scale.map((key) => key.frame),
  [20]
);

const previewClip = {
  uid: 'preview',
  length: 24,
  tracks: {
    first: {
      position: [key(0), key(6), key(12), key(24)],
      scale: [key(0), key(24)],
      rotation: [key(0), key(6)],
      transitions: {
        position: [
          { from: 0, to: 6, type: 'easeoutquad', args: [] },
          { from: 6, to: 12, type: 'easeinback', args: [2] }
        ]
      }
    }
  }
};
const originalPreviewData = JSON.stringify(previewClip);
const freeze = (value) => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
};
freeze(previewClip);
for (const [from, to, channel] of [
  [6, 9, 'position'],
  [6, 18, 'position'],
  [6, 12, 'position'],
  [6, 30, null],
  [0, 10, 'position'],
  [0, 10, null]
]) {
  const projected = previewTimelineKeyMove(previewClip, 'first', from, to, channel);
  const committed = structuredClone(previewClip);
  moveAnimationKey(committed, 'first', from, to, false, channel);
  const expected = indexTimelineGroups([{ node: nodes[0] }], committed)[0];
  assert.deepEqual(
    projected.segments,
    expected.segments,
    'drag preview matches committed intervals, including crossings and collisions'
  );
  assert.deepEqual(projected.channels, expected.channels, 'drag preview uses the same automatic frame-zero rule');
}
assert.equal(
  JSON.stringify(previewClip),
  originalPreviewData,
  'preview does not mutate source keys, transitions or animation length'
);
console.log('Timeline channels: indexed layouts, merged markers, independent selection and retiming passed.');
