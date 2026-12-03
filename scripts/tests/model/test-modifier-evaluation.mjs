import assert from 'node:assert/strict';
import {
  Cube,
  CubeBricksProject,
  buildModifierRenderInstances,
  transformCubeFromWorld,
  transformCubeGeometryFromWorld
} from '../../../src/model.js';
import {
  evaluateModifierStack,
  modifierEvaluationOwners,
  sourceCubeEntries
} from '../../../src/model/modifier-evaluation.js';
import { affineIdentity, rotationMatrix } from '../../../src/model/transform-math.js';
import { foldJavaCubeRotation } from '../../../src/utils/math/cube-quarter-turn.js';
import { WebGLSceneRenderer } from '../../../src/render/webgl-renderer.js';

function fixture(depth) {
  const elements = Array.from(
    { length: 8 },
    (_, i) =>
      new Cube({
        uid: `cube${i}`,
        position: [2 + i / 4, 1, 3],
        size: [1, 2, 1],
        pivot: [0, 0, 0],
        rotation: [45, 0, 0],
        uvMode: 'face'
      })
  );
  const groups = Array.from({ length: depth }, (_, i) => ({
    uid: `group${i}`,
    pivot: [0, 0, 0],
    children: i ? [`group${i - 1}`] : elements.map((cube) => cube.uid),
    modifiers: [
      {
        uid: `mirror${i}`,
        type: 'symmetry',
        enabled: true,
        mode: 'axes',
        axes: { x: i % 3 === 0, y: i % 3 === 1, z: i % 3 === 2 },
        anchor: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ignoreDuplicateCubes: true
      }
    ]
  }));
  return new CubeBricksProject({ formatId: 'java_block_item', elements, groups, outliner: [groups.at(-1).uid] });
}

// A format hook must run once per layer, not once per descendant Cube and
// again for every recursively inspected prefix. Check work counts, not timing.
for (const depth of [1, 2, 4, 6, 8]) {
  const project = fixture(depth);
  const original = project.getFormatSourcePoints;
  let calls = 0;
  project.getFormatSourcePoints = function (...args) {
    calls++;
    return original.apply(this, args);
  };
  const instances = buildModifierRenderInstances(project);
  assert.equal(calls, depth, `${depth} layers adapt each modifier exactly once`);
  assert.equal(instances.length, 2 ** Math.min(depth, 3) - 1, 'repeated reflection paths share render instances');
}

// Compare the shared evaluation to the previous uncached traversal. Source
// point caching is retained, while the new stack/modifier caches are disabled.
class UncachedEvaluation extends Map {
  has(key) {
    return typeof key === 'string' && /^(adapted-modifiers|modifier-stack):/.test(key) ? false : super.has(key);
  }
}
const project = fixture(4),
  cube = project.elements[0];
const owners = modifierEvaluationOwners(project, cube);
assert.deepEqual(
  evaluateModifierStack(project, owners),
  evaluateModifierStack(project, owners, null, new UncachedEvaluation())
);
const before = buildModifierRenderInstances(project),
  bounds = project.getModifierFormatBounds({ raw: true });
cube.position[0] += 5;
project.groups[0].modifiers[0].anchor.position[0] = 1;
assert.notDeepEqual(buildModifierRenderInstances(project), before, 'the next evaluation reads changed anchors');
assert.notDeepEqual(
  project.getModifierFormatBounds({ raw: true }),
  bounds,
  'the next evaluation reads changed source bounds'
);
const rebuilt = new CubeBricksProject(JSON.parse(project.serialize()));
assert.deepEqual(
  buildModifierRenderInstances(project),
  buildModifierRenderInstances(rebuilt),
  'transient caches never change serialized model state'
);

// Bounds and rotation validation omit UV materialization, but must use exactly
// the baking geometry for signed sizes, rescale, inflation and parent frames.
const geometryFields = ['position', 'size', 'pivot', 'rotation', 'inflate', 'rescale'];
for (let signs = 0; signs < 8; signs++)
  for (const rescale of [false, true]) {
    const sourceCube = new Cube({
      position: [1, -2, 3],
      size: [2, 3, 4].map((v, axis) => ((signs >> axis) & 1 ? -v : v)),
      pivot: [3, 1, -1],
      rotation: [0, 45, 0],
      rescale,
      inflate: 0.25,
      uvMode: 'face',
      faces: Object.fromEntries(
        ['north', 'south', 'east', 'west', 'up', 'down'].map((name) => [name, { uv: [1, 2, 4, 6] }])
      )
    });
    const source = {
      cube: sourceCube,
      offset: [2, 0, -1],
      ownerRotation: [90, 0, 0],
      ownerOrigin: [1, 2, 3],
      chain: [{ pivot: [0, 4, 0], rotation: [0, 0, 90] }]
    };
    for (const matrix of [
      affineIdentity().matrix,
      [
        [-1, 0, 0],
        [0, 1, 0],
        [0, 0, 1]
      ],
      rotationMatrix([0, 90, 0])
    ]) {
      const affine = { matrix, translation: [1, -2, 3] };
      for (const strict of [false, true]) {
        const full = transformCubeFromWorld(source, affine, []);
        const light = transformCubeGeometryFromWorld(source, affine, []);
        const rules = { rotationStep: 22.5, strict };
        assert.equal(foldJavaCubeRotation(light, { ...rules, geometryOnly: true }), foldJavaCubeRotation(full, rules));
        for (const field of geometryFields)
          assert.deepEqual(light[field], full[field], `${field}: signs=${signs}, rescale=${rescale}`);
      }
    }
  }

const turn = new Cube({ rotation: [90, 45, 0] });
foldJavaCubeRotation(turn);
const expected = [...turn.rotation];
turn.rotation[0] = 999;
const next = new Cube({ rotation: [90, 45, 0] });
foldJavaCubeRotation(next);
assert.deepEqual(next.rotation, expected, 'editable rotations cannot mutate cached decompositions');

const entries = sourceCubeEntries(project, cube, new Map());
assert.equal(entries.length, 1);
let uploads = 0;
const renderer = {
  geometryRevision: 0,
  selectionRevision: 0,
  mirrorRevision: 0,
  gl: { STATIC_DRAW: 0, LINES: 1 },
  uploadBuffer: () => uploads++,
  drawBuffer: () => {}
};
project.getModifierFormatBounds = () => {
  throw Error('A fixed Java limit guide must not evaluate model bounds');
};
WebGLSceneRenderer.prototype.drawFormatLimitGuide.call(renderer, project, { mode: 'edit' }, []);
renderer.mirrorRevision++;
WebGLSceneRenderer.prototype.drawFormatLimitGuide.call(renderer, project, { mode: 'edit' }, []);
assert.equal(uploads, 1, 'the fixed Java limit box is reused after model edits');
console.log(
  'Nested modifier evaluation stays linear in format-hook calls, preserves bake geometry, and refreshes after edits.'
);
