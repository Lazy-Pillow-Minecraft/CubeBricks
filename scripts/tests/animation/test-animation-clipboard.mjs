import assert from 'node:assert/strict';
import { CubeBricksProject, Group } from '../../../src/model.js';
import {
  copyAnimationKeys,
  planAnimationKeyPaste,
  pasteAnimationKeys,
  removeAnimationKeys,
  copyAnimationClip,
  pastedAnimationClip
} from '../../../src/animation/keys/clipboard.js';
import { setTransition, channelTransitions } from '../../../src/animation/keys/transitions.js';

const key = (frame, value = [frame, 0, 0]) => ({ frame, value });
const project = new CubeBricksProject({
  formatId: 'bedrock_entity',
  groups: ['Alpha', 'Beta', 'Delta'].map((name) => new Group({ uid: name, name })),
  outliner: ['Alpha', 'Beta', 'Delta'],
  animations: [
    {
      uid: 'clip',
      name: 'walk',
      fps: 24,
      length: 12,
      loop: 'hold',
      tracks: {
        Alpha: {
          position: [key(0), key(6, ['v.a=2;return v.a+q.anim_time;', 2, 3]), { ...key(12), pre: [1, 2, 3] }],
          scale: [key(6, [2, 2, 2])],
          rotation: [key(12, [0, 90, 0])]
        },
        Delta: { position: [key(0), key(3), key(10)] }
      }
    }
  ]
});
const clip = project.animations[0],
  at = (uid, frame, channel) => ({ clipUid: clip.uid, uid, frame, ...(channel ? { channel } : {}) });
setTransition(clip.tracks.Alpha, 'position', 6, 12, { type: 'easeoutbounce', args: [3] });
const original = JSON.stringify(clip.tracks.Alpha);
const packet = copyAnimationKeys(project, clip, [at('Alpha', 6), at('Alpha', 12)]);
assert.equal(packet.groups.length, 1);
assert.deepEqual(Object.keys(packet.groups[0].channels).sort(), ['position', 'rotation', 'scale']);
assert.equal(packet.groups[0].channels.position.keys[0].value[0], 'v.a=2;return v.a+q.anim_time;');
const freeze = (value) => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
};
freeze(packet);
const plan = planAnimationKeyPaste(project, packet, { uid: 'Beta', channel: 'rotation', frame: 20.5 });
assert.deepEqual(
  plan.keys.map((item) => item.key.frame).sort((a, b) => a - b),
  [20.5, 20.5, 26.5, 26.5]
);
const selection = pasteAnimationKeys(clip, plan);
assert.equal(selection.length, 4);
assert.equal(clip.length, 26.5, 'pasted keys extend the end marker');
assert.equal(
  clip.tracks.Beta.position.find((key) => key.frame === 20.5).value[0],
  packet.groups[0].channels.position.keys[0].value[0]
);
assert.deepEqual(clip.tracks.Beta.position.find((key) => key.frame === 26.5).pre, [1, 2, 3]);
assert.equal(
  channelTransitions(clip.tracks.Beta, 'position').find((segment) => segment.from === 20.5 && segment.to === 26.5).type,
  'easeoutbounce'
);
assert.equal(JSON.stringify(clip.tracks.Alpha), original, 'pasting never modifies the source track');
const positionOnly = copyAnimationKeys(project, clip, [at('Alpha', 6, 'position')]);
assert.equal(
  planAnimationKeyPaste(project, positionOnly, { uid: 'Beta', channel: 'scale', frame: 40 }).keys.length,
  0,
  'a single channel cannot be pasted into another kind of row'
);
assert.equal(
  planAnimationKeyPaste(project, positionOnly, { uid: 'Beta', channel: 'position', frame: 40 }).keys.length,
  1
);
const multi = copyAnimationKeys(project, clip, [
  at('Alpha', 6, 'position'),
  at('Delta', 3, 'position'),
  at('Delta', 10, 'position')
]);
const destination = new CubeBricksProject({
  groups: [new Group({ uid: 'a2', name: 'Alpha' }), new Group({ uid: 'd2', name: 'Delta' })]
});
const named = planAnimationKeyPaste(destination, multi, { frame: 30 });
assert.deepEqual(
  named.keys.map((item) => [item.uid, item.key.frame]),
  [
    ['a2', 33],
    ['d2', 30],
    ['d2', 37]
  ],
  'multiple groups use names and preserve their relative timing'
);
destination.groups.pop();
assert.deepEqual(
  planAnimationKeyPaste(destination, multi, { frame: 30 }).keys.map((item) => [item.uid, item.key.frame]),
  [['a2', 30]],
  'unmatched groups are omitted and the earliest actual pasted key aligns with the cursor'
);
assert.equal(planAnimationKeyPaste(project, positionOnly, { uid: 'missing', frame: 0 }).keys.length, 0);
assert.equal(copyAnimationKeys(project, clip, []), null);
removeAnimationKeys(clip, [at('Alpha', 6, 'position')]);
assert.equal(
  clip.tracks.Alpha.position.some((key) => key.frame === 6),
  false
);
assert.equal(
  clip.tracks.Alpha.scale.some((key) => key.frame === 6),
  true,
  'cut/delete preserve unrelated channels'
);
const animationPacket = copyAnimationClip(project, clip),
  duplicate = pastedAnimationClip(project, animationPacket);
assert.notEqual(duplicate.uid, clip.uid);
assert.equal(duplicate.name, 'walk2');
assert.equal(duplicate.loop, 'hold');
assert.deepEqual(duplicate.tracks, clip.tracks);
assert.notEqual(duplicate.tracks.Alpha, clip.tracks.Alpha);
project.animations.push(duplicate);
assert.equal(pastedAnimationClip(project, animationPacket).name, 'walk3');
const imported = pastedAnimationClip(destination, animationPacket);
assert.deepEqual(
  Object.keys(imported.tracks),
  ['a2'],
  'whole-animation copies also reconnect to matching destination groups'
);
console.log(
  'Animation clipboard: channels, Molang, pre/post, transitions, cursor alignment, name matching, end frames and independent animation copies passed.'
);
