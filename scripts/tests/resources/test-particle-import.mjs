import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { CubeBricksProject } from '../../../src/model.js';
import { decodeNativeJson } from '../../../src/model/formats/native-json.js';
import { ensureParticleEditorData } from '../../../src/particles/editor-data.js';
import { importParticleDocument, particleEditorDocument } from '../../../src/particles/editor-codec.js';
import { ParticleEditorPreview } from '../../../src/particles/editor-preview.js';
import nativeIo from '../../../electron/io/native-model-io.cjs';

const document = {
  format_version: '1.10.0',
  custom_root: { keep: true },
  particle_effect: {
    description: {
      identifier: 'test:imported',
      basic_render_parameters: { texture: 'textures/particle/custom', material: 'particles_blend' },
      custom_description: 7
    },
    components: {
      'minecraft:emitter_rate_steady': { spawn_rate: 10, max_particles: 50, custom_rate: true },
      'minecraft:emitter_lifetime_looping': { active_time: 5, sleep_time: 0 },
      'minecraft:emitter_shape_sphere': { radius: 2, offset: [0, 1, 0], direction: [0, 1, 0], surface_only: true },
      'minecraft:particle_initial_speed': 1,
      'minecraft:particle_motion_dynamic': { linear_acceleration: [0, -1, 0], linear_drag_coefficient: 0.1 },
      'minecraft:particle_lifetime_expression': { max_lifetime: 2 },
      'minecraft:particle_appearance_billboard': {
        size: [0.1, 0.2],
        facing_camera_mode: 'lookat_direction',
        direction: { mode: 'custom_direction', custom_direction: [0, 1, 0] },
        uv: {
          texture_width: 16,
          texture_height: 32,
          flipbook: {
            base_UV: [0, 0],
            size_UV: [16, 16],
            step_UV: [0, 16],
            frames_per_second: 4,
            max_frame: 2,
            loop: true
          }
        }
      },
      'minecraft:particle_appearance_tinting': { color: [1, 0.5, 0, 0.75] },
      'minecraft:emitter_lifetime_events': { creation_event: ['first'], timeline: { '.5': ['first'] } },
      'custom:unimplemented': { expression: 'v.keep = 2;' }
    },
    curves: {
      'variable.curve': {
        type: 'linear',
        input: 'v.particle_age',
        horizontal_range: 2,
        nodes: [0, 1],
        custom_curve: true
      }
    },
    events: { first: { expression: 'v.example = 1;', sequence: [{ expression: 'v.keep = 3;' }] } }
  }
};
const model = decodeNativeJson(document, 'sample.particle.json');
assert.equal(model.formatId, 'bedrock_particle');
assert.equal(model.name, 'sample');
const project = new CubeBricksProject(model),
  data = ensureParticleEditorData(project),
  v = data.values;
assert.equal(v.spawnRate, '10');
assert.equal(v.rateMode, 'steady');
assert.equal(v.shapeMode, 'sphere');
assert.deepEqual(v.shapeOffset, ['0', '1', '0']);
assert.equal(v.directionMode, 'custom');
assert.equal(v.motionMode, 'dynamic');
assert.deepEqual(v.acceleration, ['0', '-1', '0']);
assert.equal(v.uvMode, 'flipbook');
assert.deepEqual(v.textureSize, [16, 32]);
assert.equal(v.textureFps, 4);
assert.equal(v.facing, 'lookat_direction');
assert.equal(v.billboardDirection, 'custom');
assert.equal(v.colorAlpha, '0.75');
assert.equal(data.curves.length, 1);
assert.equal(data.events.length, 1);
assert.deepEqual(particleEditorDocument(data), document, 'import and preview retain the exact native document');
const restored = new CubeBricksProject(JSON.parse(project.serialize()));
assert.deepEqual(particleEditorDocument(ensureParticleEditorData(restored)), document);
v.spawnRate = '12';
const edited = particleEditorDocument(data);
assert.equal(edited.particle_effect.components['minecraft:emitter_rate_steady'].spawn_rate, 12);
assert.equal(edited.particle_effect.components['minecraft:emitter_rate_steady'].custom_rate, true);
assert.deepEqual(edited.particle_effect.events, document.particle_effect.events);
assert.deepEqual(
  edited.particle_effect.components['custom:unimplemented'],
  document.particle_effect.components['custom:unimplemented']
);
assert.deepEqual(document.particle_effect.components['minecraft:emitter_rate_steady'].spawn_rate, 10);

const library = JSON.parse(
  await fs.readFile(new URL('../../../src/assets/bedrock-particles/library.json', import.meta.url), 'utf8')
);
for (const native of Object.values(library.effects))
  assert.deepEqual(particleEditorDocument(ensureParticleEditorData(importParticleDocument(native))), native);
assert.throws(() => importParticleDocument({ particle_effect: { components: {} } }), /粒子文件/);
for (const identifier of ['', '  ', undefined]) {
  const draft = structuredClone(document);
  if (identifier === undefined) delete draft.particle_effect.description.identifier;
  else draft.particle_effect.description.identifier = identifier;
  const before = structuredClone(draft);
  const imported = importParticleDocument(draft, 'C:\\particles\\Destroyer_Attack_Inner2.particle.json');
  const data = ensureParticleEditorData(imported);
  assert.equal(data.values.identifier, 'cubebricks:destroyer_attack_inner2');
  assert.equal(imported.name, 'Destroyer_Attack_Inner2');
  const expected = structuredClone(draft);
  expected.particle_effect.description.identifier = data.values.identifier;
  assert.deepEqual(particleEditorDocument(data), expected, 'only the missing identifier is repaired');
  assert.deepEqual(draft, before, 'import does not mutate the original draft');
  const restored = new CubeBricksProject(JSON.parse(new CubeBricksProject(imported).serialize()));
  assert.deepEqual(
    particleEditorDocument(ensureParticleEditorData(restored)),
    expected,
    'draft identifier survives cbmodel reload'
  );
}
assert.equal(
  importParticleDocument(
    { ...document, particle_effect: { ...document.particle_effect, description: { identifier: '' } } },
    ''
  ).formatData.particleEditor.values.identifier,
  'cubebricks:particle'
);
assert.throws(
  () => importParticleDocument({ particle_effect: { description: { identifier: 123 }, components: {} } }),
  /粒子文件/
);
assert.throws(
  () => importParticleDocument({ particle_effect: { description: { identifier: '' }, components: [] } }),
  /粒子文件/
);

const preview = new ParticleEditorPreview(),
  before = JSON.stringify(project);
preview.update(project, true, 0);
assert.equal(preview.playing(project), false);
preview.toggle(project);
preview.update(project, true, 1000);
preview.update(project, true, 1200);
assert.ok(preview.system.time > 0.19);
assert.ok(preview.system.particleCount >= 2);
const pausedTime = preview.system.time,
  paused = JSON.stringify([...preview.particles()]);
preview.toggle(project);
preview.update(project, true, 2500);
preview.update(project, true, 3000);
assert.equal(preview.system.time, pausedTime);
assert.equal(JSON.stringify([...preview.particles()]), paused);
preview.toggle(project);
preview.update(project, true, 4000);
preview.update(project, true, 4100);
assert.ok(preview.system.time > pausedTime);
assert.ok(preview.system.time < pausedTime + 0.11, 'resume never catches up with paused wall time');
const other = new CubeBricksProject(importParticleDocument(document));
const timeBeforeSwitch = preview.system.time;
preview.update(other, true, 8000);
assert.equal(preview.playing(other), false);
preview.update(project, true, 12000);
assert.equal(preview.system.time, timeBeforeSwitch);
assert.equal(preview.playing(project), true);
preview.update(project, false, 13000);
assert.equal(preview.system, undefined);
preview.update(project, true, 15000);
assert.equal(preview.system.time, timeBeforeSwitch);
assert.equal(JSON.stringify(project), before, 'preview and transport are never persisted as model edits');

const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'cubebricks-particle-import-'));
try {
  const modelPath = path.join(directory, 'particles', 'nested', 'sample.particle.json');
  const texturePath = path.join(directory, 'textures', 'particle', 'custom.png');
  await fs.mkdir(path.dirname(modelPath), { recursive: true });
  await fs.mkdir(path.dirname(texturePath), { recursive: true });
  const png = await fs.readFile(
    new URL('../../../src/assets/bedrock-particles/textures/particle/pixel.png', import.meta.url)
  );
  await fs.writeFile(texturePath, png);
  const imported = await nativeIo.readNativeModel(JSON.stringify(document), modelPath);
  assert.equal(imported.formatId, 'bedrock_particle');
  assert.equal(imported.formatData.particleEditor.textureSource, 'data:image/png;base64,' + png.toString('base64'));
  assert.deepEqual(particleEditorDocument(imported.formatData.particleEditor), document);
  const draft = structuredClone(document);
  draft.particle_effect.description.identifier = '';
  const unnamed = await nativeIo.readNativeModel(JSON.stringify(draft), modelPath);
  assert.equal(unnamed.formatData.particleEditor.values.identifier, 'cubebricks:sample');
  assert.equal(
    unnamed.formatData.particleEditor.textureSource,
    imported.formatData.particleEditor.textureSource,
    'unnamed imports still resolve neighboring textures'
  );
  draft.particle_effect.description.identifier = 'cubebricks:sample';
  assert.deepEqual(particleEditorDocument(unnamed.formatData.particleEditor), draft);
} finally {
  assert.equal(path.dirname(directory), path.resolve(os.tmpdir()));
  assert.ok(path.basename(directory).startsWith('cubebricks-particle-import-'));
  await fs.rm(directory, { recursive: true, force: true });
}
console.log(
  'Particle import: 192 native definitions, editable fields, unknown data, resource-pack textures and isolated pause/resume passed.'
);
