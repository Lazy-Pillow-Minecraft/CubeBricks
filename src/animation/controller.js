import {
  ANIMATION_CHANNELS,
  animationLocalDirection,
  constrainAnimationEnd,
  keyedChannel,
  moveAnimationKey,
  setAnimationKey,
  setGroupAnimationPose
} from './model.js';
import { createAnimationView } from './ui/view.js';
import { createAnimationInteraction } from './editing/interaction.js';
import { animationGroupRotation, animationPoseRotation } from './model.js';
import { normalize3 } from '../utils/math/vector3.js';
import { bindAnimationTimeline } from './timeline/timeline-interaction.js';
import {
  animationKeyChannels,
  matchesAnimationKey,
  selectedAnimationKeys,
  expandAnimationKeySelection
} from './timeline/selection.js';
import { canMirrorAnimationKeys, planMirrorAnimationKeys } from './keys/mirror.js';
import { pasteAnimationKeys } from './keys/clipboard.js';
import { setAnimationKeyDifference } from './keys/key-sides.js';
import { recordAnimationKey } from './keys/record-key.js';
import { findAnimationKey } from './keys/keyframes.js';
import { combineTimelineSelection } from './timeline/timeline-selection.js';
import { setAnimationFps } from './preview/playback.js';
import { rotateAnimationEuler } from './preview/rotation.js';
import { createAnimationAssets } from './io/assets-controller.js';
import { createAnimationPoseSampler } from './preview/pose-sampler.js';
import { performanceMonitor } from '../utils/performance-monitor.js';
import { AnimationParticlePreview } from '../particles/animation-preview.js';
import { animationPropertyValue } from './ui/property-editor.js';
import { animationExpressionChanged, createAnimationDiagnostics } from './molang/diagnostics.js';
import { createMolangVariablesPanel } from './ui/variables-panel.js';
import { molangVariableEnvironment } from '../common/molang/variables.js';
import { collectAnimationVariables } from './molang/variable-discovery.js';
import { channelTransitions, selectedTransition, setTransition } from './keys/transitions.js';
import { easingArgument } from './curves/easing.js';
import { easingFamily } from './ui/easing-icons.js';
import { canPreviewExportedMolang, createMolangPreviewCache } from './molang/molang-preview.js';
import { createAnimationListCommands } from './editing/list-commands.js';
import { projectKeyTimeScale } from './timeline/key-time-scale.js';
import { projectKeyTimeMove } from './timeline/key-time-move.js';
import { createAnimationTransport } from './preview/transport.js';
import { selectedAnimationTransitions } from './timeline/transition-selection.js';
import { insertAnimationKey } from './keys/insert-key.js';
import { restChannel } from './channels.js';
import { createFunctionCurve } from './curves/function-curve.js';
import { defaultAnimationName } from './io/naming.js';
import { animationUsesMolang, animationHasVariables, animationCurveOptions } from '../common/core/animation-format.js';
import { setDrawingMode } from './curves/drawing-curve.js';

export function createAnimationController({
  state,
  $,
  sceneCanvas,
  sceneRenderer,
  snapshot,
  markDirty,
  renderScene,
  scheduleSceneRender,
  selectItem,
  clearSelectionTransformContext,
  escapeHtml,
  toast,
  snapValue,
  getAngleSnapStep,
  setMode,
  showContextMenu,
  persistMolangPreview = () => {},
  refreshTools = () => {}
}) {
  let revision = 0,
    structureRevision = 0,
    poseRevision = 0,
    lastProject = null,
    lastSignature = '';
  let previewDelta = 0,
    previewLifeTime = 0,
    previewSerial = 0,
    previewClip = null;
  let sampledPreviewClip = null;
  let lastAnimations = null;
  let pendingSeek = false;
  let propertyEdit = null;
  let customCurveEdit = null;
  const poseSampler = createAnimationPoseSampler();
  const transport = createAnimationTransport(state);
  const molangPreview = createMolangPreviewCache();
  const diagnostics = createAnimationDiagnostics();
  const activeClip = () => state.project.animations.find((clip) => clip.uid === state.activeAnimationUid) || null;
  function samplingClip(clip = activeClip()) {
    if (!clip || !state.project.formatData.animationMolangPreview || !canPreviewExportedMolang(state.project))
      return clip;
    const preview = molangPreview.get(clip, revision, state.project.molangVariables);
    if (!preview.error) return preview.clip;
    state.project.formatData.animationMolangPreview = false;
    persistMolangPreview(false, true);
    toast(
      String(preview.error.message).startsWith('ui.') ? preview.error.message : 'ui.animation-molang-preview-failed'
    );
    return clip;
  }
  const particlePreview = new AnimationParticlePreview({ onReady: scheduleSceneRender });
  sceneRenderer.particlePreview = particlePreview;
  let selectedKeySide = 'pre',
    sidePreviewCache = null;
  function previewKeySides(playing = state.timelinePlaying) {
    const drag = state.dragging?.type === 'animation-transform' ? state.dragging : null;
    const clip = activeClip();
    if (!clip || (playing && !drag)) return undefined;
    const source = drag?.targets || state.selectedAnimationKeys,
      side = drag?.keySide || selectedKeySide;
    const channel = drag && { move: 'position', resize: 'scale', rotate: 'rotation' }[drag.tool],
      frame = drag?.frame;
    if (
      sidePreviewCache?.source === source &&
      sidePreviewCache.side === side &&
      sidePreviewCache.channel === channel &&
      sidePreviewCache.frame === frame &&
      sidePreviewCache.clip === clip
    )
      return sidePreviewCache.map;
    const map = new Map();
    if (drag) for (const group of drag.targets) map.set(group.uid, { [channel]: { frame, side } });
    else
      for (const key of expandAnimationKeySelection(selectedAnimationKeys(state, clip), clip)) {
        if (!map.has(key.uid)) map.set(key.uid, {});
        const channels = map.get(key.uid);
        channels[key.channel] ||= { frames: new Set(), side };
        channels[key.channel].frames.add(key.frame);
      }
    sidePreviewCache = { source, side, channel, frame, clip, map };
    return map;
  }
  const samplePose = (uid, frame = state.timelineFrame) =>
    poseSampler.sample(state.project, samplingClip(), uid, frame, revision, {
      deltaTime: previewDelta,
      lifeTime: previewLifeTime,
      serial: previewSerial,
      playing: state.timelinePlaying,
      keySides: previewKeySides()
    });
  const sampledKeyValue = (uid, channel, frame) => poseSampler.keyValue(uid, channel, samplePose(uid, frame)[channel]);
  const selectWrittenKeys = (entries, frame) => {
    state.selectedAnimationTransition = null;
    state.selectedAnimationTransitions = [];
    state.selectedAnimationKeys = [
      ...new Map(
        entries.map(({ uid, channel }) => [`${uid}:${channel}`, { clipUid: activeClip().uid, uid, frame, channel }])
      ).values()
    ];
  };
  const groups = () =>
    [...state.selectedUids]
      .map((uid) => state.project.getNode(uid))
      .filter(
        (group) =>
          group?.type === 'group' &&
          !state.project.getGroupChain(group.uid).some((parent) => state.selectedUids.has(parent.uid))
      );
  const view = createAnimationView({
    state,
    $,
    activeClip,
    escapeHtml,
    showContextMenu,
    onCustomCurveChange: writeCustomCurve,
    onCustomCurveEnd: () => {
      customCurveEdit = null;
    },
    molangPreviewClip: () => samplingClip(),
    evaluateValue: (uid, channel, axis) => sampledKeyValue(uid, channel, state.timelineFrame)[axis],
    externalNames: () => molangVariableEnvironment(state.project.molangVariables).names,
    expressionDiagnostics: (clip) => {
      if (!animationUsesMolang(state.project)) return [];
      diagnostics.setEnvironment(state.project.molangVariables);
      const base = diagnostics.get(clip, clip === activeClip() ? poseSampler.diagnostics() : undefined);
      return clip === activeClip() ? diagnostics.withParticles(base, particlePreview.diagnostics()) : base;
    }
  });
  const variablesPanel = createMolangVariablesPanel({
    state,
    $,
    escapeHtml,
    snapshot,
    toast,
    currentValue: (field) => {
      const value = state.mode === 'animate' && activeClip() ? poseSampler.runtime?.environment[field] : undefined;
      return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
    },
    onChanged: () => changed(true, false, true, false)
  });
  const assets = createAnimationAssets({
    state,
    $,
    activeClip,
    toast,
    onResourcesImported(resources) {
      snapshot('core.animation.import');
      state.project.formatData.particleResources = resources;
      changed(true, false);
    },
    onImported(clips, resources) {
      snapshot('core.animation.import');
      if (resources) state.project.formatData.particleResources = resources;
      state.project.animations.push(...clips);
      state.activeAnimationUid = clips[0].uid;
      if (animationHasVariables(state.project))
        state.project.molangVariables = collectAnimationVariables(clips, state.project.molangVariables);
      state.selectedAnimationKeys = [];
      state.timelineFrame = 0;
      if (state.mode !== 'animate') setMode?.('animate');
      const uid = Object.keys(clips[0].tracks)[0];
      if (uid) selectItem(uid);
      changed(true, true);
    }
  });
  function changed(persist = true, structure = false, dataChanged = persist, diagnosticsChanged = dataChanged) {
    poseRevision++;
    if (structure) structureRevision++;
    if (dataChanged) revision++;
    if (diagnosticsChanged) diagnostics.invalidate(activeClip());
    clearSelectionTransformContext();
    if (persist) {
      markDirty();
      refreshTools();
    }
    renderScene();
  }
  function writeCustomCurve(curve, input, neighbors = []) {
    const clip = activeClip(),
      selected = selectedTransition(state, clip);
    if (!selected) return;
    const track = clip.tracks[selected.uid],
      segment = channelTransitions(track, selected.channel).find(
        (item) => item.from === selected.from && item.to === selected.to
      );
    if (!segment || segment.type !== 'custom') return;
    const related = neighbors
      .filter((item) => item.from !== selected.from || item.to !== selected.to)
      .filter((item) =>
        channelTransitions(track, selected.channel).some(
          (segment) => segment.type === 'custom' && segment.from === item.from && segment.to === item.to
        )
      );
    if (
      JSON.stringify(segment.curve) === JSON.stringify(curve) &&
      related.every(
        (item) =>
          JSON.stringify(item.curve) ===
          JSON.stringify(
            channelTransitions(track, selected.channel).find(
              (segment) => segment.from === item.from && segment.to === item.to
            ).curve
          )
      )
    )
      return;
    const key = JSON.stringify(selected);
    if (
      input.type === 'checkbox' ||
      !customCurveEdit ||
      customCurveEdit.input !== input ||
      customCurveEdit.project !== state.project ||
      customCurveEdit.clip !== clip ||
      customCurveEdit.key !== key
    ) {
      snapshot('core.animation.information');
      customCurveEdit = { input, project: state.project, clip, key };
    }
    setTransition(track, selected.channel, selected.from, selected.to, { curve });
    for (const item of related) setTransition(track, selected.channel, item.from, item.to, { curve: item.curve });
    changed(true, false);
  }
  function commit(entries, frame = state.timelineFrame, edit = null) {
    const clip = activeClip();
    if (!clip || !entries.length) return false;
    const newKey = entries.some(({ uid, channel }) => !clip.tracks[uid]?.[channel]?.some((key) => key.frame === frame));
    const expressionsChanged = entries.some(({ uid, channel, value, side = selectedKeySide }) =>
      animationExpressionChanged(keyedChannel(clip, uid, channel, frame, side), value)
    );
    if (!edit?.recording) {
      snapshot('core.animation.key');
      if (edit) edit.recording = true;
    }
    const prepared = entries.map((entry) => ({ ...entry, baseline: sampledKeyValue(entry.uid, entry.channel, frame) }));
    for (const { uid, channel, value, baseline, side = selectedKeySide } of prepared)
      if (state.project.getNode(uid)?.type === 'group')
        recordAnimationKey(clip, uid, channel, frame, value, {
          baseline,
          side,
          curveOptions: animationCurveOptions(state.project)
        });
    selectWrittenKeys(entries, frame);
    changed(true, newKey, true, expressionsChanged);
    return true;
  }
  function writeLive(drag, entries) {
    const channel = drag.tool === 'move' ? 'position' : drag.tool === 'resize' ? 'scale' : 'rotation';
    const updates = entries.filter(({ uid, value }) => {
      const baseline = drag.base.get(uid)[channel];
      if (!drag.keyedUids.has(uid) && !value.some((number, axis) => Math.abs(number - baseline[axis]) > 1e-9))
        return false;
      const key = keyedChannel(drag.clip, uid, channel, drag.frame, drag.keySide);
      const current = samplePose(uid, drag.frame)[channel];
      return (
        !key || value.some((number, axis) => typeof key[axis] !== 'number' || Math.abs(number - current[axis]) > 1e-9)
      );
    });
    if (!updates.length) return false;
    const firstWrite = !drag.recording;
    if (firstWrite) {
      snapshot('core.animation.key');
      drag.recording = true;
    }
    const newKey = updates.some(({ uid }) => !keyedChannel(drag.clip, uid, channel, drag.frame));
    const newDifference =
      drag.keySide === 'post' &&
      updates.some(({ uid }) => !findAnimationKey(drag.clip.tracks[uid]?.[channel], drag.frame)?.pre);
    const expressionsChanged = updates.some(({ uid, value }) =>
      animationExpressionChanged(keyedChannel(drag.clip, uid, channel, drag.frame, drag.keySide), value)
    );
    const prepared = updates.map(({ uid, value }) => ({
      uid,
      value: poseSampler.keyValue(uid, channel, value),
      baseline: poseSampler.keyValue(uid, channel, drag.base.get(uid)[channel])
    }));
    for (const { uid, value, baseline } of prepared) {
      recordAnimationKey(drag.clip, uid, channel, drag.frame, value, {
        baseline,
        side: drag.keySide,
        separate: drag.keySide === 'post',
        curveOptions: animationCurveOptions(state.project)
      });
      drag.keyedUids.add(uid);
    }
    selectedKeySide = drag.keySide;
    selectWrittenKeys(
      [...drag.keyedUids].map((uid) => ({ uid, channel })),
      drag.frame
    );
    if (firstWrite) markDirty();
    changed(false, newKey || newDifference, true, expressionsChanged);
    return true;
  }
  const interaction = createAnimationInteraction({
    state,
    $,
    sceneCanvas,
    sceneRenderer,
    activeClip,
    samplePose,
    groups,
    writeLive,
    changed,
    toast,
    snapValue,
    getAngleSnapStep
  });
  function stopTimeline() {
    transport.pause();
    if (state.mode === 'animate') view.refresh(revision, structureRevision);
  }
  function playTimeline() {
    if (state.timelinePlaying) {
      stopTimeline();
      return;
    }
    if (!activeClip()) return;
    if (state.timelineFrame >= activeClip().length) {
      state.timelineFrame = 0;
      poseSampler.reset();
      previewLifeTime = 0;
      previewDelta = 0;
    }
    state.timelinePlaying = true;
    transport.seek();
    scheduleSceneRender();
    view.refresh(revision, structureRevision);
  }
  function setFrame(frame, { snap = true, defer = false } = {}) {
    transport.seek();
    if (defer) {
      state.timelineFrame = Math.max(0, snap ? Math.round(frame) : frame);
      pendingSeek = true;
      clearSelectionTransformContext();
      scheduleSceneRender();
      return;
    }
    pendingSeek = false;
    state.timelineFrame = Math.max(0, snap ? Math.round(frame) : frame);
    poseSampler.reset();
    previewDelta = 0;
    previewLifeTime = state.timelineFrame / (activeClip()?.fps || 24);
    previewSerial++;
    clearSelectionTransformContext();
    renderScene();
  }
  function setEndFrame(frame) {
    const clip = activeClip(),
      end = constrainAnimationEnd(clip, frame);
    if (!clip || !Number.isFinite(end) || clip.length === end) return;
    snapshot('core.animation.end_frame');
    clip.length = end;
    changed(true, true);
  }
  function moveKey(uid, from, to, clampToEnd, channel = null) {
    const clip = activeClip();
    if (!clip) return;
    const target = Math.max(0, Math.min(Math.round(to), clampToEnd ? clip.length : Infinity));
    if (
      !Number.isFinite(target) ||
      target === from ||
      !animationKeyChannels({ channel }).some((channel) =>
        clip.tracks[uid]?.[channel]?.some((key) => key.frame === from)
      )
    )
      return;
    snapshot('core.animation.key_move');
    moveAnimationKey(clip, uid, from, target, clampToEnd, channel);
    state.selectedAnimationKeys = (state.selectedAnimationKeys || []).map((key) =>
      key.clipUid === clip.uid && matchesAnimationKey(key, uid, from, channel) ? { ...key, frame: target } : key
    );
    changed(true, true);
  }
  function selectKeys(keys) {
    selectedKeySide = 'pre';
    state.selectedAnimationTransition = null;
    state.selectedAnimationTransitions = [];
    state.selectedAnimationKeys = keys;
    const uid = keys[0]?.uid;
    if (uid && (state.selectedUid !== uid || state.selectedUids.size !== 1 || !state.selectedUids.has(uid)))
      selectItem(uid, { revealInOutliner: true, preserveAnimationKeys: true });
    view.refresh(revision, structureRevision);
    refreshTools();
    poseRevision++;
    renderScene();
  }
  function canMirrorSelectedKeys() {
    const clip = activeClip();
    return state.mode === 'animate' && canMirrorAnimationKeys(state.project, clip, selectedAnimationKeys(state, clip));
  }
  function mirrorSelectedKeys() {
    if (state.mode !== 'animate') return false;
    const clip = activeClip(),
      plan = planMirrorAnimationKeys(state.project, clip, selectedAnimationKeys(state, clip));
    if (!plan.keys.length) return false;
    snapshot('core.animation.key_mirror');
    const keys = pasteAnimationKeys(clip, plan);
    selectKeys(keys);
    changed(true, true);
    return true;
  }
  function scaleKeys(plan, target, clampToEnd) {
    const clip = activeClip();
    if (clip !== plan.clip) return;
    const projected = projectKeyTimeScale(plan, target, clampToEnd);
    if (!projected.changed) return;
    snapshot('core.animation.key_scale');
    Object.assign(clip.tracks, projected.tracks);
    clip.length = projected.length;
    state.selectedAnimationKeys = projected.selection;
    state.selectedAnimationTransition = null;
    state.selectedAnimationTransitions = [];
    changed(true, true);
  }
  function moveKeys(plan, target, clampToEnd) {
    const clip = activeClip();
    if (clip !== plan.clip) return;
    const projected = projectKeyTimeMove(plan, target, clampToEnd);
    if (!projected.changed) return;
    snapshot('core.animation.key_move');
    Object.assign(clip.tracks, projected.tracks);
    clip.length = projected.length;
    state.selectedAnimationKeys = projected.selection;
    state.selectedAnimationTransition = null;
    state.selectedAnimationTransitions = [];
    changed(true, true);
  }
  function selectKey(uid, frame, { toggle = false, add = false, channel = null, range = null } = {}) {
    const previous = selectedAnimationKeys(state, activeClip());
    selectKeys(
      combineTimelineSelection(
        previous,
        range || [{ clipUid: activeClip().uid, uid, frame, ...(channel ? { channel } : {}) }],
        activeClip(),
        toggle ? 'toggle' : add ? 'add' : 'replace'
      )
    );
  }
  function clearKeys() {
    selectedKeySide = 'pre';
    state.selectedAnimationKeys = [];
    state.selectedAnimationTransition = null;
    state.selectedAnimationTransitions = [];
    view.refresh(revision, structureRevision);
    refreshTools();
    poseRevision++;
    renderScene();
  }
  function selectTransition(uid, channel, from, to) {
    selectTransitions([{ clipUid: activeClip().uid, uid, channel, from, to }]);
  }
  function selectTransitions(items) {
    selectedKeySide = 'pre';
    state.selectedAnimationKeys = [];
    const uid = items[0]?.uid;
    if (uid && (state.selectedUid !== uid || state.selectedUids.size !== 1 || !state.selectedUids.has(uid)))
      selectItem(uid, { revealInOutliner: true, preserveAnimationKeys: true });
    state.selectedAnimationTransition = items[0] || null;
    state.selectedAnimationTransitions = items;
    state.selectedAnimationTransitions = selectedAnimationTransitions(state, activeClip());
    state.selectedAnimationTransition = state.selectedAnimationTransitions[0] || null;
    view.refresh(revision, structureRevision);
    refreshTools();
    poseRevision++;
    renderScene();
  }
  function prepareScene() {
    poseSampler.setProjectEnvironment(state.project);
    if (lastProject !== state.project) {
      if (lastProject) lastProject.groups.forEach((group) => setGroupAnimationPose(group, null));
      lastProject = state.project;
      lastSignature = '';
      revision++;
      poseSampler.reset();
      previewDelta = 0;
      previewLifeTime = 0;
      previewSerial++;
      if (!activeClip()) state.activeAnimationUid = state.project.animations[0]?.uid || null;
      state.selectedAnimationKeys = selectedAnimationKeys(state, activeClip());
    }
    if (lastAnimations !== state.project.animations) {
      lastAnimations = state.project.animations;
      revision++;
      structureRevision++;
      lastSignature = '';
      poseSampler.reset();
      if (!activeClip()) state.activeAnimationUid = state.project.animations[0]?.uid || null;
      state.selectedAnimationKeys = selectedAnimationKeys(state, activeClip());
    }
    const clip = state.mode === 'animate' ? activeClip() : null;
    if (pendingSeek) {
      pendingSeek = false;
      poseSampler.reset();
      previewDelta = 0;
      previewLifeTime = state.timelineFrame / (clip?.fps || 24);
      previewSerial++;
    }
    if (previewClip !== clip) {
      previewClip = clip;
      poseSampler.reset();
      previewDelta = 0;
      previewLifeTime = state.timelineFrame / (clip?.fps || 24);
      previewSerial++;
    }
    const sampledClip = samplingClip(clip);
    if (sampledPreviewClip !== sampledClip) {
      sampledPreviewClip = sampledClip;
      poseSampler.reset();
      previewSerial++;
    }
    // Playback, camera input and overlays share the scene's one frame queue.
    // Advance once here, immediately before sampling the pose being displayed.
    const playback = transport.update(clip, (delta) => {
      previewDelta = delta;
      previewLifeTime += delta;
      previewSerial++;
      return poseSampler.advance(clip, state.timelineFrame, delta, previewLifeTime);
    });
    if (!playback.advanced) previewDelta = 0;
    const signature = `${state.mode}:${clip?.uid}:${state.timelineFrame}:${revision}:${poseRevision}:${previewSerial}`;
    if (lastSignature !== signature) {
      lastSignature = signature;
      // Live drags already update the keys. Preview through the same sampler as
      // playback so fractional cursor times cannot change pose on pointer-up.
      const started = performanceMonitor.enabled ? performance.now() : 0;
      const poses = clip
        ? poseSampler.sampleAll(state.project, sampledClip, state.timelineFrame, revision, {
            deltaTime: previewDelta,
            lifeTime: previewLifeTime,
            serial: previewSerial,
            playing: state.timelinePlaying || playback.advanced,
            keySides: previewKeySides(state.timelinePlaying || playback.advanced)
          })
        : null;
      for (const group of state.project.groups) setGroupAnimationPose(group, poses?.get(group.uid) || null);
      if (performanceMonitor.enabled) performanceMonitor.record('animation.sample', performance.now() - started);
      clearSelectionTransformContext();
    }
    particlePreview.update({
      project: state.project,
      clip: animationUsesMolang(state.project) ? sampledClip : null,
      frame: state.timelineFrame,
      revision,
      playing: playback.running,
      delta: previewDelta
    });
    if (particlePreview.pending) scheduleSceneRender();
    if (animationHasVariables(state.project)) variablesPanel.refresh();
    const started = performanceMonitor.enabled ? performance.now() : 0;
    view.refresh(revision, structureRevision);
    if (performanceMonitor.enabled) performanceMonitor.record('animation.ui', performance.now() - started);
    if (playback.running) scheduleSceneRender();
  }
  function openPreciseRotation(event, handle) {
    if (!activeClip()) {
      toast('ui.animation-empty');
      return;
    }
    if (state.dragging?.type === 'animation-transform') interaction.finish({ type: 'pointercancel' });
    const viewport = $('#viewport'),
      bounds = viewport.getBoundingClientRect();
    viewport.querySelector('.animation-precise-rotation')?.remove();
    const field = document.createElement('div');
    field.className = 'precise-rotation-input animation-precise-rotation';
    field.style.left = `${Math.max(8, Math.min(bounds.width - 118, event.clientX - bounds.left + 14))}px`;
    field.style.top = `${Math.max(8, event.clientY - bounds.top - 32)}px`;
    field.innerHTML = '<input type="number" step="any" value="0" /><span>°</span>';
    viewport.append(field);
    const axis = /^[0-2]$/.test(handle.dataset.axis) ? Number(handle.dataset.axis) : null;
    const worldAxis = axis === null ? sceneRenderer.getCameraFrame().forward : state.gizmoAxes[axis].vector;
    const input = field.querySelector('input');
    input.focus();
    input.select();
    const dismiss = () => {
      field.remove();
      document.removeEventListener('pointerdown', outside, true);
    };
    const outside = (down) => {
      if (!field.contains(down.target)) dismiss();
    };
    document.addEventListener('pointerdown', outside, true);
    input.addEventListener('keydown', (key) => {
      if (key.key !== 'Enter' || !Number.isFinite(input.valueAsNumber)) return;
      key.preventDefault();
      const facing = worldAxis.reduce((sum, value, i) => sum + value * sceneRenderer.getCameraFrame().forward[i], 0);
      const angle = input.valueAsNumber * (facing < 0 ? -1 : 1);
      commit(
        groups().map((group) => {
          const pose = structuredClone(samplePose(group.uid));
          if (state.transformSpace === 'self' && state.rotationMode === 'euler' && axis !== null)
            pose.rotation[axis] += angle;
          else
            pose.rotation = animationPoseRotation(
              group,
              rotateAnimationEuler(
                animationGroupRotation(group, pose),
                normalize3(animationLocalDirection(state.project, group, worldAxis)),
                angle
              )
            );
          return {
            uid: group.uid,
            channel: 'rotation',
            value: poseSampler.keyValue(group.uid, 'rotation', pose.rotation)
          };
        })
      );
      dismiss();
    });
  }
  function bind() {
    $('#animationTimeline').addEventListener('click', (event) => {
      const button = event.target.closest('[data-animation-add-key]'),
        clip = activeClip();
      if (!button || !clip) return;
      event.preventDefault();
      event.stopPropagation();
      const uid = button.closest('[data-animation-bone]')?.dataset.animationBone,
        channel = button.dataset.animationAddKey;
      if (state.project.getNode(uid)?.type !== 'group') return;
      const frame = state.timelineFrame,
        existing = clip.tracks[uid]?.[channel]?.find((key) => Math.abs(key.frame - frame) < 1e-8);
      if (existing) {
        selectKey(uid, existing.frame, { channel });
        return;
      }
      const value = event.shiftKey ? restChannel(channel) : sampledKeyValue(uid, channel, frame);
      snapshot('core.animation.key');
      insertAnimationKey(clip, uid, channel, frame, value, animationCurveOptions(state.project));
      selectKeys([{ clipUid: clip.uid, uid, channel, frame }]);
      changed(true, true);
    });
    $('#animationFrameProperties').addEventListener('click', (event) => {
      if (
        !event.target.closest('[data-animation-molang-preview]') ||
        !canPreviewExportedMolang(state.project) ||
        !selectedTransition(state, activeClip())
      )
        return;
      const previous = Boolean(state.project.formatData.animationMolangPreview);
      if (!previous) {
        const preview = molangPreview.get(activeClip(), revision);
        if (preview.error) {
          toast(
            String(preview.error.message).startsWith('ui.')
              ? preview.error.message
              : 'ui.animation-molang-preview-failed'
          );
          return;
        }
      }
      state.project.formatData.animationMolangPreview = !previous;
      persistMolangPreview(!previous, previous);
      changed(false, false, false, false);
      $('#animationFrameProperties [data-animation-molang-preview]')?.focus({ preventScroll: true });
    });
    $('#animationCreate').addEventListener('click', () => {
      snapshot('core.animation.create');
      const clip = {
        uid: crypto.randomUUID(),
        name: defaultAnimationName(state.project),
        fps: 24,
        length: 24,
        loop: 'loop',
        tracks: {}
      };
      state.project.animations.push(clip);
      state.activeAnimationUid = clip.uid;
      state.selectedAnimationKeys = [];
      state.timelineFrame = 0;
      changed(true, true);
    });
    $('#animationList').addEventListener('click', (event) => {
      const select = event.target.closest('[data-animation-select]');
      if (select) {
        state.activeAnimationUid = select.dataset.animationSelect;
        state.selectedAnimationKeys = [];
        state.timelineFrame = 0;
        refreshTools();
        changed(false, true);
      }
    });
    $('#animationSettings').addEventListener('change', (event) => {
      const field = event.target.dataset.animationInfo,
        clip = activeClip();
      if (!clip || !field) return;
      if (field === 'length') {
        if (Number.isFinite(event.target.valueAsNumber)) setEndFrame(event.target.valueAsNumber);
        return;
      }
      snapshot('core.animation.information');
      if (field === 'name') clip.name = event.target.value.trim() || clip.name;
      else if (field === 'fps') {
        const ratio = setAnimationFps(clip, Number(event.target.value) || 24);
        state.timelineFrame *= ratio;
        state.selectedAnimationKeys = (state.selectedAnimationKeys || []).map((key) =>
          key.clipUid === clip.uid ? { ...key, frame: key.frame * ratio } : key
        );
      }
      changed(true, true);
    });
    const writeProperty = (event) => {
      const input = event.target,
        channel = input.dataset.animationChannel,
        uid = input.dataset.groupUid;
      if (!channel || !activeClip() || event.isComposing) return;
      const entry = animationPropertyValue(input.value);
      if (entry === undefined) return;
      const frame = Number(input.dataset.animationFrame);
      if (!Number.isFinite(frame)) return;
      const side = input.dataset.animationSide || 'post';
      const value = keyedChannel(activeClip(), uid, channel, frame, side) || sampledKeyValue(uid, channel, frame);
      if (value[Number(input.dataset.axis)] === entry && keyedChannel(activeClip(), uid, channel, frame, side)) return;
      // One focused expression edit is one undo step, even while incomplete
      // source is being typed. Never replace the other axes with preview values.
      const textEditing = input === document.activeElement && input.type !== 'number';
      if (
        !propertyEdit ||
        propertyEdit.input !== input ||
        propertyEdit.project !== state.project ||
        propertyEdit.clip !== activeClip() ||
        propertyEdit.frame !== frame
      ) {
        propertyEdit = { input, project: state.project, clip: activeClip(), frame, recording: false };
      }
      value[Number(input.dataset.axis)] = entry;
      commit([{ uid, channel, value, side }], frame, textEditing ? propertyEdit : null);
    };
    $('#animationFrameProperties').addEventListener('input', writeProperty);
    $('#animationFrameProperties').addEventListener('compositionend', writeProperty);
    $('#animationFrameProperties').addEventListener('focusin', (event) => {
      const field = event.target;
      if (
        !field.matches('[data-animation-channel][data-animation-side]') ||
        selectedKeySide === field.dataset.animationSide
      )
        return;
      selectedKeySide = field.dataset.animationSide;
      poseRevision++;
      renderScene();
    });
    $('#animationFrameProperties').addEventListener('click', (event) => {
      const button = event.target.closest('[data-animation-difference]'),
        clip = activeClip();
      if (!button || !clip) return;
      snapshot('core.animation.key_difference');
      setAnimationKeyDifference(
        clip,
        button.dataset.groupUid,
        button.dataset.channel,
        Number(button.dataset.animationFrame),
        button.getAttribute('aria-pressed') !== 'true'
      );
      selectedKeySide = 'pre';
      changed(true, true);
    });
    $('#animationFrameProperties').addEventListener('focusout', () => {
      propertyEdit = null;
    });
    $('#animationPlay').addEventListener('click', playTimeline);
    $('#animationStart').addEventListener('click', () => setFrame(0));
    $('#animationEnd').addEventListener('click', () => setFrame(activeClip()?.length || 0));
    let transitionEdit = null;
    const writeTransition = (event) => {
      const input = event.target,
        clip = activeClip(),
        selected = selectedTransition(state, clip);
      if (!selected || !input.matches('[data-animation-easing], [data-animation-easing-arg]')) return;
      const track = clip.tracks[selected.uid],
        segment = channelTransitions(track, selected.channel).find(
          (item) => item.from === selected.from && item.to === selected.to
        );
      let value;
      if (input.matches('[data-animation-easing]'))
        value = {
          type: input.value,
          args: easingFamily(input.value) === easingFamily(segment.type) ? segment.args : [],
          ...(input.value === 'custom' && segment.type !== 'custom'
            ? {
                curve: animationUsesMolang(state.project)
                  ? createFunctionCurve()
                  : setDrawingMode({ version: 2 }, 'bezier')
              }
            : {})
        };
      else {
        const argument = animationPropertyValue(input.value),
          parameter = easingArgument(segment.type);
        if (
          argument === undefined ||
          (typeof argument === 'number' && parameter?.min !== undefined && argument < parameter.min)
        )
          return;
        value = { args: [argument] };
      }
      if (Object.entries(value).every(([key, entry]) => JSON.stringify(segment[key]) === JSON.stringify(entry))) return;
      if (transitionEdit !== input) {
        snapshot('core.animation.information');
        transitionEdit = input;
      }
      setTransition(track, selected.channel, selected.from, selected.to, value);
      changed(true, true);
    };
    $('#animationFrameProperties').addEventListener('input', writeTransition);
    $('#animationFrameProperties').addEventListener('change', writeTransition);
    $('#animationFrameProperties').addEventListener('focusout', () => {
      transitionEdit = null;
    });
    bindAnimationTimeline({
      state,
      $,
      timeline: view.timeline,
      activeClip,
      selectItem,
      selectKey,
      selectKeys,
      selectTransition,
      selectTransitions,
      clearKeys,
      setFrame,
      onScrubStart: stopTimeline,
      onScrubEnd: () => {
        if (state.timelinePlaying) scheduleSceneRender();
      },
      moveKey,
      moveKeys,
      scaleKeys,
      setEndFrame,
      getRevision: () => revision
    });
  }
  bind();
  const listCommands = createAnimationListCommands({
    state,
    $,
    activeClip,
    snapshot,
    changed,
    selectKey,
    selectKeys,
    selectTransition,
    showContextMenu
  });
  sceneRenderer.onAnimationMeshReady = () => {
    if (state.mode === 'animate') renderScene();
  };
  function forgetProject(projectUuid) {
    variablesPanel.forgetProject(projectUuid);
    particlePreview.forgetProject(projectUuid);
    view.forgetProject(projectUuid);
    if (lastProject?.projectUuid !== projectUuid) return;
    lastProject = lastAnimations = sampledPreviewClip = previewClip = null;
    propertyEdit = customCurveEdit = sidePreviewCache = null;
    poseSampler.release();
    molangPreview.clear();
  }
  return {
    activeClip,
    prepareScene,
    commit,
    openPreciseRotation,
    playTimeline,
    stopTimeline,
    setFrame,
    ...assets,
    forgetProject,
    canMirrorSelectedKeys,
    mirrorSelectedKeys,
    startTransform: interaction.start,
    moveTransform: interaction.move,
    endTransform: interaction.finish,
    handleClipboardShortcut: listCommands.handleShortcut,
    updateTimelineUI: () => view.refresh(revision, structureRevision)
  };
}
