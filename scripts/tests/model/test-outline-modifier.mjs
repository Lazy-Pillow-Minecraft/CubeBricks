import assert from 'node:assert/strict';
import {
  Cube,
  Group,
  CubeBricksProject,
  addModifier,
  bakeModifier,
  exportBlockbench,
  importBlockbench
} from '../../../src/model.js';
import { buildOutlinePreviews } from '../../../src/model/outline-modifier.js';
import { buildOutlineShell } from '../../../src/model/outline-shell.js';
import { matrixIdentity, matrixTranspose, matrixVector, rotationMatrix } from '../../../src/model/transform-math.js';

const axes = [
  ['east', 'west'],
  ['up', 'down'],
  ['south', 'north']
];
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-5, `${actual} != ${expected}`);
const box = (from, to, rotation = [0, 0, 0]) => ({
  matrix: rotationMatrix(rotation),
  from,
  to,
  faces: axes.map(() => [true, true])
});
const patches = (shell) =>
  shell.flatMap((cube) =>
    axes.flatMap((names, axis) =>
      names.flatMap((name, side) => {
        if (cube.faces[name] === null) return [];
        const center = cube.from.map((value, index) => (value + cube.to[index]) / 2);
        center[axis] = (side ? cube.from : cube.to)[axis];
        const area = [0, 1, 2]
          .filter((index) => index !== axis)
          .reduce((value, index) => value * (cube.from[index] - cube.to[index]), 1);
        return [{ center: matrixVector(cube.matrix, center), area, axis }];
      })
    )
  );

for (const offset of [0, 0.75, 2, 2.25]) {
  const shell = buildOutlineShell([box([0, 0, 0], [2, 2, 2]), box([offset, 0, 0], [2 + offset, 2, 2])], 0.125);
  assert.equal(shell.length, 1, 'coincident, overlapping and touching outer hulls merge into a single Cube');
  assert.equal(patches(shell).length, 6);
  near(shell[0].from[0], 2 + offset + 0.125);
  near(shell[0].to[0], -0.125);
}

const offsetShell = buildOutlineShell([box([0, 0, 0], [2, 2, 2]), box([1, 0, 1], [3, 2, 3])], 0.125);
const overlapArea = 1.25 ** 2;
near(
  patches(offsetShell).reduce((area, patch) => area + patch.area, 0),
  2 * (2 * 2.25 ** 2 - overlapArea) + 13 * 2.25
);
assert.ok(
  offsetShell.some((cube) => Object.values(cube.faces).includes(null)),
  'packed incomplete Cubes cull unused faces'
);

const rotated = box([-0.5, 0, -1], [1.5, 2, 1], [0, 30, 0]);
const sources = [box([-1, 0, -1], [1, 2, 1]), rotated];
const diagonalShell = buildOutlineShell(sources, 0.125);
assert.ok(diagonalShell.length > 2, 'oblique intersections subdivide affected faces');
assert.ok(diagonalShell.length < 1024, 'subdivision stays bounded');
for (const { center } of patches(diagonalShell)) {
  for (const source of sources) {
    const local = matrixVector(matrixTranspose(source.matrix), center);
    assert.ok(
      !local.every((value, axis) => value > source.from[axis] - 0.125 + 1e-6 && value < source.to[axis] + 0.125 - 1e-6)
    );
  }
}
const reverseFace = buildOutlineShell(
  [
    {
      matrix: matrixIdentity(),
      from: [2, 0, 0],
      to: [0, 2, 2],
      faces: [
        [true, false],
        [false, false],
        [false, false]
      ]
    }
  ],
  0.125
);
assert.equal(reverseFace.length, 1);
assert.deepEqual(
  Object.keys(reverseFace[0].faces).filter((name) => reverseFace[0].faces[name]),
  ['west']
);

const group = new Group({
  uid: 'shell_group',
  name: 'shell_group',
  pivot: [1, 1, 1],
  rotation: [0, 30, 0],
  inflate: 0.25,
  children: ['a', 'b']
});
const project = new CubeBricksProject({
  formatId: 'bedrock_entity',
  groups: [group],
  outliner: [group.uid],
  elements: [
    new Cube({ uid: 'a', position: [0, 0, 0], size: [2, 2, 2] }),
    new Cube({ uid: 'b', position: [1, 0, 0], size: [2, 2, 2] })
  ]
});
const owner = project.getNode(group.uid);
const modifier = addModifier(owner, 'outline', { thickness: 0.25 }, project);
const previews = buildOutlinePreviews(project);
assert.equal(previews.length, 1);
assert.equal(previews[0].shell.length, 1);
const exportDocument = exportBlockbench(project);
assert.equal(exportDocument.elements.length, 3);
assert.equal(project.elements.length, 2, 'export leaves the editable source intact');
const restored = importBlockbench(exportDocument);
assert.ok(
  restored.elements.some((element) => element.outlineShell),
  'bbmodel preserves the outline marker for CB round trips'
);
const result = bakeModifier(project, owner, modifier.uid);
assert.equal(result.elementUids.length, 1);
assert.equal(owner.modifiers.length, 0);
const baked = project.getNode(result.elementUids[0]);
assert.equal(project.getParentGroup(baked.uid), owner);
assert.ok(baked.size.every((span) => span < 0));
near(baked.inflate, -0.25);
assert.equal(buildOutlinePreviews(project).length, 0);
console.log(
  'Outline modifier: aligned and oblique clipping, face packing, signed bounds, BB export and baking passed.'
);
