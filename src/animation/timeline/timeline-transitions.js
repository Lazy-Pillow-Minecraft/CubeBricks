const DURATION = 320;
const FADE_DURATION = 420;
const EASING = 'cubic-bezier(.25, .1, .25, 1)';

// Keep the final layout and hit targets live while the compositor moves the
// visible rows between layouts. Departing channel lines are decorative only.
export function createTimelineTransitions(viewport) {
  const animations = new Set(),
    ghosts = new Map();
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function cancel() {
    for (const animation of animations) animation.cancel();
    animations.clear();
    for (const { row } of ghosts.values()) row.remove();
    ghosts.clear();
  }

  function capture(mounted, labels) {
    if (reducedMotion() || !viewport.clientHeight) {
      cancel();
      return null;
    }
    const origin = viewport.querySelector('.animation-track-column').getBoundingClientRect().top;
    const rows = new Map(),
      groups = new Map();
    const rememberRow = (id, row, uid, channel) => {
      const style = getComputedStyle(row);
      rows.set(id, {
        row,
        uid,
        channel,
        top: row.getBoundingClientRect().top - origin,
        opacity: Number(style.opacity),
        background: style.backgroundColor
      });
    };
    for (const [id, { row }] of mounted) rememberRow(id, row, row.dataset.groupUid, row.dataset.animationChannel);
    // A quick reversal also picks up the outer lines still converging from
    // the previous collapse, rather than restarting them at the center.
    for (const [id, { row, uid, channel }] of ghosts) if (!rows.has(id)) rememberRow(id, row, uid, channel);
    for (const [uid, label] of labels) {
      const bounds = label.getBoundingClientRect();
      const name = label.querySelector('.animation-bone-name'),
        channels = label.querySelector('.animation-channel-names');
      groups.set(uid, {
        top: bounds.top - origin,
        height: bounds.height,
        nameColor: getComputedStyle(name).color,
        textOpacity: getComputedStyle(channels).opacity,
        textTransforms: [...channels.children].map((span) => getComputedStyle(span).transform)
      });
    }
    cancel();
    return { rows, groups };
  }

  function animate(
    element,
    keyframes,
    { duration = DURATION, easing = EASING, hold = false, finished = () => {} } = {}
  ) {
    const animation = element.animate(keyframes, { duration, easing, fill: hold ? 'forwards' : 'none' });
    animations.add(animation);
    animation.finished.then(
      () => {
        if (!hold) animations.delete(animation);
        finished();
      },
      () => {}
    );
    return animation;
  }

  function fadeBackground(element, from, to, finished) {
    // Alpha has its own, slower linear timeline: centering and row movement
    // may finish first without making the highlight jump to its final value.
    animate(element, [{ backgroundColor: from }, { backgroundColor: to }], {
      duration: FADE_DURATION,
      easing: 'linear',
      finished
    });
  }

  function animateLabelText(label, previous) {
    const name = label.querySelector('.animation-bone-name'),
      channels = label.querySelector('.animation-channel-names');
    const color = getComputedStyle(name).color,
      opacity = getComputedStyle(channels).opacity;
    if (previous.nameColor !== color)
      animate(name, [{ color: previous.nameColor }, { color }], { duration: FADE_DURATION, easing: 'linear' });
    if (previous.textOpacity !== opacity)
      animate(channels, [{ opacity: previous.textOpacity }, { opacity }], {
        duration: FADE_DURATION,
        easing: 'linear'
      });
    for (const [index, span] of [...channels.children].entries()) {
      const transform = getComputedStyle(span).transform;
      if (previous.textTransforms[index] !== transform)
        animate(span, [{ transform: previous.textTransforms[index] }, { transform }]);
    }
  }

  function play(before, mounted, labels) {
    if (!before) return;
    for (const [id, { row }] of mounted) {
      const previous = before.rows.get(id),
        group = before.groups.get(row.dataset.groupUid);
      if (!group) continue;
      const from = previous?.top ?? group.top + (group.height - row.offsetHeight) / 2;
      const delta = from - parseFloat(row.style.top);
      const opacity =
        previous?.opacity ?? (row.dataset.animationChannel && row.dataset.animationChannel !== 'scale' ? 0 : 1);
      const source =
        previous ?? before.rows.get(`${row.dataset.groupUid}:all`) ?? before.rows.get(`${row.dataset.groupUid}:scale`);
      const background = getComputedStyle(row).backgroundColor;
      const fromBackground = source?.background ?? background;
      if (Math.abs(delta) > 0.1 || opacity < 1)
        animate(row, [
          { transform: `translateY(${delta}px)`, opacity },
          { transform: 'translateY(0)', opacity: 1 }
        ]);
      if (fromBackground !== background) fadeBackground(row, fromBackground, background);
    }
    for (const [uid, label] of labels) {
      const previous = before.groups.get(uid);
      if (!previous) continue;
      const delta = previous.top - parseFloat(label.style.top),
        height = label.style.height;
      if (Math.abs(delta) > 0.1 || Math.abs(previous.height - parseFloat(height)) > 0.1)
        animate(label, [
          { transform: `translateY(${delta}px)`, height: `${previous.height}px` },
          { transform: 'translateY(0)', height }
        ]);
      // The name follows the label's interpolated center. Channel captions
      // fan out around that same center and fade independently of row motion.
      animateLabelText(label, previous);
    }
    for (const [id, previous] of before.rows) {
      const collapsed = mounted.get(`${previous.uid}:all`);
      if (mounted.has(id) || !collapsed || !previous.channel || previous.channel === 'scale') continue;
      const row = previous.row.cloneNode(true);
      // Ghosts must never participate in key selection, scrubbing, tooltips,
      // keyboard focus or virtual-row queries while the real union row is live.
      for (const element of [row, ...row.querySelectorAll('*')]) {
        for (const attribute of [...element.attributes])
          if (attribute.name.startsWith('data-')) element.removeAttribute(attribute.name);
      }
      row.classList.add('animation-transition-ghost');
      row.inert = true;
      row.setAttribute('aria-hidden', 'true');
      row.style.top = `${previous.top}px`;
      collapsed.row.parentElement.append(row);
      ghosts.set(id, { row, uid: previous.uid, channel: previous.channel });
      const movement = animate(
        row,
        [
          { transform: 'translateY(0)', opacity: previous.opacity },
          { transform: `translateY(${parseFloat(collapsed.row.style.top) - previous.top}px)`, opacity: 0 }
        ],
        { hold: true }
      );
      fadeBackground(row, previous.background, 'transparent', () => {
        row.remove();
        movement.cancel();
        animations.delete(movement);
        if (ghosts.get(id)?.row === row) ghosts.delete(id);
      });
    }
  }

  return { capture, play, cancel };
}
