import {
  boneWorldPoint,
  boneLocalPoint,
  boneAxis,
  boneJointAxis,
  boneEdges,
  rotateBoneJoint,
  deleteBoneJoint,
  projectBoneAxis,
  boneLength,
  BONE_JOINT_SCALE
} from '../../common/core/bone-tree.js';
import { supportsBones } from '../../common/core/bone-display.js';
import { translateUiKey as t } from '../../common/config/app-config.js';
import { captureBoneJoints, restoreBoneJoints, startBoneJointRotation } from './bone-joint-rotation.js';

const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const subtract = (a, b) => a.map((value, i) => value - b[i]);
const add = (a, b) => a.map((value, i) => value + b[i]);
const scale = (a, n) => a.map((value) => value * n);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const consume = (event) => {
  event.preventDefault();
  event.stopImmediatePropagation();
};
function planePoint(ray, origin, normal) {
  const denominator = ray && dot(ray.direction, normal);
  return !denominator || Math.abs(denominator) < 1e-7
    ? null
    : add(ray.origin, scale(ray.direction, dot(subtract(origin, ray.origin), normal) / denominator));
}

// A session contains only UI state. The persistent joint tree lives on BoneElement,
// so the normal project journal can undo/redo branches and moves together.
export function createBoneEditor({
  state,
  $,
  sceneCanvas,
  sceneRenderer,
  snapshot,
  markDirty,
  renderScene,
  renderInspector,
  renderAll,
  setTool,
  showContextMenu,
  closeContextMenu,
  getSnapStep,
  getAngleSnapStep,
  startCameraDrag,
  resolveGizmoHandle
}) {
  let session = null,
    drag = null,
    armed = null;
  const tabId = () => $('.project-tab.active')?.dataset.projectTab;
  const owner = () => session && state.project.getNode(session.ownerUid);
  const joint = () => owner()?.joints.find((item) => item.uid === session.jointUid);
  const locked = (bone) => bone.locked || state.project.getGroupChain(bone.uid).some((group) => group.locked);
  function editing(bone) {
    return Boolean(session && session.tabId === tabId() && session.ownerUid === bone?.uid && state.mode === 'edit');
  }
  function sync() {
    const bone = owner();
    if (
      session &&
      (session.tabId !== tabId() ||
        state.mode !== 'edit' ||
        state.selectedUid !== session.ownerUid ||
        bone?.type !== 'bone' ||
        locked(bone) ||
        !supportsBones(state.project))
    ) {
      cancelDrag();
      session = null;
      armed = null;
      drag = null;
    }
    if (session && !joint()) session.jointUid = null;
    state.boneEditOwnerUid = session?.ownerUid || null;
    state.boneEditJointUid = session?.jointUid || null;
  }
  function enter(bone) {
    if (bone?.type !== 'bone' || locked(bone) || state.mode !== 'edit' || !supportsBones(state.project)) return;
    session = { tabId: tabId(), ownerUid: bone.uid, jointUid: null };
    armed = null;
    sceneRenderer.invalidateLockState();
    sync();
    setTool('move');
    renderInspector();
    renderScene();
  }
  function exit() {
    cancelDrag();
    session = null;
    armed = null;
    drag = null;
    sync();
    sceneRenderer.invalidateLockState();
    closeContextMenu();
    renderInspector();
    renderScene();
  }
  function cancelDrag() {
    if (drag?.type === 'rotation') restoreBoneJoints(drag.captured);
    else if (drag) drag.node.position = [...drag.local];
  }
  function inspector(root, bone) {
    const active = editing(bone),
      node = active ? joint() : null;
    const vectorField = (field) =>
      `<div class="vector-field"><span>${t(`ui.bone-joint-${field}`)}</span>${[0, 1, 2]
        .map(
          (axis) =>
            `<label class="number-wrap"><b>${'XYZ'[axis]}</b><input type="number" step="0.0001" data-bone-vector="${field}" data-axis="${axis}" value="${Number((node[field]?.[axis] || 0).toFixed(6))}" /></label>`
        )
        .join('')}</div>`;
    root.innerHTML = `<div class="field-section bone-edit-panel"><div class="field-title"><span data-bone-name></span></div>
      <div class="option-row"><span>${t('ui.bone-node-count')}</span><strong data-bone-node-count>${bone.joints.length}</strong></div>
      <div class="option-row"><span>${t('ui.bone-segment-count')}</span><strong>${boneEdges(bone).length}</strong></div>
      <div class="inspector-action-buttons bone-edit-actions"><button type="button" class="bone-edit-toggle" aria-pressed="${active}" ${locked(bone) ? 'disabled' : ''}>${t(active ? 'ui.bone-edit-exit' : 'ui.bone-edit-enter')}</button></div></div>
      ${
        active
          ? `<div class="field-section bone-joint-card">${
              node
                ? `<div class="field-title"><span>${t('ui.bone-joint')} ${bone.joints.indexOf(node) + 1}</span><span>${t('ui.bone-joint-space')}</span></div>${vectorField('position')}${vectorField('rotation')}`
                : `<p>${t('ui.bone-edit-select-joint')}</p>`
            }</div>`
          : ''
      }
      <div class="field-section bone-modifier-placeholder"><div class="field-title">${t('ui.bone-modifiers')}</div><div class="bone-modifier-slot"></div></div>`;
    root.querySelector('[data-bone-name]').textContent = bone.name;
    root.querySelector('.bone-edit-toggle').addEventListener('click', () => (active ? exit() : enter(bone)));
    for (const input of root.querySelectorAll('[data-bone-vector]')) {
      input.dataset.boneJointUid = node.uid;
      let snapshotTaken = false;
      const apply = () => {
        if (!input.value.trim() || !Number.isFinite(Number(input.value))) return;
        const field = input.dataset.boneVector,
          axis = Number(input.dataset.axis),
          value = Number(input.value);
        if (Math.abs((node[field]?.[axis] || 0) - value) < 1e-10) return;
        if (!snapshotTaken) {
          snapshot(field === 'position' ? 'core.element.vector.position' : 'core.element.vector.rotation');
          snapshotTaken = true;
        }
        armed = null;
        if (field === 'position') node.position[axis] = value;
        else {
          const rotation = [...(node.rotation || [0, 0, 0])];
          rotation[axis] = value;
          rotateBoneJoint(bone, node, rotation);
        }
        markDirty();
        renderScene();
      };
      input.addEventListener('input', apply);
      input.addEventListener('change', apply);
      input.addEventListener('blur', () => {
        if (!snapshotTaken) return;
        snapshotTaken = false;
        renderAll('all');
      });
    }
  }
  function rayAt(event) {
    const rect = sceneCanvas.getBoundingClientRect();
    return sceneRenderer.getScreenRay(event.clientX - rect.left, event.clientY - rect.top);
  }
  function pickJoint(event) {
    const bone = owner(),
      ray = rayAt(event);
    if (!bone || !ray) return null;
    let best = null;
    for (const node of bone.joints) {
      const center = boneWorldPoint(bone, node.position, state.project),
        offset = subtract(ray.origin, center);
      const b = dot(offset, ray.direction),
        discriminant = b * b - dot(offset, offset) + BONE_JOINT_SCALE ** 2;
      if (discriminant < 0) continue;
      const distance = -b - Math.sqrt(discriminant);
      if (distance >= 0 && (!best || distance < best.distance)) best = { node, distance };
    }
    return best?.node || null;
  }
  function selectJoint(node) {
    session.jointUid = node.uid;
    armed = null;
    sync();
    renderInspector();
    renderScene();
  }
  function createBranch(event) {
    const bone = owner(),
      source = joint();
    if (!bone || !source) return;
    const origin = boneWorldPoint(bone, source.position, state.project),
      frame = sceneRenderer.getCameraFrame();
    let world = planePoint(rayAt(event), origin, frame.forward);
    if (!world || Math.hypot(...subtract(world, origin)) < 0.01) world = add(origin, scale(frame.up, boneLength));
    snapshot('core.bone.create');
    const node = {
      uid: `joint_${crypto.randomUUID()}`,
      parentUid: source.uid,
      position: boneLocalPoint(bone, world, state.project),
      rotation: [...(source.rotation || [0, 0, 0])]
    };
    bone.joints.push(node);
    session.jointUid = node.uid;
    armed = { uid: node.uid, sourceUid: source.uid, world, axis: null, count: 0 };
    sync();
    markDirty();
    renderAll('all');
  }
  function startDrag(event, node, handle = null) {
    if (state.tool === 'rotate' && handle?.dataset.kind?.startsWith('rotate')) {
      const rect = sceneCanvas.getBoundingClientRect();
      drag = startBoneJointRotation({
        bone: owner(),
        node,
        project: state.project,
        event,
        handle: { dataset: handle.dataset, vector: state.gizmoAxes?.[Number(handle.dataset.axis)]?.vector },
        origin: boneWorldPoint(owner(), node.position, state.project),
        frame: sceneRenderer.getCameraFrame(),
        center: { x: state.gizmoCenter.x + rect.left, y: state.gizmoCenter.y + rect.top },
        space: transformSpace(),
        euler: state.rotationMode === 'euler',
        rayAt,
        planePoint
      });
      if (event.isTrusted) sceneCanvas.setPointerCapture(event.pointerId);
      return;
    }
    if (state.tool !== 'move') return;
    const bone = owner(),
      origin = boneWorldPoint(bone, node.position, state.project),
      frame = sceneRenderer.getCameraFrame();
    const axisIndices =
      handle?.dataset.kind === 'plane'
        ? handle.dataset.axes.split(',').map(Number)
        : handle?.dataset.kind === 'axis'
          ? [Number(handle.dataset.axis)]
          : [];
    const bases = axisIndices.map((axis) => boneJointAxis(bone, node, state.project, axis, transformSpace()));
    const basis = bases.length === 1 ? bases[0] : null;
    let normal =
      bases.length === 2
        ? cross(...bases)
        : basis
          ? subtract(frame.forward, scale(basis, dot(frame.forward, basis)))
          : frame.forward;
    if (Math.hypot(...normal) < 1e-5)
      normal = basis ? subtract(frame.up, scale(basis, dot(frame.up, basis))) : frame.up;
    const start = planePoint(rayAt(event), origin, normal);
    if (!start) return;
    drag = {
      pointerId: event.pointerId,
      uid: node.uid,
      node,
      origin,
      local: [...node.position],
      normal,
      start,
      basis,
      bases,
      axisIndices,
      axisKey: handle?.dataset.axis || 'free',
      changed: false
    };
    if (event.isTrusted) sceneCanvas.setPointerCapture(event.pointerId);
  }
  function transformSpace() {
    return state.transformSpace === 'global' || state.transformSpace === 'world'
      ? 'world'
      : state.transformSpace === 'parent'
        ? 'parent'
        : 'local';
  }
  function gizmoContext() {
    sync();
    const bone = owner(),
      node = joint();
    return !session || !bone || !node
      ? null
      : {
          origin: boneWorldPoint(bone, node.position, state.project),
          radius: BONE_JOINT_SCALE,
          axes: [0, 1, 2].map((axis) =>
            boneJointAxis(
              bone,
              node,
              state.project,
              axis,
              transformSpace(),
              state.tool === 'rotate' && state.rotationMode === 'euler'
            )
          ),
          dragAxes: drag?.axisIndices,
          dragKey: drag?.axisKey
        };
  }

  document.addEventListener(
    'pointerdown',
    (event) => {
      armed = null;
      sync();
      if (!session || !event.target.closest?.('#sceneCanvas, #transformGizmo')) return;
      if (event.button === 1) return; // Preserve normal orbit/pan controls.
      if (event.button === 2 && state.blockbenchControls) return;
      consume(event);
      if (event.button !== 0) return;
      const handle = resolveGizmoHandle(event);
      if (handle && joint()) startDrag(event, joint(), handle);
      else {
        const node = pickJoint(event);
        if (node) {
          selectJoint(node);
          startDrag(event, node);
        } else if (state.blockbenchControls) startCameraDrag(event, sceneCanvas, 'orbit');
      }
    },
    true
  );
  document.addEventListener(
    'pointermove',
    (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      consume(event);
      sync();
      const node = joint(),
        bone = owner();
      if (!drag || !node || !bone) return;
      if (drag.type === 'rotation') {
        drag.update(event, getAngleSnapStep(event));
        if (drag.changed) {
          renderInspector();
          renderScene();
        }
        return;
      }
      const point = planePoint(rayAt(event), drag.origin, drag.normal);
      if (!point) return;
      let delta = subtract(point, drag.start),
        step = getSnapStep(event);
      if (drag.basis) delta = scale(drag.basis, Math.round(dot(delta, drag.basis) / step) * step);
      else if (drag.bases.length === 2)
        delta = drag.bases.reduce(
          (sum, basis) => add(sum, scale(basis, Math.round(dot(delta, basis) / step) * step)),
          [0, 0, 0]
        );
      else delta = delta.map((value) => Math.round(value / step) * step);
      if (!drag.changed && Math.hypot(...delta) < 1e-7) return;
      drag.changed = true;
      node.position = boneLocalPoint(bone, add(drag.origin, delta), state.project);
      renderInspector();
      renderScene();
    },
    true
  );
  const finish = (event, cancel = false) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    consume(event);
    if (cancel) cancelDrag();
    else if (drag.changed) {
      if (drag.type === 'rotation') {
        const final = captureBoneJoints(owner());
        restoreBoneJoints(drag.captured);
        snapshot('core.element.vector.rotation');
        restoreBoneJoints(final);
      } else {
        const finalPosition = drag.node.position;
        drag.node.position = drag.local;
        snapshot('core.element.vector.position');
        drag.node.position = finalPosition;
      }
    }
    const changed = drag.changed;
    drag = null;
    if (changed && !cancel) markDirty();
    if (changed) renderAll('all');
  };
  document.addEventListener('pointerup', (event) => finish(event), true);
  document.addEventListener('pointercancel', (event) => finish(event, true), true);
  window.addEventListener('blur', () => {
    armed = null;
    if (drag) finish({ pointerId: drag.pointerId, preventDefault() {}, stopImmediatePropagation() {} });
  });
  document.addEventListener(
    'wheel',
    () => {
      armed = null;
    },
    true
  );
  document.addEventListener(
    'contextmenu',
    (event) => {
      sync();
      if (!session || !event.target.closest?.('#sceneCanvas, #transformGizmo')) return;
      consume(event);
      armed = null;
      closeContextMenu();
      if (state.blockbenchControls && event.isTrusted) return; // BB dispatches the menu after a stationary release.
      const node = pickJoint(event);
      if (node) {
        selectJoint(node);
        showContextMenu(event, {
          title: `${t('ui.bone-joint')} ${owner().joints.indexOf(node) + 1}`,
          icons: false,
          items: [
            {
              label: 'ui.bone-joint-delete',
              danger: true,
              action: () => {
                sync();
                const bone = owner();
                if (!bone || !bone.joints.some((item) => item.uid === node.uid)) return;
                snapshot('core.element.delete');
                if (bone.joints.length === 1) {
                  state.project.removeNode(bone.uid);
                  state.selectedUids.delete(bone.uid);
                  state.selectedUid = [...state.selectedUids].at(-1) || null;
                  state.selectionAnchorUid = state.selectedUid;
                } else session.jointUid = deleteBoneJoint(bone, node.uid);
                sync();
                markDirty();
                renderAll('all');
              }
            }
          ]
        });
        return;
      }
      if (!joint() || !emptyBackground(event)) return;
      createBranch(event);
    },
    true
  );
  function emptyBackground(event) {
    const rect = sceneCanvas.getBoundingClientRect();
    return (
      !pickJoint(event) &&
      !sceneRenderer.pickDetailed(state.project, event.clientX - rect.left, event.clientY - rect.top, true)
    );
  }
  document.addEventListener(
    'dblclick',
    (event) => {
      sync();
      if (
        !session ||
        event.button !== 0 ||
        !event.target.closest?.('#sceneCanvas, #transformGizmo') ||
        resolveGizmoHandle(event) ||
        !emptyBackground(event)
      )
        return;
      consume(event);
      exit();
    },
    true
  );
  document.addEventListener(
    'keydown',
    (event) => {
      sync();
      if (event.target.closest?.('input, textarea, [contenteditable]')) {
        armed = null;
        return;
      }
      if (!session) return;
      if (event.key === 'Escape') {
        consume(event);
        exit();
        return;
      }
      const axis = 'xyz'.indexOf(event.key.toLowerCase());
      if (armed && axis >= 0 && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        consume(event);
        if (event.repeat) return;
        const bone = owner(),
          node = joint(),
          source = bone.joints.find((item) => item.uid === armed.sourceUid);
        if (!node || node.uid !== armed.uid || !source) {
          armed = null;
          return;
        }
        armed.count = armed.axis === axis ? (armed.count % 3) + 1 : 1;
        armed.axis = axis;
        const direction = boneAxis(bone, state.project, axis, ['world', 'parent', 'local'][armed.count - 1]);
        snapshot('core.element.vertex_snap');
        node.position = boneLocalPoint(
          bone,
          projectBoneAxis(armed.world, boneWorldPoint(bone, source.position, state.project), direction),
          state.project
        );
        markDirty();
        renderAll('all');
        return;
      }
      armed = null;
      // Keep editing operations scoped to joints. Save, history and tool changes
      // retain their usual shortcuts; creating other scene elements is disabled.
      if (!event.ctrlKey && !event.metaKey && ['c', 's', 'g', 'Delete', 'Backspace'].includes(event.key))
        consume(event);
    },
    true
  );
  return { enter, exit, sync, inspector, gizmoContext, editing };
}
