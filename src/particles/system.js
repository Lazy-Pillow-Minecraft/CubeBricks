import { ParticleExpressions } from './expressions.js';
import { sampleEmission } from './shapes.js';
import { particleAppearance } from './appearance.js';
import { add, sub, mul, dot, length, unit, transform, inverse, randomSource, IDENTITY } from './math.js';

const component = (emitter, name) => emitter.components[`minecraft:${name}`];
const frameAt = (emitter, time) => emitter.attachment?.(time) || emitter.birthFrame;
const timeline = (events, from, to, fire) => {
  for (const [time, names] of Object.entries(events || {}))
    if (Number(time) > from + 1e-9 && Number(time) <= to + 1e-9) fire(names);
};
const randomVariables = (random, prefix) =>
  Object.fromEntries([1, 2, 3, 4].map((n) => [`variable.${prefix}_random_${n}`, random()]));

// Native-space simulation only. No model mutations, WebGL or editor imports.
// Work is bounded even for malformed/recursive effects. Resource diagnostics
// expose unsupported environment components rather than faking game terrain.
export class BedrockParticleSystem {
  constructor({
    resolve,
    report = () => {},
    maxParticles = 4096,
    maxEmitters = 128,
    seed = 1,
    world = null,
    queriesAt = null
  } = {}) {
    this.resolve = resolve;
    this.report = report;
    this.maxParticles = maxParticles;
    this.maxEmitters = maxEmitters;
    this.seed = seed;
    this.world = world;
    this.queriesAt = queriesAt;
    this.reset();
  }
  reset() {
    this.emitters = [];
    this.time = 0;
    this.sequence = 0;
    this.particleCount = 0;
    this.issues = new Set();
  }
  issue(message) {
    if (this.issues.size < 64 && !this.issues.has(message)) {
      this.issues.add(message);
      this.report(message);
    }
  }
  spawn(
    identifier,
    {
      attachment = null,
      frame = { position: [0, 0, 0], basis: IDENTITY },
      variables = {},
      queries = {},
      context = {},
      script = '',
      manual = false,
      velocity = null,
      depth = 0
    } = {}
  ) {
    const definition = this.resolve?.(identifier)?.particle_effect;
    if (!definition) {
      this.issue(`Missing particle effect: ${identifier}`);
      return null;
    }
    if (this.emitters.length >= this.maxEmitters || depth > 8) {
      this.issue('Particle emitter limit reached');
      return null;
    }
    const random = randomSource(`${this.seed}:${this.sequence++}:${identifier}`);
    const expr = new ParticleExpressions(random, (issue) =>
      this.issue(`${identifier}: ${issue.message || issue.detail || issue.type}`)
    );
    expr.runtime.setContext(context);
    const currentFrame = attachment?.(this.time) || frame;
    const lookback = Math.min(this.time, 1 / 60),
      previousFrame = lookback > 0 ? attachment?.(this.time - lookback) : null;
    const birthVelocity = previousFrame
      ? mul(sub(currentFrame.position, previousFrame.position), 1 / lookback)
      : currentFrame.velocity || [0, 0, 0];
    const emitter = {
      identifier,
      definition,
      components: definition.components || {},
      random,
      expr,
      attachment,
      birthFrame: frame,
      frame: { ...currentFrame, velocity: birthVelocity },
      variables: { 'variable.entity_scale': 1, ...variables, ...randomVariables(random, 'emitter') },
      queries: { frame_alpha: 1, ...queries },
      particles: [],
      age: 0,
      totalAge: 0,
      travel: 0,
      spawnWait: Infinity,
      loop: 0,
      dead: false,
      depth,
      manual,
      context
    };
    this.emitters.push(emitter);
    for (const name of Object.keys(emitter.components)) {
      if (!SUPPORTED_COMPONENTS.has(name)) this.issue(`Unsupported particle component: ${name}`);
    }
    if (!this.world && Object.keys(emitter.components).some((k) => /motion_collision|expire_if_.*_blocks/.test(k)))
      this.issue('Particle terrain checks require a game-world provider; editor preview has no Minecraft blocks');
    this.emitterScope(emitter, 0);
    expr.number(script);
    expr.number(component(emitter, 'emitter_initialization')?.creation_expression);
    emitter.variables = expr.save();
    this.beginLoop(emitter);
    this.fire(emitter, component(emitter, 'emitter_lifetime_events')?.creation_event);
    if (manual) {
      this.emit(emitter, velocity);
      emitter.dead = true;
    }
    return emitter;
  }
  emitterScope(e, dt) {
    Object.assign(e.variables, { 'variable.emitter_age': e.age, 'variable.emitter_lifetime': e.activeTime ?? 0 });
    e.queries.delta_time = dt;
    e.queries.life_time = this.time;
    e.expr.use(e.variables, e.queries);
    if (e.definition.curves) e.expr.curves(e.definition.curves);
  }
  beginLoop(e) {
    const once = component(e, 'emitter_lifetime_once'),
      loop = component(e, 'emitter_lifetime_looping');
    this.emitterScope(e, 0);
    e.activeTime = Math.max(0, e.expr.number((loop || once)?.active_time, 10));
    e.sleepTime = Math.max(0, e.expr.number(loop?.sleep_time));
    e.variables = e.expr.save();
    e.variables['variable.emitter_lifetime'] = e.activeTime;
    this.emitterScope(e, 0);
    const capacity = component(e, 'emitter_rate_steady') || component(e, 'emitter_rate_manual');
    e.max = Math.max(
      0,
      Math.min(this.maxParticles, Math.floor(e.expr.number(capacity?.max_particles, capacity ? 50 : this.maxParticles)))
    );
    e.variables = e.expr.save();
    const steady = component(e, 'emitter_rate_steady');
    e.spawnWait = steady ? 1 / Math.max(0, e.expr.number(steady.spawn_rate, 1)) : Infinity;
    e.variables = e.expr.save();
    const instant = component(e, 'emitter_rate_instant');
    if (instant && !e.manual) {
      const count = Math.min(this.maxParticles, Math.max(0, Math.floor(e.expr.number(instant.num_particles, 10))));
      e.variables = e.expr.save();
      for (let i = 0; i < count; i++) this.emit(e);
    }
    timeline(component(e, 'emitter_lifetime_events')?.timeline, -Infinity, 0, (names) => this.fire(e, names));
  }
  particleScope(e, p, dt) {
    Object.assign(p.variables, {
      'variable.emitter_age': e.age,
      'variable.emitter_lifetime': e.activeTime,
      'variable.particle_age': p.age,
      'variable.particle_lifetime': p.lifetime,
      'variable.particle_speed': length(p.velocity),
      'variable.particle_speed_x': p.velocity[0],
      'variable.particle_speed_y': p.velocity[1],
      'variable.particle_speed_z': p.velocity[2]
    });
    for (let n = 1; n <= 4; n++)
      p.variables[`variable.emitter_random_${n}`] = e.variables[`variable.emitter_random_${n}`];
    e.queries.delta_time = dt;
    e.queries.life_time = this.time;
    e.expr.use(p.variables, e.queries);
    if (e.definition.curves) e.expr.curves(e.definition.curves);
  }
  emit(e, inheritedVelocity = null) {
    if (e.particles.length >= e.max || this.particleCount >= this.maxParticles) return;
    const p = {
      variables: { ...e.variables, ...randomVariables(e.random, 'particle') },
      age: 0,
      lifetime: 1,
      rotation: 0,
      rotationRate: 0,
      velocity: [0, 0, 0],
      direction: [0, 1, 0],
      birthFrame: e.frame
    };
    this.particleScope(e, p, 0);
    const expr = e.expr,
      shape = sampleEmission(e.components, expr, e.random, e.frame.bounds);
    p.position = add(e.frame.position, transform(e.frame.basis, shape.position));
    p.direction = transform(e.frame.basis, shape.direction);
    const speed = component(e, 'particle_initial_speed') ?? 0;
    p.velocity = Array.isArray(speed)
      ? transform(e.frame.basis, expr.vector(speed))
      : mul(p.direction, expr.number(speed));
    if (component(e, 'emitter_local_space')?.velocity) p.velocity = add(p.velocity, e.frame.velocity || [0, 0, 0]);
    if (inheritedVelocity) p.velocity = [...inheritedVelocity];
    const spin = component(e, 'particle_initial_spin');
    p.rotation = expr.number(spin?.rotation);
    p.rotationRate = expr.number(spin?.rotation_rate);
    p.lifetime = Math.max(0, expr.number(component(e, 'particle_lifetime_expression')?.max_lifetime, Infinity));
    p.variables['variable.particle_lifetime'] = p.lifetime;
    expr.number(component(e, 'particle_initialization')?.creation_expression);
    p.variables = expr.save();
    e.particles.push(p);
    this.particleCount++;
    this.fire(e, component(e, 'particle_lifetime_events')?.creation_event, p);
    timeline(component(e, 'particle_lifetime_events')?.timeline, -Infinity, 0, (names) => this.fire(e, names, p));
    this.updateParticle(e, p, 0, e.frame);
  }
  fire(e, names, p = null, depth = 0) {
    if (!names || depth > 8) return;
    if (Array.isArray(names)) {
      for (const name of names) this.fire(e, name, p, depth + 1);
      return;
    }
    const event = typeof names === 'string' ? e.definition.events?.[names] : names;
    if (!event) return;
    if (event.sequence) for (const item of event.sequence) this.fire(e, item, p, depth + 1);
    if (event.randomize?.length) {
      const total = event.randomize.reduce((s, item) => s + Math.max(0, Number(item.weight ?? 1)), 0);
      let choice = e.random() * total;
      for (const item of event.randomize) {
        choice -= Math.max(0, Number(item.weight ?? 1));
        if (choice <= 0) {
          this.fire(e, item, p, depth + 1);
          break;
        }
      }
    }
    if (p) this.particleScope(e, p, 0);
    else this.emitterScope(e, 0);
    e.expr.number(event.expression);
    if (p) p.variables = e.expr.save();
    else e.variables = e.expr.save();
    const effect = event.particle_effect;
    if (effect) {
      const bound = effect.type === 'emitter_bound';
      this.spawn(effect.effect, {
        frame: { position: p?.position || e.frame.position, basis: e.frame.basis },
        attachment: bound ? e.attachment : null,
        script: effect.pre_effect_expression,
        queries: e.queries,
        context: e.context,
        manual: ['particle', 'particle_with_velocity'].includes(effect.type),
        velocity: effect.type === 'particle_with_velocity' ? p?.velocity : null,
        depth: e.depth + 1
      });
    }
  }
  expire(e) {
    if (e.dead) return;
    e.dead = true;
    this.fire(e, component(e, 'emitter_lifetime_events')?.expiration_event);
  }
  step(dt) {
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    this.time += dt;
    // New emitters created by events join the next step, avoiding recursive work.
    for (const e of [...this.emitters]) {
      const previousFrame = e.frame;
      if (this.queriesAt) Object.assign(e.queries, this.queriesAt(this.time));
      e.frame = frameAt(e, this.time);
      e.frame = { ...e.frame, velocity: mul(sub(e.frame.position, previousFrame.position), 1 / dt) };
      e.totalAge += dt;
      for (const p of [...e.particles]) {
        const oldAge = p.age;
        p.age += dt;
        this.updateParticle(e, p, dt, previousFrame);
        timeline(component(e, 'particle_lifetime_events')?.timeline, oldAge, p.age, (names) => this.fire(e, names, p));
        if (p.age + 1e-9 >= p.lifetime || p.dead) {
          this.fire(e, component(e, 'particle_lifetime_events')?.expiration_event, p);
          p.dead = true;
        }
      }
      const before = e.particles.length;
      e.particles = e.particles.filter((p) => !p.dead);
      this.particleCount -= before - e.particles.length;
      if (e.dead) continue;
      const previousAge = e.age;
      e.age += dt;
      this.emitterScope(e, dt);
      e.expr.number(component(e, 'emitter_initialization')?.per_update_expression);
      const lifetime = component(e, 'emitter_lifetime_expression');
      const active = e.expr.number(lifetime?.activation_expression, 1) !== 0;
      const expired = e.expr.number(lifetime?.expiration_expression) !== 0;
      const rate = component(e, 'emitter_rate_steady');
      e.variables = e.expr.save();
      timeline(component(e, 'emitter_lifetime_events')?.timeline, previousAge, e.age, (names) => this.fire(e, names));
      const distance = length(sub(e.frame.position, previousFrame.position)),
        traveled = e.travel;
      e.travel += distance;
      const events = component(e, 'emitter_lifetime_events');
      timeline(events?.travel_distance_events, traveled, e.travel, (names) => this.fire(e, names));
      for (const item of events?.looping_travel_distance_events || []) {
        const interval = Number(item.distance);
        if (interval > 0 && Math.floor(e.travel / interval) > Math.floor(traveled / interval))
          this.fire(e, item.effects);
      }
      if (expired) this.expire(e);
      else {
        if (active && !e.manual && rate) {
          e.spawnWait -= Math.max(0, Math.min(e.age, e.activeTime) - Math.min(previousAge, e.activeTime));
          let count = 0;
          // Native spawn_rate is evaluated per emission, not per redraw. A
          // random rate must not change merely because the viewport runs faster.
          while (e.spawnWait <= 1e-9 && count++ < this.maxParticles) {
            this.emit(e);
            this.emitterScope(e, dt);
            const frequency = Math.max(0, e.expr.number(rate.spawn_rate, 1));
            e.spawnWait += Math.max(1e-6, 1 / frequency);
            e.variables = e.expr.save();
          }
          if (!Number.isFinite(e.spawnWait)) {
            this.emitterScope(e, dt);
            e.spawnWait = 1 / Math.max(0, e.expr.number(rate.spawn_rate, 1));
            e.variables = e.expr.save();
          }
        }
        if (e.age + 1e-9 >= e.activeTime + e.sleepTime) {
          if (component(e, 'emitter_lifetime_looping')) {
            e.age = 0;
            e.loop++;
            Object.assign(e.variables, randomVariables(e.random, 'emitter'));
            this.beginLoop(e);
          } else if (!lifetime || component(e, 'emitter_lifetime_once')) this.expire(e);
        }
      }
    }
    this.emitters = this.emitters.filter((e) => !e.dead || e.particles.length);
  }
  updateParticle(e, p, dt, previousFrame) {
    const space = component(e, 'emitter_local_space') || {};
    const local = { ...space, rotation: space.position && space.rotation };
    if (local.position && e.attachment) {
      const relative = sub(p.position, previousFrame.position);
      p.position = add(
        e.frame.position,
        local.rotation ? transform(e.frame.basis, inverse(previousFrame.basis, relative)) : relative
      );
      if (local.rotation) {
        p.velocity = transform(e.frame.basis, inverse(previousFrame.basis, p.velocity));
        p.direction = transform(e.frame.basis, inverse(previousFrame.basis, p.direction));
      }
    }
    this.particleScope(e, p, dt);
    const expr = e.expr;
    expr.number(component(e, 'particle_initialization')?.per_update_expression);
    const parametric = component(e, 'particle_motion_parametric'),
      dynamic = component(e, 'particle_motion_dynamic');
    const before = [...p.position];
    if (parametric && (!e.attachment || local.position)) {
      const relative = expr.vector(parametric.relative_position);
      p.position = add(
        e.frame.position,
        transform(local.rotation || !e.attachment ? e.frame.basis : IDENTITY, relative)
      );
      if (dt) p.velocity = mul(sub(p.position, before), 1 / dt);
      if (parametric.direction) p.direction = transform(e.frame.basis, expr.vector(parametric.direction));
      p.rotation = expr.number(parametric.rotation);
    } else {
      if (parametric) this.issue('Bound parametric particles require emitter_local_space.position');
      const acceleration = dynamic ? expr.vector(dynamic.linear_acceleration) : [0, 0, 0];
      const a = local.rotation ? transform(e.frame.basis, acceleration) : acceleration;
      const drag = Math.max(0, expr.number(dynamic?.linear_drag_coefficient));
      // Exact integration for the constant acceleration/drag of this substep.
      const decay = Math.exp(-drag * dt),
        integral = drag > 1e-8 ? (1 - decay) / drag : dt;
      const forceIntegral = drag > 1e-8 ? (dt - integral) / drag : 0.5 * dt * dt;
      p.position = add(p.position, add(mul(p.velocity, integral), mul(a, forceIntegral)));
      p.velocity = add(mul(p.velocity, decay), mul(a, integral));
      const spinA = expr.number(dynamic?.rotation_acceleration),
        spinDrag = Math.max(0, expr.number(dynamic?.rotation_drag_coefficient));
      const spinDecay = Math.exp(-spinDrag * dt),
        spinI = spinDrag > 1e-8 ? (1 - spinDecay) / spinDrag : dt;
      p.rotation += p.rotationRate * spinI + spinA * (spinDrag > 1e-8 ? (dt - spinI) / spinDrag : 0.5 * dt * dt);
      p.rotationRate = p.rotationRate * spinDecay + spinA * spinI;
    }
    const collision = component(e, 'particle_motion_collision');
    if (collision && this.world?.collide && expr.number(collision.enabled, 1)) {
      const hit = this.world.collide(before, p.position, Math.min(0.5, Math.max(0, collision.collision_radius || 0)));
      if (hit) {
        p.position = hit.position;
        const normal = unit(hit.normal),
          speed = length(p.velocity),
          vn = dot(p.velocity, normal);
        if (vn < 0) p.velocity = sub(p.velocity, mul(normal, (1 + (collision.coefficient_of_restitution || 0)) * vn));
        p.velocity = mul(
          p.velocity,
          Math.max(0, 1 - ((collision.collision_drag || 0) * dt) / (length(p.velocity) || 1))
        );
        p.dead ||= collision.expire_on_contact;
        for (const event of Array.isArray(collision.events)
          ? collision.events
          : collision.events
            ? [collision.events]
            : [])
          if (speed >= (event.min_speed ?? 2)) this.fire(e, event.event, p);
      }
    }
    const block = this.world?.blockAt?.(p.position);
    if (
      block &&
      (component(e, 'particle_expire_if_in_blocks')?.includes(block) ||
        (component(e, 'particle_expire_if_not_in_blocks') &&
          !component(e, 'particle_expire_if_not_in_blocks').includes(block)))
    )
      p.dead = true;
    const kill = component(e, 'particle_kill_plane');
    if (kill) {
      const relative = sub(p.position, e.frame.position),
        side = dot(kill.slice(0, 3), relative) + kill[3];
      if (p.planeSide !== undefined && side * p.planeSide < 0) p.dead = true;
      p.planeSide = side;
    }
    if (expr.number(component(e, 'particle_lifetime_expression')?.expiration_expression)) p.dead = true;
    const dir = component(e, 'particle_appearance_billboard')?.direction;
    if (dir?.mode === 'custom_direction') p.direction = transform(e.frame.basis, expr.vector(dir.custom_direction));
    else if (!parametric?.direction && length(p.velocity) > (dir?.min_speed_threshold ?? 0.01))
      p.direction = unit(p.velocity);
    expr.number(component(e, 'particle_initialization')?.per_render_expression);
    p.appearance = particleAppearance(e.components, p, expr);
    p.variables = expr.save();
  }
  *visibleParticles() {
    for (const e of this.emitters)
      for (const p of e.particles)
        if (p.appearance && !p.dead)
          yield {
            ...p,
            identifier: e.identifier,
            material: e.definition.description?.basic_render_parameters?.material || 'particles_alpha',
            texture: e.definition.description?.basic_render_parameters?.texture,
            basis: e.frame.basis
          };
  }
}

export const SUPPORTED_COMPONENTS = new Set(
  [
    'emitter_lifetime_events',
    'emitter_lifetime_expression',
    'emitter_lifetime_looping',
    'emitter_lifetime_once',
    'emitter_rate_instant',
    'emitter_rate_manual',
    'emitter_rate_steady',
    'emitter_shape_disc',
    'emitter_shape_box',
    'emitter_shape_custom',
    'emitter_shape_entity_aabb',
    'emitter_shape_point',
    'emitter_shape_sphere',
    'emitter_initialization',
    'emitter_local_space',
    'particle_initialization',
    'particle_initial_speed',
    'particle_initial_spin',
    'particle_lifetime_events',
    'particle_lifetime_expression',
    'particle_kill_plane',
    'particle_motion_dynamic',
    'particle_motion_parametric',
    'particle_motion_collision',
    'particle_expire_if_in_blocks',
    'particle_expire_if_not_in_blocks',
    'particle_appearance_billboard',
    'particle_appearance_lighting',
    'particle_appearance_tinting'
  ].map((name) => `minecraft:${name}`)
);
