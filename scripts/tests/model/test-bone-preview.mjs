import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BoneElement, CubeBricksProject, Cube, exportBlockbench } from '../../../src/model.js';
import { readObjMesh } from '../../../src/render/obj-mesh.js';
import { boneMeshVertices, boneBoundsPoints, boneMeshParts } from '../../../src/render/bone-mesh.js';
import { buildElementGeometry } from '../../../src/render/scene-geometry.js';
import { sourceCubeEntries } from '../../../src/model/modifier-evaluation.js';
import { supportsBones, boneRenderMode } from '../../../src/common/core/bone-display.js';

const meshes = Object.fromEntries(
  ['body', 'joint'].map((name) => [
    name,
    readObjMesh(fs.readFileSync(new URL(`../../../src/assets/bone/${name}.obj`, import.meta.url), 'utf8'))
  ])
);
assert.equal(meshes.body.positions.length, 12);
assert.equal(meshes.body.triangles.length / 3, 20);
assert.equal(meshes.joint.positions.length, 42);
assert.equal(meshes.joint.triangles.length / 3, 80);
const project = new CubeBricksProject(
  JSON.parse(fs.readFileSync(new URL('../../../examples/bone-preview.cbmodel', import.meta.url)))
);
const bone = project.elements[0];
assert.ok(bone instanceof BoneElement);
assert.deepEqual(project.groups, []);
assert.equal(bone.type, 'bone');
assert.equal(bone.locked, false);
assert.equal(bone.exported, false);
assert.ok(!Object.hasOwn(bone, 'target') && !Object.hasOwn(bone, 'parentBone'));
assert.deepEqual(sourceCubeEntries(project, bone), []);
const geometry = buildElementGeometry(project, project.elements, null);
assert.equal(geometry.faces.length, 0);
assert.equal(geometry.triangles.length, 0);
assert.equal(geometry.ownerPoints.size, 0, 'bone cannot enter helper picking');
assert.deepEqual(geometry.bounds.min, [-1, -1.75, -1]);
assert.deepEqual(geometry.bounds.max, [1, 7.551178, 1]);
for (const formatId of ['java_block_item', 'bedrock_block', 'minecraft_skin', 'image']) {
  assert.equal(supportsBones({ formatId }), false);
  const unsupported = new CubeBricksProject({ ...JSON.parse(project.serialize()), formatId });
  assert.equal(
    buildElementGeometry(unsupported, unsupported.elements, null).boundsPoints.length,
    0,
    `${formatId} excludes bone bounds`
  );
}
for (const formatId of ['bedrock_entity', 'modded_entity', 'generic_model', 'geckolib_animated_model'])
  assert.equal(supportsBones({ formatId }), true);
assert.equal(boneRenderMode({}), 'normal');
assert.equal(boneRenderMode({ boneRenderMode: 'invalid' }), 'normal');
const parts = boneMeshParts(meshes);
assert.equal(parts.length, 3);
assert.equal(parts[1].mesh, parts[2].mesh, 'both joints reuse the identical mesh and size');
assert.equal(parts[1].scale, 0.75);
assert.equal(parts[2].scale, 0.75);
assert.deepEqual(parts[1].offset, [0, -1, 0]);
assert.deepEqual(parts[2].offset, [0, 6.801178, 0]);
const vertices = boneMeshVertices(meshes, bone, [0.8, 0.6, 1]);
assert.equal(vertices.length, 180 * 3 * 12);
assert.ok(vertices.every(Number.isFinite));
for (let i = 0; i < vertices.length; i += 12)
  assert.ok(Math.abs(Math.hypot(...vertices.slice(i + 7, i + 10)) - 1) < 0.001);
const moved = new BoneElement({ position: [10, 20, 30], rotation: [0, 0, 90] });
const points = boneBoundsPoints(moved);
assert.ok(points.some((point) => Math.abs(point[0] - (10 - 7.551178)) < 1e-8));
assert.deepEqual(exportBlockbench(project).elements, []);
const restored = new CubeBricksProject(JSON.parse(project.serialize()));
assert.ok(restored.elements[0] instanceof BoneElement);
assert.deepEqual(restored.elements[0].position, [0, 0, 0]);
const cube = new Cube({ uid: 'cube', position: [0, 0, 0], size: [2, 2, 2] });
project.elements.push(cube);
project.outliner.push(cube.uid);
project.invalidateHierarchyIndex();
assert.equal(exportBlockbench(project).elements.length, 1, 'helper never leaks into model export');
console.log(
  'Bone OBJ assembly, normals, independent persistence, helper bounds, no picking/UV surfaces and model-export isolation passed.'
);
