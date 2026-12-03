import { rotateVector } from '../utils/math/rotation.js';
import { boneEdges, boneEdgeFrame, boneWorldPoint, BONE_JOINT_SCALE } from '../common/core/bone-tree.js';
import { pushVertex } from './vertex-data.js';

const meshEdges = new WeakMap();
const dot = (a, b) => a.reduce((sum, value, axis) => sum + value * b[axis], 0);
const subtract = (a, b) => a.map((value, axis) => value - b[axis]);
function normalize(vector) {
  const length = Math.hypot(...vector) || 1;
  return vector.map((value) => value / length);
}

function* parts(meshes, bone) {
  for (const { head, tail } of boneEdges(bone)) {
    const frame = boneEdgeFrame(head.position, tail.position);
    if (frame) yield { mesh: meshes.body, point: frame.point, normal: frame.normal, jointUid: null };
  }
  for (const joint of bone.joints)
    yield {
      mesh: meshes.joint,
      jointUid: joint.uid,
      point: (point) =>
        rotateVector(
          point.map((value) => value * BONE_JOINT_SCALE),
          joint.rotation || [0, 0, 0]
        ).map((value, axis) => value + joint.position[axis]),
      normal: (normal) => rotateVector(normal, joint.rotation || [0, 0, 0])
    };
}

function worldNormal(bone, normal, project, origin) {
  return normalize(subtract(boneWorldPoint(bone, normal, project), origin));
}

// Use the same selected-vertex flag as Cube surfaces, so their highlight is
// supplied by the shared shader instead of substituting an unrelated colour.
export function boneMeshVertices(meshes, bone, color, project, selectedJointUid = null, selected = false) {
  const vertices = [],
    origin = boneWorldPoint(bone, [0, 0, 0], project);
  for (const part of parts(meshes, bone)) {
    const highlighted = selected || (part.jointUid !== null && part.jointUid === selectedJointUid);
    for (const vertex of part.mesh.triangles)
      pushVertex(
        vertices,
        boneWorldPoint(bone, part.point(vertex.point), project),
        [...color, highlighted ? 2 : 1],
        worldNormal(bone, part.normal(vertex.normal), project, origin),
        [-1000000, -1000000]
      );
  }
  return vertices;
}

function edges(mesh) {
  if (meshEdges.has(mesh)) return meshEdges.get(mesh);
  const result = new Map();
  for (const face of mesh.faces) {
    const u = subtract(face[1], face[0]),
      v = subtract(face[2], face[0]);
    const normal = normalize([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
    const center = [0, 1, 2].map((axis) => face.reduce((sum, point) => sum + point[axis], 0) / face.length);
    for (let index = 0; index < face.length; index++) {
      const a = face[index],
        b = face[(index + 1) % face.length],
        key = [a.join(','), b.join(',')].sort().join('|');
      if (!result.has(key)) result.set(key, { a, b, faces: [] });
      result.get(key).faces.push({ normal, center });
    }
  }
  meshEdges.set(mesh, [...result.values()]);
  return meshEdges.get(mesh);
}

// Keep the body's hard edges and each ball's silhouette. Showing every
// triangle on the ball would turn a selection outline into a dense wire mesh.
export function boneOutlineVertices(meshes, bone, color, project, camera, selectedJointUid = null, selected = false) {
  const vertices = [],
    origin = boneWorldPoint(bone, [0, 0, 0], project);
  for (const part of parts(meshes, bone)) {
    if (!selected && part.jointUid !== selectedJointUid) continue;
    if (!selected && part.jointUid === null) continue;
    for (const edge of edges(part.mesh)) {
      const normals = edge.faces.map((face) => worldNormal(bone, part.normal(face.normal), project, origin));
      const crease = normals.length < 2 || dot(normals[0], normals[1]) < Math.cos((35 * Math.PI) / 180);
      const facing = edge.faces.map((face, index) => {
        const center = boneWorldPoint(bone, part.point(face.center), project);
        return (
          dot(
            normals[index],
            camera.projection === 'perspective' ? subtract(camera.eye, center) : camera.forward.map((value) => -value)
          ) >= 0
        );
      });
      if (!crease && !facing.some((value) => value !== facing[0])) continue;
      pushVertex(vertices, boneWorldPoint(bone, part.point(edge.a), project), [...color, 1]);
      pushVertex(vertices, boneWorldPoint(bone, part.point(edge.b), project), [...color, 1]);
    }
  }
  return vertices;
}
