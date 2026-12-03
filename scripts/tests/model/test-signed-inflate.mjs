import assert from 'node:assert/strict';
import { Cube, Group, CubeBricksProject, exportBlockbench, importBlockbench } from '../../../src/model.js';
import { createSignedCubeCorners, buildElementGeometry } from '../../../src/render/scene-geometry.js';
import { inflatedCubeEndpoints } from '../../../src/common/core/cube-inflate.js';
import { projectSizeBounds } from '../../../src/common/core/format-constraints.js';
import { sourceCubeEntries, sourceWorldVertices } from '../../../src/model/modifier-evaluation.js';
import { flattenedCube } from '../../../src/model/formats/native-common.js';
import { encodeNativeJson } from '../../../src/model/formats/native-json.js';
import { JavaBlockVersion } from '../../../src/common/core/java-block-version.js';
import { captureToolboxSelection, scaleToolboxSelection } from '../../../src/editor/toolbox/model-transforms.js';

const sorted = (points) => points.map((point) => point.map((value) => Number(value.toFixed(7))).join(',')).sort();
const same = (a, b, message) => assert.deepEqual(sorted(a), sorted(b), message);
for (let bits = 0; bits < 8; bits++)
  for (const inflate of [-0.5, 0, 0.5]) {
    const position = [3, 4, 5],
      size = [4, 6, 8].map((value, axis) => (bits & (1 << axis) ? -value : value));
    const expectedFrom = position.map((value) => value - inflate),
      expectedTo = position.map((value, axis) => value + size[axis] + inflate);
    const expected = Array.from({ length: 8 }, (_, mask) =>
      expectedFrom.map((value, axis) => (mask & (1 << axis) ? expectedTo[axis] : value))
    );
    const endpoints = inflatedCubeEndpoints(position, size, inflate);
    assert.deepEqual(endpoints, { from: expectedFrom, to: expectedTo });
    const corners = createSignedCubeCorners(position, size, inflate);
    same(corners, expected, `render corners: ${bits}/${inflate}`);
    const cube = new Cube({ uid: 'cube', position, size, inflate: inflate / 2, pivot: [0, 0, 0] });
    const group = new Group({ uid: 'group', inflate: inflate / 2, children: [cube.uid] });
    const project = new CubeBricksProject({
      formatId: 'bedrock_entity',
      elements: [cube],
      groups: [group],
      outliner: [group.uid]
    });
    same(
      buildElementGeometry(project, [cube], new Set()).ownerPoints.get(cube.uid),
      expected,
      'viewport includes inherited inflation'
    );
    const [source] = sourceCubeEntries(project, cube);
    same(sourceWorldVertices(source), expected, 'modifier calculations match visible geometry');
    const bounds = projectSizeBounds(project, { includeModifiers: false });
    assert.deepEqual(
      bounds.min,
      expectedFrom.map((value, axis) => Math.min(value, expectedTo[axis]))
    );
    assert.deepEqual(
      bounds.max,
      expectedFrom.map((value, axis) => Math.max(value, expectedTo[axis]))
    );
    const bb = exportBlockbench(project),
      exported = bb.elements.find((item) => item.uuid === cube.uid);
    const flat = flattenedCube(exported, []);
    assert.deepEqual(flat.from, expectedFrom);
    assert.deepEqual(flat.to, expectedTo);
    const java = encodeNativeJson(bb, [], 'java_block_item', { javaBlockVersion: JavaBlockVersion.UNRESTRICTED });
    assert.deepEqual(java.elements[0].from, expectedFrom);
    assert.deepEqual(java.elements[0].to, expectedTo);
    const restored = importBlockbench(bb),
      restoredSource = sourceCubeEntries(restored, restored.getNode(cube.uid))[0];
    same(sourceWorldVertices(restoredSource), expected, 'BBmodel roundtrip retains signed inflation');
    const targetSize = size.map((value) => Math.round(Math.abs(value + 2 * inflate) * 1.3));
    const capture = captureToolboxSelection(project, [project.getNode(cube.uid)]);
    scaleToolboxSelection(project, capture, 1.3, { snap: 'bounds', step: 1 });
    const scaled = projectSizeBounds(project, { includeModifiers: false });
    scaled.max.forEach((value, axis) =>
      assert.ok(
        Math.abs(value - scaled.min[axis] - targetSize[axis]) < 1e-6,
        `envelope snapping ${bits}/${inflate}/${axis}: ${value - scaled.min[axis]} != ${targetSize[axis]}`
      )
    );
  }
const mixed = inflatedCubeEndpoints([0, 0, 0], [-4, 6, -8], 1);
assert.deepEqual(
  mixed.to.map((value, axis) => value - mixed.from[axis]),
  [-2, 8, -6],
  'each negative axis shrinks independently'
);
const crossing = inflatedCubeEndpoints([0, 0, 0], [-2, 0, 2], 2);
assert.deepEqual(
  crossing.to.map((value, axis) => value - crossing.from[axis]),
  [2, 4, 6],
  'directed endpoints pass through zero without abs-based expansion'
);
console.log(
  'Signed inflation: all eight axis-sign combinations, both inflation directions, groups, viewport, modifier bounds and BBmodel export passed.'
);
