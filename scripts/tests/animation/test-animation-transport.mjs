import assert from 'node:assert/strict';
import { createAnimationTransport } from '../../../src/animation/preview/transport.js';
import { advanceAnimation } from '../../../src/animation/preview/playback.js';

let time = 0,
  calls = 0;
const state = { mode: 'animate', project: {}, timelinePlaying: true, timelineFrame: 0 };
const clip = { length: 24, fps: 24, loop: 'loop' };
const transport = createAnimationTransport(state, { now: () => time });
const step = (ms, revision = 0, animation = clip) => {
  time += ms;
  return transport.update(animation, (seconds) => {
    calls++;
    return advanceAnimation(animation, state.timelineFrame, seconds);
  });
};
step(0);
step(500);
assert.equal(state.timelineFrame, 12);
state.timelineScrubbing = true;
state.timelineFrame = 6;
step(2000);
assert.equal(state.timelineFrame, 6);
assert.equal(state.timelinePlaying, true);
state.timelineScrubbing = false;
step(10000);
assert.equal(state.timelineFrame, 6, 'a held edit never catches up its suspended wall-clock time');
step(250);
assert.equal(state.timelineFrame, 12);
state.dragging = { type: 'animation-transform' };
step(4000);
assert.equal(state.timelineFrame, 12);
assert.equal(state.timelinePlaying, true);
state.dragging = null;
step(10000);
assert.equal(state.timelineFrame, 12);
step(250);
assert.equal(state.timelineFrame, 18);
state.mode = 'edit';
step(1000, 0, null);
state.mode = 'animate';
step(20000);
assert.equal(state.timelineFrame, 18);
step(250);
assert.equal(state.timelineFrame, 0);
state.timelineFrame = 5;
transport.seek();
step(250);
assert.equal(state.timelineFrame, 11);
state.project = {};
step(1000);
assert.equal(state.timelineFrame, 11, 'undo/project replacement retains the play switch without jumping');
assert.equal(state.timelinePlaying, true);

for (const loop of ['hold', 'once']) {
  const animation = { length: 24, fps: 24, loop };
  state.timelinePlaying = true;
  state.timelineFrame = 0;
  transport.seek();
  step(0, 0, animation);
  const end = step(1000, 0, animation);
  assert.equal(end.running, false);
  assert.equal(state.timelineFrame, loop === 'hold' ? 24 : 0);
  assert.equal(state.timelinePlaying, false, 'non-looping completion turns playback off naturally');
  const atEnd = calls;
  step(60000, 0, animation);
  assert.equal(calls, atEnd, 'completed non-looping clips do not keep requesting playback samples');
  if (loop === 'hold') {
    animation.length = 48;
    step(60000, 1, animation);
    assert.equal(state.timelineFrame, 24, 'editing a completed clip does not restart it');
    assert.equal(state.timelinePlaying, false);
    state.timelinePlaying = true;
    transport.seek();
    step(250, 1, animation);
    assert.equal(state.timelineFrame, 30);
  }
}
state.timelinePlaying = true;
step(1000, 0, null);
assert.equal(state.timelinePlaying, true, 'an empty animation list retains the switch');
transport.pause();
assert.equal(state.timelinePlaying, false);
step(2000);
assert.equal(state.timelinePlaying, false);
console.log(
  'Animation transport: sticky play intent, seeking, held edits, mode/undo contexts and terminal loop behavior passed.'
);
