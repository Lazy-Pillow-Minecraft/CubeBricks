import assert from 'node:assert/strict';
import { Cube, Group, Locator, Shape, CubeBricksProject } from '../../../src/model.js';
import {
  convertProjectType,
  duplicateProjectData,
  projectConversionFormats
} from '../../../src/project/project-transforms.js';
import { getBlockbenchBoxUv } from '../../../src/common/core/geometry-utils.js';

const cube = new Cube({
  name: 'part',
  size: [4, 2, 3],
  position: [0, 0, 0],
  rotation: [0, 45, 0],
  uvMode: 'box',
  faces: { north: { texture: '#old' } }
});
const locator = new Locator({ name: 'point' }),
  group = new Group({ name: 'root', children: [cube.uid, locator.uid] });
const source = new CubeBricksProject({
  name: 'Source',
  formatId: 'bedrock_entity',
  elements: [cube, locator],
  groups: [group],
  outliner: [group.uid],
  animations: [
    {
      uid: 'clip',
      name: 'walk',
      fps: 24,
      length: 24,
      tracks: {
        [group.uid]: {
          position: [
            { frame: 0, value: [0, 0, 0] },
            { frame: 24, value: ['math.sin(q.anim_time)', 2, 3] }
          ]
        }
      }
    }
  ],
  molangVariables: [{ uid: 'variable', name: 'custom', field: 'variable.custom', value: '2', description: 'Preview' }]
});
const stable = (project) => {
  const data = JSON.parse(project.serialize());
  delete data.meta.modifiedAt;
  return JSON.stringify(data);
};
const original = stable(source);
const asset = {
  _uid: 'old',
  uuid: 'old',
  id: 'old',
  source: 'data:image/png;base64,AAAA',
  externalFile: { path: 'original.png' },
  activeLayerUid: 'top',
  layers: [
    { uid: 'base', source: 'data:image/png;base64,AAAA' },
    { uid: 'top', parentUid: 'base', maskLayerUid: 'base', source: 'data:image/png;base64,AAAA' }
  ],
  animation: { frames: [{ uid: 'frame', layerUids: ['top'], paintLayerUid: 'top', visibility: { top: true } }] }
};
const copy = duplicateProjectData(
  { project: source, textureAssets: [asset], textureGroups: [{ id: 'group' }] },
  'Source_copy'
);
assert.notEqual(copy.project.projectUuid, source.projectUuid);
assert.equal(copy.project.name, 'Source_copy');
assert.deepEqual(copy.project.animations, source.animations);
assert.deepEqual(copy.project.molangVariables, source.molangVariables);
assert.notEqual(copy.textureAssets[0].uuid, asset.uuid);
assert.equal(copy.project.getNode(cube.uid).faces.north.texture, '#' + copy.textureAssets[0].id);
const layers = copy.textureAssets[0].layers;
assert.notEqual(layers[0].uid, 'base');
assert.notEqual(layers[1].uid, 'top');
assert.equal(layers[1].maskLayerUid, layers[0].uid);
assert.equal(layers[1].parentUid, layers[0].uid);
assert.equal(copy.textureAssets[0].activeLayerUid, layers[1].uid);
assert.deepEqual(copy.textureAssets[0].animation.frames[0].layerUids, [layers[1].uid]);
assert.equal(copy.textureAssets[0].animation.frames[0].visibility[layers[1].uid], true);
assert.equal(copy.textureAssets[0].externalFile, null);
copy.project.getNode(cube.uid).position[0] = 9;
copy.project.animations[0].tracks[group.uid].position[1].value[1] = 9;
layers[0].source = 'changed';
copy.textureGroups[0].id = 'changed';
assert.equal(stable(source), original);
assert.equal(asset.layers[0].source, 'data:image/png;base64,AAAA');
const java = convertProjectType(source, 'java_block_item');
assert.equal(java.projectUuid, source.projectUuid);
assert.equal(java.modelType, 'java_block');
assert.equal(java.uvMode, 'face');
assert.equal(java.getNode(locator.uid), null);
assert.equal(java.getNode(cube.uid).autoUv, false);
for (const name of ['north', 'south', 'east', 'west', 'up', 'down'])
  assert.deepEqual(java.getNode(cube.uid).faces[name].uv, getBlockbenchBoxUv(source.getNode(cube.uid), name));
const modded = convertProjectType(source, 'modded_entity');
assert.deepEqual(modded.getNode(cube.uid).rotation, [0, 0, 0]);
assert.deepEqual(modded.getParentGroup(cube.uid).rotation, [0, 45, 0]);
assert.equal(modded.getNode(cube.uid).uvMode, 'box');
const procedural = new Shape({ shapeType: 'polygon_prism' }),
  shapeProject = new CubeBricksProject({
    formatId: 'bedrock_entity',
    elements: [procedural],
    outliner: [procedural.uid]
  });
const skin = convertProjectType(shapeProject, 'minecraft_skin');
assert.ok(skin.elements.length > 0);
assert.ok(skin.elements.every((element) => element.type === 'cube'));
for (const format of projectConversionFormats()) {
  const converted = convertProjectType(source, format.id);
  assert.equal(converted.formatId, format.id);
  assert.equal(converted.projectUuid, source.projectUuid);
  assert.doesNotThrow(() => new CubeBricksProject(JSON.parse(converted.serialize())));
}
const image = convertProjectType(source, 'image');
assert.equal(image.elements.length, 0);
assert.equal(image.groups.length, 0);
assert.equal(image.animations.length, 0);
const particle = convertProjectType(source, 'bedrock_particle');
assert.equal(particle.elements.length, 0);
assert.ok(particle.formatData.particleEditor);
assert.throws(() => convertProjectType(source, 'generic_model'), /unavailable/);
assert.equal(stable(source), original);
console.log(
  'Project transforms: independent texture/layer references, geometry/UV conversion, rotation groups and project identity passed.'
);
