import { createTimelineTransitions } from './timeline-transitions.js';
import { timelineKeyRange } from './timeline-selection.js';
import {
  indexTimelineGroups,
  layoutTimelineGroups,
  keyHasMolang,
  TIMELINE_ROW_HEIGHT as ROW_HEIGHT,
  TIMELINE_RULER_HEIGHT as RULER_HEIGHT
} from './timeline-layout.js';
import { findAnimationKey } from '../keys/keyframes.js';
import { channelTransitions } from '../keys/transitions.js';
import { ANIMATION_CHANNELS } from '../channels.js';
import { timelineEasingIconUrl, easingBadge } from '../ui/easing-icons.js';
import { timelineSegmentAppearance, timelineSegmentMask } from './timeline-segment.js';
import { previewTimelineKeyMove } from './timeline-key-preview.js';
import {
  selectedAnimationTransitions,
  transitionSelectionId,
  timelineTransitionRange,
  timelineTransitionsInBox
} from './transition-selection.js';
import { ConfigKey, configRegistry } from '../../common/config/app-config.js';
import { animationUsesMolang } from '../../common/core/animation-format.js';

const LABEL_WIDTH = 180;
const LEAD_IN = 24;

// Data indexes, selection-driven row layout and the visible DOM window are
// independent: playback must not rebuild track indexes or all group labels.
export function createAnimationTimeline({ state, $, escapeHtml }) {
  const viewport = $('#animationTimeline');
  let content,
    ruler,
    ticks,
    expandAllButton,
    clip,
    endPreview = null,
    trackWidth = 0,
    lastTicks = '',
    frameWidth = 18;
  let groups = [],
    rows = [],
    lastWindow = '',
    rowRevision = 0,
    lastPlayhead = '',
    lastEnd = '';
  let lastCheckerPosition = '',
    lastSelection = null,
    layoutDirty = true;
  let focusFrame = null;
  let pendingTransition = null,
    layoutProject,
    layoutClip;
  let marquee = null,
    previewKeys = null,
    previewSegments = null,
    keyMovePreview = null,
    keyScalePreview = null;
  const mounted = new Map(),
    mountedLabels = new Map();
  let expressionClip = null,
    expressionRevision = null;
  const expressionCache = new Map();
  function refreshExpressions(animation, revision) {
    if (expressionClip === animation && expressionRevision === revision) return;
    expressionClip = animation;
    expressionRevision = revision;
    expressionCache.clear();
    lastWindow = '';
  }
  function hasExpression(uid, channel, frame) {
    if (!animationUsesMolang(state.project)) return false;
    const id = `${uid}:${channel || 'all'}:${frame}`;
    if (!expressionCache.has(id)) {
      const track = (expressionClip || clip)?.tracks[uid];
      expressionCache.set(
        id,
        (channel ? [channel] : ANIMATION_CHANNELS).some((name) => keyHasMolang(findAnimationKey(track?.[name], frame)))
      );
    }
    return expressionCache.get(id);
  }
  const transitions = createTimelineTransitions(viewport);
  const visibleWidth = () => Math.max(1, viewport.clientWidth - LABEL_WIDTH);
  const tickStep = () => Math.max(1, 2 ** Math.ceil(Math.log2(56 / frameWidth)));

  function cancelFocus() {
    if (focusFrame !== null) cancelAnimationFrame(focusFrame);
    focusFrame = null;
  }

  function focusGroup(group) {
    if (!viewport.clientHeight) return;
    const center = RULER_HEIGHT + (group.first + group.count / 2) * ROW_HEIGHT;
    const target = Math.max(
      0,
      Math.min(viewport.scrollHeight - viewport.clientHeight, center - (viewport.clientHeight + RULER_HEIGHT) / 2)
    );
    const from = viewport.scrollTop;
    if (Math.abs(target - from) < 1 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      viewport.scrollTop = target;
      return;
    }
    const started = performance.now(),
      project = state.project,
      animation = clip;
    const step = (now) => {
      focusFrame = null;
      if (!viewport.isConnected || !viewport.clientHeight || state.project !== project || clip !== animation) return;
      const progress = Math.min(1, (now - started) / 250);
      viewport.scrollTop = from + (target - from) * (1 - (1 - progress) ** 3);
      if (progress < 1) focusFrame = requestAnimationFrame(step);
      refresh();
    };
    focusFrame = requestAnimationFrame(step);
  }

  function extend(required = 0) {
    if (!content || !viewport.clientWidth) return;
    const width = visibleWidth(),
      tickWidth = frameWidth * tickStep();
    if (LEAD_IN + required + frameWidth < trackWidth && viewport.scrollLeft + width + tickWidth < trackWidth) return;
    trackWidth =
      Math.ceil(Math.max(720, trackWidth, LEAD_IN + required + width, viewport.scrollLeft + width * 2) / tickWidth) *
      tickWidth;
    content.style.setProperty('--animation-track-width', `${trackWidth}px`);
  }

  function syncSelection() {
    const expandAll = configRegistry.get(ConfigKey.ANIMATION_EXPAND_ALL),
      pressed = String(expandAll);
    if (expandAllButton.getAttribute('aria-pressed') !== pressed) expandAllButton.setAttribute('aria-pressed', pressed);
    const firstKey = state.selectedAnimationKeys?.find((key) => key.clipUid === clip?.uid);
    const selected = firstKey ? new Set([firstKey.uid]) : state.selectedUids || new Set();
    const signature = `${clip?.uid}:${[...selected].join(',')}:${state.selectedUid || ''}:${expandAll}`;
    const changed = signature !== lastSelection;
    if (!changed && !layoutDirty) return;
    const sameContext = layoutProject === state.project && layoutClip === clip?.uid;
    const layout = layoutTimelineGroups(groups, selected, expandAll);
    const layoutChanged =
      rows.length !== layout.rows.length || rows.some((row, index) => row.id !== layout.rows[index].id);
    const highlightChanged =
      !layoutChanged && rows.some((row, index) => row.group.active !== layout.rows[index].group.active);
    const animate = lastSelection !== null && sameContext && (layoutChanged || highlightChanged);
    pendingTransition = animate ? transitions.capture(mounted, mountedLabels) : null;
    // Data refreshes update keyframes without replacing a running visual
    // transition. Only another layout or a project/clip switch interrupts it.
    if (!sameContext) transitions.cancel();
    layoutProject = state.project;
    layoutClip = clip?.uid;
    lastSelection = signature;
    layoutDirty = false;
    rows = layout.rows;
    rowRevision++;
    lastWindow = '';
    content.style.height = `${RULER_HEIGHT + rows.length * ROW_HEIGHT}px`;
    if (!changed) return;
    cancelFocus();
    const uid = selected.has(state.selectedUid) ? state.selectedUid : [...selected].at(-1);
    const group = layout.labels.find((group) => group.node.uid === uid);
    if (group) focusGroup(group);
  }

  function updateRuler() {
    if (!ticks) return;
    const step = tickStep(),
      tickWidth = frameWidth * step;
    const first = Math.max(0, Math.floor((viewport.scrollLeft - LEAD_IN) / tickWidth) - 1);
    const last = Math.min(
      Math.ceil((trackWidth - LEAD_IN) / tickWidth),
      Math.ceil((viewport.scrollLeft + visibleWidth() - LEAD_IN) / tickWidth) + 1
    );
    const signature = `${first}:${last}:${frameWidth}`;
    if (signature === lastTicks) return;
    lastTicks = signature;
    ticks.innerHTML = Array.from({ length: last - first + 1 }, (_, offset) => {
      const tick = first + offset;
      const minor = [1, 2, 3]
        .map(
          (part) => `<i aria-hidden="true" style="left:${Math.round(LEAD_IN + (tick + part / 4) * tickWidth)}px"></i>`
        )
        .join('');
      return `<span style="left:${Math.round(LEAD_IN + tick * tickWidth)}px">${tick * step}</span>${minor}`;
    }).join('');
  }

  function refresh() {
    if (!content) return;
    syncSelection();
    const width = viewport.clientWidth,
      height = viewport.clientHeight,
      left = viewport.scrollLeft,
      top = viewport.scrollTop;
    // Content moves at 1x; the quarter-speed offset makes the checkerboard
    // move at 0.75x on screen without changing keyframe coordinates.
    const checkerPosition = `${(left * 0.25) % 24}px ${(top * 0.25) % 24}px`;
    if (checkerPosition !== lastCheckerPosition) {
      lastCheckerPosition = checkerPosition;
      content.style.backgroundPosition = checkerPosition;
    }
    extend(state.timelineFrame * frameWidth);
    const playhead = `${LEAD_IN + state.timelineFrame * frameWidth}px`;
    if (playhead !== lastPlayhead) {
      lastPlayhead = playhead;
      ruler.style.setProperty('--animation-playhead', playhead);
      content.querySelector('.animation-playhead').style.transform = `translateX(${playhead})`;
    }
    const end = `${LEAD_IN + (endPreview ?? clip?.length ?? 0) * frameWidth}px`;
    if (end !== lastEnd) {
      lastEnd = end;
      ruler.style.setProperty('--animation-end', end);
    }
    ruler.classList.toggle('has-animation', Boolean(clip));
    paintWindow(width, height, left, top);
    if (pendingTransition) {
      const before = pendingTransition;
      pendingTransition = null;
      transitions.play(before, mounted, mountedLabels);
    }
    updateRuler();
  }

  function paintWindow(width, height, left, top) {
    const first = Math.max(0, Math.floor((top - RULER_HEIGHT) / ROW_HEIGHT) - 2);
    const last = Math.min(rows.length, Math.ceil((top + height) / ROW_HEIGHT) + 2);
    const from = (left - LEAD_IN - 24) / frameWidth;
    const to = (left + Math.max(1, width - LABEL_WIDTH) - LEAD_IN + 24) / frameWidth;
    const picked = previewKeys !== null ? [] : previewSegments || selectedAnimationTransitions(state, clip);
    const pickedIds = new Set(picked.map(transitionSelectionId));
    const signature = `${first}:${last}:${from}:${to}:${rowRevision}:${[...pickedIds].join(',')}:${state.tool}`;
    if (signature === lastWindow) return;
    lastWindow = signature;
    const wanted = new Set(),
      wantedLabels = new Set();
    const selection = new Map();
    for (const key of previewKeys ||
      (previewSegments !== null ? [] : keyScalePreview?.selection || state.selectedAnimationKeys || []))
      if (key.clipUid === clip?.uid) {
        const id = `${key.uid}:${key.frame}`;
        if (!selection.has(id)) selection.set(id, new Set());
        selection.get(id).add(key.channel || 'all');
      }
    const labels = content.querySelector('.animation-bone-column'),
      tracks = content.querySelector('.animation-track-column');
    for (let index = first; index < last; index++) {
      const item = rows[index],
        { node, frames: originalFrames, channel, group } = item;
      const projectedGroup = keyScalePreview?.groups.get(node.uid);
      const frames = projectedGroup
        ? channel
          ? projectedGroup.channels[channel]
          : projectedGroup.frames
        : originalFrames;
      wanted.add(item.id);
      wantedLabels.add(node.uid);
      let label = mountedLabels.get(node.uid);
      if (!label) {
        label = document.createElement('div');
        label.tabIndex = 0;
        label.setAttribute('role', 'button');
        label.className = 'animation-bone-label animation-virtual-label';
        label.dataset.animationBone = node.uid;
        label.innerHTML = `<span class="animation-bone-name" translate="no">${escapeHtml(node.name)}</span><span class="animation-channel-names" aria-hidden="true">${['position', 'scale', 'rotation'].map((channel) => `<span><span>ui.animation-${channel}</span><button type="button" data-animation-add-key="${channel}" title="ui.animation-add-key-at-playhead" aria-label="ui.animation-add-key-at-playhead">+</button></span>`).join('')}</span>`;
        labels.append(label);
        mountedLabels.set(node.uid, label);
      }
      if (label.dataset.layout !== node.name) {
        label.dataset.layout = node.name;
        label.querySelector('.animation-bone-name').textContent = node.name;
      }
      label.style.top = `${RULER_HEIGHT + group.first * ROW_HEIGHT}px`;
      label.style.height = `${group.count * ROW_HEIGHT}px`;
      label.classList.toggle('is-expanded', group.expanded);
      label.classList.toggle('active', group.active);
      label.classList.toggle('is-alternate', group.alternate);
      const names = label.querySelector('.animation-channel-names'),
        hidden = String(!group.expanded);
      if (names.getAttribute('aria-hidden') !== hidden) names.setAttribute('aria-hidden', hidden);
      for (const button of names.querySelectorAll('[data-animation-add-key]')) {
        button.tabIndex = group.expanded && clip ? 0 : -1;
        button.disabled = !clip;
      }
      let pair = mounted.get(item.id);
      if (!pair) {
        const row = document.createElement('div');
        row.className = 'animation-timeline-row animation-track';
        row.dataset.animationBoneRow = row.dataset.groupUid = node.uid;
        row.dataset.animationTrack = '';
        if (channel) row.dataset.animationChannel = channel;
        tracks.append(row);
        mounted.set(item.id, (pair = { row, keys: new Map(), segments: new Map() }));
      }
      pair.row.style.top = `${RULER_HEIGHT + index * ROW_HEIGHT}px`;
      pair.index = index;
      pair.row.classList.toggle('is-expanded-channel', Boolean(channel));
      pair.row.classList.toggle('is-active-group', group.active);
      pair.row.classList.toggle('is-alternate', group.alternate);
      const displayed = channel;
      const segmentGroup = projectedGroup || (keyMovePreview?.uid === node.uid ? keyMovePreview.group : null);
      // Row indexes track frame positions. Read current connector metadata so
      // curve edits and undo do not require rebuilding the full row layout.
      const segments = !channel
        ? []
        : segmentGroup
          ? segmentGroup.segments[channel] || []
          : channelTransitions((expressionClip || clip)?.tracks[node.uid], channel);
      const wantedSegments = new Set(),
        lineMasks = [];
      let segmentLow = 0,
        segmentHigh = segments.length;
      while (segmentLow < segmentHigh) {
        const middle = (segmentLow + segmentHigh) >>> 1;
        if (segments[middle].to < from) segmentLow = middle + 1;
        else segmentHigh = middle;
      }
      for (let index = segmentLow; index < segments.length && segments[index].from <= to; index++) {
        const segment = segments[index],
          id = `${displayed}:${segment.from}:${segment.to}`;
        wantedSegments.add(id);
        let line = pair.segments.get(id);
        if (!line) {
          line = document.createElement('button');
          line.type = 'button';
          line.className = 'animation-segment';
          Object.assign(line.dataset, {
            animationSegment: '',
            groupUid: node.uid,
            animationChannel: displayed,
            animationFrom: String(segment.from),
            animationTo: String(segment.to)
          });
          pair.row.append(line);
          pair.segments.set(id, line);
        }
        const appearance = timelineSegmentAppearance(segment, frameWidth),
          start = LEAD_IN + appearance.left;
        line.style.left = `${appearance.left + LEAD_IN}px`;
        line.style.width = `${appearance.width}px`;
        line.classList.toggle('has-icon', appearance.kind === 'icon');
        line.classList.toggle('is-condensed', appearance.kind === 'wave');
        line.classList.toggle('is-custom', segment.type === 'custom');
        if (line.dataset.segmentAppearance !== appearance.kind)
          line.innerHTML =
            appearance.kind === 'icon'
              ? '<span class="animation-segment-icon" aria-hidden="true"></span>'
              : appearance.kind === 'wave'
                ? '<svg class="animation-segment-wave" viewBox="0 0 40 16" preserveAspectRatio="none" aria-hidden="true"><path d="M0 8C7 3 13 3 20 8S33 13 40 8" /></svg>'
                : '';
        line.dataset.segmentAppearance = appearance.kind;
        if (appearance.kind === 'icon') {
          line.style.setProperty(
            '--easing-icon',
            `url(${JSON.stringify(timelineEasingIconUrl(segment, animationUsesMolang(state.project)))})`
          );
          const badge = easingBadge(segment.type);
          let mark = line.querySelector('.animation-segment-badge');
          if (badge) {
            if (!mark) {
              mark = document.createElement('span');
              mark.className = 'animation-segment-badge';
              mark.setAttribute('aria-hidden', 'true');
              mark.setAttribute('translate', 'no');
              line.append(mark);
            }
            mark.classList.toggle('is-icon', Boolean(badge.url));
            if (mark.textContent !== (badge.text || '')) mark.textContent = badge.text || '';
            if (badge.url) mark.style.setProperty('--easing-badge', `url(${JSON.stringify(badge.url)})`);
            else mark.style.removeProperty('--easing-badge');
          } else mark?.remove();
        } else line.style.removeProperty('--easing-icon');
        lineMasks.push([start, start + appearance.width]);
        line.title =
          segment.type === 'custom'
            ? `ui.animation-custom-mode-${segment.curve?.editorMode || 'function'}`
            : `ui.animation-easing-${segment.type}`;
        line.classList.toggle(
          'active',
          pickedIds.has(
            transitionSelectionId({
              clipUid: clip?.uid,
              uid: node.uid,
              channel: displayed,
              from: segment.from,
              to: segment.to
            })
          )
        );
      }
      for (const [id, line] of pair.segments)
        if (!wantedSegments.has(id)) {
          line.remove();
          pair.segments.delete(id);
        }
      pair.row.style.setProperty('--animation-line-mask', timelineSegmentMask(lineMasks));
      let low = 0,
        high = frames.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (frames[middle] < from) low = middle + 1;
        else high = middle;
      }
      const visible = new Set();
      for (let i = low; i < frames.length && frames[i] <= to; i++) {
        const frame = frames[i];
        visible.add(frame);
        let key = pair.keys.get(frame);
        if (!key) {
          key = document.createElement('button');
          key.type = 'button';
          key.className = 'animation-key';
          key.dataset.animationKey = String(frame);
          key.dataset.groupUid = node.uid;
          if (channel) key.dataset.animationChannel = channel;
          key.style.setProperty('--animation-key-frame', String(frame));
          key.setAttribute('aria-label', String(frame));
          pair.row.append(key);
          pair.keys.set(frame, key);
        }
        const selected = selection.get(`${node.uid}:${frame}`);
        key.classList.toggle('active', Boolean(selected && (!channel || selected.has('all') || selected.has(channel))));
        const projected = projectedGroup || (keyMovePreview?.uid === node.uid ? keyMovePreview.group : null);
        const iconFrame =
          !projectedGroup && keyMovePreview?.uid === node.uid && frame === keyMovePreview.from
            ? keyMovePreview.to
            : frame;
        key.classList.toggle(
          'has-molang',
          animationUsesMolang(state.project) &&
            (projected ? projected.molang[channel || 'all'].has(iconFrame) : hasExpression(node.uid, channel, frame))
        );
        key.classList.toggle('has-difference', (projected || group).difference[channel || 'all'].has(iconFrame));
      }
      for (const [frame, key] of pair.keys)
        if (!visible.has(frame) && !key.classList.contains('is-dragging')) {
          key.remove();
          pair.keys.delete(frame);
        }
    }
    for (const [id, pair] of mounted)
      if (!wanted.has(id) && !pair.row.querySelector('.is-dragging')) {
        pair.row.remove();
        mounted.delete(id);
      }
    for (const [uid, label] of mountedLabels)
      if (!wantedLabels.has(uid)) {
        label.remove();
        mountedLabels.delete(uid);
      }
  }

  function render(animation, sourceGroups) {
    refreshExpressions(animation, null);
    if (clip !== animation) {
      keyMovePreview = null;
      keyScalePreview = null;
    }
    clip = animation;
    groups = indexTimelineGroups(sourceGroups, clip);
    layoutDirty = true;
    const lastKey = groups.reduce((frame, group) => Math.max(frame, group.frames.at(-1) || 0), 0);
    trackWidth = Math.max(trackWidth, LEAD_IN + (lastKey + 8) * frameWidth, 720);
    if (!content) {
      viewport.innerHTML = `<div class="animation-timeline-content"><div class="animation-bone-column"><div class="animation-bone-label animation-bone-header"><span id="animationFrameLabel" translate="no">0 / 0</span><button type="button" data-animation-expand-all title="ui.animation-expand-all-groups" aria-label="ui.animation-expand-all-groups" aria-pressed="false"><span class="ui-mask-icon" aria-hidden="true"></span></button></div></div><div class="animation-track-column"><div class="animation-track animation-ruler" data-animation-track data-animation-ruler><div class="animation-ruler-ticks"></div><div class="animation-ruler-after-end"></div><div class="animation-end-marker"></div></div><div class="animation-playhead"></div></div></div>`;
      expandAllButton = viewport.querySelector('[data-animation-expand-all]');
      expandAllButton.addEventListener('click', () => {
        configRegistry.set(ConfigKey.ANIMATION_EXPAND_ALL, !configRegistry.get(ConfigKey.ANIMATION_EXPAND_ALL), {
          source: 'animation-timeline'
        });
        layoutDirty = true;
        refresh();
      });
    }
    content = viewport.querySelector('.animation-timeline-content');
    ruler = viewport.querySelector('[data-animation-ruler]');
    ticks = ruler.querySelector('.animation-ruler-ticks');
    content.style.setProperty('--animation-track-width', `${trackWidth}px`);
    viewport.style.setProperty('--animation-time-origin', `${LEAD_IN}px`);
    viewport.style.setProperty('--animation-frame-width', `${frameWidth}px`);
    rowRevision++;
    lastTicks = lastWindow = '';
    refresh();
  }

  const frameAt = (clientX) =>
    (clientX - viewport.querySelector('.animation-track-column').getBoundingClientRect().left - LEAD_IN) / frameWidth;
  function pan(dx, dy) {
    cancelFocus();
    extend(viewport.scrollLeft + visibleWidth() - dx);
    viewport.scrollLeft -= dx;
    viewport.scrollTop -= dy;
    refresh();
  }
  function zoom(delta, clientX) {
    cancelFocus();
    if (!content) return;
    const bounds = viewport.getBoundingClientRect();
    const x = Math.max(0, LEAD_IN - viewport.scrollLeft, Math.min(visibleWidth(), clientX - bounds.left - LABEL_WIDTH));
    const anchor = (viewport.scrollLeft + x - LEAD_IN) / frameWidth;
    const nextWidth = Math.max(3, Math.min(120, frameWidth * Math.exp(-delta * 0.002)));
    trackWidth = Math.max(720, LEAD_IN + ((trackWidth - LEAD_IN) * nextWidth) / frameWidth);
    frameWidth = nextWidth;
    viewport.style.setProperty('--animation-frame-width', `${frameWidth}px`);
    content.style.setProperty('--animation-track-width', `${trackWidth}px`);
    viewport.scrollLeft = Math.max(0, LEAD_IN + anchor * frameWidth - x);
    refresh();
  }

  function keyElements(uid, frame, channel = null) {
    return [...mounted.values()]
      .filter(
        (pair) => pair.row.dataset.groupUid === uid && (!channel || pair.row.dataset.animationChannel === channel)
      )
      .map((pair) => pair.keys.get(frame))
      .filter(Boolean);
  }

  const pointAt = (clientX, clientY) => ({
    frame: frameAt(clientX),
    y: clientY - viewport.querySelector('.animation-track-column').getBoundingClientRect().top
  });
  function keysInBox(start, end) {
    const first = Math.max(0, Math.ceil((Math.min(start.y, end.y) - RULER_HEIGHT - ROW_HEIGHT / 2 - 7) / ROW_HEIGHT));
    const last = Math.min(
      rows.length - 1,
      Math.floor((Math.max(start.y, end.y) - RULER_HEIGHT - ROW_HEIGHT / 2 + 7) / ROW_HEIGHT)
    );
    const from = Math.min(start.frame, end.frame) - 7 / frameWidth,
      to = Math.max(start.frame, end.frame) + 7 / frameWidth;
    const result = [];
    const candidates = new Set();
    for (let index = first; index <= last; index++) candidates.add(index);
    for (const pair of mounted.values()) candidates.add(pair.index);
    const origin = viewport.querySelector('.animation-track-column').getBoundingClientRect().top;
    for (const index of [...candidates].sort((a, b) => a - b)) {
      const row = rows[index];
      if (!row) continue;
      const live = mounted.get(row.id)?.row;
      // Match what is on screen while rows are unfolding, instead of snapping
      // the layout to its end position as soon as a marquee gesture begins.
      const center = live
        ? live.getBoundingClientRect().top - origin + ROW_HEIGHT / 2
        : RULER_HEIGHT + (index + 0.5) * ROW_HEIGHT;
      if (center < Math.min(start.y, end.y) - 7 || center > Math.max(start.y, end.y) + 7) continue;
      let low = 0,
        high = row.frames.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (row.frames[middle] < from) low = middle + 1;
        else high = middle;
      }
      for (let i = low; i < row.frames.length && row.frames[i] <= to; i++)
        result.push({
          clipUid: clip.uid,
          uid: row.node.uid,
          frame: row.frames[i],
          ...(row.channel ? { channel: row.channel } : {})
        });
    }
    return result;
  }
  function segmentsInBox(start, end) {
    const origin = viewport.querySelector('.animation-track-column').getBoundingClientRect().top;
    return timelineTransitionsInBox(rows, clip?.uid, start, end, {
      frameMargin: 4 / frameWidth,
      centerAt: (row, index) => {
        const live = mounted.get(row.id)?.row;
        return live
          ? live.getBoundingClientRect().top - origin + ROW_HEIGHT / 2
          : RULER_HEIGHT + (index + 0.5) * ROW_HEIGHT;
      }
    });
  }
  function updateMarquee(start, end) {
    if (start && end) {
      if (!marquee) {
        marquee = document.createElement('div');
        marquee.className = 'animation-key-marquee';
        viewport.querySelector('.animation-track-column').append(marquee);
      }
      const limit = content.clientHeight,
        top = Math.min(limit, Math.max(RULER_HEIGHT, Math.min(start.y, end.y)));
      const bottom = Math.min(limit, Math.max(top, start.y, end.y));
      Object.assign(marquee.style, {
        left: `${LEAD_IN + Math.min(start.frame, end.frame) * frameWidth}px`,
        top: `${top}px`,
        width: `${Math.abs(end.frame - start.frame) * frameWidth}px`,
        height: `${bottom - top}px`
      });
    } else {
      marquee?.remove();
      marquee = null;
    }
  }
  function previewSelection(keys, start = null, end = null) {
    previewKeys = keys;
    lastWindow = '';
    updateMarquee(start, end);
    refresh();
  }
  function previewTransitions(items, start = null, end = null) {
    previewSegments = items;
    lastWindow = '';
    updateMarquee(start, end);
    refresh();
  }

  function previewKeyMove(uid, from, to, channel = null) {
    if (uid === null) {
      if (!keyMovePreview) return;
      keyMovePreview = null;
    } else {
      if (
        keyMovePreview?.uid === uid &&
        keyMovePreview.from === from &&
        keyMovePreview.to === to &&
        keyMovePreview.channel === channel
      )
        return;
      const group = previewTimelineKeyMove(clip, uid, from, to, channel);
      if (!group) return;
      keyMovePreview = { uid, from, to, channel, group };
    }
    lastWindow = '';
    refresh();
  }
  function previewKeyScale(projected) {
    if (!projected && !keyScalePreview) return;
    keyScalePreview = projected
      ? {
          selection: projected.selection,
          groups: new Map(
            indexTimelineGroups(
              Object.keys(projected.tracks).map((uid) => ({ node: { uid } })),
              { ...clip, tracks: projected.tracks }
            ).map((group) => [group.node.uid, group])
          )
        }
      : null;
    lastWindow = '';
    refresh();
  }
  // Manual navigation takes over immediately; selection changes alone start
  // focus, so playback/refresh never pull a manually panned list back again.
  viewport.addEventListener('pointerdown', cancelFocus, { capture: true });
  viewport.addEventListener('wheel', cancelFocus, { passive: true });
  window.addEventListener('blur', cancelFocus);
  viewport.addEventListener('scroll', refresh, { passive: true });
  const resizeObserver = new ResizeObserver(refresh);
  resizeObserver.observe(viewport);
  function reset() {
    cancelFocus();
    transitions.cancel();
    for (const pair of mounted.values()) pair.row.remove();
    for (const label of mountedLabels.values()) label.remove();
    mounted.clear();
    mountedLabels.clear();
    expressionCache.clear();
    clip = layoutProject = layoutClip = expressionClip = lastSelection = pendingTransition = null;
    previewKeys = previewSegments = keyMovePreview = keyScalePreview = marquee = null;
    endPreview = null;
    expressionRevision = null;
    groups = [];
    rows = [];
    lastWindow = '';
    layoutDirty = true;
  }
  return {
    render,
    refresh,
    reset,
    refreshExpressions,
    frameAt,
    pointAt,
    keysInBox,
    segmentsInBox,
    previewSelection,
    previewTransitions,
    previewKeyMove,
    previewKeyScale,
    rangeKeys: (anchor, target) => timelineKeyRange(rows, anchor, target, clip?.uid),
    rangeTransitions: (anchor, target) => timelineTransitionRange(rows, anchor, target, clip?.uid),
    pan,
    zoom,
    keyElements,
    cancelFocus,
    cancelTransitions: transitions.cancel,
    ensureFrame: (frame) => extend(frame * frameWidth),
    previewEnd: (frame) => {
      endPreview = frame;
      refresh();
    }
  };
}
