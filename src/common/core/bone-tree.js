import {
  rotateVector,
  inverseRotateVector,
  quaternionFromEuler,
  quaternionMultiply,
  eulerFromQuaternion
} from '../../utils/math/rotation.js';
import { applyGroupTransforms } from './geometry-utils.js';
import { inverseAnimationGroupPoint } from '../../animation/model.js';

export const BONE_START_Y = -1;
export const BONE_END_Y = 6.801178;
export const BONE_JOINT_SCALE = 0.75;
export const boneLength = BONE_END_Y - BONE_START_Y;
const vector = (value) =>
  Array.isArray(value) && value.length === 3 && value.every(Number.isFinite) ? [...value] : [0, 0, 0];

// Joints belong to one element. A shared fork is stored once, rather than as
// separate coincident endpoints which would drift apart during editing.
export function normalizeBoneJoints(value, ownerUid) {
  if (!Array.isArray(value) || !value.length)
    return [
      { uid: `${ownerUid}:head`, parentUid: null, position: [0, BONE_START_Y, 0], rotation: [0, 0, 0] },
      { uid: `${ownerUid}:tail`, parentUid: `${ownerUid}:head`, position: [0, BONE_END_Y, 0], rotation: [0, 0, 0] }
    ];
  const seen = new Set();
  const joints = value.map((entry, index) => {
    let uid = typeof entry?.uid === 'string' ? entry.uid : `${ownerUid}:joint:${index}`;
    while (seen.has(uid)) uid += '_';
    seen.add(uid);
    return {
      uid,
      parentUid: typeof entry?.parentUid === 'string' ? entry.parentUid : null,
      position: vector(entry?.position),
      rotation: vector(entry?.rotation)
    };
  });
  const byUid = new Map(joints.map((joint) => [joint.uid, joint])),
    root = joints[0];
  root.parentUid = null;
  for (const joint of joints.slice(1)) {
    const visited = new Set([joint.uid]);
    let next = byUid.get(joint.parentUid);
    while (next && !visited.has(next.uid)) {
      visited.add(next.uid);
      next = byUid.get(next.parentUid);
    }
    if (!byUid.has(joint.parentUid) || next || joint.parentUid === joint.uid) joint.parentUid = root.uid;
    else if (joint.parentUid === null) joint.parentUid = root.uid;
  }
  return joints;
}

export function boneEdges(bone) {
  const byUid = new Map(bone.joints.map((joint) => [joint.uid, joint]));
  return bone.joints.flatMap((joint) =>
    byUid.has(joint.parentUid) ? [{ head: byUid.get(joint.parentUid), tail: joint }] : []
  );
}

export function boneWorldPoint(bone, point, project) {
  const local = rotateVector(point, bone.rotation).map((value, axis) => value + bone.position[axis]);
  return applyGroupTransforms(local, project?.getGroupChain(bone.uid) || []);
}

export function boneLocalPoint(bone, world, project) {
  let point = [...world];
  for (const group of project?.getGroupChain(bone.uid) || []) {
    if (group._animationPose) point = inverseAnimationGroupPoint(point, group);
    else
      point = inverseRotateVector(
        point.map((value, axis) => value - group.pivot[axis]),
        group.rotation || [0, 0, 0]
      ).map((value, axis) => value + group.pivot[axis]);
  }
  return inverseRotateVector(
    point.map((value, axis) => value - bone.position[axis]),
    bone.rotation
  );
}

export function boneAxis(bone, project, axis, space = 'world') {
  const unit = [0, 0, 0];
  unit[axis] = 1;
  if (space === 'world') return unit;
  const origin = boneWorldPoint(bone, [0, 0, 0], project);
  const local = space === 'parent' ? inverseRotateVector(unit, bone.rotation) : unit;
  const direction = boneWorldPoint(bone, local, project).map((value, i) => value - origin[i]);
  const length = Math.hypot(...direction) || 1;
  return direction.map((value) => value / length);
}

export function projectBoneAxis(point, origin, direction) {
  const amount = point.reduce((sum, value, axis) => sum + (value - origin[axis]) * direction[axis], 0);
  return origin.map((value, axis) => value + amount * direction[axis]);
}

export function boneJointAxis(bone, joint, project, axis, space, euler = false) {
  if (space !== 'local') return boneAxis(bone, project, axis, space);
  const unit = [0, 0, 0];
  unit[axis] = 1;
  const rotation = joint.rotation || [0, 0, 0];
  const staged = euler
    ? axis === 0
      ? [0, rotation[1], rotation[2]]
      : axis === 1
        ? [0, 0, rotation[2]]
        : [0, 0, 0]
    : rotation;
  const rotated = rotateVector(unit, staged);
  const origin = boneWorldPoint(bone, [0, 0, 0], project);
  const direction = boneWorldPoint(bone, rotated, project).map((value, i) => value - origin[i]);
  const length = Math.hypot(...direction) || 1;
  return direction.map((value) => value / length);
}

// Remove one joint without deleting its other branches. A removed root is
// replaced by its first child; all retained joints keep their local transforms.
export function deleteBoneJoint(bone, uid) {
  const node = bone.joints.find((joint) => joint.uid === uid);
  if (!node || bone.joints.length <= 1) return null;
  const children = bone.joints.filter((joint) => joint.parentUid === uid);
  const successor = node.parentUid || children[0]?.uid;
  for (const child of children) child.parentUid = child.uid === successor ? null : successor;
  bone.joints = bone.joints.filter((joint) => joint.uid !== uid);
  if (!node.parentUid && successor) {
    const rootIndex = bone.joints.findIndex((joint) => joint.uid === successor);
    bone.joints.unshift(...bone.joints.splice(rootIndex, 1));
  }
  return successor;
}

// Joint coordinates are in the Bone element's local space. Rotate only the
// descendants of this joint; a shared fork, its parent and siblings stay put.
export function rotateBoneJoint(bone, joint, rotation) {
  const previous = joint.rotation || [0, 0, 0],
    oldQuaternion = quaternionFromEuler(previous);
  const inverse = oldQuaternion.map((value, index) => (index === 3 ? value : -value));
  const delta = quaternionMultiply(quaternionFromEuler(rotation), inverse);
  const children = new Map();
  for (const node of bone.joints) {
    if (!children.has(node.parentUid)) children.set(node.parentUid, []);
    children.get(node.parentUid).push(node);
  }
  const stack = [...(children.get(joint.uid) || [])],
    visited = new Set([joint.uid]);
  while (stack.length) {
    const node = stack.pop();
    if (visited.has(node.uid)) continue;
    visited.add(node.uid);
    const offset = node.position.map((value, axis) => value - joint.position[axis]);
    node.position = rotateVector(inverseRotateVector(offset, previous), rotation).map(
      (value, axis) => value + joint.position[axis]
    );
    node.rotation = eulerFromQuaternion(quaternionMultiply(delta, quaternionFromEuler(node.rotation || [0, 0, 0])));
    stack.push(...(children.get(node.uid) || []));
  }
  joint.rotation = [...rotation];
}

// Orient the original Y-aligned body between any pair of joints. Its width
// stays unchanged, while only the length follows the endpoints.
export function boneEdgeFrame(head, tail) {
  const delta = tail.map((value, axis) => value - head[axis]),
    length = Math.hypot(...delta);
  if (length < 1e-8) return null;
  const y = delta.map((value) => value / length),
    reference = Math.abs(y[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const x = [
    y[1] * reference[2] - y[2] * reference[1],
    y[2] * reference[0] - y[0] * reference[2],
    y[0] * reference[1] - y[1] * reference[0]
  ];
  const magnitude = Math.hypot(...x);
  x.forEach((value, i) => {
    x[i] = value / magnitude;
  });
  const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  return {
    point: (p) =>
      head.map((value, i) => value + x[i] * p[0] + (y[i] * (p[1] - BONE_START_Y) * length) / boneLength + z[i] * p[2]),
    normal: (n) => {
      const normal = x.map((value, i) => value * n[0] + (y[i] * n[1] * boneLength) / length + z[i] * n[2]);
      const size = Math.hypot(...normal) || 1;
      return normal.map((value) => value / size);
    }
  };
}
