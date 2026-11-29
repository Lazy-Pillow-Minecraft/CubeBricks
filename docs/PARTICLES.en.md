# Animation particle preview

[Documentation](README.en.md) · [简体中文](PARTICLES.md) · [Project home](../README.md#english)

Particles are driven by animation JSON `particle_effects` events. There is no new
particle management UI. The existing **Import animation** button accepts animation
JSON, particle JSON, client-entity JSON and PNG textures together or separately.

The bundled library contains 192 definitions, 36 referenced PNGs and 10 entity
alias tables from [Mojang's v1.26.60.5 samples](https://github.com/Mojang/bedrock-samples/tree/v1.26.60.5/resource_pack/particles),
approximately 311 KiB total. CB implements its own runtime from the
[official specification](https://mojang.github.io/bedrock-samples/Particles.html),
without Snowstorm or Blockbench particle-runtime code. It is not a decompiled
Minecraft engine. See [provenance and license](../src/assets/bedrock-particles/README.md).

## Usage

Use a full effect identifier or import its client-entity alias table. `locator`
targets an existing model Locator; omitting it uses the model origin. A missing
named locator is reported instead of silently falling back. `pre_effect_script`
runs on emitter creation. Particle and emitter variables are isolated from the
model animation's environment.

Import the [demo animation](../examples/particles/animation.particle_demo.json)
and its [particle definition](../examples/particles/particle_demo.particle.json)
together into a project with at least one group. It emits at the model origin
without requiring a locator.

Custom resources are stored in `formatData.particleResources` and travel with
cbmodel. Native animation export retains events and scripts, not simulation
state. Since file pickers expose basenames rather than resource-pack paths,
textures are matched only when their filename uniquely identifies a referenced
path. Ambiguous filenames require explicit project resource paths.

## Runtime

Implemented components cover point/box/sphere/disc/custom/entity-AABB emission;
instant/steady/manual rates; once/loop/expression lifetimes; initial velocity and
spin; dynamic acceleration/drag; parametric motion; kill planes; linear, Bezier,
Bezier-chain and Catmull–Rom curves; tint gradients, texture flipbooks, lifetime
events and cascading particle events. All 11 billboard facing modes are handled.
Position, rotation and velocity inheritance are separate. Native block units and
axes convert to CB pixels only at the attachment/render boundary.

Simulation uses deterministic seeds and a fixed 1/60-second step. Seeking rebuilds
transient state in bounded batches; loops retrigger events, paused camera redraws
do not. Empty intervals skip directly. Limits are 4096 particles, 128 emitters and
8 cascade levels. Rendering uses CB's depth convention and supports alpha cutout,
normal alpha blending and additive blending. Particles do not enter model picking,
mesh exports or undo history.

## Limits and validation

The editor has no Minecraft terrain. Collision/block-query provider interfaces
exist, but are unbound by default. Entity emission uses a static model AABB rather
than an in-game collision box. Dynamic item/block atlases use a neutral texture;
game lighting is approximate. Missing game queries/resources are reported beside
the active animation name. Sound dispatch, animation controllers and in-game
entity wiring remain unimplemented. Native-engine frame-for-frame parity is not
claimed.

Run `npm run test:particles` for math, scope isolation, coordinate transforms,
deterministic seek/loop tests, all bundled definitions, and hidden Electron checks
of actual WebGL pixels, tint and transparency. No visible desktop control is used.
