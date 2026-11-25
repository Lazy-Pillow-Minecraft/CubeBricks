import { ANIMATION_CHANNELS } from './model.js';

const LABEL_WIDTH = 180;
const LEAD_IN = 24;

// The end frame controls playback, not the size of the editing canvas. Grow
// the canvas while scrolling and keep only visible ruler numbers in the DOM.
export function createAnimationTimeline({ state, $, escapeHtml }) {
  const viewport = $('#animationTimeline');
  let content, ruler, ticks, clip, endPreview = null, trackWidth = 0, lastTicks = '', frameWidth = 18;
  let rows = [], lastWindow = '', rowRevision = 0, lastPlayhead = '', lastEnd = '';
  const mounted = new Map();
  const visibleWidth = () => Math.max(1, viewport.clientWidth - LABEL_WIDTH);
  const tickStep = () => Math.max(1, 2 ** Math.ceil(Math.log2(56 / frameWidth)));

  function extend(required = 0) {
    if (!content || !viewport.clientWidth) return;
    const width = visibleWidth(), tickWidth = frameWidth * tickStep();
    if (LEAD_IN + required + frameWidth < trackWidth && viewport.scrollLeft + width + tickWidth < trackWidth) return;
    trackWidth = Math.ceil(Math.max(720, trackWidth, LEAD_IN + required + width, viewport.scrollLeft + width * 2) / tickWidth) * tickWidth;
    content.style.setProperty('--animation-track-width', `${trackWidth}px`);
  }

  function updateRuler() {
    if (!ticks) return;
    const step = tickStep(), tickWidth = frameWidth * step;
    const first = Math.max(0, Math.floor((viewport.scrollLeft - LEAD_IN) / tickWidth) - 1);
    const last = Math.min(Math.ceil((trackWidth - LEAD_IN) / tickWidth), Math.ceil((viewport.scrollLeft + visibleWidth() - LEAD_IN) / tickWidth) + 1);
    const signature = `${first}:${last}:${frameWidth}`;
    if (signature === lastTicks) return;
    lastTicks = signature;
    ticks.innerHTML = Array.from({ length: last - first + 1 }, (_, offset) => {
      const tick = first + offset;
      // Draw the visible ticks individually. Rounding each position avoids
      // fractional repeating-gradient bands when the canvas is highly zoomed.
      const minor = [1, 2, 3].map(part => `<i aria-hidden="true" style="left:${Math.round(LEAD_IN + (tick + part / 4) * tickWidth)}px"></i>`).join('');
      return `<span style="left:${Math.round(LEAD_IN + tick * tickWidth)}px">${tick * step}</span>${minor}`;
    }).join('');
  }

  function refresh() {
    if (!content) return;
    const width = viewport.clientWidth, height = viewport.clientHeight, left = viewport.scrollLeft, top = viewport.scrollTop;
    extend(state.timelineFrame * frameWidth);
    const playhead = `${LEAD_IN + state.timelineFrame * frameWidth}px`;
    if (playhead !== lastPlayhead) {
      lastPlayhead = playhead;
      ruler.style.setProperty('--animation-playhead', playhead);
      content.querySelector('.animation-playhead').style.transform = `translateX(${playhead})`;
    }
    if (ruler) {
      const end = `${LEAD_IN + (endPreview ?? clip?.length ?? 0) * frameWidth}px`;
      if (end !== lastEnd) { lastEnd = end; ruler.style.setProperty('--animation-end', end); }
      ruler.classList.toggle('has-animation', Boolean(clip));
    }
    paintWindow(width, height, left, top);
    updateRuler();
  }

  function paintWindow(width, height, left, top) {
    const first = Math.max(0, Math.floor((top - 26) / 32) - 2);
    const last = Math.min(rows.length, Math.ceil((top + height) / 32) + 2);
    const from = (left - LEAD_IN - 24) / frameWidth;
    const to = (left + Math.max(1, width - LABEL_WIDTH) - LEAD_IN + 24) / frameWidth;
    const signature = `${first}:${last}:${from}:${to}:${rowRevision}`;
    if (signature === lastWindow) return;
    lastWindow = signature;
    const wanted = new Set(), labels = content.querySelector('.animation-bone-column'), tracks = content.querySelector('.animation-track-column');
    for (let index = first; index < last; index++) {
      const { node, frames } = rows[index]; wanted.add(node.uid);
      let pair = mounted.get(node.uid);
      if (!pair) {
        const label = document.createElement('button'), row = document.createElement('div');
        label.type = 'button'; label.className = 'animation-bone-label animation-virtual-label'; label.dataset.animationBone = node.uid;
        row.className = 'animation-timeline-row animation-track'; row.dataset.animationBoneRow = row.dataset.groupUid = node.uid;
        row.dataset.animationTrack = '';
        labels.append(label); tracks.append(row); mounted.set(node.uid, pair = { label, row, keys: new Map() });
      }
      pair.label.textContent = node.name; pair.label.style.top = pair.row.style.top = `${26 + index * 32}px`;
      pair.label.classList.toggle('active', state.selectedUids?.has(node.uid) === true);
      let low = 0, high = frames.length;
      while (low < high) { const middle = (low + high) >>> 1; if (frames[middle] < from) low = middle + 1; else high = middle; }
      const visible = new Set();
      for (let i = low; i < frames.length && frames[i] <= to; i++) {
        const frame = frames[i]; visible.add(frame);
        let key = pair.keys.get(frame);
        if (!key) {
          key = document.createElement('button'); key.type = 'button'; key.className = 'animation-key';
          key.dataset.animationKey = String(frame); key.dataset.groupUid = node.uid;
          key.style.setProperty('--animation-key-frame', String(frame)); key.setAttribute('aria-label', String(frame));
          pair.row.append(key); pair.keys.set(frame, key);
        }
        key.classList.toggle('active', state.selectedAnimationKeys?.some(selected => selected.clipUid === clip?.uid && selected.uid === node.uid && selected.frame === frame) === true);
      }
      for (const [frame, key] of pair.keys) if (!visible.has(frame) && !key.classList.contains('is-dragging')) { key.remove(); pair.keys.delete(frame); }
    }
    for (const [uid, pair] of mounted) if (!wanted.has(uid) && !pair.row.querySelector('.is-dragging')) {
      pair.label.remove(); pair.row.remove(); mounted.delete(uid);
    }
  }

  function render(animation, groups) {
    clip = animation;
    rows = groups.map(({ node }) => ({ node, frames: [...new Set(ANIMATION_CHANNELS.flatMap(channel =>
      clip?.tracks[node.uid]?.[channel]?.map(key => key.frame) || []))].sort((a, b) => a - b) }));
    const lastKey = rows.reduce((frame, row) => Math.max(frame, row.frames.at(-1) || 0), 0);
    trackWidth = Math.max(trackWidth, LEAD_IN + (lastKey + 8) * frameWidth, 720);
    if (!content) viewport.innerHTML = `<div class="animation-timeline-content"><div class="animation-bone-column"><div class="animation-bone-label animation-bone-header">ui.animation-groups</div></div><div class="animation-track-column"><div class="animation-track animation-ruler" data-animation-track data-animation-ruler><div class="animation-ruler-ticks"></div><div class="animation-ruler-after-end"></div><div class="animation-end-marker"></div></div><div class="animation-playhead"></div></div></div>`;
    content = viewport.querySelector('.animation-timeline-content');
    ruler = viewport.querySelector('[data-animation-ruler]');
    ticks = ruler.querySelector('.animation-ruler-ticks');
    content.style.setProperty('--animation-track-width', `${trackWidth}px`);
    content.style.height = `${26 + rows.length * 32}px`;
    viewport.style.setProperty('--animation-time-origin', `${LEAD_IN}px`);
    viewport.style.setProperty('--animation-frame-width', `${frameWidth}px`);
    rowRevision++; lastTicks = lastWindow = '';
    refresh();
  }

  const frameAt = clientX => (clientX - viewport.querySelector('.animation-track-column').getBoundingClientRect().left - LEAD_IN) / frameWidth;
  function zoom(delta, clientX) {
    if (!content) return;
    const bounds = viewport.getBoundingClientRect();
    const x = Math.max(0, LEAD_IN - viewport.scrollLeft, Math.min(visibleWidth(), clientX - bounds.left - LABEL_WIDTH));
    const anchor = (viewport.scrollLeft + x - LEAD_IN) / frameWidth;
    const nextWidth = Math.max(3, Math.min(120, frameWidth * Math.exp(-delta * .002)));
    trackWidth = Math.max(720, LEAD_IN + (trackWidth - LEAD_IN) * nextWidth / frameWidth);
    frameWidth = nextWidth;
    viewport.style.setProperty('--animation-frame-width', `${frameWidth}px`);
    content.style.setProperty('--animation-track-width', `${trackWidth}px`);
    viewport.scrollLeft = Math.max(0, LEAD_IN + anchor * frameWidth - x);
    refresh();
  }

  viewport.addEventListener('scroll', refresh, { passive: true });
  const resizeObserver = new ResizeObserver(refresh);
  resizeObserver.observe(viewport);
  return { render, refresh, frameAt, zoom, ensureFrame: frame => extend(frame * frameWidth),
    previewEnd: frame => { endPreview = frame; refresh(); } };
}
