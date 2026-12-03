// Editing retains playback intent. Playhead scrubbing pauses through the
// controller; reaching a non-looping end also switches playback off.
export function createAnimationTransport(state, { now = () => performance.now() } = {}) {
  let context = null,
    lastTime = now(),
    wasHeld = false;
  function seek() {
    lastTime = now();
  }
  function pause() {
    state.timelinePlaying = false;
    seek();
  }
  function update(clip, advance) {
    const time = now();
    if (context?.project !== state.project || context?.clip !== clip || context?.mode !== state.mode) {
      context = { project: state.project, clip, mode: state.mode };
      lastTime = time;
      wasHeld = false;
    }
    const held = state.timelineScrubbing || state.dragging?.type === 'animation-transform';
    if (held || wasHeld) lastTime = time;
    wasHeld = Boolean(held);
    if (!state.timelinePlaying || !clip || held) {
      lastTime = time;
      return { advanced: false, running: false };
    }
    const delta = Math.max(0, (time - lastTime) / 1000);
    lastTime = time;
    const next = advance(delta);
    state.timelineFrame = next.frame;
    if (!next.playing) state.timelinePlaying = false;
    return { advanced: true, running: next.playing };
  }
  return { pause, seek, update };
}
