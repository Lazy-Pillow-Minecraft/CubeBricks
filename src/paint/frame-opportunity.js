// Prefer displaying the current stroke before continuing its next CPU batch.
// Hidden/occluded windows may suspend RAF, so committing pixels must also have
// a task-based exit. MessageChannel remains usable when background timers are
// throttled and runs after the current group of frame callbacks.
export function paintFrameOpportunity({
  requestFrame = globalThis.requestAnimationFrame?.bind(globalThis),
  cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis),
  ownerDocument = globalThis.document,
  maxWaitMs = 50
} = {}) {
  return new Promise((resolve) => {
    let finished = false,
      frame = null,
      timer = null;
    const channel = typeof MessageChannel === 'function' ? new MessageChannel() : null;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (frame !== null) cancelFrame?.(frame);
      ownerDocument?.removeEventListener?.('visibilitychange', visibilityChanged);
      channel?.port1.close();
      channel?.port2.close();
      resolve();
    };
    const enqueue = () => {
      if (!finished) {
        if (channel) channel.port2.postMessage(null);
        else setTimeout(finish, 0);
      }
    };
    const visibilityChanged = () => {
      if (ownerDocument.hidden) enqueue();
    };
    if (channel) channel.port1.onmessage = finish;
    if (!requestFrame || ownerDocument?.hidden) {
      enqueue();
      return;
    }
    ownerDocument?.addEventListener?.('visibilitychange', visibilityChanged);
    timer = setTimeout(enqueue, maxWaitMs);
    frame = requestFrame(enqueue);
  });
}
