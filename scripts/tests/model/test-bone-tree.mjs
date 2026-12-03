import assert from 'node:assert/strict';
import { BoneElement, CubeBricksProject, Group } from '../../../src/model.js';
import {
  boneEdges,
  boneAxis,
  boneWorldPoint,
  boneLocalPoint,
  normalizeBoneJoints,
  projectBoneAxis,
  rotateBoneJoint,
  deleteBoneJoint
} from '../../../src/common/core/bone-tree.js';
import { createElementCommands } from '../../../src/editor/element-commands.js';
import { boneMeshVertices } from '../../../src/render/bone-mesh.js';
import { boneOutlineVertices } from '../../../src/render/bone-geometry.js';
import { readObjMesh } from '../../../src/render/obj-mesh.js';
import { readFileSync } from 'node:fs';

const close = (a, b) => a.forEach((value, i) => assert.ok(Math.abs(value - b[i]) < 1e-8, `${a} != ${b}`));
const bone = new BoneElement({ uid: 'tree', position: [3, -2, 7], rotation: [20, 35, -15] });
const group = new Group({ uid: 'group', pivot: [1, 4, -3], rotation: [45, 20, 30], children: [bone.uid] });
const project = new CubeBricksProject({
  formatId: 'bedrock_entity',
  elements: [bone],
  groups: [group],
  outliner: [group.uid]
});
const owner = project.elements[0],
  head = owner.joints[0];
owner.joints.push(
  { uid: 'branch-a', parentUid: head.uid, position: [4, 2, 3], rotation: [0, 0, 0] },
  { uid: 'branch-b', parentUid: head.uid, position: [-5, 1, 2], rotation: [0, 0, 0] }
);
assert.equal(project.elements.length, 1);
assert.equal(boneEdges(owner).length, 3);
assert.equal(boneEdges(owner).filter((edge) => edge.head.uid === head.uid).length, 3);
const world = boneWorldPoint(owner, [4, 5, -2], project);
close(boneLocalPoint(owner, world, project), [4, 5, -2]);
for (const space of ['world', 'parent', 'local'])
  for (let axis = 0; axis < 3; axis++)
    assert.ok(Math.abs(Math.hypot(...boneAxis(owner, project, axis, space)) - 1) < 1e-8);
assert.notDeepEqual(boneAxis(owner, project, 0, 'world'), boneAxis(owner, project, 0, 'parent'));
assert.notDeepEqual(boneAxis(owner, project, 0, 'parent'), boneAxis(owner, project, 0, 'local'));
close(projectBoneAxis([4, 5, 6], [1, 2, 3], [0, 1, 0]), [1, 5, 3]);
const restored = new CubeBricksProject(JSON.parse(project.serialize()));
assert.deepEqual(restored.elements[0].joints, owner.joints);
const meshes = Object.fromEntries(
  ['body', 'joint'].map((name) => [
    name,
    readObjMesh(readFileSync(new URL(`../../../src/assets/bone/${name}.obj`, import.meta.url), 'utf8'))
  ])
);
const vertices = boneMeshVertices(meshes, owner, [1, 1, 1], project);
assert.equal(vertices.length / 12, 3 * 60 + 4 * 240, 'fork draws each shared ball once');
assert.ok(vertices.every(Number.isFinite));
owner.joints[1].position = [...head.position];
assert.ok(boneMeshVertices(meshes, owner, [1, 1, 1], project).every(Number.isFinite), 'zero-length branches are safe');
const fixed = normalizeBoneJoints(
  [
    { uid: 'root', position: [0, 0, 0] },
    { uid: 'a', parentUid: 'b' },
    { uid: 'b', parentUid: 'a' }
  ],
  'test'
);
assert.equal(fixed[1].parentUid, 'root', 'malformed imported cycles cannot survive normalization');
console.log(
  'Bone tree persistence, shared forks, world/parent/local coordinates, degenerate branches and mesh assembly passed.'
);
const rotatedTree = new BoneElement({
  joints: [
    { uid: 'root', position: [0, 0, 0] },
    { uid: 'pivot', parentUid: 'root', position: [0, 1, 0] },
    { uid: 'child', parentUid: 'pivot', position: [1, 1, 0] },
    { uid: 'grandchild', parentUid: 'child', position: [2, 1, 0] },
    { uid: 'sibling', parentUid: 'root', position: [-1, 0, 0] }
  ]
});
rotateBoneJoint(rotatedTree, rotatedTree.joints[1], [0, 0, 90]);
close(rotatedTree.joints[0].position, [0, 0, 0]);
close(rotatedTree.joints[1].position, [0, 1, 0]);
close(rotatedTree.joints[2].position, [0, 2, 0]);
close(rotatedTree.joints[3].position, [0, 3, 0]);
close(rotatedTree.joints[4].position, [-1, 0, 0]);
close(rotatedTree.joints[2].rotation, [0, 0, 90]);
rotateBoneJoint(rotatedTree, rotatedTree.joints[1], [0, 0, 0]);
close(rotatedTree.joints[2].position, [1, 1, 0]);
close(rotatedTree.joints[3].position, [2, 1, 0]);
console.log('Joint rotation transforms descendants once and preserves parents and sibling branches.');
const visual = new BoneElement({ uid: 'selection' }),
  tint = [0.4, 0.5, 0.6];
const selected = boneMeshVertices(meshes, visual, tint, null, null, true);
for (let index = 6; index < selected.length; index += 12)
  assert.equal(selected[index], 2, 'whole-element highlight uses the Cube shader flag');
const jointSelected = boneMeshVertices(meshes, visual, tint, null, visual.joints[0].uid);
let highlighted = 0;
for (let index = 6; index < jointSelected.length; index += 12) if (jointSelected[index] === 2) highlighted++;
assert.equal(highlighted, 240, 'only one ball is highlighted in joint editing');
const camera = { projection: 'orthographic', eye: [10, 10, 10], forward: [-0.6, -0.3, -0.7] };
const wholeOutline = boneOutlineVertices(meshes, visual, tint, null, camera, null, true);
const jointOutline = boneOutlineVertices(meshes, visual, tint, null, camera, visual.joints[0].uid);
assert.ok(wholeOutline.length > jointOutline.length && jointOutline.length > 0);
assert.equal(boneOutlineVertices(meshes, visual, tint, null, camera).length, 0);
for (let index = 0; index < jointOutline.length; index += 12)
  assert.ok(
    Math.hypot(...jointOutline.slice(index, index + 3).map((value, axis) => value - visual.joints[0].position[axis])) <
      0.751
  );
console.log('Bone selection flags match Cube highlighting; editing outlines only the selected ball.');

const deleted = new BoneElement({ joints: rotatedTree.joints });
const retainedPositions = new Map(deleted.joints.map((node) => [node.uid, [...node.position]]));
assert.equal(deleteBoneJoint(deleted, 'pivot'), 'root');
assert.equal(deleted.joints.find((node) => node.uid === 'child').parentUid, 'root');
assert.equal(deleted.joints.find((node) => node.uid === 'grandchild').parentUid, 'child');
assert.equal(deleteBoneJoint(deleted, 'root'), 'child');
assert.equal(deleted.joints[0].uid, 'child');
assert.equal(deleted.joints[0].parentUid, null);
assert.equal(deleted.joints.find((node) => node.uid === 'sibling').parentUid, 'child');
for (const node of deleted.joints) close(node.position, retainedPositions.get(node.uid));
assert.deepEqual(
  new CubeBricksProject({ formatId: 'bedrock_entity', elements: [deleted] }).elements[0].joints,
  deleted.joints
);

const commandState = {
  mode: 'edit',
  project: new CubeBricksProject({ formatId: 'bedrock_entity', elements: [], groups: [], outliner: [] }),
  selectedUid: null,
  selectedUids: new Set(),
  collapsedGroups: new Set(),
  outlinerRows: []
};
const commands = createElementCommands({
  state: commandState,
  selectedNodeUids: () => [...commandState.selectedUids],
  topLevelSelectedUids: () => [...commandState.selectedUids],
  snapshot() {},
  markDirty() {},
  renderAll() {},
  toast() {},
  captureOutlinerRowPositions: () => new Map(),
  animateOutlinerReorder() {},
  inspectorController: {}
});
commands.addBone();
const originalBone = commandState.project.elements[0];
assert.ok(originalBone instanceof BoneElement && !originalBone.locked);
commands.pasteElements({ inPlace: true });
const duplicateBone = commandState.project.elements[1];
assert.ok(duplicateBone instanceof BoneElement && duplicateBone.uid !== originalBone.uid);
assert.equal(duplicateBone.joints[1].parentUid, duplicateBone.joints[0].uid);
assert.ok(duplicateBone.joints.every((node) => !originalBone.joints.some((source) => source.uid === node.uid)));
commands.groupSelected();
assert.equal(commandState.project.getParentGroup(duplicateBone.uid)?.type, 'group');
commands.addBone();
assert.equal(commandState.project.getParentGroup(commandState.selectedUid)?.uid, commandState.project.groups[0].uid);
commands.deleteSelected();
assert.equal(commandState.project.elements.length, 2);
commandState.project = new CubeBricksProject({ formatId: 'java_block', elements: [], groups: [], outliner: [] });
commands.addBone();
assert.equal(commandState.project.elements.length, 0);
console.log(
  'Joint removal preserves branches; Bone creation, duplication, grouping, deletion and format gating passed.'
);
