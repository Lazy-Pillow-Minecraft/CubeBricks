import { Cube, Group, setPivotPreservingGeometry } from '../model.js';
import {
  constrainNode,
  formatRules,
  captureFormatGeometry,
  restoreFormatGeometry,
  keepFormatEditWithinLimit
} from '../common/core/format-constraints.js';
import { invokeFormatHook } from '../common/core/format-hooks.js';
import { paintSymmetryRelationCache } from '../paint/symmetry-relations.js';
import { canPreviewRigidGroup } from './rigid-transform-preview.js';
import { viewportGroupSelection } from './viewport-pointer-controller.js';
import { signedDragDistance, transformFeedback } from './transform-feedback.js';
import { translateSiblingCopyNodes } from '../common/core/copy-node-transforms.js';
import { shapeRegistry } from '../shapes/builtins.js';
import { proceduralMirrorVector } from '../common/core/procedural-mirror.js';
import {
  generatedSelection,
  generatedSelectionFrame,
  sourceVector,
  sourcePoint,
  generatedRotationSign
} from '../common/core/modifier-selection.js';
import { dot3, cross3, normalize3 } from '../utils/math/vector3.js';
import {
  inverseRotateVector,
  quaternionFromAxisAngle,
  quaternionFromEuler,
  quaternionMultiply,
  eulerFromQuaternion,
  shortestAngleDelta
} from '../utils/math/rotation.js';

export function createTransformInteraction({
  state,
  $,
  sceneCanvas,
  sceneRenderer,
  viewport,
  preciseRotationInput,
  selectionMarquee,
  activeCurveNodeContext,
  activeModifierAnchorContext,
  applyTargetRotation,
  applyViewportBoxSelection,
  bakeCurveNodeTangent,
  captureGroupMembers,
  captureModifierAnchors,
  captureTransformTarget,
  clearSelection,
  discardSubdivisionEdits,
  finishScenePaintDrag,
  formatSigned,
  freezeCubeUvs,
  getAngleSnapStep,
  getSelectionTransformContext,
  clearSelectionTransformContext,
  setNodePivotAtWorldPoint,
  intersectRayPlane,
  invalidateSelectionRenderGeometry,
  isBezierElement,
  isEffectivelyLocked,
  isShapeElement,
  localDeltaFromWorld,
  markDirty,
  moveScenePaintDrag,
  queueSceneBrushPointer,
  refreshSelectionUi,
  renderInspector,
  renderScene,
  rotatePointAroundAxis,
  rotationMatrixAroundAxis,
  scheduleSceneRender,
  selected,
  selectedElementUids,
  selectItem,
  setCurveHandle,
  snapAngle,
  snapShapeDimension,
  snapshot,
  snapValue,
  subdivisionOwner,
  syncInspectorValues,
  toast,
  translateCapturedTarget,
  translateModifierAnchorsFromSnapshot,
  translationMatrix,
  updatePaintGradientHover,
  updateSelectionMarquee,
  viewportSelectionMode,
  worldPointToCurveLocal,
  worldPointToParentLocal,
  updateKnifeHover,
  schedulePaintSymmetryBuild,
  currentProjection,
  toolbox,
  getAnimationController = () => null
}) {
  let transformUpdateFrame = null;
  const shapeDimensionKeys = (item) => shapeRegistry.get(item?.shapeType)?.dimensionKeys;
  // Interpret the handle using the size captured at pointer-down. Crossing
  // zero changes the geometry but cannot change the active endpoint.
  const resizePolarity = (size) => (size < 0 ? -1 : 1);
  const rotationParity = (drag) =>
    generatedRotationSign(drag.generatedFrame) * (drag.curveNodeContext?.curve.geometryMirrorX ? -1 : 1);

  function resizeShapeDimensions(item, starting, drag, dx, dy, axisDelta, planeDistances, event, fallbackScale) {
    const keys = shapeDimensionKeys(item);
    if (!keys || !starting) return false;
    const changes = [0, 0, 0];
    if (drag.kind === 'uniform') {
      changes.fill(-dy * fallbackScale);
    } else if (drag.kind === 'plane-uniform') {
      const distance = getPlaneUniformDistance(drag, dx, dy) * 2;
      for (const axis of drag.axisIndices) changes[axis] = distance;
    } else if (drag.kind === 'plane') {
      drag.axisIndices.forEach((axis, index) => {
        changes[axis] = planeDistances[index] || 0;
      });
    } else changes[drag.axisIndex ?? 0] = axisDelta ?? dx * fallbackScale;
    keys.forEach((key, axis) => {
      if (!changes[axis]) return;
      const minimum = shapeRegistry.get(item.shapeType).fields.find((field) => field.key === key)?.min ?? 0.1;
      item.parameters[key] = Math.max(minimum, snapShapeDimension(item, key, starting[axis] + changes[axis], event));
    });
    return true;
  }

  function startTransformDrag(
    event,
    axisIndex,
    captureTarget,
    kind = 'free',
    sign = 1,
    handleElement = null,
    axisKey = axisIndex === null ? 'free' : String(axisIndex),
    axisIndices = axisIndex === null ? [] : [axisIndex],
    axisSigns = [sign]
  ) {
    if (event.button !== 0) return;
    if (state.mode === 'paint') return;
    if (state.mode === 'animate' && state.tool !== 'pivot')
      return getAnimationController()?.startTransform(
        event,
        axisIndex,
        captureTarget,
        kind,
        sign,
        handleElement,
        axisKey,
        axisIndices
      );
    if (state.tool === 'toolbox') return toolbox?.startScale(event, captureTarget, handleElement);
    const modifierAnchorContext = activeModifierAnchorContext();
    const baseSelectionContext = getSelectionTransformContext();
    const selectionContext = modifierAnchorContext
      ? { nodes: [modifierAnchorContext.owner], multiple: false, commonGroup: null, center: null, pivot: null }
      : baseSelectionContext;
    const curveNodeContext = activeCurveNodeContext();
    const generatedFrame =
      !modifierAnchorContext && !curveNodeContext ? generatedSelectionFrame(state, sceneRenderer) : null;
    let item = selected();
    if (!item || !['move', 'resize', 'rotate', 'pivot'].includes(state.tool)) return;
    if (state.tool === 'rotate' && formatRules(state.project).moddedEntity && item.type === 'cube') {
      toast('模組版實體的 Cube 不能旋轉；請把它放入組後旋轉組');
      return;
    }
    if (state.tool === 'rotate' && formatRules(state.project).singleAxisRotation && axisIndex === null) {
      toast('目前 Java 版本只允許單軸旋轉，請拖動 X、Y 或 Z 軸圓環');
      return;
    }
    const targetNodes =
      state.tool === 'resize'
        ? selectedElementUids()
            .map((uidValue) => state.project.getNode(uidValue))
            .filter(Boolean)
        : selectionContext.nodes;
    const resizeBatch = state.tool === 'resize' && (selectionContext.multiple || item.type === 'group');
    const targets =
      (resizeBatch || selectionContext.multiple) && ['move', 'rotate', 'resize'].includes(state.tool)
        ? targetNodes.map(captureTransformTarget)
        : [captureTransformTarget(item)];
    for (const target of targets) {
      const keys = shapeDimensionKeys(target.node);
      if (keys) target.dimensionValues = keys.map((key) => Number(target.node.parameters[key]));
    }
    const rect = sceneCanvas.getBoundingClientRect();
    let handle = axisIndex === null ? null : state.gizmoAxes?.[axisIndex];
    const referenceHandle = handle || state.gizmoAxes?.[axisIndices[0]] || null;
    if (kind === 'rotate-view') {
      const cameraFrame = sceneRenderer.getCameraFrame();
      handle = {
        vector: [...cameraFrame.forward],
        screen: [1, 0, 0],
        worldPerPixel: cameraFrame.worldPerPixel,
        centerX: state.gizmoCenter.x,
        centerY: state.gizmoCenter.y
      };
    }
    const itemSubdivisionOwner = subdivisionOwner(item);
    const parentChain = state.project.getGroupChain(itemSubdivisionOwner?.uid || item.uid);
    const chain =
      state.tool === 'pivot' && selectionContext.multiple && !modifierAnchorContext
        ? []
        : modifierAnchorContext?.modifier.type === 'element_copy'
          ? parentChain
          : modifierAnchorContext
            ? [
                ...parentChain,
                {
                  pivot:
                    item.type === 'group' || item.type === 'cube' || isShapeElement(item)
                      ? item.pivot
                      : item.origin || item.position || [0, 0, 0],
                  rotation: item.rotation || [0, 0, 0]
                }
              ]
            : curveNodeContext
              ? [...parentChain, { pivot: item.origin, rotation: item.rotation || [0, 0, 0] }]
              : itemSubdivisionOwner
                ? [
                    ...parentChain,
                    {
                      pivot: (itemSubdivisionOwner.pivot || itemSubdivisionOwner.origin).map(
                        (value, axis) => value - itemSubdivisionOwner.origin[axis]
                      ),
                      rotation: itemSubdivisionOwner.rotation || [0, 0, 0]
                    }
                  ]
                : parentChain;
    const cameraFrame = sceneRenderer.getCameraFrame();
    const freeMovePlane =
      kind === 'free' && ['move', 'pivot'].includes(state.tool)
        ? { point: [...state.gizmoOrigin], normal: [...cameraFrame.forward] }
        : null;
    const freeMoveStart = freeMovePlane
      ? intersectRayPlane(
          sceneRenderer.getScreenRay(event.clientX - rect.left, event.clientY - rect.top),
          freeMovePlane.point,
          freeMovePlane.normal
        )
      : null;
    let storedAxis = handle ? handle.vector.map((value) => value * sign) : null;
    const planeAxes = kind.startsWith('plane')
      ? axisIndices.map((index, pairIndex) => {
          const source = state.gizmoAxes[index];
          const axisSign = axisSigns[pairIndex] || 1;
          let stored = sourceVector(
            generatedFrame,
            source.vector.map((value) => value * axisSign)
          );
          chain.forEach((group) => {
            stored = inverseRotateVector(stored, group.rotation || [0, 0, 0]);
          });
          if (curveNodeContext) stored = proceduralMirrorVector(curveNodeContext.curve, stored);
          if (state.tool === 'resize' && item.type !== 'group')
            stored = inverseRotateVector(stored, item.rotation || [0, 0, 0]);
          return {
            index,
            sign: axisSign,
            worldAxis: source.vector.map((value) => value * axisSign),
            storedAxis: stored,
            screenPerWorld: source.screenPerWorld.map((value) => value * axisSign),
            worldPerPixel: source.worldPerPixel
          };
        })
      : [];
    const planeDragPlane =
      planeAxes.length === 2
        ? { point: [...state.gizmoOrigin], normal: normalize3(cross3(planeAxes[0].worldAxis, planeAxes[1].worldAxis)) }
        : null;
    const planeDragStart = planeDragPlane
      ? intersectRayPlane(
          sceneRenderer.getScreenRay(event.clientX - rect.left, event.clientY - rect.top),
          planeDragPlane.point,
          planeDragPlane.normal
        )
      : null;
    let rotationAxis = null;
    let rotationScreenSign = 1;
    if (storedAxis) {
      if (kind === 'rotate' || kind === 'rotate-view') {
        const cameraFrame = sceneRenderer.getCameraFrame();
        const toCamera = cameraFrame.forward.map((value) => -value);
        rotationScreenSign = dot3(handle.vector, toCamera) >= 0 ? -1 : 1;
        rotationAxis = sourceVector(generatedFrame, storedAxis);
        chain.forEach((group) => {
          rotationAxis = inverseRotateVector(rotationAxis, group.rotation || [0, 0, 0]);
        });
        if (curveNodeContext) rotationAxis = proceduralMirrorVector(curveNodeContext.curve, rotationAxis);
        if (state.transformSpace === 'self' && kind === 'rotate')
          rotationAxis = [0, 0, 0].map((_, index) => (index === axisIndex ? 1 : 0));
      } else {
        storedAxis = sourceVector(generatedFrame, storedAxis);
        chain.forEach((group) => {
          storedAxis = inverseRotateVector(storedAxis, group.rotation || [0, 0, 0]);
        });
        if (curveNodeContext) storedAxis = proceduralMirrorVector(curveNodeContext.curve, storedAxis);
        if (state.tool === 'resize' && item.type !== 'group')
          storedAxis = inverseRotateVector(storedAxis, item.rotation || [0, 0, 0]);
      }
    }
    if (Number.isFinite(event.pointerId)) captureTarget.setPointerCapture(event.pointerId);
    handleElement?.classList.add('active');
    sceneRenderer.clearSelectionPreviewTransform();
    const gizmoCenter = referenceHandle
      ? { x: referenceHandle.centerX + rect.left, y: referenceHandle.centerY + rect.top }
      : { x: state.gizmoCenter.x + rect.left, y: state.gizmoCenter.y + rect.top };
    const rotationPlaneAxis =
      kind === 'rotate' && handle && Math.abs(dot3(handle.vector, cameraFrame.forward)) > 0.2
        ? normalize3(handle.vector)
        : null;
    const rotationPlanePoint = rotationPlaneAxis
      ? intersectRayPlane(
          sceneRenderer.getScreenRay(event.clientX - rect.left, event.clientY - rect.top),
          state.gizmoOrigin,
          rotationPlaneAxis
        )
      : null;
    const rotationPlaneVector = rotationPlanePoint
      ? rotationPlanePoint.map((value, axis) => value - state.gizmoOrigin[axis])
      : null;
    state.dragging = {
      type: 'transform',
      tool: state.tool,
      pointerId: event.pointerId,
      generatedFrame,
      snapshotTaken: false,
      x: event.clientX,
      y: event.clientY,
      item,
      axisIndex,
      axisIndices,
      axisSigns,
      axisKey,
      axis: handle ? { ...handle, screen: handle.screen.map((value) => value * sign) } : null,
      planeAxes,
      planeDragPlane,
      planeDragStart,
      referenceWorldPerPixel: referenceHandle?.worldPerPixel,
      freeMovePlane,
      freeMoveStart,
      kind,
      sign,
      rotationAxis,
      rotationScreenSign,
      handleElement,
      gizmoCenter: handle ? gizmoCenter : null,
      rotationPlaneAxis: rotationPlaneVector && Math.hypot(...rotationPlaneVector) > 1e-5 ? rotationPlaneAxis : null,
      lastRotationVector: rotationPlaneVector,
      rotationPlaneOrigin: [...state.gizmoOrigin],
      rotationMode: formatRules(state.project).singleAxisRotation
        ? 'euler'
        : state.transformSpace === 'self'
          ? state.rotationMode
          : 'pose',
      startAngle:
        kind.startsWith('rotate') && handle
          ? Math.atan2(event.clientY - (handle.centerY + rect.top), event.clientX - (handle.centerX + rect.left))
          : 0,
      lastAngle:
        kind.startsWith('rotate') && handle
          ? Math.atan2(event.clientY - (handle.centerY + rect.top), event.clientX - (handle.centerX + rect.left))
          : 0,
      accumulatedAngle: 0,
      javaRotationGeometry:
        state.tool === 'rotate' &&
        formatRules(state.project).singleAxisRotation &&
        !modifierAnchorContext &&
        !curveNodeContext
          ? captureFormatGeometry(targets.map((target) => target.node).filter((node) => node.type === 'cube'))
          : null,
      rect,
      storedAxis,
      chain,
      selectionContext,
      targets,
      multiTransformMode: state.multiTransformMode,
      batchPreview:
        !generatedFrame &&
        (selectionContext.multiple
          ? state.multiTransformMode === 'unified'
          : !modifierAnchorContext && !curveNodeContext && canPreviewRigidGroup(state.project, item)) &&
        ['move', 'rotate'].includes(state.tool),
      baseSelectionCenter: selectionContext.center ? [...selectionContext.center] : null,
      baseSelectionPivot: selectionContext.pivot ? [...selectionContext.pivot] : null,
      position: modifierAnchorContext
        ? [...modifierAnchorContext.modifier.anchor.position]
        : curveNodeContext
          ? [...curveNodeContext.node.position]
          : item.position
            ? [...item.position]
            : item.origin
              ? [...item.origin]
              : item.pivot
                ? [...item.pivot]
                : [0, 0, 0],
      pivot: modifierAnchorContext
        ? [...modifierAnchorContext.modifier.anchor.position]
        : curveNodeContext
          ? [...curveNodeContext.node.position]
          : state.tool === 'pivot' && selectionContext.multiple
            ? [...selectionContext.pivot]
            : item.pivot
              ? [...item.pivot]
              : item.type === 'node'
                ? [...item.position]
                : null,
      size: item.size ? [...item.size] : null,
      rotation: [
        ...(modifierAnchorContext
          ? modifierAnchorContext.modifier.anchor.rotation
          : curveNodeContext
            ? curveNodeContext.node.autoTangent
              ? curveNodeContext.curve.resolvedNodeState(curveNodeContext.index).rotation
              : curveNodeContext.node.rotation
            : item.rotation || [0, 0, 0])
      ],
      nodeRoll: curveNodeContext?.node.roll || 0,
      radius: item.parameters?.radius,
      height: item.parameters?.height,
      dimensionValues: shapeDimensionKeys(item)?.map((key) => Number(item.parameters[key])),
      modifierAnchors: captureModifierAnchors(item),
      uvFrozen: false,
      groupMembers: item.type === 'group' ? captureGroupMembers(item) : [],
      curveNodeContext,
      modifierAnchorContext,
      resizeBatch
    };
    sceneRenderer.beginTransformGhost();
    $('#transformTooltip').hidden = true;
    sceneCanvas.classList.add(`is-${state.tool}`);
  }

  function dismissPreciseRotationInput() {
    preciseRotationInput?.remove();
    preciseRotationInput = null;
  }

  function openPreciseRotationInput(event, handle) {
    if (state.mode === 'animate') return getAnimationController()?.openPreciseRotation?.(event, handle);
    dismissPreciseRotationInput();
    if (!handle || !handle.dataset.kind?.startsWith('rotate')) return;
    const gizmo = $('#transformGizmo');
    const axisKey = handle.dataset.axis || 'view';
    const axisIndex = /^[0-2]$/.test(axisKey) ? Number(axisKey) : null;
    startTransformDrag(
      event,
      axisIndex,
      gizmo,
      handle.dataset.kind,
      Number(handle.dataset.sign || 1),
      handle,
      axisKey,
      axisIndex === null ? [] : [axisIndex],
      [Number(handle.dataset.sign || 1)]
    );
    const drag = state.dragging;
    if (!drag || drag.type !== 'transform') return;
    state.dragging = null;
    if (Number.isFinite(event.pointerId) && gizmo.hasPointerCapture?.(event.pointerId))
      gizmo.releasePointerCapture(event.pointerId);
    handle.classList.remove('active');
    sceneRenderer.endTransformGhost();
    sceneCanvas.classList.remove('is-rotate');
    const viewport = $('#viewport');
    const rect = viewport.getBoundingClientRect();
    const field = document.createElement('div');
    field.className = 'precise-rotation-input';
    field.style.left = `${Math.min(rect.width - 118, Math.max(8, event.clientX - rect.left + 14))}px`;
    field.style.top = `${Math.max(8, event.clientY - rect.top - 32)}px`;
    field.innerHTML = '<input type="number" step="any" value="0" aria-label="旋轉角度（度）"/><span>°</span>';
    viewport.append(field);
    preciseRotationInput = field;
    const input = field.querySelector('input');
    input.focus();
    input.select();
    const outside = (down) => {
      if (field.contains(down.target)) return;
      document.removeEventListener('pointerdown', outside, true);
      dismissPreciseRotationInput();
    };
    document.addEventListener('pointerdown', outside, true);
    input.addEventListener('keydown', (keyEvent) => {
      if (keyEvent.key !== 'Enter') return;
      const degrees = Number(input.value);
      if (!Number.isFinite(degrees)) return;
      keyEvent.preventDefault();
      if (degrees) {
        snapshot('core.element.precise_rotation');
        applyExactRotation(drag, degrees * drag.rotationScreenSign);
        const rules = formatRules(state.project);
        constrainNode(drag.item, rules);
        for (const target of drag.targets || []) constrainNode(target.node, rules);
        invalidateSelectionRenderGeometry();
        sceneRenderer.invalidateMirrorGeometry();
        markDirty();
        renderInspector();
        renderScene();
      }
      document.removeEventListener('pointerdown', outside, true);
      dismissPreciseRotationInput();
    });
  }

  function applyExactRotation(drag, degrees) {
    degrees *= rotationParity(drag);
    if (drag.targets.length > 1) {
      const commonAxis = sourceVector(
        drag.generatedFrame,
        drag.axis?.vector.map((value) => value * drag.sign) || [0, 1, 0]
      );
      const commonPivot =
        drag.selectionContext.pivot ||
        drag.selectionContext.center ||
        sourcePoint(drag.generatedFrame, state.gizmoOrigin);
      for (const target of drag.targets) {
        const separate = drag.multiTransformMode === 'separate';
        const targetAxis = separate && drag.kind === 'rotate' ? target.transformAxes[drag.axisIndex] : commonAxis;
        if (!separate) {
          const next = rotatePointAroundAxis(target.worldAnchor, commonPivot, targetAxis, degrees);
          translateCapturedTarget(
            target,
            localDeltaFromWorld(
              target,
              next.map((value, axis) => value - target.worldAnchor[axis])
            )
          );
        }
        applyTargetRotation(target, targetAxis, degrees, {
          separate,
          selfRelative: separate && drag.kind === 'rotate' && state.transformSpace === 'self',
          axisIndex: drag.axisIndex,
          euler: separate && drag.rotationMode === 'euler' && drag.kind === 'rotate'
        });
      }
      return;
    }
    if (
      drag.curveNodeContext?.curve.dimension === 3 &&
      state.transformSpace === 'self' &&
      drag.kind === 'rotate' &&
      drag.axisIndex === 2
    ) {
      drag.curveNodeContext.node.roll = drag.nodeRoll + degrees;
      return;
    }
    if (drag.curveNodeContext?.node.autoTangent)
      bakeCurveNodeTangent(drag.curveNodeContext.curve, drag.curveNodeContext.index);
    const target = drag.modifierAnchorContext?.modifier.anchor || drag.curveNodeContext?.node || drag.item;
    const constrainedEulerAxis =
      formatRules(state.project).singleAxisRotation && !drag.curveNodeContext && !drag.modifierAnchorContext;
    if (
      (constrainedEulerAxis || drag.rotationMode === 'euler') &&
      drag.kind === 'rotate' &&
      Number.isInteger(drag.axisIndex)
    ) {
      target.rotation = [...drag.rotation];
      target.rotation[drag.axisIndex] = drag.rotation[drag.axisIndex] + degrees;
      if (drag.curveNodeContext?.curve.dimension === 2) {
        target.rotation[0] = 0;
        target.rotation[2] = 0;
      }
      if (drag.curveNodeContext) drag.curveNodeContext.node.autoTangent = false;
      return;
    }
    const turn = quaternionFromAxisAngle(drag.rotationAxis, degrees);
    const current = quaternionFromEuler(drag.rotation);
    target.rotation = eulerFromQuaternion(
      state.transformSpace === 'self' && drag.kind !== 'rotate-view'
        ? quaternionMultiply(current, turn)
        : quaternionMultiply(turn, current)
    );
    if (drag.curveNodeContext?.curve.dimension === 2) {
      target.rotation[0] = 0;
      target.rotation[2] = 0;
    }
    if (drag.curveNodeContext) drag.curveNodeContext.node.autoTangent = false;
  }

  function onPointerMove(event) {
    if (state.dragging?.type === 'animation-transform') return getAnimationController()?.moveTransform(event);
    if (state.dragging?.type === 'toolbox-scale') return toolbox?.moveScale(event);
    if (state.dragging?.type === 'texture-paint-3d') {
      event.preventDefault?.();
      moveScenePaintDrag(event);
      return;
    }
    if (state.tool === 'knife' && !state.dragging) {
      updateKnifeHover(event);
      return;
    }
    if (state.tool === 'gradient' && !state.dragging && state.paintGradientAnchor) {
      updatePaintGradientHover(event);
      return;
    }
    if (!state.dragging) {
      const curve = selected();
      const rect = sceneCanvas.getBoundingClientRect();
      const x = event.clientX - rect.left,
        y = event.clientY - rect.top;
      const unselectedNode =
        isBezierElement(curve) && !isEffectivelyLocked(curve.uid)
          ? sceneRenderer.pickUnselectedCurveNode(state.project, x, y, curve.uid, state.selectedCurveNodeIndex, 14)
          : null;
      const handle =
        !unselectedNode && (isBezierElement(curve) || curve?.type === 'node') && !isEffectivelyLocked(curve.uid)
          ? sceneRenderer.pickCurveHandle(state.project, curve.uid, x, y, null)
          : null;
      const node =
        unselectedNode ||
        (!handle && isBezierElement(curve) && !isEffectivelyLocked(curve.uid)
          ? sceneRenderer.pickCurveNode(state.project, curve.uid, x, y, 14, null)
          : null);
      const nodeSelectable = Boolean(node);
      sceneCanvas.classList.toggle('is-curve-node-hover', nodeSelectable);
      sceneCanvas.classList.toggle('is-curve-handle-hover', Boolean(handle));
      $('#transformGizmo')
        .querySelectorAll('.curve-node-marker')
        .forEach((marker) => {
          marker.classList.toggle('hover', nodeSelectable && Number(marker.dataset.curveNodeIndex) === node.index);
        });
      return;
    }
    const dx = event.clientX - state.dragging.x;
    const dy = event.clientY - state.dragging.y;
    if (state.dragging.type === 'curve-handle') {
      const drag = state.dragging;
      if (!drag.snapshotTaken && Math.hypot(dx, dy) < 0.5) return;
      if (!drag.snapshotTaken) {
        snapshot('core.curve.node_move');
        discardSubdivisionEdits(drag.curve);
        drag.snapshotTaken = true;
        markDirty();
      }
      const ray = sceneRenderer.getScreenRay(event.clientX - drag.rect.left, event.clientY - drag.rect.top);
      const intersection = intersectRayPlane(ray, drag.plane.point, drag.plane.normal);
      if (!intersection) return;
      const curvePoint =
        drag.curve.type === 'node'
          ? worldPointToParentLocal(drag.curve, intersection)
          : worldPointToCurveLocal(drag.curve, intersection);
      if (isBezierElement(drag.curve) && drag.node.autoTangent) bakeCurveNodeTangent(drag.curve, drag.nodeIndex);
      drag.startHandle ||= [...drag.node[drag.property]];
      let handle = inverseRotateVector(
        curvePoint.map((value, axis) => value - drag.node.position[axis]),
        drag.node.rotation || [0, 0, 0]
      ).map((value) => snapValue(value, event));
      if (drag.curve.dimension === 2) handle[1] = 0;
      if (isBezierElement(drag.curve)) drag.node.autoTangent = false;
      setCurveHandle(drag.node, drag.property, handle, drag.curve.dimension === 2);
      drag.tooltipText = `${formatSigned(
        signedDragDistance(handle.map((value, axis) => value - drag.startHandle[axis]))
      )} px`;
      invalidateSelectionRenderGeometry();
      updateTransformTooltip(event, drag);
      renderScene();
      return;
    }
    if (state.dragging.type === 'selection-box') {
      if (state.dragging.blockbenchOrbit && Math.hypot(dx, dy) >= 4) {
        const drag = state.dragging;
        state.dragging = {
          type: 'orbit',
          pointerId: drag.pointerId,
          x: drag.x,
          y: drag.y,
          yaw: drag.orbitYaw,
          pitch: drag.orbitPitch,
          cameraButton: 0,
          pressX: drag.x,
          pressY: drag.y,
          lastX: drag.x,
          lastY: drag.y,
          moved: true
        };
        selectionMarquee.hidden = true;
        sceneCanvas.classList.add('is-orbiting');
        onPointerMove(event);
        return;
      }
      const rect = sceneCanvas.getBoundingClientRect();
      state.dragging.currentX = Math.max(0, Math.min(rect.width, event.clientX - rect.left));
      state.dragging.currentY = Math.max(0, Math.min(rect.height, event.clientY - rect.top));
      const mode = viewportSelectionMode(event);
      state.dragging.mode = state.dragging.groupPress && mode === 'replace' ? 'add' : mode;
      if (!state.dragging.moved && Math.hypot(dx, dy) < 4) return;
      state.dragging.moved = true;
      updateSelectionMarquee(state.dragging);
      return;
    }
    if (state.dragging.type === 'transform') {
      if (Math.hypot(dx, dy) < 0.5) return;
      if (!state.dragging.snapshotTaken) {
        snapshot(
          state.dragging.tool === 'resize'
            ? 'core.element.scale'
            : state.dragging.tool === 'rotate'
              ? 'core.element.rotate'
              : state.dragging.tool === 'pivot'
                ? 'core.element.pivot'
                : 'core.element.move'
        );
        if (state.dragging.tool === 'resize') {
          state.dragging.targets.forEach((target) => discardSubdivisionEdits(target.node));
        }
        state.dragging.snapshotTaken = true;
      }
      if (state.dragging.tool === 'resize' && !state.dragging.uvFrozen) {
        state.dragging.targets
          .filter((target) => target.node.type === 'cube' && target.node.autoUv === false)
          .forEach((target) => freezeCubeUvs(target.node));
        state.dragging.uvFrozen = true;
      }
      state.dragging.pendingTransform = {
        dx,
        dy,
        event: {
          clientX: event.clientX,
          clientY: event.clientY,
          shiftKey: event.shiftKey,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          altKey: event.altKey
        }
      };
      scheduleTransformUpdate(state.dragging);
      return;
    }
    if (state.dragging.type === 'pan' || state.dragging.type === 'orbit') {
      const drag = state.dragging;
      drag.moved ||= Math.hypot(event.clientX - drag.pressX, event.clientY - drag.pressY) >= 4;
      if (drag.cameraButton === 1) {
        const nextType = state.axisView || event.shiftKey ? 'pan' : 'orbit';
        if (nextType !== drag.type) {
          drag.type = nextType;
          drag.x = drag.lastX;
          drag.y = drag.lastY;
          if (nextType === 'pan') {
            const frame = sceneRenderer.getCameraFrame();
            drag.target = [...state.target];
            drag.right = [...frame.right];
            drag.up = [...frame.up];
            drag.worldPerPixel = frame.worldPerPixel;
          } else {
            drag.yaw = state.yaw;
            drag.pitch = state.pitch;
          }
          sceneCanvas.classList.toggle('is-panning', nextType === 'pan');
          sceneCanvas.classList.toggle('is-orbiting', nextType === 'orbit');
        }
      }
      const cameraDx = event.clientX - drag.x;
      const cameraDy = event.clientY - drag.y;
      if (drag.type === 'pan') {
        state.target = [0, 1, 2].map(
          (axis) =>
            drag.target[axis] -
            drag.right[axis] * cameraDx * drag.worldPerPixel +
            drag.up[axis] * cameraDy * drag.worldPerPixel
        );
      } else {
        const fullTurn = Math.PI * 2;
        state.yaw = (((drag.yaw - cameraDx * 0.01) % fullTurn) + fullTurn) % fullTurn;
        state.pitch = Math.max(-Math.PI / 2 + 0.001, Math.min(Math.PI / 2 - 0.001, drag.pitch + cameraDy * 0.01));
      }
      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
      drag.lastEventStamp = event.timeStamp;
    } else {
      const fullTurn = Math.PI * 2;
      state.yaw = (((state.dragging.yaw - dx * 0.01) % fullTurn) + fullTurn) % fullTurn;
      state.pitch = Math.max(-Math.PI / 2 + 0.001, Math.min(Math.PI / 2 - 0.001, state.dragging.pitch + dy * 0.01));
    }
    // Pointer events can arrive far faster than the display refresh rate. Keep
    // the latest camera state, but render it only once per animation frame.
    scheduleSceneRender();
  }

  function onScenePointerMove(event) {
    if (state.dragging?.type === 'texture-paint-3d' && state.dragging.pointerId !== event.pointerId) return;
    if (
      event.pointerType === 'pen' &&
      state.dragging?.type === 'texture-paint-3d' &&
      typeof event.getCoalescedEvents === 'function'
    ) {
      const samples = event.getCoalescedEvents();
      if (samples.length) {
        event.preventDefault();
        for (const sample of samples) moveScenePaintDrag(sample);
        const last = samples.at(-1);
        if (last.clientX !== event.clientX || last.clientY !== event.clientY) moveScenePaintDrag(event);
        return;
      }
    }
    onPointerMove(event);
  }

  function applyPendingTransform(drag) {
    const pending = drag?.pendingTransform;
    if (!pending) return false;
    drag.pendingTransform = null;
    if (drag.modifierAnchorContext) {
      // A rejected format edit restores modifier objects from a snapshot.
      // Reconnect the drag to the live anchor rather than editing that old object.
      drag.modifierAnchorContext = activeModifierAnchorContext() || drag.modifierAnchorContext;
    }
    const rules = formatRules(state.project);
    const paintAnchor = drag.modifierAnchorContext?.modifier.type === 'paint_symmetry';
    if (drag.modifierAnchorContext && !paintAnchor && (rules.javaBlock || rules.bedrockBlock)) {
      const { owner, modifier } = drag.modifierAnchorContext;
      // An anchor cannot change its own input geometry. Keep that prefix only
      // for this drag; downstream results still get evaluated after every move.
      drag.formatAnchorSource ||= state.project.getFormatSourcePoints(owner, modifier);
    }
    const before =
      !paintAnchor && (rules.bedrockBlock || rules.javaBlock)
        ? captureFormatGeometry([drag.item, ...(drag.targets || []).map((target) => target.node)])
        : null;
    if (drag.javaRotationGeometry?.length) restoreFormatGeometry(drag.javaRotationGeometry);
    applyTransformDrag(drag, pending.dx, pending.dy, pending.event);
    if (!paintAnchor && (rules.javaBlock || rules.moddedEntity || rules.bedrockBlock)) {
      if (drag.modifierAnchorContext) {
        const { owner, modifier } = drag.modifierAnchorContext;
        const live = owner.modifiers.find((entry) => entry.uid === modifier.uid);
        const evaluation = new Map();
        if (drag.formatAnchorSource)
          evaluation.set(`format-source:${owner.uid}:${modifier.uid}`, drag.formatAnchorSource);
        if (live)
          invokeFormatHook('modifier', live.type, live, {
            phase: 'parameters',
            owner,
            project: state.project,
            rules,
            evaluation
          });
      } else {
        const nodes = new Set([drag.item, ...(drag.targets || []).map((target) => target.node)]);
        for (const node of nodes) constrainNode(node, rules);
      }
    }
    if (before) keepFormatEditWithinLimit(state.project, before);
    drag.tooltipText = transformFeedback(drag, { formatSigned });
    updateTransformTooltip(pending.event, drag);
    // A painting guide moves no model geometry. Keep its gizmo responsive
    // without rebuilding every Cube and evaluating all modelling modifiers.
    if (paintAnchor) clearSelectionTransformContext();
    else {
      if (!drag.batchPreview) invalidateSelectionRenderGeometry(!drag.modifierAnchorContext);
      if (drag.modifierAnchorContext) sceneRenderer.invalidateMirrorGeometry();
    }
    if (!state.dirty) markDirty();
    if (!drag.selectionContext.multiple) syncInspectorValues();
    return true;
  }

  function commitBatchTransform(drag) {
    const preview = drag.previewCommit;
    if (!drag.batchPreview || !preview) {
      sceneRenderer.clearSelectionPreviewTransform();
      return false;
    }
    const before =
      formatRules(state.project).bedrockBlock || formatRules(state.project).javaBlock
        ? captureFormatGeometry(drag.targets.map((target) => target.node))
        : null;
    if (preview.type === 'move') {
      for (const target of drag.targets) {
        translateCapturedTarget(target, localDeltaFromWorld(target, preview.worldDelta));
      }
    } else if (preview.type === 'rotate') {
      for (const target of drag.targets) {
        const nextWorldAnchor = rotatePointAroundAxis(target.worldAnchor, preview.pivot, preview.axis, preview.degrees);
        const worldDelta = nextWorldAnchor.map((value, axis) => value - target.worldAnchor[axis]);
        translateCapturedTarget(target, localDeltaFromWorld(target, worldDelta));
        applyTargetRotation(target, preview.axis, preview.degrees);
        constrainNode(target.node, formatRules(state.project));
      }
    }
    sceneRenderer.clearSelectionPreviewTransform();
    if (before) keepFormatEditWithinLimit(state.project, before);
    invalidateSelectionRenderGeometry();
    return true;
  }

  function scheduleTransformUpdate(drag) {
    if (transformUpdateFrame !== null) return;
    transformUpdateFrame = requestAnimationFrame(() => {
      transformUpdateFrame = null;
      if (state.dragging !== drag || !applyPendingTransform(drag)) return;
      renderScene();
    });
  }

  function endPointerDrag(event) {
    if (!state.dragging) return;
    if (state.dragging.type === 'texture-paint-3d' && state.dragging.pointerId !== event.pointerId) return;
    if (state.dragging.type === 'animation-transform') return getAnimationController()?.endTransform(event);
    if (state.dragging.type === 'toolbox-scale') return toolbox?.finishScale(event);
    const finishedDrag = state.dragging;
    if (finishedDrag.groupPress && event.type === 'pointerup') onPointerMove(event);
    if (finishedDrag.type === 'texture-paint-3d') {
      if (Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
        finishedDrag.latestClient = [event.clientX, event.clientY];
        if (finishedDrag.screenSpace) moveScenePaintDrag(event, finishedDrag);
        else if (finishedDrag.multiSurface) queueSceneBrushPointer(finishedDrag, event.clientX, event.clientY);
        else if (finishedDrag.ready) moveScenePaintDrag(event, finishedDrag);
      }
      state.dragging = null;
      const captureTarget = event.currentTarget;
      if (captureTarget.hasPointerCapture?.(event.pointerId)) captureTarget.releasePointerCapture(event.pointerId);
      finishedDrag.ended = true;
      finishScenePaintDrag(finishedDrag);
      return;
    }
    if (finishedDrag.type === 'transform') {
      if (transformUpdateFrame !== null) cancelAnimationFrame(transformUpdateFrame);
      transformUpdateFrame = null;
      applyPendingTransform(finishedDrag);
      commitBatchTransform(finishedDrag);
    }
    state.dragging.handleElement?.classList.remove('active');
    const captureTarget = event.currentTarget;
    if (captureTarget.hasPointerCapture?.(event.pointerId)) captureTarget.releasePointerCapture(event.pointerId);
    state.dragging = null;
    if (finishedDrag.type === 'selection-box') {
      selectionMarquee.hidden = true;
      selectionMarquee.classList.remove('is-add', 'is-remove');
      finishedDrag.mode = viewportSelectionMode(event);
      if (finishedDrag.groupPress && finishedDrag.mode === 'replace') finishedDrag.mode = 'add';
      if (event.type !== 'pointercancel' && finishedDrag.moved) {
        const hitUids = sceneRenderer.selectInScreenRect(
          state.project,
          {
            x1: finishedDrag.startX,
            y1: finishedDrag.startY,
            x2: finishedDrag.currentX,
            y2: finishedDrag.currentY
          },
          state.geometryOnly
        );
        applyViewportBoxSelection(hitUids, finishedDrag);
      } else if (event.type !== 'pointercancel') {
        if (finishedDrag.groupPress) {
          const group = viewportGroupSelection(state.project, finishedDrag.selection, finishedDrag.hitUid);
          if (group)
            selectItem(group, {
              revealInOutliner: true,
              generated: finishedDrag.generatedHit ? generatedSelection(finishedDrag.generatedHit, group) : null
            });
          return;
        }
        if (finishedDrag.generatedHit && !state.modifierResultGhost) {
          selectItem(finishedDrag.generatedHit.uid, {
            revealInOutliner: true,
            toggle: event.ctrlKey || event.metaKey,
            range: event.shiftKey,
            generated: generatedSelection(finishedDrag.generatedHit)
          });
        } else if (finishedDrag.hitUid)
          selectItem(finishedDrag.hitUid, {
            revealInOutliner: true,
            toggle: event.ctrlKey || event.metaKey,
            range: event.shiftKey
          });
        else if (!finishedDrag.suppressBlankDeselect) clearSelection();
      }
      return;
    }
    if (finishedDrag.type === 'curve-handle') {
      if (finishedDrag.snapshotTaken) renderInspector();
      $('#transformTooltip').hidden = true;
      sceneCanvas.classList.remove('is-curve-handle', 'is-curve-handle-hover', 'is-curve-node-hover');
      renderScene();
      return;
    }
    if (finishedDrag.type === 'transform' && finishedDrag.snapshotTaken) {
      if (finishedDrag.tool === 'pivot') clearSelectionTransformContext();
      sceneRenderer.commitSelectionGeometry(state.project, state.selectedUids);
      if (finishedDrag.modifierAnchorContext) {
        const { owner, modifier } = finishedDrag.modifierAnchorContext;
        if (modifier.type === 'paint_symmetry') {
          paintSymmetryRelationCache.delete(modifier.uid);
          schedulePaintSymmetryBuild(owner, modifier);
        }
        renderInspector();
      } else syncInspectorValues();
    }
    sceneRenderer.endTransformGhost();
    $('#transformTooltip').hidden = true;
    sceneCanvas.classList.remove('is-orbiting', 'is-panning', 'is-move', 'is-resize', 'is-rotate', 'is-pivot');
    renderScene();
    if (
      (finishedDrag.type === 'pan' || finishedDrag.type === 'orbit') &&
      finishedDrag.cameraButton === 2 &&
      event.type !== 'pointercancel' &&
      !finishedDrag.moved &&
      Math.hypot(event.clientX - finishedDrag.pressX, event.clientY - finishedDrag.pressY) < 4
    ) {
      captureTarget.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          button: 2,
          clientX: event.clientX,
          clientY: event.clientY
        })
      );
    }
  }

  function getPlaneDragDistances(drag, event, dx, dy) {
    const [first, second] = drag.planeAxes;
    if (!first || !second) return [];
    const pointer =
      drag.planeDragPlane &&
      intersectRayPlane(
        sceneRenderer.getScreenRay(event.clientX - drag.rect.left, event.clientY - drag.rect.top),
        drag.planeDragPlane.point,
        drag.planeDragPlane.normal
      );
    if (pointer && drag.planeDragStart) {
      const worldDelta = pointer.map((value, axis) => value - drag.planeDragStart[axis]);
      return [first, second].map((axis) => dot3(worldDelta, axis.worldAxis));
    }
    const [ax, ay] = first.screenPerWorld;
    const [bx, by] = second.screenPerWorld;
    const pointerX = dx,
      pointerY = -dy;
    const determinant = ax * by - ay * bx;
    if (Math.abs(determinant) > 0.0001) {
      return [(pointerX * by - pointerY * bx) / determinant, (ax * pointerY - ay * pointerX) / determinant];
    }
    return [first, second].map((axis) => {
      const direction = normalize3([axis.screenPerWorld[0], axis.screenPerWorld[1], 0]);
      return (pointerX * direction[0] + pointerY * direction[1]) * axis.worldPerPixel;
    });
  }

  function getPlaneUniformDistance(drag, dx, dy) {
    const [first, second] = drag.planeAxes;
    if (!first || !second) return 0;
    const combined = [
      first.screenPerWorld[0] + second.screenPerWorld[0],
      first.screenPerWorld[1] + second.screenPerWorld[1]
    ];
    const lengthSquared = dot3([combined[0], combined[1], 0], [combined[0], combined[1], 0]);
    if (lengthSquared < 0.0001) return 0;
    return (dx * combined[0] + -dy * combined[1]) / lengthSquared;
  }

  function applyTransformDrag(drag, dx, dy, event) {
    const rotationDragSensitivity = 0.75;
    const item = drag.item;
    let axisDelta =
      drag.kind.startsWith('rotate') && drag.axis
        ? (() => {
            if (Math.hypot(event.clientX - drag.gizmoCenter.x, event.clientY - drag.gizmoCenter.y) < 8)
              return (
                ((drag.accumulatedAngle * 180) / Math.PI) *
                (drag.rotationPlaneAxis ? 1 : drag.rotationScreenSign) *
                rotationDragSensitivity
              );
            let delta = null;
            if (drag.rotationPlaneAxis) {
              const point = intersectRayPlane(
                sceneRenderer.getScreenRay(event.clientX - drag.rect.left, event.clientY - drag.rect.top),
                drag.rotationPlaneOrigin,
                drag.rotationPlaneAxis
              );
              if (point) {
                const vector = point.map((value, axis) => value - drag.rotationPlaneOrigin[axis]);
                if (Math.hypot(...vector) > 1e-5) {
                  delta = Math.atan2(
                    dot3(drag.rotationPlaneAxis, cross3(drag.lastRotationVector, vector)),
                    dot3(drag.lastRotationVector, vector)
                  );
                  drag.lastRotationVector = vector;
                }
              }
            }
            if (drag.rotationPlaneAxis && delta === null)
              return ((drag.accumulatedAngle * 180) / Math.PI) * rotationDragSensitivity;
            if (delta === null) {
              const angle = Math.atan2(event.clientY - drag.gizmoCenter.y, event.clientX - drag.gizmoCenter.x);
              delta = shortestAngleDelta(drag.lastAngle, angle);
              drag.lastAngle = angle;
            }
            drag.accumulatedAngle += delta;
            const rules = formatRules(state.project);
            if (
              drag.item.type !== 'cube' &&
              rules.singleAxisRotation &&
              rules.rotationLimit &&
              Number.isInteger(drag.axisIndex) &&
              !drag.curveNodeContext &&
              !drag.modifierAnchorContext
            ) {
              const base = drag.rotation[drag.axisIndex] || 0;
              const scale =
                (180 / Math.PI) * (drag.rotationPlaneAxis ? 1 : drag.rotationScreenSign) * rotationDragSensitivity;
              const degrees = Math.max(
                -rules.rotationLimit - base,
                Math.min(rules.rotationLimit - base, drag.accumulatedAngle * scale)
              );
              drag.accumulatedAngle = degrees / scale;
            }
            return (
              ((drag.accumulatedAngle * 180) / Math.PI) *
              (drag.rotationPlaneAxis ? 1 : drag.rotationScreenSign) *
              rotationDragSensitivity
            );
          })()
        : drag.axis
          ? (dx * drag.axis.screen[0] + -dy * drag.axis.screen[1]) * drag.axis.worldPerPixel
          : null;
    const fallbackScale =
      drag.axis?.worldPerPixel ||
      drag.referenceWorldPerPixel ||
      (currentProjection() === 'perspective'
        ? (2 * (42 / state.zoom) * Math.tan(Math.PI / 8)) / drag.rect.height
        : 36 / (drag.rect.height * state.zoom));
    if (drag.tool !== 'rotate') {
      const distance =
        drag.kind === 'uniform'
          ? -dy * fallbackScale
          : drag.kind === 'plane-uniform'
            ? getPlaneUniformDistance(drag, dx, dy)
            : drag.kind === 'plane'
              ? signedDragDistance(getPlaneDragDistances(drag, event, dx, dy))
              : drag.axis
                ? axisDelta
                : signedDragDistance([dx, -dy]) * fallbackScale;
      drag.feedbackDelta = snapValue(distance, event);
    }
    if (drag.tool === 'pivot') {
      let delta;
      if (drag.kind === 'plane') {
        const distances = getPlaneDragDistances(drag, event, dx, dy).map((value) => snapValue(value, event));
        delta = [0, 0, 0];
        drag.planeAxes.forEach((axis, index) => {
          delta = delta.map((value, component) => value + axis.storedAxis[component] * distances[index]);
        });
      } else if (drag.axis) {
        const distance = snapValue(axisDelta, event);
        delta = drag.storedAxis.map((value) => value * distance);
      } else {
        const frame = sceneRenderer.getCameraFrame();
        const pointer = intersectRayPlane(
          sceneRenderer.getScreenRay(event.clientX - drag.rect.left, event.clientY - drag.rect.top),
          drag.freeMovePlane.point,
          drag.freeMovePlane.normal
        );
        delta =
          pointer && drag.freeMoveStart
            ? pointer.map((value, axis) => value - drag.freeMoveStart[axis])
            : [0, 1, 2].map((axis) => frame.right[axis] * dx * fallbackScale + frame.up[axis] * -dy * fallbackScale);
        delta = sourceVector(drag.generatedFrame, delta);
        drag.chain.forEach((group) => {
          delta = inverseRotateVector(delta, group.rotation || [0, 0, 0]);
        });
        if (drag.curveNodeContext) delta = proceduralMirrorVector(drag.curveNodeContext.curve, delta);
      }
      const nextPivot =
        drag.axis || drag.kind === 'plane'
          ? drag.pivot.map((value, axis) => value + delta[axis])
          : drag.pivot.map((value, axis) => snapValue(value + delta[axis], event));
      if (drag.modifierAnchorContext) {
        drag.modifierAnchorContext.modifier.anchor.position = nextPivot;
      } else if (drag.curveNodeContext) {
        drag.curveNodeContext.node.position = nextPivot.map((value, axis) =>
          drag.curveNodeContext.curve.dimension === 2 && axis === 1 ? 0 : value
        );
      } else if (drag.selectionContext.multiple) {
        drag.selectionContext.nodes.forEach((node) => setNodePivotAtWorldPoint(node, nextPivot));
        drag.selectionContext.pivot = [...nextPivot];
      } else if (item.type === 'node') item.position = nextPivot;
      else setPivotPreservingGeometry(state.project, item, nextPivot);
    }
    if (drag.tool === 'move' && (drag.targets.length > 1 || drag.batchPreview)) {
      let distances = [];
      let commonWorldDelta;
      if (drag.kind === 'plane') {
        distances = getPlaneDragDistances(drag, event, dx, dy).map((value) => snapValue(value, event));
        commonWorldDelta = [0, 0, 0];
        drag.planeAxes.forEach((axis, index) => {
          commonWorldDelta = commonWorldDelta.map(
            (value, component) => value + axis.worldAxis[component] * distances[index]
          );
        });
      } else if (drag.axis) {
        distances = [snapValue(axisDelta, event)];
        const direction = drag.axis.vector.map((value) => value * drag.sign);
        commonWorldDelta = direction.map((value) => value * distances[0]);
      } else {
        const frame = sceneRenderer.getCameraFrame();
        const pointer = intersectRayPlane(
          sceneRenderer.getScreenRay(event.clientX - drag.rect.left, event.clientY - drag.rect.top),
          drag.freeMovePlane.point,
          drag.freeMovePlane.normal
        );
        commonWorldDelta =
          pointer && drag.freeMoveStart
            ? pointer.map((value, axis) => value - drag.freeMoveStart[axis])
            : [0, 1, 2].map((axis) => frame.right[axis] * dx * fallbackScale + frame.up[axis] * -dy * fallbackScale);
        commonWorldDelta = commonWorldDelta.map((value) => snapValue(value, event));
      }
      commonWorldDelta = sourceVector(drag.generatedFrame, commonWorldDelta);
      if (drag.batchPreview) {
        drag.previewCommit = { type: 'move', worldDelta: [...commonWorldDelta] };
        sceneRenderer.setSelectionPreviewTransform(translationMatrix(commonWorldDelta));
        if (drag.baseSelectionCenter)
          drag.selectionContext.center = drag.baseSelectionCenter.map((value, axis) => value + commonWorldDelta[axis]);
        if (drag.baseSelectionPivot)
          drag.selectionContext.pivot = drag.baseSelectionPivot.map((value, axis) => value + commonWorldDelta[axis]);
        return;
      }
      for (const target of drag.targets) {
        let worldDelta = commonWorldDelta;
        if (drag.multiTransformMode === 'separate' && drag.axis) {
          const targetAxes = target.transformAxes;
          if (drag.kind === 'plane') {
            worldDelta = [0, 0, 0];
            drag.axisIndices.forEach((axisIndex, index) => {
              const signValue = drag.axisSigns[index] || 1;
              worldDelta = worldDelta.map(
                (value, component) => value + targetAxes[axisIndex][component] * signValue * distances[index]
              );
            });
          } else {
            worldDelta = targetAxes[drag.axisIndex].map((value) => value * drag.sign * distances[0]);
          }
        }
        translateCapturedTarget(target, localDeltaFromWorld(target, worldDelta));
      }
      return;
    }
    if (drag.tool === 'move') {
      let delta;
      if (drag.kind === 'plane') {
        const distances = getPlaneDragDistances(drag, event, dx, dy).map((value) => snapValue(value, event));
        delta = [0, 0, 0];
        drag.planeAxes.forEach((axis, index) => {
          delta = delta.map((value, component) => value + axis.storedAxis[component] * distances[index]);
        });
      } else if (drag.axis) {
        const snappedDistance = snapValue(axisDelta, event);
        delta = drag.storedAxis.map((value) => value * snappedDistance);
      } else {
        const frame = sceneRenderer.getCameraFrame();
        const pointer = intersectRayPlane(
          sceneRenderer.getScreenRay(event.clientX - drag.rect.left, event.clientY - drag.rect.top),
          drag.freeMovePlane.point,
          drag.freeMovePlane.normal
        );
        const worldDelta =
          pointer && drag.freeMoveStart
            ? pointer.map((value, axis) => value - drag.freeMoveStart[axis])
            : [0, 1, 2].map((axis) => frame.right[axis] * dx * fallbackScale + frame.up[axis] * -dy * fallbackScale);
        delta = sourceVector(drag.generatedFrame, worldDelta);
        drag.chain.forEach((group) => {
          delta = inverseRotateVector(delta, group.rotation || [0, 0, 0]);
        });
        if (drag.curveNodeContext) delta = proceduralMirrorVector(drag.curveNodeContext.curve, delta);
      }
      const next =
        drag.axis || drag.kind === 'plane'
          ? drag.position.map((value, axis) => value + delta[axis])
          : drag.position.map((value, axis) => snapValue(value + delta[axis], event));
      if (drag.modifierAnchorContext) {
        drag.modifierAnchorContext.modifier.anchor.position = next;
      } else if (drag.curveNodeContext) {
        drag.curveNodeContext.node.position = next.map((value, axis) =>
          drag.curveNodeContext.curve.dimension === 2 && axis === 1 ? 0 : value
        );
      } else if (item.type === 'cube') {
        const applied = next.map((value, axis) => value - drag.position[axis]);
        item.position = next;
        item.pivot = drag.pivot.map((value, axis) => value + applied[axis]);
        translateModifierAnchorsFromSnapshot(item, drag.modifierAnchors, applied);
      } else if (item.origin) {
        const applied = next.map((value, axis) => value - drag.position[axis]);
        item.origin = next;
        if (isShapeElement(item) && drag.pivot) item.pivot = drag.pivot.map((value, axis) => value + applied[axis]);
        translateModifierAnchorsFromSnapshot(item, drag.modifierAnchors, applied);
      } else if (item.position) {
        item.position = next;
        translateModifierAnchorsFromSnapshot(
          item,
          drag.modifierAnchors,
          next.map((value, axis) => value - drag.position[axis])
        );
      } else if (item.type === 'group') {
        const delta = next.map((value, axis) => value - drag.position[axis]);
        item.pivot = next;
        translateModifierAnchorsFromSnapshot(item, drag.modifierAnchors, delta);
        drag.groupMembers.forEach((member) => {
          translateSiblingCopyNodes(member.node, delta, member.copyNodes);
          if (member.node.type === 'cube') {
            member.node.position = member.position.map((value, axis) => value + delta[axis]);
            member.node.pivot = member.pivot.map((value, axis) => value + delta[axis]);
          } else if (member.node.origin) {
            member.node.origin = member.position.map((value, axis) => value + delta[axis]);
            if (isShapeElement(member.node) && member.pivot)
              member.node.pivot = member.pivot.map((value, axis) => value + delta[axis]);
          } else if (member.node.position)
            member.node.position = member.position.map((value, axis) => value + delta[axis]);
          else member.node.pivot = member.position.map((value, axis) => value + delta[axis]);
          translateModifierAnchorsFromSnapshot(member.node, member.modifierAnchors, delta);
        });
      }
    }
    if (drag.tool === 'resize' && drag.resizeBatch) {
      const planeDistances =
        drag.kind === 'plane' ? getPlaneDragDistances(drag, event, dx, dy).map((value) => snapValue(value, event)) : [];
      for (const target of drag.targets) {
        const targetItem = target.node;
        if (targetItem.type === 'cube') {
          const size = [...target.size];
          const position = [...target.position];
          if (drag.kind === 'plane-uniform') {
            const distance = snapValue(getPlaneUniformDistance(drag, dx, dy), event);
            for (const targetAxis of drag.axisIndices) {
              const proposed = target.size[targetAxis] + distance * 2 * resizePolarity(target.size[targetAxis]);
              size[targetAxis] = state.allowNegativeSize ? proposed : Math.max(0, proposed);
              position[targetAxis] = target.position[targetAxis] - (size[targetAxis] - target.size[targetAxis]) / 2;
            }
          } else if (drag.kind === 'uniform') {
            const distance = snapValue(-dy * fallbackScale, event);
            for (let axis = 0; axis < 3; axis++) {
              const proposed = target.size[axis] + distance * resizePolarity(target.size[axis]);
              size[axis] = state.allowNegativeSize ? proposed : Math.max(0, proposed);
              position[axis] = target.position[axis] - (size[axis] - target.size[axis]) / 2;
            }
          } else if (drag.kind === 'plane') {
            drag.axisIndices.forEach((targetAxis, index) => {
              const polarity = resizePolarity(target.size[targetAxis]);
              const proposed = target.size[targetAxis] + planeDistances[index] * polarity * (event.altKey ? 2 : 1);
              size[targetAxis] = state.allowNegativeSize ? proposed : Math.max(0, proposed);
              const anchorOffset = event.altKey ? 0.5 : Number((drag.axisSigns[index] || 1) * polarity < 0);
              position[targetAxis] -= (size[targetAxis] - target.size[targetAxis]) * anchorOffset;
            });
          } else {
            const targetAxis = drag.axis ? drag.axisIndex : 0;
            const requestedChange = drag.axis ? snapValue(axisDelta, event) : snapValue(dx * fallbackScale, event);
            const polarity = resizePolarity(target.size[targetAxis]);
            const proposed = target.size[targetAxis] + requestedChange * polarity * (event.altKey ? 2 : 1);
            size[targetAxis] = state.allowNegativeSize ? proposed : Math.max(0, proposed);
            const anchorOffset = event.altKey ? 0.5 : Number(drag.axis && drag.sign * polarity < 0);
            position[targetAxis] -= (size[targetAxis] - target.size[targetAxis]) * anchorOffset;
          }
          targetItem.position = position;
          targetItem.size = size;
        } else if (isShapeElement(targetItem)) {
          if (
            resizeShapeDimensions(
              targetItem,
              target.dimensionValues,
              drag,
              dx,
              dy,
              axisDelta,
              planeDistances,
              event,
              fallbackScale
            )
          )
            continue;
          if (targetItem.shapeType !== 'polygon_prism') {
            const distance =
              drag.kind === 'uniform'
                ? snapValue(-dy * fallbackScale, event) / 2
                : drag.kind === 'plane-uniform'
                  ? getPlaneUniformDistance(drag, dx, dy)
                  : drag.kind === 'plane'
                    ? planeDistances.reduce((sum, value) => sum + value, 0) / Math.max(1, planeDistances.length)
                    : (axisDelta ?? dx * fallbackScale);
            targetItem.parameters.radius = Math.max(
              0,
              snapShapeDimension(targetItem, 'radius', target.radius + distance, event)
            );
          } else if (drag.kind === 'plane-uniform') {
            const distance = snapValue(getPlaneUniformDistance(drag, dx, dy), event);
            if (drag.axisIndices.includes(1))
              targetItem.parameters.height = Math.max(
                0,
                snapShapeDimension(targetItem, 'height', target.height + distance * 2, event)
              );
            if (drag.axisIndices.some((index) => index !== 1))
              targetItem.parameters.radius = Math.max(
                0,
                snapShapeDimension(targetItem, 'radius', target.radius + distance, event)
              );
          } else if (drag.kind === 'uniform') {
            const distance = snapValue(-dy * fallbackScale, event);
            targetItem.parameters.radius = Math.max(
              0,
              snapShapeDimension(targetItem, 'radius', target.radius + distance / 2, event)
            );
            targetItem.parameters.height = Math.max(
              0,
              snapShapeDimension(targetItem, 'height', target.height + distance, event)
            );
          } else if (drag.kind === 'plane') {
            const radialChanges = [];
            drag.axisIndices.forEach((targetAxis, index) => {
              if (targetAxis === 1)
                targetItem.parameters.height = Math.max(
                  0,
                  snapShapeDimension(targetItem, 'height', target.height + planeDistances[index], event)
                );
              else radialChanges.push(planeDistances[index]);
            });
            if (radialChanges.length)
              targetItem.parameters.radius = Math.max(
                0,
                snapShapeDimension(
                  targetItem,
                  'radius',
                  target.radius + radialChanges.reduce((sum, value) => sum + value, 0) / radialChanges.length,
                  event
                )
              );
          } else if (drag.axisIndex === 1)
            targetItem.parameters.height = Math.max(
              0,
              snapShapeDimension(targetItem, 'height', target.height + axisDelta, event)
            );
          else
            targetItem.parameters.radius = Math.max(
              0,
              snapShapeDimension(targetItem, 'radius', target.radius + (axisDelta ?? dx * fallbackScale), event)
            );
        }
      }
      return;
    }
    if (drag.tool === 'resize') {
      if (item.type === 'cube') {
        const size = [...drag.size];
        if (drag.kind === 'plane-uniform') {
          const distance = snapValue(getPlaneUniformDistance(drag, dx, dy), event);
          const position = [...drag.position];
          for (const targetAxis of drag.axisIndices) {
            const proposed = drag.size[targetAxis] + distance * 2 * resizePolarity(drag.size[targetAxis]);
            size[targetAxis] = state.allowNegativeSize ? proposed : Math.max(0, proposed);
            const appliedChange = size[targetAxis] - drag.size[targetAxis];
            position[targetAxis] = drag.position[targetAxis] - appliedChange / 2;
          }
          item.position = position;
        } else if (drag.kind === 'uniform') {
          const distance = snapValue(-dy * fallbackScale, event);
          const changes = [];
          for (let axis = 0; axis < 3; axis++) {
            const proposed = drag.size[axis] + distance * resizePolarity(drag.size[axis]);
            size[axis] = state.allowNegativeSize ? proposed : Math.max(0, proposed);
            changes[axis] = size[axis] - drag.size[axis];
          }
          item.position = drag.position.map((value, axis) => value - changes[axis] / 2);
        } else if (drag.kind === 'plane') {
          const distances = getPlaneDragDistances(drag, event, dx, dy).map((value) => snapValue(value, event));
          let position = [...drag.position];
          drag.planeAxes.forEach((planeAxis, index) => {
            const targetAxis = planeAxis.index;
            const polarity = resizePolarity(drag.size[targetAxis]);
            const proposed = drag.size[targetAxis] + distances[index] * polarity * (event.altKey ? 2 : 1);
            size[targetAxis] = state.allowNegativeSize ? proposed : Math.max(0, proposed);
            const appliedChange = size[targetAxis] - drag.size[targetAxis];
            if (event.altKey) position[targetAxis] -= appliedChange / 2;
            else if (planeAxis.sign * polarity < 0)
              position = position.map(
                (value, component) => value + planeAxis.storedAxis[component] * appliedChange * polarity
              );
          });
          item.position = position;
        } else {
          const targetAxis = drag.axis ? drag.axisIndex : 0;
          const requestedChange = drag.axis ? snapValue(axisDelta, event) : snapValue(dx * fallbackScale, event);
          const polarity = resizePolarity(drag.size[targetAxis]);
          const proposedSize = drag.size[targetAxis] + requestedChange * polarity * (event.altKey ? 2 : 1);
          size[targetAxis] = state.allowNegativeSize ? proposedSize : Math.max(0, proposedSize);
          const appliedChange = size[targetAxis] - drag.size[targetAxis];
          item.position = drag.position.map((value, component) => {
            if (event.altKey) return component === targetAxis ? value - appliedChange / 2 : value;
            return drag.axis && drag.sign * polarity < 0
              ? value + drag.storedAxis[component] * appliedChange * polarity
              : value;
          });
        }
        item.size = size;
      }
      if (isShapeElement(item)) {
        const dimensionDistances =
          drag.kind === 'plane'
            ? getPlaneDragDistances(drag, event, dx, dy).map((value) => snapValue(value, event))
            : [];
        if (
          resizeShapeDimensions(
            item,
            drag.dimensionValues,
            drag,
            dx,
            dy,
            axisDelta,
            dimensionDistances,
            event,
            fallbackScale
          )
        )
          return;
        if (item.shapeType !== 'polygon_prism') {
          const distances =
            drag.kind === 'plane'
              ? getPlaneDragDistances(drag, event, dx, dy).map((value) => snapValue(value, event))
              : [];
          const distance =
            drag.kind === 'uniform'
              ? snapValue(-dy * fallbackScale, event) / 2
              : drag.kind === 'plane-uniform'
                ? getPlaneUniformDistance(drag, dx, dy)
                : drag.kind === 'plane'
                  ? distances.reduce((sum, value) => sum + value, 0) / Math.max(1, distances.length)
                  : (axisDelta ?? dx * fallbackScale);
          item.parameters.radius = Math.max(0, snapShapeDimension(item, 'radius', drag.radius + distance, event));
        } else if (drag.kind === 'plane-uniform') {
          const distance = snapValue(getPlaneUniformDistance(drag, dx, dy), event);
          if (drag.axisIndices.includes(1))
            item.parameters.height = Math.max(0, snapShapeDimension(item, 'height', drag.height + distance * 2, event));
          if (drag.axisIndices.some((index) => index !== 1))
            item.parameters.radius = Math.max(0, snapShapeDimension(item, 'radius', drag.radius + distance, event));
        } else if (drag.kind === 'uniform') {
          const distance = snapValue(-dy * fallbackScale, event);
          item.parameters.radius = Math.max(0, snapShapeDimension(item, 'radius', drag.radius + distance / 2, event));
          item.parameters.height = Math.max(0, snapShapeDimension(item, 'height', drag.height + distance, event));
        } else if (drag.kind === 'plane') {
          const distances = getPlaneDragDistances(drag, event, dx, dy).map((value) => snapValue(value, event));
          const radialChanges = [];
          drag.planeAxes.forEach((planeAxis, index) => {
            if (planeAxis.index === 1)
              item.parameters.height = Math.max(
                0,
                snapShapeDimension(item, 'height', drag.height + distances[index], event)
              );
            else radialChanges.push(distances[index]);
          });
          if (radialChanges.length)
            item.parameters.radius = Math.max(
              0,
              snapShapeDimension(
                item,
                'radius',
                drag.radius + radialChanges.reduce((sum, value) => sum + value, 0) / radialChanges.length,
                event
              )
            );
        } else {
          if (drag.axisIndex === 1)
            item.parameters.height = Math.max(0, snapShapeDimension(item, 'height', drag.height + axisDelta, event));
          else
            item.parameters.radius = Math.max(
              0,
              snapShapeDimension(item, 'radius', drag.radius + (axisDelta ?? dx * fallbackScale), event)
            );
        }
      }
    }
    if (drag.tool === 'rotate' && (drag.targets.length > 1 || drag.batchPreview)) {
      const angleStep = getAngleSnapStep(event);
      const angle = drag.axis ? axisDelta : (dx - dy) * 0.4 * rotationDragSensitivity;
      const snappedDelta = snapAngle(angle, angleStep) * rotationParity(drag);
      drag.feedbackDelta = snappedDelta * rotationParity(drag);
      const commonAxis = sourceVector(
        drag.generatedFrame,
        drag.axis ? drag.axis.vector.map((value) => value * drag.sign) : [0, 1, 0]
      );
      const commonPivot =
        drag.selectionContext.pivot ||
        drag.selectionContext.center ||
        sourcePoint(drag.generatedFrame, state.gizmoOrigin);
      if (drag.batchPreview) {
        drag.previewCommit = {
          type: 'rotate',
          axis: [...commonAxis],
          pivot: [...commonPivot],
          degrees: snappedDelta,
          axisIndex: drag.axisIndex,
          kind: drag.kind
        };
        sceneRenderer.setSelectionPreviewTransform(rotationMatrixAroundAxis(commonAxis, snappedDelta, commonPivot));
        if (drag.baseSelectionCenter)
          drag.selectionContext.center = rotatePointAroundAxis(
            drag.baseSelectionCenter,
            commonPivot,
            commonAxis,
            snappedDelta
          );
        return;
      }
      for (const target of drag.targets) {
        const separate = drag.multiTransformMode === 'separate';
        const targetAxis = separate && drag.kind === 'rotate' ? target.transformAxes[drag.axisIndex] : commonAxis;
        if (!separate) {
          const nextWorldAnchor = rotatePointAroundAxis(target.worldAnchor, commonPivot, targetAxis, snappedDelta);
          const worldDelta = nextWorldAnchor.map((value, axis) => value - target.worldAnchor[axis]);
          translateCapturedTarget(target, localDeltaFromWorld(target, worldDelta));
        }
        applyTargetRotation(target, targetAxis, snappedDelta, {
          separate,
          selfRelative: separate && drag.kind === 'rotate' && state.transformSpace === 'self',
          axisIndex: drag.axisIndex,
          euler: separate && drag.rotationMode === 'euler' && drag.kind === 'rotate'
        });
      }
      return;
    }
    if (drag.tool === 'rotate') {
      const angleStep = getAngleSnapStep(event);
      const angle = drag.axis ? axisDelta : (dx - dy) * 0.4 * rotationDragSensitivity;
      const editsCurveRoll =
        drag.curveNodeContext?.curve.dimension === 3 &&
        state.transformSpace === 'self' &&
        drag.kind === 'rotate' &&
        drag.axisIndex === 2;
      if (editsCurveRoll) {
        const snappedDelta = snapAngle(angle, angleStep);
        drag.feedbackDelta = snappedDelta;
        drag.curveNodeContext.node.roll = drag.nodeRoll + snappedDelta * rotationParity(drag);
        return;
      }
      if (drag.curveNodeContext?.node.autoTangent) {
        bakeCurveNodeTangent(drag.curveNodeContext.curve, drag.curveNodeContext.index);
      }
      if (drag.axis) {
        const snappedDelta = snapAngle(angle, angleStep) * rotationParity(drag);
        drag.feedbackDelta = snappedDelta * rotationParity(drag);
        if (drag.rotationMode === 'euler' && drag.kind === 'rotate') {
          const target = drag.modifierAnchorContext?.modifier.anchor || drag.curveNodeContext?.node || item;
          target.rotation = [...drag.rotation];
          target.rotation[drag.axisIndex] = drag.rotation[drag.axisIndex] + snappedDelta;
        } else {
          const turn = quaternionFromAxisAngle(drag.rotationAxis, snappedDelta);
          const current = quaternionFromEuler(drag.rotation);
          const target = drag.modifierAnchorContext?.modifier.anchor || drag.curveNodeContext?.node || item;
          target.rotation = eulerFromQuaternion(
            state.transformSpace === 'self' && drag.kind !== 'rotate-view'
              ? quaternionMultiply(current, turn)
              : quaternionMultiply(turn, current)
          );
        }
        if (drag.curveNodeContext?.curve.dimension === 2) {
          drag.curveNodeContext.node.rotation[0] = 0;
          drag.curveNodeContext.node.rotation[2] = 0;
        }
        if (drag.curveNodeContext) drag.curveNodeContext.node.autoTangent = false;
      } else {
        const target = drag.modifierAnchorContext?.modifier.anchor || drag.curveNodeContext?.node || item;
        target.rotation = [
          snapAngle(drag.rotation[0] - dy * 0.4 * rotationDragSensitivity, angleStep),
          snapAngle(drag.rotation[1] + dx * 0.4 * rotationDragSensitivity, angleStep),
          drag.rotation[2]
        ];
        if (drag.curveNodeContext?.curve.dimension === 2) {
          target.rotation[0] = 0;
          target.rotation[2] = 0;
        }
        if (drag.curveNodeContext) drag.curveNodeContext.node.autoTangent = false;
        drag.feedbackDelta = snapAngle(signedDragDistance([dx, -dy]) * 0.4 * rotationDragSensitivity, angleStep);
      }
    }
  }

  function updateTransformTooltip(event, drag) {
    const tooltip = $('#transformTooltip');
    const viewportRect = $('#viewport').getBoundingClientRect();
    tooltip.textContent = drag.tooltipText || '';
    const pointerX = event.clientX - viewportRect.left;
    const rightSide = pointerX > viewportRect.width / 2;
    tooltip.style.left = rightSide ? 'auto' : `${Math.max(8, pointerX + 14)}px`;
    tooltip.style.right = rightSide ? `${Math.max(8, viewportRect.width - pointerX + 14)}px` : 'auto';
    tooltip.style.top = `${Math.max(28, event.clientY - viewportRect.top - 10)}px`;
    tooltip.hidden = !drag.tooltipText;
  }

  return {
    startTransformDrag,
    dismissPreciseRotationInput,
    openPreciseRotationInput,
    applyExactRotation,
    onPointerMove,
    onScenePointerMove,
    applyPendingTransform,
    commitBatchTransform,
    scheduleTransformUpdate,
    endPointerDrag,
    getPlaneDragDistances,
    getPlaneUniformDistance,
    applyTransformDrag,
    updateTransformTooltip
  };
}
