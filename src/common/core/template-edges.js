import { createBlockbenchFaceUvSlots } from './geometry-utils.js';

// Edges use face-geometry UV slots (top-left, top-right, bottom-left,
// bottom-right), not image sides: UV flips/rotations may change the latter.
export const FACE_TEMPLATE_EDGES = Object.freeze([
  [0, 1],
  [1, 3],
  [2, 3],
  [0, 2]
]);
const validEdges = (edges) =>
  Array.isArray(edges) &&
  edges.every(
    (edge) =>
      Array.isArray(edge) &&
      edge.length === 2 &&
      FACE_TEMPLATE_EDGES.some((pair) => pair.includes(edge[0]) && pair.includes(edge[1]) && edge[0] !== edge[1])
  );

export function remapTemplateEdges(edges, slotMap) {
  return validEdges(edges) ? edges.map((edge) => edge.map((slot) => slotMap[slot])) : edges;
}

// Null means the usual complete rectangle; zero explicitly draws no edges.
// Mask bits, clockwise, are image top/right/bottom/left.
export function templateOutlineMask(edges, uv, rotation = 0) {
  if (!validEdges(edges)) return null;
  const u = uv[2] >= uv[0],
    v = uv[3] >= uv[1];
  const slots = createBlockbenchFaceUvSlots([u ? 0 : 1, v ? 0 : 1, u ? 1 : 0, v ? 1 : 0], rotation);
  return edges.reduce((mask, [first, second]) => {
    const a = slots[first],
      b = slots[second];
    return mask | (a[1] === b[1] ? (a[1] === 0 ? 1 : 4) : a[0] === 0 ? 8 : 2);
  }, 0);
}
