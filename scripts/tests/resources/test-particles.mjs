import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BedrockParticleSystem, SUPPORTED_COMPONENTS } from '../../../src/particles/system.js';
import { ParticleExpressions } from '../../../src/particles/expressions.js';
import { particleCurve } from '../../../src/particles/curves.js';
import { sampleEmission } from '../../../src/particles/shapes.js';
import { billboardAxes } from '../../../src/particles/facing.js';
import { particleAppearance } from '../../../src/particles/appearance.js';
import { particleAttachment } from '../../../src/particles/attachment.js';
import { AnimationParticlePreview } from '../../../src/particles/animation-preview.js';
import { particleResources, collectParticleDocuments } from '../../../src/particles/resources.js';
import { IDENTITY, dot, length, randomSource } from '../../../src/particles/math.js';
import { CubeBricksProject, Group, Locator } from '../../../src/model.js';
import { normalizeAnimations } from '../../../src/animation/model.js';

let checks = 0;
const near = (a, b, eps = 1e-7) => {
  assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
  checks++;
};
const definition = (extra = {}) => ({
  particle_effect: {
    description: { identifier: 'test:particle', basic_render_parameters: { texture: 'textures/particle/pixel' } },
    components: {
      'minecraft:emitter_rate_instant': { num_particles: 1 },
      'minecraft:emitter_lifetime_once': { active_time: 0 },
      'minecraft:particle_lifetime_expression': { max_lifetime: 3 },
      'minecraft:particle_appearance_billboard': { size: [0.1, 0.1] },
      ...extra
    }
  }
});
const systemFor = (d) => new BedrockParticleSystem({ resolve: () => d });
const advance = (s, time, dt = 1 / 60) => {
  for (let t = 0; t < time - 1e-9; t += dt) s.step(Math.min(dt, time - t));
};

// Acceleration/drag must not vary with the renderer's refresh rate.
for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
  const s = systemFor(
    definition({
      'minecraft:emitter_shape_point': { direction: [1, 0, 0] },
      'minecraft:particle_initial_speed': 2,
      'minecraft:particle_motion_dynamic': { linear_acceleration: [0, -10, 0] }
    })
  );
  s.spawn('test');
  advance(s, 1, dt);
  const p = [...s.visibleParticles()][0];
  near(p.position[0], 2);
  near(p.position[1], -5);
  near(p.velocity[1], -10);
  const d = systemFor(
    definition({
      'minecraft:particle_initial_speed': [2, 0, 0],
      'minecraft:particle_motion_dynamic': { linear_drag_coefficient: 2 }
    })
  );
  d.spawn('test');
  advance(d, 1, dt);
  const q = [...d.visibleParticles()][0];
  near(q.velocity[0], 2 * Math.exp(-2));
  near(q.position[0], 1 - Math.exp(-2));
}

// Moving/rotating emitters follow only the requested local-space channels.
for (const local of [{}, { position: true }, { position: true, rotation: true }]) {
  const s = systemFor(
    definition({ 'minecraft:emitter_shape_point': { offset: [1, 0, 0] }, 'minecraft:emitter_local_space': local })
  );
  s.spawn('test', {
    attachment: (t) => ({
      position: [t, 0, 0],
      basis:
        t > 0.5
          ? [
              [0, 1, 0],
              [-1, 0, 0],
              [0, 0, 1]
            ]
          : IDENTITY
    })
  });
  advance(s, 1);
  const p = [...s.visibleParticles()][0];
  near(p.position[0], local.rotation ? 1 : local.position ? 2 : 1);
  near(p.position[1], local.rotation ? 1 : 0);
}
const param = systemFor(
  definition({
    'minecraft:emitter_local_space': { position: true, rotation: true },
    'minecraft:particle_motion_parametric': {
      relative_position: ['v.particle_age*2', 0, 0],
      direction: [0, 0, 1],
      rotation: 'v.particle_age*90'
    }
  })
);
param.spawn('test', { attachment: () => ({ position: [1, 0, 0], basis: IDENTITY }) });
advance(param, 1);
near([...param.visibleParticles()][0].position[0], 3);
near([...param.visibleParticles()][0].rotation, 90);
const inherited = systemFor(definition({ 'minecraft:emitter_local_space': { velocity: true } }));
inherited.time = 1;
inherited.spawn('velocity', { attachment: (t) => ({ position: [2 * t, 0, 0], basis: IDENTITY }) });
near([...inherited.visibleParticles()][0].velocity[0], 2);

// Particle scopes cannot borrow custom values from their neighbours.
const expr = new ParticleExpressions(randomSource(4));
expr.use({ custom: 3 });
expr.number('v.leak = 42;');
const saved = expr.save();
expr.use({ custom: 7 });
near(expr.number('v.leak ?? 0'), 0);
expr.use(saved);
near(expr.number('v.leak'), 42);
near(particleCurve({ type: 'linear', input: 0.5, nodes: [0, 2, 4] }, Number), 2);
near(particleCurve({ type: 'bezier', input: 0.5, nodes: [0, 0, 1, 1] }, Number), 0.5);
near(particleCurve({ type: 'catmull_rom', input: 0.5, nodes: [-1, 0, 1, 2] }, Number), 0.5);
near(
  particleCurve(
    { type: 'bezier_chain', input: 0.5, nodes: { 0: { value: 0, slope: 1 }, 1: { value: 1, slope: 1 } } },
    Number
  ),
  0.5
);
near(expr.number('math.inverse_lerp(2, 6, 3)'), 0.25);

// Native lifetime timelines and nested particle events retain their own scopes.
const nested = definition({ 'minecraft:particle_lifetime_events': { timeline: { 0.1: 'child' } } });
nested.particle_effect.events = {
  child: {
    particle_effect: { effect: 'test:child', type: 'particle_with_velocity', pre_effect_expression: 'v.child = 3;' }
  }
};
const child = definition({
  'minecraft:emitter_rate_instant': undefined,
  'minecraft:emitter_rate_manual': { max_particles: 2 }
});
const chain = new BedrockParticleSystem({ resolve: (id) => (id === 'test:child' ? child : nested) });
chain.spawn('test:parent');
advance(chain, 0.2);
assert.equal(chain.particleCount, 2);
assert.ok([...chain.visibleParticles()].some((p) => p.variables['variable.child'] === 3));
const limited = new BedrockParticleSystem({
  resolve: () => definition({ 'minecraft:emitter_rate_instant': { num_particles: 10000 } }),
  maxParticles: 12
});
limited.spawn('test:limit');
assert.equal(limited.particleCount, 12);

// Random spawn rates are resampled per emission, and repeatable at different
// frame durations. State transitions never consume randoms on camera redraws.
const steadyCounts = [];
for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
  const data = definition({
    'minecraft:emitter_rate_instant': undefined,
    'minecraft:emitter_lifetime_once': { active_time: 2 },
    'minecraft:emitter_rate_steady': { spawn_rate: 'math.random(20, 40)', max_particles: 100 }
  });
  const s = systemFor(data);
  s.spawn('steady');
  advance(s, 1, dt);
  steadyCounts.push(s.particleCount);
}
assert.equal(new Set(steadyCounts).size, 1);

// Shape surfaces, disc normals and shape directions are in native axes.
const random = randomSource(8);
for (const type of ['sphere', 'disc', 'box'])
  for (let i = 0; i < 40; i++) {
    expr.use({});
    const shape = sampleEmission(
      {
        [`minecraft:emitter_shape_${type}`]: {
          radius: 2,
          half_dimensions: [1, 2, 3],
          plane_normal: 'x',
          surface_only: true
        }
      },
      expr,
      random
    );
    if (type === 'sphere') near(length(shape.position), 2);
    if (type === 'disc') {
      near(shape.position[0], 0);
      near(length(shape.position), 2);
    }
    if (type === 'box') assert.ok(shape.position.some((v, axis) => Math.abs(Math.abs(v) - [1, 2, 3][axis]) < 1e-8));
  }
const camera = { eye: [3, 4, 8], right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1] };
for (const mode of [
  'rotate_xyz',
  'rotate_y',
  'lookat_xyz',
  'lookat_y',
  'lookat_direction',
  'direction_x',
  'direction_y',
  'direction_z',
  'emitter_transform_xy',
  'emitter_transform_xz',
  'emitter_transform_yz'
]) {
  for (const direction of [
    [0, 0, 0],
    [0, 1, 0],
    [1, 2, 3]
  ]) {
    const [x, y] = billboardAxes(mode, [0, 0, 0], direction, camera, IDENTITY, 37);
    near(length(x), 1);
    near(length(y), 1);
    near(dot(x, y), 0);
  }
}
expr.use({});
const appearance = particleAppearance(
  {
    'minecraft:particle_appearance_billboard': {
      facing_camera_mode: 'direction_y',
      size: [1, 2],
      uv: {
        texture_width: 128,
        texture_height: 128,
        flipbook: { base_UV: [0, 0], size_UV: [8, 8], step_UV: [8, 0], max_frame: 4, stretch_to_lifetime: true }
      }
    },
    'minecraft:particle_appearance_tinting': { color: { gradient: ['#ff0000', '#800000ff'], interpolant: 0.5 } }
  },
  { age: 0.5, lifetime: 1 },
  expr
);
near(appearance.uv[0], 16 / 128);
near(appearance.color[0], 0.5);
near(appearance.color[2], 0.5);
assert.equal(appearance.mode, 'direction_y');

// Locator conversion includes its rest angle and every animated ancestor once.
const locator = new Locator({ uid: 'loc', name: 'hand', position: [-16, 0, 0] });
const group = new Group({ uid: 'bone', name: 'bone', children: [locator.uid] });
const project = new CubeBricksProject({
  formatId: 'bedrock_entity',
  elements: [locator],
  groups: [group],
  outliner: [group.uid]
});
const attachment = particleAttachment(
  project,
  'hand',
  new Map([['bone', { position: [0, 16, 0], rotation: [0, 0, 90], scale: [1, 1, 1] }]])
);
near(attachment.position[0], 0);
near(attachment.position[1], 0);
near(attachment.basis[0][1], -1);
assert.equal(particleAttachment(project, 'missing'), null);

// Event firing at zero, repeated redraws, forward/reverse seeks and playback loops.
project.formatData.particleResources = {
  effects: { 'test:particle': definition() },
  aliases: { dust: 'test:particle' }
};
const clip = normalizeAnimations([
  {
    uid: 'particle-clip',
    fps: 24,
    length: 24,
    loop: 'loop',
    native: {
      animation: {
        particle_effects: {
          0: { effect: 'dust', locator: 'hand', pre_effect_script: 'v.custom = 7;' },
          0.5: { effect: 'dust' }
        }
      }
    }
  }
])[0];
const preview = new AnimationParticlePreview({ loadLibrary: async () => ({}) });
await preview.ready;
const update = (frame, options = {}) => {
  do {
    preview.update({ project, clip, frame, revision: 1, budget: 1000, ...options });
  } while (preview.pending);
};
update(0);
assert.equal(preview.system.particleCount, 1);
update(0);
assert.equal(preview.system.particleCount, 1);
update(18);
assert.equal(preview.system.particleCount, 2);
const snapshot = JSON.stringify([...preview.particles()].map((p) => p.position));
update(3);
assert.equal(preview.system.particleCount, 1);
update(18);
assert.equal(JSON.stringify([...preview.particles()].map((p) => p.position)), snapshot);
update(23, { playing: true, delta: 5 / 24 });
update(1, { playing: true, delta: 2 / 24 });
assert.equal(preview.system.particleCount, 3, 'time-zero event fires once again across a loop');
assert.equal(JSON.parse(project.serialize()).formatData.particleResources.aliases.dust, 'test:particle');
assert.ok(!project.serialize().includes('particleCount'));
const imported = collectParticleDocuments([
  definition(),
  {
    'minecraft:client_entity': {
      description: { identifier: 'test:entity', particle_effects: { dust: 'test:particle' } }
    }
  }
]);
assert.equal(imported.count, 2);
assert.equal(
  particleResources({ formatData: { particleResources: imported.resources } }).identifier('dust'),
  'test:particle'
);

// Run every pinned Mojang effect without a game world. Environmental omissions
// are diagnosed, but no definition may crash or generate non-finite geometry.
const library = JSON.parse(
  fs.readFileSync(new URL('../../../src/assets/bedrock-particles/library.json', import.meta.url))
);
let total = 0;
for (const [id, data] of Object.entries(library.effects)) {
  for (const name of Object.keys(data.particle_effect.components))
    assert.ok(SUPPORTED_COMPONENTS.has(name), `${id}: ${name}`);
  const s = new BedrockParticleSystem({ resolve: (name) => library.effects[name], maxParticles: 128 });
  const c = data.particle_effect.components;
  s.spawn(id, {
    manual: Boolean(c['minecraft:emitter_rate_manual']),
    variables: { entity_scale: 1 },
    attachment: () => ({ position: [0, 0, 0], basis: IDENTITY, bounds: { center: [0, 0.5, 0], half: [0.3, 0.5, 0.3] } })
  });
  advance(s, 0.25);
  for (const p of s.visibleParticles()) {
    assert.ok(
      [...p.position, ...p.velocity, ...p.appearance.size, ...p.appearance.uv, ...p.appearance.color].every(
        Number.isFinite
      ),
      id
    );
    total++;
  }
  if (id === 'minecraft:campfire_tall_smoke_particle' && s.particleCount)
    assert.ok(
      [...s.visibleParticles()].every((p) => p.appearance.size[0] > 0),
      'native per_render_expression computes visible smoke size'
    );
  assert.ok(
    ![...s.issues].some((issue) => /is not callable|Unexpected|Cannot parse/.test(issue)),
    `${id}: no missing math builtins or syntax errors`
  );
}
console.log(
  `${checks} particle math assertions; ${Object.keys(library.effects).length} Mojang definitions (${total} visible samples); timeline/locator/resource tests passed.`
);
