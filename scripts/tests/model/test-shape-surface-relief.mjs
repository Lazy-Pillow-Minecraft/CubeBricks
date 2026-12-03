import assert from 'node:assert/strict';
import {
  Cube,
  Shape,
  CubeBricksProject,
  exportBlockbench,
  importBlockbench,
  bakeProceduralShape
} from '../../../src/model.js';
import {
  DODECAHEDRON_UNIT_FACES,
  TRUNCATED_ICOSAHEDRON_UNIT_FACES
} from '../../../src/utils/shape/polyhedron-geometry.js';
import { rotateVector } from '../../../src/utils/math/rotation.js';
import { isCubeFaceCulled } from '../../../src/common/core/geometry-utils.js';
import {
  surfaceReliefAngle,
  flattenSingleFaceCube,
  exteriorCubeFaces
} from '../../../src/utils/shape/surface-relief.js';
import { buildElementGeometry } from '../../../src/render/scene-geometry.js';
import { encodeNativeJson } from '../../../src/model/formats/native-json.js';
import { JavaBlockVersion } from '../../../src/common/core/java-block-version.js';

// Compare the complete rendered vertex records (position, winding/normal and
// UV), rather than only checking that the normal-axis dimension became zero.
const axes = { north: 2, south: 2, west: 0, east: 0, up: 1, down: 1 };
for (const [face, axis] of Object.entries(axes))
  for (let signs = 0; signs < 8; signs++) {
    for (const uvMode of ['box', 'face'])
      for (const mirrorUv of [false, true]) {
        const cube = new Cube({
          uid: 'surface',
          position: [-3, 2, 7],
          size: [3.2, 4.7, 5.3].map((v, i) => (signs & (1 << i) ? -v : v)),
          pivot: [2, -4, 1],
          rotation: [0, 22.5, 0],
          rescale: true,
          inflate: 0.2,
          uvMode,
          mirrorUv,
          uv: [4, 7],
          uvScale: 0.75,
          faces: { ...exteriorCubeFaces([face]), [face]: { texture: 'skin', uv: [2, 5, 8, 11], rotation: 90 } }
        });
        const flat = flattenSingleFaceCube(new Cube(structuredClone(cube)));
        assert.equal(flat.size[axis], 0, 'single visible faces collapse onto their directed plane');
        const geometry = (item) => {
          const project = new CubeBricksProject({ formatId: 'bedrock_entity', elements: [item] });
          return buildElementGeometry(project, project.elements, new Set()).faces[0];
        };
        const before = geometry(cube),
          after = geometry(flat);
        assert.equal(after.vertices.length, before.vertices.length);
        after.vertices.forEach((value, index) =>
          assert.ok(
            Math.abs(value - before.vertices[index]) < 1e-7,
            `${face}/${signs}/${uvMode}/${mirrorUv}: flattening preserves every rendered position, normal and UV`
          )
        );
        const serialized = JSON.stringify(flat);
        assert.equal(JSON.stringify(flattenSingleFaceCube(flat)), serialized, 'surface conversion is idempotent');
      }
  }
for (const faces of [null, exteriorCubeFaces(['up', 'down']), exteriorCubeFaces([])]) {
  const cube = new Cube({ size: [-2, 4, 6], faces }),
    before = JSON.stringify(cube);
  assert.equal(
    JSON.stringify(flattenSingleFaceCube(cube)),
    before,
    'ordinary, double-sided and fully hidden Cubes keep their geometry'
  );
}

for (const formatId of ['bedrock_entity', 'modded_entity', 'java_block_item'])
  for (const shapeType of ['polygon_prism', 'dodecahedron', 'truncated_icosahedron']) {
    const shape = new Shape({ shapeType, parameters: { preventZFighting: true } });
    const project = new CubeBricksProject({
      formatId,
      formatData: { javaBlockVersion: JavaBlockVersion.UNRESTRICTED },
      elements: [shape]
    });
    const owner = project.getNode(shape.uid),
      cubes = owner.toCubes(project);
    assert.ok(
      cubes.every((cube) => cube.size.some((value) => value === 0)),
      `${formatId}/${shapeType}: format constraints keep a zero dimension`
    );
    const bb = exportBlockbench(project),
      imported = importBlockbench(bb);
    assert.ok(
      imported.elements.every((cube) => cube.size.some((value) => Math.abs(value) < 1e-7)),
      `${formatId}: BBModel round trip keeps surfaces flat`
    );
    if (formatId !== 'modded_entity') {
      const native = encodeNativeJson(bb, [], formatId, project.formatData);
      const nativeCubes =
        formatId === 'bedrock_entity'
          ? native['minecraft:geometry'].flatMap((geometry) => geometry.bones.flatMap((bone) => bone.cubes || []))
          : native.elements;
      assert.ok(nativeCubes.length > 0);
      assert.ok(
        nativeCubes.every((cube) =>
          cube.size
            ? cube.size.some((value) => value === 0)
            : cube.from.some((value, axis) => Math.abs(value - cube.to[axis]) < 1e-7)
        ),
        'native model export retains zero-thickness Cubes'
      );
    }
    assert.ok(
      bakeProceduralShape(project, shape.uid).cubes.every((cube) => cube.size.some((value) => Math.abs(value) < 1e-7)),
      'manual baking retains zero thickness'
    );
  }

const near = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-7, `${message}: ${a} / ${b}`);
const world = (cube, local) =>
  rotateVector(
    local.map((value, axis) => value - cube.pivot[axis]),
    cube.rotation
  ).map((value, axis) => value + cube.pivot[axis]);
const cubePoint = (cube, x, y, z) =>
  world(
    cube,
    cube.position.map((value, axis) => value + cube.size[axis] * [x, y, z][axis])
  );
const visible = (cube) => Object.keys(cube.faces).filter((name) => !isCubeFaceCulled(cube.faces[name]));
const sides = 8,
  radius = 4,
  height = 8;
const prism = new Shape({ shapeType: 'polygon_prism', parameters: { sides, radius, height } });
assert.equal(prism.parameters.preventZFighting, true);
assert.equal(prism.toBaseCubes().length, sides * 3, 'new prisms default to independent surface Cubes');
prism.parameters.preventZFighting = false;
assert.equal(prism.toBaseCubes().length, sides / 2, 'legacy opposite-edge merging remains the default');
assert.ok(prism.toBaseCubes().every((cube) => visible(cube).sort().join() === 'down,north,south,up'));
prism.parameters.preventZFighting = true;
for (const angle of [0, 0.005, 0.1, 2, 15, 30, 45]) {
  prism.parameters.inwardAngle = angle;
  const cubes = prism.toBaseCubes();
  assert.equal(cubes.length, sides * 3, 'each edge has independent side, top and bottom surface Cubes');
  const apothem = radius * Math.cos(Math.PI / sides);
  for (let i = 0; i < sides; i++) {
    const [side, top, bottom] = cubes.slice(i * 3, i * 3 + 3);
    assert.deepEqual(visible(side), ['south']);
    assert.deepEqual(visible(top), ['up']);
    assert.deepEqual(visible(bottom), ['down']);
    near(side.rotation[0], 0, 'side wall has no cap inclination');
    near(side.rotation[2], 0, 'side wall stays upright');
    for (const x of [0, 1])
      for (const y of [0, 1]) {
        const point = cubePoint(side, x, y, 1);
        near(point[1], y * height, 'both ends of the side wall keep their original height');
        near(Math.hypot(point[0], point[2]), radius, 'all side-wall corner vertices keep the polygon silhouette');
        const cap = y ? top : bottom,
          capPoint = cubePoint(cap, x, y, 1);
        point.forEach((value, axis) => near(capPoint[axis], value, 'cap rim meets the upright side wall exactly'));
      }
    const topInner = cubePoint(top, 0.5, 1, 0),
      bottomInner = cubePoint(bottom, 0.5, 0, 0);
    near(Math.hypot(topInner[0], topInner[2]), 0, 'top strips reach the projected geometric centre');
    near(Math.hypot(bottomInner[0], bottomInner[2]), 0, 'bottom strips reach the projected geometric centre');
    near(
      topInner[1],
      height - apothem * Math.tan((angle * Math.PI) / 180),
      'top cap slopes downward toward the centre'
    );
    near(bottomInner[1], apothem * Math.tan((angle * Math.PI) / 180), 'bottom cap slopes upward toward the centre');
    for (const x of [0, 0.5, 1])
      for (const z of [0, 0.5, 1]) {
        const upper = cubePoint(top, x, 1, z),
          lower = cubePoint(bottom, x, 0, z);
        near(upper[0], lower[0], 'top and bottom have matching horizontal coverage');
        near(upper[2], lower[2], 'top and bottom have matching horizontal coverage');
        near(upper[1] + lower[1], height, 'top and bottom surfaces mirror about the mid-height plane');
      }
  }
}
prism.parameters.innerRadiusEnabled = true;
const hollowCubes = prism.toBaseCubes();
assert.equal(hollowCubes.length, sides * 4, 'hollow prisms also have independent inner walls');
for (let i = 0; i < sides; i++) {
  const [side, top, bottom, inner] = hollowCubes.slice(i * 4, i * 4 + 4);
  assert.deepEqual(visible(inner), ['north']);
  assert.deepEqual(inner.rotation, side.rotation, 'inner and outer walls remain vertical');
  for (const [cap, y] of [
    [top, 1],
    [bottom, 0]
  ]) {
    const capPoint = cubePoint(cap, 0.5, y, 0),
      wallPoint = cubePoint(inner, 0.5, y, 0);
    capPoint.forEach((value, axis) => near(wallPoint[axis], value, 'inner wall meets the independently sloped cap'));
  }
}
prism.parameters.height = 0.01;
prism.parameters.innerRadiusEnabled = false;
prism.parameters.inwardAngle = 45;
const shallow = prism.toBaseCubes();
assert.ok(
  cubePoint(shallow[1], 0.5, 1, 0)[1] >= cubePoint(shallow[2], 0.5, 0, 0)[1] - 1e-8,
  'effective cap tilt is limited by the height of a very shallow prism'
);
prism.parameters.height = height;
prism.parameters.inwardAngle = 0.1;
for (const hollow of [false, true]) {
  prism.parameters.innerRadiusEnabled = hollow;
  const project = new CubeBricksProject({ formatId: 'bedrock_entity', elements: [prism], outliner: [prism.uid] });
  const expectedCount = sides * (hollow ? 4 : 3),
    restored = new CubeBricksProject(JSON.parse(project.serialize()));
  assert.equal(
    restored.getNode(prism.uid).toCubes().length,
    expectedCount,
    'prism surface decomposition survives saving'
  );
  const bb = exportBlockbench(project),
    imported = importBlockbench(bb);
  assert.equal(bb.elements.length, expectedCount);
  assert.equal(imported.elements.length, expectedCount);
  assert.ok(
    imported.elements.every((cube) => visible(cube).length === 1),
    'prism export keeps every exterior surface independent'
  );
  const baked = bakeProceduralShape(project, prism.uid);
  assert.equal(baked.cubes.length, expectedCount);
  assert.ok(
    baked.cubes.every((cube) => visible(cube).length === 1),
    'prism baking preserves independent cap and wall culling'
  );
}

for (const [type, faces, oldCount, newCount] of [
  ['dodecahedron', DODECAHEDRON_UNIT_FACES, 60, 60],
  ['truncated_icosahedron', TRUNCATED_ICOSAHEDRON_UNIT_FACES, 120, 180]
]) {
  const shape = new Shape({ shapeType: type, parameters: { radius } });
  assert.equal(shape.parameters.preventZFighting, true);
  assert.equal(shape.toBaseCubes().length, newCount, 'new polyhedra default to surface relief');
  shape.parameters.preventZFighting = false;
  assert.equal(shape.toBaseCubes().length, oldCount);
  assert.ok(
    shape.toBaseCubes().every((cube) => visible(cube).join() === 'up'),
    'only outside polygon faces are emitted'
  );
  Object.assign(shape.parameters, { preventZFighting: true, inwardAngle: 0.1 });
  const cubes = shape.toBaseCubes();
  assert.equal(cubes.length, newCount);
  for (const angle of [0, 0.1, 15, 30, 45]) {
    shape.parameters.inwardAngle = angle;
    const tilted = shape.toBaseCubes();
    let panelIndex = 0;
    for (const face of faces) {
      const centre = [0, 1, 2].map(
        (axis) => face.vertices.reduce((sum, point) => sum + point[axis] * radius, 0) / face.vertices.length
      );
      for (let edge = 0; edge < face.vertices.length; edge++) {
        const panel = tilted[panelIndex++],
          inner = cubePoint(panel, 0.5, 1, 1);
        const depth = inner.reduce((sum, value, axis) => sum + (value - centre[axis]) * face.normal[axis], 0);
        const projected = inner.map((value, axis) => value - depth * face.normal[axis]);
        projected.forEach((value, axis) =>
          near(value, centre[axis], `${type}/${angle}: inclined panels still reach their polygon's projected centre`)
        );
        const start = face.vertices[edge],
          end = face.vertices[(edge + 1) % face.vertices.length];
        const midpoint = start.map((value, axis) => ((value + end[axis]) * radius) / 2);
        near(
          panel.size[2] * Math.cos((angle * Math.PI) / 180),
          Math.hypot(...centre.map((value, axis) => value - midpoint[axis])),
          'panel length compensates the complete cosine loss'
        );
      }
    }
  }
  shape.parameters.inwardAngle = 0.1;
  shape.subdivisionEdits[0] = {
    faces: Object.fromEntries(
      ['north', 'south', 'east', 'west', 'up', 'down'].map((name) => [name, { texture: 'skin', uv: [0, 0, 1, 1] }])
    )
  };
  assert.deepEqual(visible(shape.toCubes()[0]), ['up'], 'legacy all-face UV edits cannot restore internal faces');
  assert.equal(shape.toCubes()[0].faces.up.texture, 'skin', 'existing exterior UV edits are retained');
  let index = 0;
  for (const face of faces)
    for (let edge = 0; edge < face.vertices.length; edge++) {
      const cube = cubes[index++],
        first = cubePoint(cube, 0, 1, 0),
        second = cubePoint(cube, 1, 1, 0);
      const expected = [face.vertices[edge], face.vertices[(edge + 1) % face.vertices.length]].map((point) =>
        point.map((value) => value * radius)
      );
      for (const point of [first, second])
        assert.ok(
          expected.some((endpoint) => Math.hypot(...point.map((value, axis) => value - endpoint[axis])) < 1e-7),
          'tilting preserves both endpoints of the outer polygon edge'
        );
      const normal = rotateVector([0, 1, 0], cube.rotation);
      near(
        normal.reduce((sum, value, axis) => sum + value * face.normal[axis], 0),
        Math.cos((0.1 * Math.PI) / 180),
        'outward normal uses the configured inclination'
      );
      const inner = cubePoint(cube, 0.5, 1, 1),
        outer = cubePoint(cube, 0.5, 1, 0);
      near(
        inner.reduce((sum, value, axis) => sum + (value - outer[axis]) * face.normal[axis], 0),
        -cube.size[2] * Math.sin((0.1 * Math.PI) / 180),
        'inner end moves below its source face plane'
      );
    }
  const project = new CubeBricksProject({ formatId: 'bedrock_entity', elements: [shape], outliner: [shape.uid] });
  const reloaded = new CubeBricksProject(JSON.parse(project.serialize()));
  assert.equal(reloaded.getNode(shape.uid).parameters.preventZFighting, true);
  assert.equal(reloaded.getNode(shape.uid).parameters.inwardAngle, 0.1);
  const bb = exportBlockbench(project);
  assert.equal(bb.elements.length, newCount);
  assert.ok(
    bb.elements.every((cube) => Object.values(cube.faces).every((face) => face && typeof face === 'object')),
    'Blockbench can extend every exterior and culled face without aborting the model load'
  );
  assert.ok(
    bb.elements.every((cube) => Object.values(cube.faces).filter((face) => !isCubeFaceCulled(face)).length === 1),
    'BBModel export preserves interior face culling'
  );
  const imported = importBlockbench(bb);
  assert.ok(imported.elements.every((cube) => visible(cube).length === 1));
  const baked = bakeProceduralShape(project, shape.uid);
  assert.equal(baked.cubes.length, newCount);
  assert.ok(
    baked.cubes.every((cube) => visible(cube).length === 1),
    'manual baking retains only exterior surfaces'
  );
}
assert.equal(surfaceReliefAngle({ preventZFighting: true, inwardAngle: -1 }), 0);
assert.equal(surfaceReliefAngle({ preventZFighting: true, inwardAngle: 90 }), 45);
assert.equal(surfaceReliefAngle({ preventZFighting: true, inwardAngle: 'invalid' }), 0.1);
console.log(
  'Shape surface relief: independent prism surfaces, upright walls, mirrored caps, fixed rims, closed centres, hollow-wall joins, inward normals, persistence, baking and BBModel culling passed.'
);
