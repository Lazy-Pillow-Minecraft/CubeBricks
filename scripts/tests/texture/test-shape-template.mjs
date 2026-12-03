import assert from 'node:assert/strict';
import { Cube, Shape, CubeBricksProject, exportBlockbench, transformCubeFromWorld } from '../../../src/model.js';
import { getBlockbenchBoxUv } from '../../../src/common/core/geometry-utils.js';
import { templateOutlineMask, remapTemplateEdges } from '../../../src/common/core/template-edges.js';
import { foldJavaCubeRotation } from '../../../src/utils/math/cube-quarter-turn.js';
import { buildElementGeometry } from '../../../src/render/scene-geometry.js';
import { preserveSurfaceTextureEdits } from '../../../src/utils/shape/surface-relief.js';
import { createTextureFaceDropController } from '../../../src/texture/uv/face-drop-controller.js';

assert.equal(templateOutlineMask(undefined, [0, 0, 1, 1]), null);
assert.equal(templateOutlineMask([[0, 3]], [0, 0, 1, 1]), null, 'a diagonal is not a rectangle edge');
assert.equal(templateOutlineMask([], [0, 0, 1, 1]), 0);
for (const [rotation, bit] of [
  [0, 1],
  [90, 8],
  [180, 4],
  [270, 2]
]) {
  assert.equal(templateOutlineMask([[0, 1]], [0, 0, 1, 1], rotation), bit, 'outline follows UV rotation');
}
assert.equal(templateOutlineMask([[0, 1]], [1, 1, 0, 0]), 4, 'reversed box UVs map geometric top onto image bottom');
assert.deepEqual(remapTemplateEdges([[0, 1]], [1, 0, 3, 2]), [[1, 0]]);

for (const type of ['polygon_prism', 'dodecahedron', 'truncated_icosahedron']) {
  const shape = new Shape({ shapeType: type });
  assert.equal(shape.parameters.preventZFighting, true, 'new surface Shapes enable Z-fighting correction');
  assert.equal(shape.preserveSubdivisionEdits, false, 'untextured Shapes retain the editable preservation default');
  const project = new CubeBricksProject({ formatId: 'bedrock_entity', elements: [shape] }),
    owner = project.getNode(shape.uid);
  const cube = owner.toCubes(project)[0],
    name = type === 'polygon_prism' ? 'south' : 'up';
  let previous;
  const noop = () => {};
  const controller = createTextureFaceDropController({
    state: { project },
    CUBE_FACE_NAMES: [name],
    getSelectionExpansion: () => ({ elementUids: [], elementSet: new Set() }),
    snapshot: () => {
      previous = JSON.parse(project.serialize());
    },
    ensureCubeFaceRecord: (cube, name) => (cube.faces[name] ||= {}),
    persistGeneratedPaintCube: noop,
    markDirty: noop,
    uvPreviewController: {},
    uvEditorController: {},
    invalidateAllRenderGeometry: noop,
    renderTextureList: noop,
    renderOutliner: noop,
    renderInspector: noop,
    renderScene: noop,
    updateTextureStageTransform: noop,
    toast: noop
  });
  assert.equal(controller.applyTextureAssetToFace({ uuid: 'texture' }, { uid: owner.uid, cube, faceName: name }), true);
  assert.equal(
    owner.preserveSubdivisionEdits,
    true,
    'dropping a texture onto a generated face preserves future UV patches'
  );
  assert.equal(
    new CubeBricksProject(previous).getNode(owner.uid).preserveSubdivisionEdits,
    false,
    'assignment snapshot precedes automatically enabling preservation'
  );
  const restored = new CubeBricksProject(JSON.parse(project.serialize())).getNode(owner.uid);
  assert.equal(restored.preserveSubdivisionEdits, true);
  const disabled = new Shape({ shapeType: type, parameters: { preventZFighting: false } });
  assert.equal(disabled.parameters.preventZFighting, false, 'an explicitly disabled correction remains disabled');
  const legacy = new Shape({
    shapeType: type,
    subdivisionEdits: { 0: { faces: { up: { texture: 'old', uv: [1, 2, 3, 4] } } } }
  });
  assert.equal(
    legacy.parameters.preventZFighting,
    false,
    'legacy UV patches without a relief setting retain their original Cube indexing'
  );
}
const unrelated = { shapeType: 'other', preserveSubdivisionEdits: false };
preserveSurfaceTextureEdits(unrelated);
assert.equal(
  unrelated.preserveSubdivisionEdits,
  false,
  'other procedural Shape types keep their preservation behavior'
);

for (const [type, sides] of [['polygon_prism', 8], ['polygon_prism', 7], ['dodecahedron'], ['truncated_icosahedron']]) {
  for (const relief of [false, true])
    for (const mirrored of [false, true]) {
      const owner = new Shape({
        shapeType: type,
        geometryMirrorX: mirrored,
        parameters: { sides, preventZFighting: relief, inwardAngle: 30 }
      });
      for (const cube of owner.toCubes()) {
        for (const [name, face] of Object.entries(cube.faces)) {
          if (!face) continue;
          if (['north', 'south'].includes(name))
            assert.equal(face.templateEdges, undefined, 'prism side walls retain complete rectangle outlines');
          else {
            assert.ok(
              face.templateEdges.length >= 1 && face.templateEdges.length <= 2,
              'polygon panels outline only one or two exterior edges'
            );
            const mask = templateOutlineMask(face.templateEdges, getBlockbenchBoxUv(cube, name));
            assert.notEqual(mask, null);
            assert.notEqual(mask, 15, 'internal joining edges never receive complete rectangle outlines');
          }
        }
      }
      const before = owner.toCubes()[0];
      owner.subdivisionEdits[0] = {
        faces: Object.fromEntries(
          Object.entries(before.faces).map(([name, face]) => [
            name,
            face ? { texture: 'skin', uv: [8, 8, 0, 0], rotation: 90 } : null
          ])
        )
      };
      assert.deepEqual(
        owner.toCubes()[0].faces,
        Object.fromEntries(
          Object.entries(before.faces).map(([name, face]) => [
            name,
            face
              ? {
                  texture: 'skin',
                  uv: [8, 8, 0, 0],
                  rotation: 90,
                  ...(face.templateEdges ? { templateEdges: face.templateEdges } : {})
                }
              : null
          ])
        ),
        'legacy subdivision face patches retain generator topology and user UV changes'
      );
      const project = new CubeBricksProject({ formatId: 'bedrock_entity', elements: [owner] });
      assert.ok(
        exportBlockbench(project).elements.every((cube) =>
          Object.values(cube.faces).every((face) => !face?.templateEdges)
        ),
        'template metadata stays out of exported BBModel faces'
      );
    }
}

// After a geometric reflection/quarter turn, the tagged edge must still be
// the same edge in world space, regardless of its new face name or slot order.
const edgePoints = (cube) => {
  const project = new CubeBricksProject({ elements: [cube] });
  const geometry = buildElementGeometry(project, project.elements, new Set());
  return geometry.faces.flatMap((face) =>
    (cube.faces[face.faceName]?.templateEdges || []).map((edge) => edge.map((slot) => face.quad[slot]))
  );
};
const key = (point) => point.map((value) => Math.round(value * 1e5)).join(',');
const edgeKeys = (edges) => edges.map((edge) => edge.map(key).sort().join('|')).sort();
for (const faceName of ['up', 'down', 'north', 'south', 'east', 'west']) {
  const source = new Cube({
    position: [-2, 0, -3],
    size: [4, 5, 6],
    pivot: [1, -1, 2],
    rotation: [90, 0, 0],
    faces: { [faceName]: { templateEdges: [[0, 1]], uv: [8, 5, 0, 0], rotation: 90 } }
  });
  const before = edgePoints(source);
  const folded = new Cube(structuredClone(source));
  foldJavaCubeRotation(folded);
  assert.deepEqual(
    edgeKeys(edgePoints(folded)),
    edgeKeys(before),
    'Java quarter turns preserve the tagged physical edge'
  );
  const affine = {
    matrix: [
      [-1, 0, 0],
      [0, 1, 0],
      [0, 0, 1]
    ],
    translation: [0, 0, 0]
  };
  const mirrored = transformCubeFromWorld(
    { cube: source, offset: [0, 0, 0], ownerRotation: [0, 0, 0], ownerOrigin: [0, 0, 0], chain: [] },
    affine,
    []
  );
  assert.deepEqual(
    edgeKeys(edgePoints(mirrored)),
    edgeKeys(before.map((edge) => edge.map((point) => [-point[0], point[1], point[2]]))),
    'reflection preserves the tagged physical edge'
  );
}
console.log(
  'Shape templates: polygon versus independent panels, legacy patches, UV direction, reflection, Java quarter turns and clean exports passed.'
);
