import { constrainAnimationEnd } from '../model.js';
import { combineTimelineSelection, preferredTimelineChannel } from './timeline-selection.js';
import { captureKeyTimeScale, projectKeyTimeScale } from './key-time-scale.js';
import { captureKeyTimeMove, projectKeyTimeMove } from './key-time-move.js';
import { selectedAnimationTransitions, combineTransitionSelection } from './transition-selection.js';

// Key/end drags stay in their original group/clip and ignore pointer Y;
// panning and marquee selection use both axes. Edits commit only on release.
export function bindAnimationTimeline({
  state,
  $,
  timeline,
  activeClip,
  selectItem,
  selectKey,
  selectKeys,
  selectTransition,
  selectTransitions,
  clearKeys,
  setFrame,
  onScrubStart = () => {},
  onScrubEnd = () => {},
  moveKey,
  moveKeys,
  scaleKeys,
  setEndFrame,
  getRevision = () => null
}) {
  const viewport = $('#animationTimeline');
  let drag = null,
    animationFrame = null,
    suppressEndContext = false;
  let keyAnchor = null,
    segmentAnchor = null;

  function valid(gesture) {
    return (
      state.mode === 'animate' &&
      state.project === gesture.project &&
      activeClip() === gesture.clip &&
      (!(gesture.scale || gesture.translation) || gesture.revision === getRevision())
    );
  }

  function cleanup() {
    if (animationFrame !== null) cancelAnimationFrame(animationFrame);
    animationFrame = null;
    viewport.classList.remove('is-key-dragging', 'is-end-dragging', 'is-panning', 'is-marquee-selecting');
    if (drag) {
      if (drag.kind === 'marquee') {
        if (drag.transitions) timeline.previewTransitions(null);
        else timeline.previewSelection(null);
      }
      if (drag.scale || drag.translation) {
        timeline.previewKeyScale(null);
        timeline.previewEnd(null);
      } else if (drag.key) {
        for (const key of drag.keys) {
          key.classList.remove('is-dragging');
          key.style.setProperty('--animation-key-frame', String(drag.from));
        }
        timeline.previewKeyMove(null);
      } else if (drag.kind === 'end') timeline.previewEnd(null);
      if (viewport.hasPointerCapture(drag.pointerId)) viewport.releasePointerCapture(drag.pointerId);
    }
    drag = null;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('blur', cancel);
    window.removeEventListener('keydown', cancelMarquee);
  }

  function preview() {
    if (drag.kind === 'marquee') {
      const end = timeline.pointAt(drag.clientX, drag.clientY);
      if (drag.transitions) {
        drag.selection = combineTransitionSelection(
          drag.previous,
          timeline.segmentsInBox(drag.start, end),
          drag.selectionMode
        );
        timeline.previewTransitions(drag.selection, drag.start, end);
      } else {
        drag.selection = combineTimelineSelection(
          drag.previous,
          timeline.keysInBox(drag.start, end),
          drag.clip,
          drag.selectionMode
        );
        timeline.previewSelection(drag.selection, drag.start, end);
      }
      return;
    }
    drag.target = Math.max(0, Math.round(timeline.frameAt(drag.clientX) + drag.offset));
    if (drag.scale || drag.translation) {
      // A return to the press point is an exact no-op even for subframes.
      drag.target = Math.max(
        drag.scale?.anchor ?? -Infinity,
        drag.from + Math.round(timeline.frameAt(drag.clientX) + drag.offset - drag.from)
      );
      const signature = `${drag.target}:${drag.clampToEnd}`;
      if (drag.previewSignature === signature) return;
      drag.previewSignature = signature;
      const projected = drag.scale
        ? projectKeyTimeScale(drag.scale, drag.target, drag.clampToEnd)
        : projectKeyTimeMove(drag.translation, drag.target, drag.clampToEnd);
      timeline.ensureFrame(projected.length);
      timeline.previewKeyScale(projected);
      timeline.previewEnd(projected.length);
      return;
    }
    if (drag.kind === 'end') drag.target = Math.max(drag.minimum, drag.target);
    timeline.ensureFrame(drag.target);
    if (drag.key) {
      timeline.previewKeyMove(drag.uid, drag.from, drag.target, drag.channel);
      for (const key of drag.keys) key.style.setProperty('--animation-key-frame', String(drag.target));
    } else timeline.previewEnd(drag.target);
  }

  function move(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!valid(drag)) return cleanup();
    if (drag.kind === 'pan') {
      event.preventDefault();
      timeline.pan(event.clientX - drag.clientX, event.clientY - drag.clientY);
      drag.clientX = event.clientX;
      drag.clientY = event.clientY;
      return;
    }
    drag.clientX = event.clientX;
    drag.clampToEnd = event.shiftKey;
    if (drag.kind === 'marquee') drag.clientY = event.clientY;
    const distance =
      drag.kind === 'marquee'
        ? Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY)
        : Math.abs(event.clientX - drag.startX);
    if (!drag.moved && distance >= 3) {
      timeline.cancelFocus();
      drag.moved = true;
      viewport.classList.add(
        drag.kind === 'end' ? 'is-end-dragging' : drag.kind === 'marquee' ? 'is-marquee-selecting' : 'is-key-dragging'
      );
      if (!drag.scale && !drag.translation) for (const key of drag.keys || []) key.classList.add('is-dragging');
    }
    if (drag.moved || drag.kind === 'end') preview();
  }

  function autoScroll(now) {
    if (!drag || !valid(drag)) return cleanup();
    const elapsed = Math.min(50, now - drag.lastTime);
    drag.lastTime = now;
    if (drag.moved) {
      const bounds = viewport.getBoundingClientRect();
      const left = viewport.querySelector('.animation-bone-column').getBoundingClientRect().right;
      const right = bounds.left + viewport.clientWidth;
      const speed =
        drag.clientX < left + 32
          ? -Math.min(1, (left + 32 - drag.clientX) / 32)
          : drag.clientX > right - 32
            ? Math.min(1, (drag.clientX - right + 32) / 32)
            : 0;
      const top = viewport.querySelector('[data-animation-ruler]').getBoundingClientRect().bottom,
        bottom = bounds.top + viewport.clientHeight;
      const vertical =
        drag.kind === 'marquee'
          ? drag.clientY < top + 20
            ? -Math.min(1, (top + 20 - drag.clientY) / 20)
            : drag.clientY > bottom - 20
              ? Math.min(1, (drag.clientY - bottom + 20) / 20)
              : 0
          : 0;
      if (speed || vertical) {
        timeline.refresh();
        timeline.pan(-speed * elapsed * 0.9, -vertical * elapsed * 0.9);
        preview();
      }
    }
    animationFrame = requestAnimationFrame(autoScroll);
  }

  function finish(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    move(event);
    if (!drag) return;
    const gesture = drag;
    cleanup();
    if (!valid(gesture)) return;
    if (gesture.kind === 'pan') return;
    if (gesture.kind === 'marquee') {
      if (gesture.transitions) {
        if (gesture.moved) selectTransitions(gesture.selection);
        else if (gesture.segment) {
          const range =
            gesture.add && !gesture.toggle
              ? timeline.rangeTransitions(gesture.anchor, gesture.segment)
              : [gesture.segment];
          selectTransitions(
            combineTransitionSelection(
              gesture.previous,
              range,
              gesture.toggle ? 'toggle' : gesture.add ? 'add' : 'replace'
            )
          );
          segmentAnchor = { ...gesture.segment, project: state.project, clip: activeClip() };
        } else if (gesture.selectionMode === 'replace') {
          segmentAnchor = null;
          selectTransitions([]);
        }
      } else if (gesture.moved) selectKeys(gesture.selection);
      else if (gesture.selectionMode === 'replace') {
        keyAnchor = null;
        clearKeys();
      }
      return;
    }
    if (gesture.kind === 'end') setEndFrame(gesture.target);
    else if (gesture.scale) {
      if (gesture.moved) scaleKeys(gesture.scale, gesture.target, event.shiftKey);
      else selectKey(gesture.uid, gesture.from, { toggle: true, channel: gesture.channel });
    } else if (gesture.translation) {
      if (gesture.moved) moveKeys(gesture.translation, gesture.target, event.shiftKey);
      else if (gesture.deferSelection) selectKey(gesture.uid, gesture.from, { channel: gesture.channel });
    } else if (gesture.moved) moveKey(gesture.uid, gesture.from, gesture.target, event.shiftKey, gesture.channel);
  }

  function cancel(event) {
    if (!event || event.type === 'blur' || event.pointerId === drag?.pointerId) cleanup();
  }

  function cancelMarquee(event) {
    if (!drag || (drag.kind !== 'marquee' && !drag.scale && !drag.translation) || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    cleanup();
  }

  function capture(event) {
    // Synthetic pointers used by isolated UI tests have no native capture.
    try {
      viewport.setPointerCapture(event.pointerId);
    } catch {}
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', cancelMarquee);
    if (drag.kind !== 'pan') animationFrame = requestAnimationFrame(autoScroll);
  }

  function beginKey(event, key) {
    cleanup();
    segmentAnchor = null;
    const uid = key.dataset.groupUid,
      from = Number(key.dataset.animationKey);
    const channel =
      key.dataset.animationChannel ||
      (!event.shiftKey && !event.ctrlKey ? preferredTimelineChannel(activeClip(), uid, from, state.tool) : null);
    const target = { uid, frame: from, ...(channel ? { channel } : {}) };
    const anchor = keyAnchor?.project === state.project && keyAnchor?.clip === activeClip() ? keyAnchor : null;
    const range = event.shiftKey && !event.ctrlKey ? timeline.rangeKeys(anchor, target) : null;
    const scale = event.ctrlKey
      ? captureKeyTimeScale(activeClip(), state.selectedAnimationKeys || [], uid, from, channel)
      : null;
    const markerChannel = key.dataset.animationChannel || null;
    const previousMove =
      !event.ctrlKey && !event.shiftKey
        ? captureKeyTimeMove(activeClip(), state.selectedAnimationKeys || [], uid, from, markerChannel)
        : null;
    if (!scale && !previousMove) selectKey(uid, from, { toggle: event.ctrlKey, add: event.shiftKey, channel, range });
    const translation =
      previousMove ||
      (!scale && !event.ctrlKey
        ? captureKeyTimeMove(activeClip(), state.selectedAnimationKeys || [], uid, from, markerChannel)
        : null);
    keyAnchor = { ...target, project: state.project, clip: activeClip() };
    // Selecting a folded marker expands the group and replaces its DOM row.
    // Capture the viewport and continue the gesture on the visible channels.
    const keys = timeline.keyElements(uid, from, channel);
    drag = {
      kind: 'key',
      uid,
      channel,
      from,
      target: from,
      scale,
      translation,
      deferSelection: Boolean(previousMove),
      revision: getRevision(),
      clampToEnd: event.shiftKey,
      key: keys[0] || key,
      keys: keys.length ? keys : [key],
      pointerId: event.pointerId,
      clientX: event.clientX,
      startX: event.clientX,
      offset: from - timeline.frameAt(event.clientX),
      moved: false,
      project: state.project,
      clip: activeClip(),
      lastTime: performance.now()
    };
    capture(event);
  }

  function beginMarquee(event, transitions = false, segment = null) {
    cleanup();
    timeline.cancelFocus();
    drag = {
      kind: 'marquee',
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      clientX: event.clientX,
      clientY: event.clientY,
      start: timeline.pointAt(event.clientX, event.clientY),
      moved: false,
      transitions,
      segment,
      add: event.shiftKey,
      toggle: event.ctrlKey,
      anchor:
        segmentAnchor?.project === state.project && segmentAnchor?.clip === activeClip()
          ? segmentAnchor
          : state.selectedAnimationTransition?.clipUid === activeClip().uid
            ? state.selectedAnimationTransition
            : null,
      previous: transitions
        ? selectedAnimationTransitions(state, activeClip())
        : (state.selectedAnimationKeys || []).filter((key) => key.clipUid === activeClip().uid),
      selectionMode: event.ctrlKey ? 'remove' : event.shiftKey ? 'add' : 'replace',
      project: state.project,
      clip: activeClip(),
      lastTime: performance.now()
    };
    capture(event);
  }

  function beginEnd(event) {
    cleanup();
    suppressEndContext = true;
    drag = {
      kind: 'end',
      pointerId: event.pointerId,
      clientX: event.clientX,
      startX: event.clientX,
      offset: 0,
      minimum: constrainAnimationEnd(activeClip(), 1),
      moved: false,
      project: state.project,
      clip: activeClip(),
      lastTime: performance.now()
    };
    preview();
    capture(event);
  }

  viewport.addEventListener('pointerdown', (event) => {
    suppressEndContext = false;
    if (event.target.closest('[data-animation-add-key]')) {
      event.stopPropagation();
      return;
    }
    if (event.button === 1) {
      event.preventDefault();
      event.stopPropagation();
      cleanup();
      viewport.focus({ preventScroll: true });
      drag = {
        kind: 'pan',
        pointerId: event.pointerId,
        clientX: event.clientX,
        clientY: event.clientY,
        project: state.project,
        clip: activeClip()
      };
      viewport.classList.add('is-panning');
      capture(event);
      return;
    }
    if (event.button === 2 && event.target.closest('[data-animation-ruler]')) {
      event.preventDefault();
      event.stopPropagation();
      if (timeline.frameAt(event.clientX) < 0) {
        suppressEndContext = true;
        return;
      }
      if (activeClip()) {
        viewport.focus({ preventScroll: true });
        beginEnd(event);
      }
      return;
    }
    if (event.button !== 0) return;
    const bone = event.target.closest('[data-animation-bone]');
    if (bone) {
      keyAnchor = segmentAnchor = null;
      clearKeys();
      selectItem(bone.dataset.animationBone, { toggle: event.ctrlKey, range: event.shiftKey });
      return;
    }
    if (!activeClip()) return;
    const key = event.target.closest('[data-animation-key]');
    const segment = event.target.closest('[data-animation-segment]');
    const ruler = event.target.closest('[data-animation-ruler]');
    if (!key && !event.target.closest('.animation-track-column')) return;
    if (ruler && timeline.frameAt(event.clientX) < 0) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    viewport.focus({ preventScroll: true });
    if (event.altKey && !ruler) {
      const item = segment?.closest('[data-animation-channel].animation-timeline-row')
        ? {
            clipUid: activeClip().uid,
            uid: segment.dataset.groupUid,
            channel: segment.dataset.animationChannel,
            from: Number(segment.dataset.animationFrom),
            to: Number(segment.dataset.animationTo)
          }
        : null;
      return beginMarquee(event, true, item);
    }
    if (key) return beginKey(event, key);
    if (segment) {
      if (!segment.closest('[data-animation-channel].animation-timeline-row')) return;
      keyAnchor = null;
      segmentAnchor = {
        project: state.project,
        clip: activeClip(),
        uid: segment.dataset.groupUid,
        channel: segment.dataset.animationChannel,
        from: Number(segment.dataset.animationFrom),
        to: Number(segment.dataset.animationTo)
      };
      selectTransition(
        segment.dataset.groupUid,
        segment.dataset.animationChannel,
        Number(segment.dataset.animationFrom),
        Number(segment.dataset.animationTo)
      );
      return;
    }
    if (!ruler) return beginMarquee(event);
    const project = state.project,
      clip = activeClip();
    state.timelineScrubbing = true;
    onScrubStart();
    let clientX = event.clientX,
      control = event.ctrlKey,
      pendingScrub = false;
    const updateScrub = (defer = false) => {
      pendingScrub = defer;
      if (state.mode === 'animate' && state.project === project && activeClip() === clip)
        setFrame(timeline.frameAt(clientX), { snap: !control, defer });
    };
    const scrub = (pointer) => {
      if (pointer.pointerId !== event.pointerId) return;
      clientX = pointer.clientX;
      control = pointer.ctrlKey;
      updateScrub(true);
    };
    const modifier = (key) => {
      if (key.key !== 'Control') return;
      control = key.ctrlKey || key.type === 'keydown';
      updateScrub();
    };
    const cleanupScrub = () => {
      if (pendingScrub) updateScrub();
      state.timelineScrubbing = false;
      window.removeEventListener('pointermove', scrub);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('keydown', modifier);
      window.removeEventListener('keyup', modifier);
      window.removeEventListener('blur', cleanupScrub);
      onScrubEnd();
    };
    const end = (pointer) => {
      if (pointer.pointerId !== event.pointerId) return;
      cleanupScrub();
    };
    updateScrub();
    window.addEventListener('pointermove', scrub);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('keydown', modifier);
    window.addEventListener('keyup', modifier);
    window.addEventListener('blur', cleanupScrub);
  });

  // Suppress Chromium's directional middle-button autoscroll as well as its
  // auxiliary click; the captured pointer gesture owns movement and release.
  for (const type of ['mousedown', 'auxclick'])
    viewport.addEventListener(type, (event) => {
      if (event.button === 1) event.preventDefault();
    });

  viewport.addEventListener('contextmenu', (event) => {
    if (!suppressEndContext && !event.target.closest('[data-animation-ruler]')) return;
    event.preventDefault();
    event.stopPropagation();
    // Windows may send contextmenu on press or release. The pointer gesture
    // owns both, including a release outside the ruler after pointer capture.
    if (suppressEndContext) return;
    if (activeClip() && timeline.frameAt(event.clientX) >= 0)
      setEndFrame(Math.max(0, Math.round(timeline.frameAt(event.clientX))));
  });

  viewport.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      event.stopPropagation();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1);
      timeline.zoom(delta, event.clientX);
      if (drag?.moved) preview();
    },
    { passive: false }
  );
}
