import { isCubeFaceCulled, rescaleRotationPoint } from '../common/core/geometry-utils.js';
import { inflatedCubeEndpoints } from '../common/core/cube-inflate.js';
import { evaluateModifierStack, modifierEvaluationOwners, sourceCubeEntries } from './modifier-evaluation.js';
import { buildOutlineShell } from './outline-shell.js';
import {
  affineKey,
  affinePoint,
  applyGroupChainPoint,
  groupChainMatrix,
  inverseGroupChainPoint,
  matrixDeterminant,
  matrixEuler,
  matrixMultiply,
  matrixTranspose,
  matrixVector,
  rotationMatrix,
  transformAround
} from './transform-math.js';

export const OUTLINE_COLOR = '#17141c';
const facePairs = [
  ['west', 'east'],
  ['down', 'up'],
  ['north', 'south']
];

function transformBox(box, affine) {
  const matrix = matrixMultiply(affine.matrix, box.matrix);
  const reflected = matrixDeterminant(matrix) < 0;
  if (reflected) for (const row of matrix) row[0] *= -1;
  const offset = matrixVector(matrixTranspose(matrix), affine.translation);
  const endpoint = (point) => point.map((value, axis) => offset[axis] + (reflected && axis === 0 ? -value : value));
  return { matrix, from: endpoint(box.from), to: endpoint(box.to), reflected };
}

function sourceBox(source) {
  const { cube, offset, ownerRotation, ownerOrigin, chain, groupInflate } = source;
  if (cube.visible === false || cube.outlineShell) return null;
  const faces = facePairs.map((pair) => pair.map((name) => !isCubeFaceCulled(cube.faces?.[name])));
  if (!faces.some((pair) => pair.some(Boolean))) return null;
  const pivot = cube.pivot.map((value, axis) => value + offset[axis]);
  const ownerMatrix = rotationMatrix(ownerRotation);
  const matrix = matrixMultiply(matrixMultiply(groupChainMatrix(chain), ownerMatrix), rotationMatrix(cube.rotation));
  const worldPivot = applyGroupChainPoint(transformAround(pivot, ownerOrigin, ownerMatrix), chain);
  const localPivot = matrixVector(matrixTranspose(matrix), worldPivot);
  const endpoints = inflatedCubeEndpoints(cube.position, cube.size, (Number(cube.inflate) || 0) + groupInflate, offset);
  const endpoint = (point) =>
    rescaleRotationPoint(point, pivot, cube.rotation, cube.rescale).map(
      (value, axis) => value + localPivot[axis] - pivot[axis]
    );
  const from = endpoint(endpoints.from),
    to = endpoint(endpoints.to);
  if (![...from, ...to].every(Number.isFinite)) return null;
  return { matrix, from, to, faces };
}

function uniqueVariants(project, owners, evaluation) {
  return [
    ...new Map(
      evaluateModifierStack(project, owners, null, evaluation).map(({ affine }) => [affineKey(affine), affine])
    ).values()
  ];
}

export function evaluateOutline(project, owner, modifier, { forExport = false, evaluation = new Map() } = {}) {
  const group = owner.type === 'group';
  const sources = group ? project.getDescendantElementUids(owner.uid) : [owner.uid];
  const boxes = [],
    sourceUids = [];
  const excluded = (node) => node.visible === false || (forExport && node.exported === false);
  if (excluded(owner) || project.getGroupChain(owner.uid).some(excluded)) return { shell: [], sourceUids };
  for (const sourceUid of sources) {
    const element = project.getNode(sourceUid);
    if (!element || element.subdivisionOwnerUid || excluded(element)) continue;
    const owners = modifierEvaluationOwners(project, element, owner, !group);
    if (owners.some(excluded)) continue;
    const entries = sourceCubeEntries(project, element, evaluation)
      .filter(({ cube }) => !forExport || cube.exported !== false)
      .map(sourceBox)
      .filter(Boolean);
    if (!entries.length) continue;
    sourceUids.push(sourceUid);
    for (const affine of uniqueVariants(project, owners, evaluation))
      for (const box of entries) boxes.push({ ...transformBox(box, affine), faces: box.faces });
  }
  const thickness = Number(modifier.thickness);
  return { sourceUids, shell: buildOutlineShell(boxes, Number.isFinite(thickness) ? Math.max(0, thickness) : 0.125) };
}

export function outlineCubeData(box, parentChain = []) {
  const rotation = matrixEuler(matrixMultiply(matrixTranspose(groupChainMatrix(parentChain)), box.matrix));
  const position = inverseGroupChainPoint(matrixVector(box.matrix, box.from), parentChain);
  return {
    type: 'cube',
    position,
    size: box.to.map((value, axis) => value - box.from[axis]),
    pivot: [...position],
    rotation,
    inflate: -parentChain.reduce((sum, group) => sum + (Number(group.inflate) || 0), 0),
    faces: box.faces,
    color: OUTLINE_COLOR,
    uvMode: 'face',
    autoUv: false,
    shade: false,
    outlineShell: true
  };
}

function transformShell(box, affine) {
  const next = { ...transformBox(box, affine), faces: box.faces };
  if (next.reflected) {
    // Keep every dimension negative. Reflecting X negates that dimension so
    // swap its endpoints and face slots to restore inward winding.
    [next.from[0], next.to[0]] = [next.to[0], next.from[0]];
    next.faces = { ...box.faces, east: box.faces.west, west: box.faces.east };
  }
  return next;
}

export function buildOutlinePreviews(project) {
  const evaluation = new Map();
  const previews = [];
  for (const owner of [...project.elements, ...project.groups]) {
    const modifier = owner.modifiers?.find((entry) => entry.type === 'outline' && entry.enabled);
    if (!modifier) continue;
    const { shell, sourceUids } = evaluateOutline(project, owner, modifier, { evaluation });
    if (!shell.length) continue;
    const parents = project.getGroupChain(owner.uid).reverse();
    const owners = owner.type === 'group' ? [owner, ...parents] : parents;
    for (const affine of uniqueVariants(project, owners, evaluation))
      previews.push({
        ownerUid: owner.uid,
        groupUid: owner.type === 'group' ? owner.uid : parents[0]?.uid,
        sourceUids,
        shell: shell.map((box) => transformShell(box, affine)),
        affine
      });
  }
  return previews;
}
