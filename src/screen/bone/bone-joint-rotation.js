import { boneLocalPoint, rotateBoneJoint } from '../../common/core/bone-tree.js';
import { dot3, cross3, normalize3 } from '../../utils/math/vector3.js';
import {
  quaternionFromAxisAngle,
  quaternionFromEuler,
  quaternionMultiply,
  eulerFromQuaternion,
  shortestAngleDelta
} from '../../utils/math/rotation.js';

export function captureBoneJoints(bone) {
  return bone.joints.map((node) => ({ node, position: [...node.position], rotation: [...node.rotation] }));
}

export function restoreBoneJoints(captured) {
  for (const { node, position, rotation } of captured) {
    node.position = [...position];
    node.rotation = [...rotation];
  }
}

// Use the same ray-plane angle, continuous wrap tracking, sensitivity and
// snap policy as the regular rotation tool. A frozen tree prevents drift when
// a rotated joint carries several generations of descendants.
export function startBoneJointRotation({
  bone,
  node,
  project,
  event,
  handle,
  origin,
  frame,
  center,
  space,
  euler,
  rayAt,
  planePoint
}) {
  const axisIndex = /^[0-2]$/.test(handle.dataset.axis) ? Number(handle.dataset.axis) : null;
  const view = handle.dataset.kind === 'rotate-view';
  const worldAxis = view ? [...frame.forward] : [...handle.vector];
  const localOrigin = boneLocalPoint(bone, origin, project);
  const localAxis = normalize3(
    boneLocalPoint(
      bone,
      origin.map((v, i) => v + worldAxis[i]),
      project
    ).map((v, i) => v - localOrigin[i])
  );
  const planeAxis = Math.abs(dot3(worldAxis, frame.forward)) > 0.2 ? worldAxis : null;
  const start = planeAxis && planePoint(rayAt(event), origin, planeAxis);
  let lastVector = start?.map((v, i) => v - origin[i]);
  let lastAngle = Math.atan2(event.clientY - center.y, event.clientX - center.x),
    accumulated = 0;
  const rotation = [...node.rotation],
    captured = captureBoneJoints(bone);
  const screenSign = dot3(worldAxis, frame.forward) <= 0 ? -1 : 1;
  return {
    type: 'rotation',
    pointerId: event.pointerId,
    node,
    captured,
    origin,
    axisKey: handle.dataset.axis,
    axisIndices: axisIndex === null ? [] : [axisIndex],
    changed: false,
    update(event, step) {
      if (Math.hypot(event.clientX - center.x, event.clientY - center.y) < 8) return;
      let delta;
      if (planeAxis) {
        const point = planePoint(rayAt(event), origin, planeAxis);
        if (!point) return;
        const vector = point.map((v, i) => v - origin[i]);
        if (Math.hypot(...vector) < 1e-5 || !lastVector) {
          lastVector = vector;
          return;
        }
        delta = Math.atan2(dot3(planeAxis, cross3(lastVector, vector)), dot3(lastVector, vector));
        lastVector = vector;
      } else {
        const angle = Math.atan2(event.clientY - center.y, event.clientX - center.x);
        delta = shortestAngleDelta(lastAngle, angle);
        lastAngle = angle;
      }
      accumulated += delta;
      const degrees = Math.round((((accumulated * 180) / Math.PI) * 0.75 * (planeAxis ? 1 : screenSign)) / step) * step;
      if (!this.changed && Math.abs(degrees) < 1e-8) return;
      this.changed = true;
      restoreBoneJoints(captured);
      const next =
        !view && euler && space === 'local'
          ? rotation.map((v, i) => v + (i === axisIndex ? degrees : 0))
          : eulerFromQuaternion(
              quaternionMultiply(quaternionFromAxisAngle(localAxis, degrees), quaternionFromEuler(rotation))
            );
      rotateBoneJoint(bone, node, next);
    }
  };
}
