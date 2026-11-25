import { ANIMATION_CHANNELS, animationLocalDelta, animationLocalDirection, constrainAnimationEnd, ensureAnimationStart, keyedChannel, moveAnimationKey, setAnimationKey, setGroupAnimationPose } from './model.js';
import { createAnimationView } from './view.js';
import { createAnimationInteraction } from './interaction.js';
import { animationGroupPoint, animationGroupRotation, animationPoseRotation } from './model.js';
import { applyGroupTransforms } from '../common/core/geometry-utils.js';
import { normalize3 } from '../utils/math/vector3.js';
import { quaternionFromEuler, quaternionMultiply, eulerFromQuaternion, rotateVector } from '../utils/math/rotation.js';
import { rotationMatrix, matrixMultiply, matrixEuler } from '../model/transform-math.js';
import { bindAnimationTimeline } from './timeline-interaction.js';
import { selectedAnimationKeys } from './selection.js';
import { setAnimationFps } from './playback.js';
import { nearestAnimationEuler, rotateAnimationEuler } from './rotation.js';
import { createAnimationAssets } from './assets-controller.js';
import { createAnimationPoseSampler } from './pose-sampler.js';
import { performanceMonitor } from '../utils/performance-monitor.js';
import { animationPropertyValue } from './property-editor.js';
import { animationExpressionChanged, createAnimationDiagnostics } from './diagnostics.js';
import { createMolangVariablesPanel } from './variables-panel.js';
import { molangVariableEnvironment } from '../common/molang/variables.js';

export function createAnimationController({ state, $, sceneCanvas, sceneRenderer, snapshot, markDirty,
  renderScene, scheduleSceneRender, selectItem, clearSelectionTransformContext, escapeHtml, toast, snapValue, getAngleSnapStep, setMode, refreshTools = () => {} }) {
  let revision = 0, structureRevision = 0, poseRevision = 0, lastProject = null, lastSignature = '', lastTime = 0;
  let previewDelta = 0, previewLifeTime = 0, previewSerial = 0, previewClip = null;
  let lastAnimations = null;
  let pendingSeek = false;
  let propertyEdit = null;
  const poseSampler = createAnimationPoseSampler();
  const diagnostics = createAnimationDiagnostics();
  const activeClip = () => state.project.animations.find(clip => clip.uid === state.activeAnimationUid) || null;
  const samplePose = (uid, frame = state.timelineFrame) => poseSampler.sample(state.project, activeClip(), uid, frame, revision,
    { deltaTime: previewDelta, lifeTime: previewLifeTime, serial: previewSerial, playing: state.timelinePlaying });
  const sampledKeyValue = (uid, channel, frame) => poseSampler.keyValue(uid, channel, samplePose(uid, frame)[channel]);
  const selectWrittenKeys = (uids, frame) => {
    state.selectedAnimationKeys = [...new Set(uids)].map(uid => ({ clipUid: activeClip().uid, uid, frame }));
  };
  const groups = () => [...state.selectedUids].map(uid => state.project.getNode(uid)).filter(group => group?.type === 'group'
    && !state.project.getGroupChain(group.uid).some(parent => state.selectedUids.has(parent.uid)));
  const view = createAnimationView({ state, $, activeClip, escapeHtml,
    evaluateValue: (uid, channel, axis) => sampledKeyValue(uid, channel, state.timelineFrame)[axis],
    externalNames: () => molangVariableEnvironment(state.project.molangVariables).names,
    expressionDiagnostics: clip => {
      diagnostics.setEnvironment(state.project.molangVariables);
      return diagnostics.get(clip, clip === activeClip() ? poseSampler.diagnostics() : undefined);
    } });
  const variablesPanel = createMolangVariablesPanel({ state, $, escapeHtml, snapshot,
    onChanged: () => changed(true, false, true, false) });
  const assets = createAnimationAssets({ state, $, activeClip, toast, onImported(clips) {
    stopTimeline(); snapshot('core.animation.import');
    state.project.animations.push(...clips); state.activeAnimationUid = clips[0].uid;
    state.selectedAnimationKeys = []; state.timelineFrame = 0;
    if (state.mode !== 'animate') setMode?.('animate');
    const uid = Object.keys(clips[0].tracks)[0];
    if (uid) selectItem(uid);
    changed(true, true);
  } });
  function changed(persist = true, structure = false, dataChanged = persist, diagnosticsChanged = dataChanged) {
    poseRevision++;
    if (structure) structureRevision++;
    if (dataChanged) revision++;
    if (diagnosticsChanged) diagnostics.invalidate(activeClip());
    clearSelectionTransformContext();
    if (persist) { markDirty(); refreshTools(); }
    renderScene();
  }
  function commit(entries, frame = state.timelineFrame, edit = null) {
    const clip = activeClip();
    if (!clip || !entries.length) return false;
    stopTimeline();
    const newKey = entries.some(({ uid, channel }) => !clip.tracks[uid]?.[channel]?.some(key => key.frame === frame));
    const expressionsChanged = entries.some(({ uid, channel, value }) =>
      animationExpressionChanged(keyedChannel(clip, uid, channel, frame), value));
    if (!edit?.recording) {
      snapshot('core.animation.key');
      if (edit) edit.recording = true;
    }
    for (const { uid, channel, value } of entries) if (state.project.getNode(uid)?.type === 'group') setAnimationKey(clip, uid, channel, frame, value);
    selectWrittenKeys(entries.map(entry => entry.uid), frame);
    changed(true, newKey, true, expressionsChanged); return true;
  }
  function writeLive(drag, entries) {
    const channel = drag.tool === 'move' ? 'position' : drag.tool === 'resize' ? 'scale' : 'rotation';
    const updates = entries.filter(({ uid, value }) => {
      const baseline = drag.base.get(uid)[channel];
      if (!drag.keyedUids.has(uid) && !value.some((number, axis) => Math.abs(number - baseline[axis]) > 1e-9)) return false;
      const key = keyedChannel(drag.clip, uid, channel, drag.frame);
      const current = samplePose(uid, drag.frame)[channel];
      return !key || value.some((number, axis) => typeof key[axis] !== 'number' || Math.abs(number - current[axis]) > 1e-9);
    });
    if (!updates.length) return false;
    const firstWrite = !drag.recording;
    if (firstWrite) { snapshot('core.animation.key'); drag.recording = true; }
    const newKey = updates.some(({ uid }) => !keyedChannel(drag.clip, uid, channel, drag.frame));
    const expressionsChanged = updates.some(({ uid, value }) =>
      animationExpressionChanged(keyedChannel(drag.clip, uid, channel, drag.frame), value));
    for (const { uid, value } of updates) {
      setAnimationKey(drag.clip, uid, channel, drag.frame, poseSampler.keyValue(uid, channel, value));
      drag.keyedUids.add(uid);
    }
    selectWrittenKeys([...drag.keyedUids], drag.frame);
    if (firstWrite) markDirty();
    changed(false, newKey, true, expressionsChanged);
    return true;
  }
  const interaction = createAnimationInteraction({ state, $, sceneCanvas, sceneRenderer, activeClip, samplePose, groups, writeLive, changed, toast, snapValue, getAngleSnapStep });
  function stopTimeline() {
    state.timelinePlaying = false;
    if (state.mode === 'animate') view.refresh(revision, structureRevision);
  }
  function playTimeline() {
    if (state.timelinePlaying) { stopTimeline(); return; }
    if (!activeClip()) return;
    if (state.timelineFrame >= activeClip().length) {
      state.timelineFrame = 0; poseSampler.reset(); previewLifeTime = 0; previewDelta = 0;
    }
    state.timelinePlaying = true; lastTime = performance.now();
    scheduleSceneRender(); view.refresh(revision, structureRevision);
  }
  function setFrame(frame, { snap = true, defer = false } = {}) {
    if (defer) {
      state.timelinePlaying = false;
      state.timelineFrame = Math.max(0, snap ? Math.round(frame) : frame);
      pendingSeek = true; clearSelectionTransformContext(); scheduleSceneRender();
      return;
    }
    stopTimeline();
    pendingSeek = false;
    state.timelineFrame = Math.max(0, snap ? Math.round(frame) : frame);
    poseSampler.reset(); previewDelta = 0; previewLifeTime = state.timelineFrame / (activeClip()?.fps || 24); previewSerial++;
    clearSelectionTransformContext(); renderScene();
  }
  function setEndFrame(frame) {
    const clip = activeClip(), end = constrainAnimationEnd(clip, frame);
    if (!clip || !Number.isFinite(end) || clip.length === end) return;
    stopTimeline(); snapshot('core.animation.end_frame');
    clip.length = end; changed(true, true);
  }
  function moveKey(uid, from, to, clampToEnd) {
    const clip = activeClip();
    if (!clip) return;
    const target = Math.max(0, Math.min(Math.round(to), clampToEnd ? clip.length : Infinity));
    if (!Number.isFinite(target) || target === from || !ANIMATION_CHANNELS.some(channel => clip.tracks[uid]?.[channel]?.some(key => key.frame === from))) return;
    snapshot('core.animation.key_move');
    moveAnimationKey(clip, uid, from, target, clampToEnd);
    state.selectedAnimationKeys = (state.selectedAnimationKeys || []).map(key => key.clipUid === clip.uid && key.uid === uid && key.frame === from ? { ...key, frame: target } : key);
    changed(true, true);
  }
  function selectKey(uid, frame, { toggle = false, add = false } = {}) {
    const keys = selectedAnimationKeys(state, activeClip());
    const selected = keys.some(key => key.uid === uid && key.frame === frame);
    if (toggle && selected) state.selectedAnimationKeys = keys.filter(key => key.uid !== uid || key.frame !== frame);
    else {
      const next = toggle || add ? keys : [];
      if (!next.some(key => key.uid === uid && key.frame === frame)) next.push({ clipUid: activeClip().uid, uid, frame });
      state.selectedAnimationKeys = next;
    }
    selectItem(uid); view.refresh(revision, structureRevision);
  }
  function clearKeys() {
    state.selectedAnimationKeys = [];
    view.refresh(revision, structureRevision);
  }
  function prepareScene() {
    poseSampler.setProjectEnvironment(state.project);
    variablesPanel.refresh();
    if (lastProject !== state.project) {
      if (lastProject) lastProject.groups.forEach(group => setGroupAnimationPose(group, null));
      stopTimeline(); lastProject = state.project; lastSignature = ''; revision++;
      poseSampler.reset(); previewDelta = 0; previewLifeTime = 0; previewSerial++;
      if (!activeClip()) state.activeAnimationUid = state.project.animations[0]?.uid || null;
      state.selectedAnimationKeys = selectedAnimationKeys(state, activeClip());
    }
    if (lastAnimations !== state.project.animations) {
      lastAnimations = state.project.animations;
      stopTimeline(); revision++; structureRevision++; lastSignature = '';
      poseSampler.reset();
      if (!activeClip()) state.activeAnimationUid = state.project.animations[0]?.uid || null;
      state.selectedAnimationKeys = selectedAnimationKeys(state, activeClip());
    }
    const clip = state.mode === 'animate' ? activeClip() : null;
    if (pendingSeek) {
      pendingSeek = false; poseSampler.reset(); previewDelta = 0;
      previewLifeTime = state.timelineFrame / (clip?.fps || 24); previewSerial++;
    }
    if (previewClip !== clip) {
      previewClip = clip; poseSampler.reset(); previewDelta = 0;
      previewLifeTime = state.timelineFrame / (clip?.fps || 24); previewSerial++;
    }
    // Playback, camera input and overlays share the scene's one frame queue.
    // Advance once here, immediately before sampling the pose being displayed.
    let finishedPlayback = false;
    if (state.timelinePlaying && clip) {
      const now = performance.now();
      previewDelta = Math.max(0, (now - lastTime) / 1000); previewLifeTime += previewDelta; previewSerial++;
      const next = poseSampler.advance(clip, state.timelineFrame, previewDelta, previewLifeTime);
      state.timelineFrame = next.frame; finishedPlayback = !next.playing; lastTime = now;
    }
    const signature = `${state.mode}:${clip?.uid}:${state.timelineFrame}:${revision}:${poseRevision}:${previewSerial}`;
    if (lastSignature !== signature) {
      lastSignature = signature;
      // Live drags already update the keys. Preview through the same sampler as
      // playback so fractional cursor times cannot change pose on pointer-up.
      const started = performanceMonitor.enabled ? performance.now() : 0;
      const poses = clip ? poseSampler.sampleAll(state.project, clip, state.timelineFrame, revision,
        { deltaTime: previewDelta, lifeTime: previewLifeTime, serial: previewSerial, playing: state.timelinePlaying }) : null;
      for (const group of state.project.groups) setGroupAnimationPose(group, poses?.get(group.uid) || null);
      if (performanceMonitor.enabled) performanceMonitor.record('animation.sample', performance.now() - started);
      clearSelectionTransformContext();
    }
    if (finishedPlayback) state.timelinePlaying = false;
    const started = performanceMonitor.enabled ? performance.now() : 0;
    view.refresh(revision, structureRevision);
    if (performanceMonitor.enabled) performanceMonitor.record('animation.ui', performance.now() - started);
    if (state.timelinePlaying && clip) scheduleSceneRender();
  }
  function applyAction(action, options) {
    if (!activeClip()) { toast('ui.animation-empty'); return false; }
    const axis = 'xyz'.indexOf(options.axis), entries = [], targets = groups();
    if (!targets.length) return false;
    const pivotOf = group => applyGroupTransforms(animationGroupPoint(group.pivot, group), state.project.getGroupChain(group.uid));
    const center = targets.reduce((sum, group) => sum.map((value, i) => value + pivotOf(group)[i] / targets.length), [0, 0, 0]);
    const operationCenter = options.base === 'origin' ? [0, 0, 0] : center;
    const inverseQuaternion = q => [-q[0], -q[1], -q[2], q[3]];
    const parentRotation = group => state.project.getGroupChain(group.uid).reduce((q, parent) => quaternionMultiply(q,
      quaternionFromEuler(animationGroupRotation(parent))), [0, 0, 0, 1]);
    for (const group of targets) {
      const pose = structuredClone(samplePose(group.uid));
      const baseRotation = parentRotation(group);
      const worldRotation = quaternionMultiply(baseRotation, quaternionFromEuler(animationGroupRotation(group, pose)));
      const setWorldRotation = desired => { pose.rotation = animationPoseRotation(group,
        nearestAnimationEuler(quaternionMultiply(inverseQuaternion(baseRotation), desired), animationGroupRotation(group, pose))); };
      let channel, transformedPivot = null;
      if (action === 'flip' && axis >= 0) {
        channel = 'scale'; pose.scale[0] *= -1;
        const worldMirror = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; worldMirror[axis][axis] = -1;
        const localMirror = [[-1, 0, 0], [0, 1, 0], [0, 0, 1]];
        const mirroredRotation = matrixMultiply(matrixMultiply(worldMirror, rotationMatrix(eulerFromQuaternion(worldRotation))), localMirror);
        setWorldRotation(quaternionFromEuler(matrixEuler(mirroredRotation)));
        entries.push({ uid: group.uid, channel: 'rotation', value: pose.rotation });
        transformedPivot = pivotOf(group).map((value, i) => i === axis ? 2 * operationCenter[i] - value : value);
      } else if (action === 'rotate' && axis >= 0) {
        channel = 'rotation';
        const rotation = [0, 0, 0]; rotation[axis] = Number(options.angle) < 0 ? -90 : 90;
        setWorldRotation(quaternionMultiply(quaternionFromEuler(rotation), worldRotation));
        transformedPivot = rotateVector(pivotOf(group).map((value, i) => value - operationCenter[i]), rotation)
          .map((value, i) => value + operationCenter[i]);
      }
      else if (action === 'center') {
        channel = 'position';
        const source = state.toolboxCenterBase === 'pivot' ? center : sceneRenderer.getSelectionBounds(state.project, state.selectedUids)?.center || center;
        const delta = source.map((value, i) => options.axis === 'all' || i === axis ? -value : 0);
        const local = animationLocalDelta(state.project, group, delta);
        pose.position = pose.position.map((value, i) => value + local[i]);
      } else if (action === 'compensate') {
        channel = 'rotation';
        const desired = eulerFromQuaternion(worldRotation);
        for (let i = 0; i < 3; i++) if (options.axis === 'all' || options.axis.includes('xyz'[i])) desired[i] = 0;
        setWorldRotation(quaternionFromEuler(desired));
      } else continue;
      if (transformedPivot) {
        const delta = transformedPivot.map((value, i) => value - pivotOf(group)[i]);
        if (delta.some(value => Math.abs(value) > 1e-8)) {
          const local = animationLocalDelta(state.project, group, delta);
          entries.push({ uid: group.uid, channel: 'position', value: pose.position.map((value, i) => value + local[i]) });
        }
      }
      entries.push({ uid: group.uid, channel, value: pose[channel] });
    }
    return commit(entries.map(entry => ({ ...entry, value: poseSampler.keyValue(entry.uid, entry.channel, entry.value) })));
  }
  function openPreciseRotation(event, handle) {
    if (!activeClip()) { toast('ui.animation-empty'); return; }
    if (state.dragging?.type === 'animation-transform') interaction.finish({ type: 'pointercancel' });
    const viewport = $('#viewport'), bounds = viewport.getBoundingClientRect();
    viewport.querySelector('.animation-precise-rotation')?.remove();
    const field = document.createElement('div');
    field.className = 'precise-rotation-input animation-precise-rotation';
    field.style.left = `${Math.max(8, Math.min(bounds.width - 118, event.clientX - bounds.left + 14))}px`;
    field.style.top = `${Math.max(8, event.clientY - bounds.top - 32)}px`;
    field.innerHTML = '<input type="number" step="any" value="0" /><span>°</span>';
    viewport.append(field);
    const axis = /^[0-2]$/.test(handle.dataset.axis) ? Number(handle.dataset.axis) : null;
    const worldAxis = axis === null ? sceneRenderer.getCameraFrame().forward : state.gizmoAxes[axis].vector;
    const input = field.querySelector('input'); input.focus(); input.select();
    const dismiss = () => { field.remove(); document.removeEventListener('pointerdown', outside, true); };
    const outside = down => { if (!field.contains(down.target)) dismiss(); };
    document.addEventListener('pointerdown', outside, true);
    input.addEventListener('keydown', key => {
      if (key.key !== 'Enter' || !Number.isFinite(input.valueAsNumber)) return;
      key.preventDefault();
      const facing = worldAxis.reduce((sum, value, i) => sum + value * sceneRenderer.getCameraFrame().forward[i], 0);
      const angle = input.valueAsNumber * (facing < 0 ? -1 : 1);
      commit(groups().map(group => {
        const pose = structuredClone(samplePose(group.uid));
        if (state.transformSpace === 'self' && state.rotationMode === 'euler' && axis !== null) pose.rotation[axis] += angle;
        else pose.rotation = animationPoseRotation(group, rotateAnimationEuler(animationGroupRotation(group, pose),
          normalize3(animationLocalDirection(state.project, group, worldAxis)), angle));
        return { uid: group.uid, channel: 'rotation', value: poseSampler.keyValue(group.uid, 'rotation', pose.rotation) };
      }));
      dismiss();
    });
  }
  function bind() {
    $('#animationCreate').addEventListener('click', () => {
      snapshot('core.animation.create'); stopTimeline();
      let index = 1;
      while (state.project.animations.some(clip => clip.name === `animation_${index}`)) index++;
      const clip = { uid: crypto.randomUUID(), name: `animation_${index}`, fps: 24, length: 24, loop: 'loop', tracks: {} };
      state.project.animations.push(clip); state.activeAnimationUid = clip.uid; state.selectedAnimationKeys = []; state.timelineFrame = 0; changed(true, true);
    });
    $('#animationList').addEventListener('click', event => {
      const remove = event.target.closest('[data-animation-remove]'), select = event.target.closest('[data-animation-select]');
      if (remove) {
        snapshot('core.animation.remove'); stopTimeline();
        state.project.animations = state.project.animations.filter(clip => clip.uid !== remove.dataset.animationRemove);
        state.selectedAnimationKeys = [];
        if (!activeClip()) state.activeAnimationUid = state.project.animations[0]?.uid || null;
        state.timelineFrame = 0; changed(true, true);
      } else if (select) { stopTimeline(); state.activeAnimationUid = select.dataset.animationSelect; state.selectedAnimationKeys = []; state.timelineFrame = 0; refreshTools(); changed(false, true); }
    });
    $('#animationSettings').addEventListener('change', event => {
      const field = event.target.dataset.animationInfo, clip = activeClip();
      if (!clip || !field) return;
      if (field === 'length') { if (Number.isFinite(event.target.valueAsNumber)) setEndFrame(event.target.valueAsNumber); return; }
      snapshot('core.animation.information');
      if (field === 'name') clip.name = event.target.value.trim() || clip.name;
      else if (field === 'fps') {
        const ratio = setAnimationFps(clip, Number(event.target.value) || 24);
        state.timelineFrame *= ratio;
        state.selectedAnimationKeys = (state.selectedAnimationKeys || []).map(key => key.clipUid === clip.uid ? { ...key, frame: key.frame * ratio } : key);
      } else if (field === 'loop' && ['once', 'hold', 'loop'].includes(event.target.value)) clip.loop = event.target.value;
      changed(true, true);
    });
    const writeProperty = event => {
      const input = event.target, channel = input.dataset.animationChannel, uid = input.dataset.groupUid;
      if (!channel || !activeClip() || event.isComposing) return;
      const entry = animationPropertyValue(input.value);
      if (entry === undefined) return;
      const frame = Number(input.dataset.animationFrame);
      if (!Number.isFinite(frame)) return;
      const value = keyedChannel(activeClip(), uid, channel, frame) || sampledKeyValue(uid, channel, frame);
      if (value[Number(input.dataset.axis)] === entry && keyedChannel(activeClip(), uid, channel, frame)) return;
      // One focused expression edit is one undo step, even while incomplete
      // source is being typed. Never replace the other axes with preview values.
      const textEditing = input === document.activeElement && input.type !== 'number';
      if (!propertyEdit || propertyEdit.input !== input || propertyEdit.project !== state.project
        || propertyEdit.clip !== activeClip() || propertyEdit.frame !== frame) {
        propertyEdit = { input, project: state.project, clip: activeClip(), frame, recording: false };
      }
      value[Number(input.dataset.axis)] = entry;
      commit([{ uid, channel, value }], frame, textEditing ? propertyEdit : null);
    };
    $('#animationFrameProperties').addEventListener('input', writeProperty);
    $('#animationFrameProperties').addEventListener('compositionend', writeProperty);
    $('#animationFrameProperties').addEventListener('focusout', () => { propertyEdit = null; });
    $('#animationPlay').addEventListener('click', playTimeline);
    $('#animationStart').addEventListener('click', () => setFrame(0));
    $('#animationEnd').addEventListener('click', () => setFrame(activeClip()?.length || 0));
    bindAnimationTimeline({ state, $, timeline: view.timeline, activeClip, selectItem, selectKey, clearKeys, setFrame, stopTimeline, moveKey, setEndFrame });
    $('#animationTimeline').addEventListener('keydown', event => {
      if (event.key !== 'Delete' || !activeClip()) return;
      const keys = selectedAnimationKeys(state, activeClip());
      if (!keys.length) return;
      event.preventDefault(); event.stopPropagation(); snapshot('core.animation.key_remove');
      for (const { uid, frame } of keys) for (const channel of ANIMATION_CHANNELS) {
        const track = activeClip().tracks[uid];
        if (track?.[channel]) track[channel] = track[channel].filter(key => key.frame !== frame);
      }
      for (const { uid } of keys) ensureAnimationStart(activeClip(), uid);
      state.selectedAnimationKeys = [];
      changed(true, true);
    });
  }
  bind();
  sceneRenderer.onAnimationMeshReady = () => { if (state.mode === 'animate') renderScene(); };
  return { activeClip, prepareScene, commit, applyAction, openPreciseRotation, playTimeline, stopTimeline, setFrame, ...assets,
    startTransform: interaction.start, moveTransform: interaction.move, endTransform: interaction.finish,
    updateTimelineUI: () => view.refresh(revision, structureRevision) };
}
