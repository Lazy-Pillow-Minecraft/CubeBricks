import {
  copyAnimationKeys,
  planAnimationKeyPaste,
  pasteAnimationKeys,
  removeAnimationKeys,
  copyAnimationClip,
  pastedAnimationClip
} from '../keys/clipboard.js';
import { selectedAnimationKeys, matchesAnimationKey } from '../timeline/selection.js';
import { preferredTimelineChannel } from '../timeline/timeline-selection.js';
import { ANIMATION_LOOP_MODES } from '../preview/playback.js';
import { selectedAnimationTransitions, transitionSelectionId } from '../timeline/transition-selection.js';
import {
  copyAnimationTransition,
  planAnimationTransitionPaste,
  pasteAnimationTransitions
} from '../keys/transition-clipboard.js';

export function createAnimationListCommands({
  state,
  $,
  activeClip,
  snapshot,
  changed,
  selectKey,
  selectKeys,
  selectTransition,
  showContextMenu
}) {
  let clipboard = null;
  const list = $('#animationList');
  list.tabIndex = 0;
  const focusClip = (uid) =>
    (list.querySelector(`[data-animation-select="${CSS.escape(uid || '')}"]`) || list).focus({ preventScroll: true });
  const keys = () => selectedAnimationKeys(state, activeClip());
  const transitions = () => selectedAnimationTransitions(state, activeClip());
  function transitionCommand(command) {
    if (command === 'copy') {
      const packet = copyAnimationTransition(activeClip(), transitions());
      if (packet) clipboard = packet;
    } else if (command === 'paste') {
      const clip = activeClip(),
        plan = planAnimationTransitionPaste(clip, clipboard, transitions());
      if (!plan.length) return;
      snapshot('core.animation.transition_paste');
      pasteAnimationTransitions(clip, plan);
      changed(true, true);
    }
  }
  function selectAnimation(clip) {
    if (state.activeAnimationUid !== clip.uid) state.timelineFrame = 0;
    state.activeAnimationUid = clip.uid;
    state.selectedAnimationKeys = [];
    state.selectedAnimationTransition = null;
    state.selectedAnimationTransitions = [];
    changed(false, true, false, false);
  }
  function removeClip(clip) {
    if (!clip || !state.project.animations.includes(clip)) return;
    snapshot('core.animation.remove');
    const index = state.project.animations.indexOf(clip);
    state.project.animations.splice(index, 1);
    if (state.activeAnimationUid === clip.uid)
      state.activeAnimationUid =
        state.project.animations[Math.min(index, state.project.animations.length - 1)]?.uid || null;
    state.selectedAnimationKeys = [];
    state.selectedAnimationTransition = null;
    state.selectedAnimationTransitions = [];
    state.timelineFrame = 0;
    changed(true, true);
    focusClip(state.activeAnimationUid);
  }
  function pasteClip(packet = clipboard, after = activeClip()) {
    const clip = pastedAnimationClip(state.project, packet);
    if (!clip) return;
    snapshot('core.animation.create');
    const index = after ? state.project.animations.indexOf(after) + 1 : state.project.animations.length;
    state.project.animations.splice(index, 0, clip);
    state.activeAnimationUid = clip.uid;
    state.selectedAnimationKeys = [];
    state.selectedAnimationTransition = null;
    state.selectedAnimationTransitions = [];
    state.timelineFrame = 0;
    changed(true, true);
    focusClip(clip.uid);
  }
  function removeKeys() {
    const selection = keys(),
      clip = activeClip();
    if (!selection.length) return;
    snapshot('core.animation.key_remove');
    removeAnimationKeys(clip, selection);
    state.selectedAnimationKeys = [];
    state.selectedAnimationTransition = null;
    state.selectedAnimationTransitions = [];
    changed(true, true);
  }
  function pasteKeys(packet = clipboard, target = {}) {
    const clip = activeClip();
    if (!clip) return;
    const selection = keys(),
      channels = new Set(selection.map((key) => key.channel).filter(Boolean));
    const plan = planAnimationKeyPaste(state.project, packet, {
      uid: state.selectedUid,
      channel: selection.every((key) => key.channel) && channels.size === 1 ? [...channels][0] : null,
      ...target,
      frame: state.timelineFrame
    });
    if (!plan.keys.length) return;
    snapshot('core.animation.key');
    const pasted = pasteAnimationKeys(clip, plan);
    selectKeys(pasted);
    changed(true, true);
  }
  function keyCommand(command, target) {
    if (command === 'copy' || command === 'cut') {
      const packet = activeClip() && copyAnimationKeys(state.project, activeClip(), keys());
      if (!packet) return;
      clipboard = packet;
      if (command === 'cut') removeKeys();
      $('#animationTimeline').focus({ preventScroll: true });
    } else if (command === 'delete') removeKeys();
    else if (command === 'paste') pasteKeys(clipboard, target);
    else if (command === 'duplicate' && activeClip())
      pasteKeys(copyAnimationKeys(state.project, activeClip(), keys()), target);
  }
  function clipCommand(command, clip = activeClip()) {
    if (command === 'copy' || command === 'cut') {
      if (!clip) return;
      clipboard = copyAnimationClip(state.project, clip);
      if (command === 'cut') removeClip(clip);
      else focusClip(clip.uid);
    } else if (command === 'delete') removeClip(clip);
    else if (command === 'paste') pasteClip(clipboard, clip);
    else if (command === 'duplicate' && clip) pasteClip(copyAnimationClip(state.project, clip), clip);
  }
  function handleShortcut(command, { event, repeat = false } = {}) {
    if (state.mode !== 'animate' || !['copy', 'cut', 'paste', 'duplicate', 'delete'].includes(command)) return false;
    if (repeat) return true;
    const row =
      event?.target?.closest?.('[data-animation-row]') || document.activeElement?.closest('[data-animation-row]');
    const listFocused =
      row ||
      event?.target?.closest?.('#animationList') ||
      list.contains(document.activeElement) ||
      document.activeElement === list;
    if (listFocused)
      clipCommand(
        command,
        row ? state.project.animations.find((clip) => clip.uid === row.dataset.animationRow) : activeClip()
      );
    else if (transitions().length) transitionCommand(command);
    else if (keys().length || (command === 'paste' && clipboard?.kind === 'keys')) keyCommand(command);
    else return false;
    return true;
  }
  $('#animationList').addEventListener('click', (event) => {
    const selected = event.target.closest('[data-animation-select]')?.dataset.animationSelect;
    if (selected) {
      focusClip(selected);
      return;
    }
    const uid = event.target.closest('[data-animation-loop]')?.dataset.animationLoop;
    const clip = state.project.animations.find((clip) => clip.uid === uid);
    if (!clip) return;
    snapshot('core.animation.information');
    clip.loop =
      ANIMATION_LOOP_MODES[(ANIMATION_LOOP_MODES.indexOf(clip.loop || 'loop') + 1) % ANIMATION_LOOP_MODES.length];
    changed(true, true);
    list.querySelector(`[data-animation-loop="${CSS.escape(uid)}"]`)?.focus({ preventScroll: true });
  });
  $('#animationList').addEventListener('contextmenu', (event) => {
    const row = event.target.closest('[data-animation-row]');
    const clip = state.project.animations.find((clip) => clip.uid === row?.dataset.animationRow);
    if (clip) {
      selectAnimation(clip);
      focusClip(clip.uid);
    }
    showContextMenu(event, {
      source: row || $('#animationList'),
      title: clip?.name || '',
      icons: false,
      items: [
        { label: 'ui.delete', danger: true, disabled: !clip, action: () => clipCommand('delete', clip) },
        { label: 'ui.copy', disabled: !clip, action: () => clipCommand('copy', clip) },
        { label: 'ui.paste', disabled: clipboard?.kind !== 'animation', action: () => clipCommand('paste', clip) },
        { label: 'ui.animation-paste-in-place', disabled: !clip, action: () => clipCommand('duplicate', clip) }
      ]
    });
  });
  $('#animationTimeline').addEventListener('contextmenu', (event) => {
    if (
      !activeClip() ||
      event.defaultPrevented ||
      event.target.closest('[data-animation-ruler], [data-animation-bone]')
    )
      return;
    const marker = event.target.closest('[data-animation-key]'),
      row = event.target.closest('[data-animation-bone-row]');
    if (!row) return;
    const segment = event.target.closest('[data-animation-segment]');
    if (segment && row.dataset.animationChannel) {
      const item = {
        clipUid: activeClip().uid,
        uid: segment.dataset.groupUid,
        channel: segment.dataset.animationChannel,
        from: Number(segment.dataset.animationFrom),
        to: Number(segment.dataset.animationTo)
      };
      if (!transitions().some((selected) => transitionSelectionId(selected) === transitionSelectionId(item)))
        selectTransition(item.uid, item.channel, item.from, item.to);
      showContextMenu(event, {
        source: segment,
        icons: false,
        items: [
          { label: 'ui.copy', disabled: transitions().length !== 1, action: () => transitionCommand('copy') },
          {
            label: 'ui.paste',
            disabled: !planAnimationTransitionPaste(activeClip(), clipboard, transitions()).length,
            action: () => transitionCommand('paste')
          }
        ]
      });
      return;
    }
    if (marker) {
      const uid = marker.dataset.groupUid,
        frame = Number(marker.dataset.animationKey);
      const channel = marker.dataset.animationChannel || preferredTimelineChannel(activeClip(), uid, frame, state.tool);
      if (!keys().some((key) => matchesAnimationKey(key, uid, frame, marker.dataset.animationChannel || null)))
        selectKey(uid, frame, { channel });
    }
    const target = { uid: row.dataset.groupUid, channel: row.dataset.animationChannel || null };
    const canPaste =
      planAnimationKeyPaste(state.project, clipboard, { ...target, frame: state.timelineFrame }).keys.length > 0;
    showContextMenu(event, {
      source: marker || row,
      icons: false,
      items: [
        { label: 'ui.delete', danger: true, disabled: !keys().length, action: () => keyCommand('delete') },
        { label: 'ui.copy', disabled: !keys().length, action: () => keyCommand('copy') },
        { label: 'ui.paste', disabled: !canPaste, action: () => keyCommand('paste', target) }
      ]
    });
  });
  return { handleShortcut };
}
