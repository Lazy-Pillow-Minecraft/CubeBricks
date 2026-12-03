import assert from 'node:assert/strict';
import {
  Cube,
  Group,
  Shape,
  CubeBricksProject,
  addModifier,
  buildModifierRenderInstances
} from '../../../src/model.js';
import { shapeRegistry } from '../../../src/shapes/builtins.js';
import { buildElementGeometry } from '../../../src/render/scene-geometry.js';
import { WebGLSceneRenderer } from '../../../src/render/webgl-renderer.js';
import { applyGroupTransforms, rotatePoint } from '../../../src/common/core/geometry-utils.js';
import { cubeContainsPoint } from '../../../src/common/core/vertex-intersections.js';

const key = (point) => point.map((value) => Math.round(value * 1e5)).join(',');
const samePoints = (actual, expected, message) =>
  assert.deepEqual(new Set(actual.map(key)), new Set(expected.map(key)), message);
function rendererFor(project) {
  const geometry = buildElementGeometry(project, project.elements, new Set());
  return Object.assign(Object.create(WebGLSceneRenderer.prototype), {
    lastOwnerPoints: geometry.ownerPoints,
    staticCache: geometry,
    selectedCache: null,
    paintExplodeOffsets: new Map(),
    mirrorCache: { project, instances: buildModifierRenderInstances(project) }
  });
}

for (const [type, count] of [
  ['polygon_prism', 16],
  ['dodecahedron', 20],
  ['truncated_icosahedron', 60]
]) {
  for (const relief of [false, true])
    for (const mirrored of [false, true]) {
      const source = new Shape({
        shapeType: type,
        origin: [3, -2, 7],
        pivot: [-1, 4, 2],
        rotation: [13, -21, 37],
        geometryMirrorX: mirrored,
        parameters: { preventZFighting: relief, inwardAngle: 8 }
      });
      const inner = new Group({ uid: 'inner', pivot: [5, -3, 2], rotation: [22, 19, -15], children: [source.uid] });
      const outer = new Group({ uid: 'outer', pivot: [-2, 6, 1], rotation: [-7, 31, 12], children: [inner.uid] });
      const project = new CubeBricksProject({
        formatId: 'bedrock_entity',
        elements: [source],
        groups: [inner, outer],
        outliner: [outer.uid]
      });
      const owner = project.getNode(source.uid),
        renderer = rendererFor(project);
      const local = owner.getSnapVertices(project);
      assert.equal(local.length, count, `${type}: abstract topology is independent of the Cube decomposition`);
      assert.equal(new Set(local.map(key)).size, count, 'abstract vertices have no duplicates');
      const expected = local.map((point) =>
        applyGroupTransforms(
          rotatePoint(
            point.map((value, axis) => (axis === 0 && mirrored ? -value : value) + owner.origin[axis]),
            owner.pivot,
            owner.rotation
          ),
          project.getGroupChain(owner.uid)
        )
      );
      const snap = renderer.getWorldVertices(project, owner.uid, { snap: true }).map((entry) => entry.point);
      samePoints(snap, expected, 'abstract vertices follow owner pivot, pose, handedness and both parent groups');
      samePoints(
        renderer.getWorldVertices(project, outer.uid, { snap: true }).map((entry) => entry.point),
        expected,
        'group snapping delegates to child Shape hooks'
      );
      const raw = renderer.getWorldVertices(project, owner.uid).map((entry) => entry.point);
      assert.ok(raw.length >= count, 'geometry/bounds queries retain the real panel corners');
      for (const point of expected)
        assert.ok(
          renderer.staticCache.cubePoints.get(owner.uid).some((corners) => cubeContainsPoint(corners, point)),
          `${type}/${relief}/${mirrored}: ideal corner lies on a rendered panel`
        );
      const cached = renderer.getShapeSnapWorldPoints(project, owner.uid);
      assert.equal(
        renderer.getShapeSnapWorldPoints(project, owner.uid),
        cached,
        'camera-only frames reuse transformed snap vertices'
      );
      owner.origin[0] += 2;
      renderer.staticCache = buildElementGeometry(project, project.elements, new Set());
      renderer.lastOwnerPoints = renderer.staticCache.ownerPoints;
      assert.notEqual(
        renderer.getShapeSnapWorldPoints(project, owner.uid),
        cached,
        'geometry edits invalidate snap coordinates'
      );

      addModifier(owner, 'element_copy', {}, project).nodes[0].position = [14, 1, -3];
      addModifier(
        project.getNode(outer.uid),
        'symmetry',
        {
          mode: 'axes',
          axes: { x: true, y: false, z: false },
          anchor: { position: [0, 0, 0], rotation: [12, 23, 7] },
          ignoreDuplicateCubes: false
        },
        project
      );
      renderer.mirrorCache.instances = buildModifierRenderInstances(project);
      const abstract = renderer.getShapeSnapWorldPoints(project, owner.uid);
      const generated = renderer.getGeneratedWorldVertices(owner.uid, { snap: true, project });
      assert.ok(generated.length >= count, 'generated instances expose their abstract vertices');
      for (const instance of renderer.mirrorCache.instances.filter((entry) => entry.sourceUids.includes(owner.uid))) {
        samePoints(
          generated.filter((entry) => entry.instanceKey === instance.key).map((entry) => entry.point),
          abstract.map((point) => renderer.paintExplodeInstancePoint(instance, owner.uid, point)),
          'copy and symmetry use the same instance transform as rendered geometry'
        );
      }
      const instance = renderer.mirrorCache.instances[0];
      instance.cubeIndices = { [owner.uid]: [0] };
      renderer.mirrorCache.instances = [instance];
      const firstPanel = renderer.staticCache.cubePoints.get(owner.uid)[0];
      const retained = abstract.filter((point) => cubeContainsPoint(firstPanel, point));
      assert.ok(retained.length >= 2, 'the surviving panel retains at least its two abstract edge endpoints');
      samePoints(
        renderer.getGeneratedWorldVertices(owner.uid, { snap: true, project }).map((entry) => entry.point),
        retained.map((point) => renderer.paintExplodeInstancePoint(instance, owner.uid, point)),
        'partially deduplicated instances do not expose vertices from removed panels'
      );

      // Subdivision editing uses temporary Cube nodes, which intentionally have
      // no abstract-vertex hook even though they retain a procedural owner UID.
      const panel = owner.toCubes(project)[0];
      project.elements.push(panel);
      const subdivisionRenderer = rendererFor(project);
      samePoints(
        subdivisionRenderer.getWorldVertices(project, panel.uid, { snap: true }).map((entry) => entry.point),
        subdivisionRenderer.getWorldVertices(project, panel.uid).map((entry) => entry.point),
        'subdivision editing retains actual Cube corners'
      );
      owner.visible = false;
      renderer.lastOwnerPoints = buildElementGeometry(project, [owner], new Set()).ownerPoints;
      assert.deepEqual(
        renderer.getWorldVertices(project, owner.uid, { snap: true }),
        [],
        'hidden Shapes cannot introduce phantom snap markers'
      );
    }
}

const hollow = new Shape({
  shapeType: 'polygon_prism',
  parameters: { sides: 7, innerRadiusEnabled: true, preventZFighting: true, inwardAngle: 5 }
});
assert.equal(hollow.getSnapVertices().length, 28, 'hollow prisms include both inner and outer rim corners');
const hollowProject = new CubeBricksProject({ formatId: 'bedrock_entity', elements: [hollow] });
const hollowRenderer = rendererFor(hollowProject),
  hollowOwner = hollowProject.getNode(hollow.uid);
assert.ok(
  hollowRenderer
    .getWorldVertices(hollowProject, hollowOwner.uid, { snap: true })
    .every((entry) =>
      hollowRenderer.staticCache.cubePoints
        .get(hollowOwner.uid)
        .some((corners) => cubeContainsPoint(corners, entry.point))
    ),
  'inner abstract corners follow the sloping cap/inner-wall joins'
);

const definition = { id: 'snap_test_pack', label: 'Snap hook test', generate: () => [{ size: [2, 3, 4] }] };
assert.throws(() => shapeRegistry.register({ ...definition, getSnapVertices: [] }), /snap vertex hook/);
let calls = 0;
const points = [
  [0, 0, 0],
  [1, 2, 3]
];
shapeRegistry.register(
  {
    ...definition,
    getSnapVertices: () => {
      calls++;
      return points;
    }
  },
  { external: true }
);
try {
  const shape = new Shape({ shapeType: definition.id });
  const project = new CubeBricksProject({ elements: [shape] }),
    renderer = rendererFor(project);
  const owner = project.getNode(shape.uid);
  assert.equal(
    renderer.getWorldVertices(project, shape.uid, { snap: true }).length,
    2,
    'external packs can define their own snap topology'
  );
  renderer.getWorldVertices(project, shape.uid, { snap: true });
  assert.equal(calls, 1, 'pack hooks are not evaluated on every camera frame');
  owner.getSnapVertices()[0][0] = 500;
  assert.equal(points[0][0], 0, 'hook output is copied before consumers edit it');
  assert.equal(renderer.getWorldVertices(project, shape.uid).length, 8, 'abstract hooks do not change geometry bounds');
} finally {
  shapeRegistry.removeExternal();
}
for (const result of [null, [], [[NaN, 0, 0]], [[1, 2]]]) {
  shapeRegistry.register({ ...definition, getSnapVertices: () => result }, { external: true });
  const warn = console.warn,
    warnings = [];
  console.warn = (...args) => warnings.push(args);
  try {
    const shape = new Shape({ shapeType: definition.id }),
      project = new CubeBricksProject({ elements: [shape] });
    const renderer = rendererFor(project);
    assert.equal(
      renderer.getWorldVertices(project, shape.uid, { snap: true }).length,
      Array.isArray(result) && !result.length ? 0 : 8,
      'null/invalid hooks fall back to mesh vertices; an explicit empty array suppresses vertex markers'
    );
  } finally {
    console.warn = warn;
    shapeRegistry.removeExternal();
  }
}
const cube = new Cube({ size: [2, 3, 4] }),
  project = new CubeBricksProject({ elements: [cube] });
assert.equal(
  rendererFor(project).getWorldVertices(project, cube.uid, { snap: true }).length,
  8,
  'ordinary Cube snapping is unchanged'
);
console.log(
  'Shape snapping: abstract topology, transforms, symmetry/copy instances, cache invalidation, subdivision, visibility and external hook fallback passed.'
);
