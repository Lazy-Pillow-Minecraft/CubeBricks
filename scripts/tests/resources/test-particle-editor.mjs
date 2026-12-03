import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { CubeBricksProject } from '../../../src/model.js';
import {
  createModelProjectData,
  modelFormatRegistry,
  ModelFormatId
} from '../../../src/common/config/model-formats.js';
import {
  createParticleEditorData,
  ensureParticleEditorData,
  PARTICLE_FIELDS,
  PARTICLE_PAGES,
  particleFieldVisible,
  updateParticleField
} from '../../../src/particles/editor-data.js';

const project = new CubeBricksProject(createModelProjectData(ModelFormatId.PARTICLE));
const format = modelFormatRegistry.get(ModelFormatId.PARTICLE);
assert.equal(project.formatId, 'bedrock_particle');
assert.deepEqual(project.elements, []);
assert.deepEqual(project.groups, []);
assert.equal(format.capabilities.animation, false);
assert.equal(format.capabilities.texturePainting, false);
assert.equal(format.nativeExport, undefined);
assert.deepEqual(
  PARTICLE_PAGES.map((page) => page.id),
  ['setup', 'file', 'emitter', 'motion', 'appearance', 'texture', 'lifetime', 'events', 'variables']
);
for (const page of PARTICLE_PAGES)
  await readFile(new URL(`../../../src/assets/ui-icons/${page.icon}.svg`, import.meta.url));

const data = ensureParticleEditorData(project),
  other = createParticleEditorData();
assert.equal(data.textureSource, null);
assert.equal(data.values.texturePath, '');
assert.equal(ensureParticleEditorData(project), data, 'reading fields keeps their stable project-owned object');
updateParticleField(data, 'quickShape', 'rain');
assert.equal(data.values.shapeMode, 'box');
assert.deepEqual(data.values.direction, ['0', '-1', '0']);
assert.equal(other.values.shapeMode, 'sphere', 'defaults and other projects are independent');
updateParticleField(data, 'quickPhysics', 'ball');
assert.equal(data.values.collisionEnabled, true);
assert.equal(data.values.bounciness, '0.6');
updateParticleField(data, 'quickTiming', 'instant');
updateParticleField(data, 'quickAmount', 12);
updateParticleField(data, 'quickSpeed', 3);
updateParticleField(data, 'quickLifetime', 5);
updateParticleField(data, 'randomRotation', true);
updateParticleField(data, 'fullbright', false);
assert.equal(data.values.spawnAmount, '12');
assert.equal(data.values.speed, '3');
assert.equal(data.values.maxAge, '5');
assert.equal(data.values.initialRotation, 'math.random(0, 360)');
assert.equal(data.values.environmentLighting, true);
assert.equal(particleFieldVisible(PARTICLE_FIELDS.get('planeNormal'), data.values), false);
updateParticleField(data, 'quickShape', 'ring');
assert.equal(particleFieldVisible(PARTICLE_FIELDS.get('planeNormal'), data.values), true);
data.curves.push({
  id: 'curve_1',
  name: 'v.curve_1',
  type: 'linear',
  input: 'v.particle_age',
  range: '1',
  nodes: '0, 1'
});
const restored = new CubeBricksProject(JSON.parse(project.serialize()));
assert.deepEqual(ensureParticleEditorData(restored), data, 'all pages survive cbmodel serialization');

const malformed = {
  formatData: {
    particleEditor: {
      values: {
        shapeMode: 'unknown',
        quickAmount: Infinity,
        shapeOffset: ['1', null],
        textureSize: [32],
        collisionEnabled: 'false'
      },
      curves: [{ id: 'unsafe" id=', name: 'untrusted', type: 'unknown' }, { id: 'same' }, { id: 'same' }, null],
      events: 'bad',
      textureSource: 'https://example.com/test.png'
    }
  }
};
const repaired = ensureParticleEditorData(malformed);
assert.equal(repaired.values.shapeMode, 'sphere');
assert.equal(repaired.values.quickAmount, 4);
assert.deepEqual(repaired.values.shapeOffset, ['1', '0', '0']);
assert.deepEqual(repaired.values.textureSize, [32, 16]);
assert.equal(repaired.values.collisionEnabled, false);
assert.equal(repaired.curves.length, 3);
assert.equal(new Set(repaired.curves.map((row) => row.id)).size, 3);
assert.ok(repaired.curves.every((row) => /^[a-zA-Z0-9_-]+$/.test(row.id)));
assert.deepEqual(repaired.events, []);
assert.equal(repaired.textureSource, null);
assert.deepEqual(ensureParticleEditorData({ formatData: null }), createParticleEditorData());
console.log('Particle editor data, layout assets and project persistence tests passed.');
