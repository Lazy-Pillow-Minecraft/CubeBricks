import { createParticleEditorData, ensureParticleEditorData } from './editor-data.js';

const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value) =>
  typeof value === 'number'
    ? String(value)
    : typeof value === 'string'
      ? value
      : value == null
        ? ''
        : JSON.stringify(value);
const scalar = (value) =>
  typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : value;
const vector = (value) => (Array.isArray(value) ? value.map(scalar) : value);
const pretty = (value) =>
  value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value, null, 2);
const parsed = (value, fallback) => {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const get = (object, path) => path.split('.').reduce((value, key) => value?.[key], object);
function put(object, path, value) {
  const keys = path.split('.'),
    last = keys.pop();
  for (const key of keys) object = record(object[key]) ? object[key] : (object[key] = {});
  object[last] = value;
}
const componentName = (name) => `minecraft:${name}`;
const variants = {
  rateMode: ['emitter_rate_', ['steady', 'instant', 'manual']],
  emitterLifetimeMode: ['emitter_lifetime_', ['looping', 'once', 'expression']],
  shapeMode: ['emitter_shape_', ['point', 'sphere', 'box', 'disc', 'entity_aabb']]
};
const bindings = [
  ['localPosition', 'emitter_local_space', 'position'],
  ['localRotation', 'emitter_local_space', 'rotation'],
  ['localVelocity', 'emitter_local_space', 'velocity'],
  ['spawnRate', 'emitter_rate_steady', 'spawn_rate'],
  ['spawnAmount', 'emitter_rate_instant', 'num_particles'],
  ['maxParticles', 'emitter_rate_steady', 'max_particles'],
  ['maxParticles', 'emitter_rate_manual', 'max_particles'],
  ['activeTime', 'emitter_lifetime_looping', 'active_time'],
  ['activeTime', 'emitter_lifetime_once', 'active_time'],
  ['sleepTime', 'emitter_lifetime_looping', 'sleep_time'],
  ['activationExpression', 'emitter_lifetime_expression', 'activation_expression'],
  ['expirationExpression', 'emitter_lifetime_expression', 'expiration_expression'],
  ['speed', 'particle_initial_speed', ''],
  ['initialRotation', 'particle_initial_spin', 'rotation'],
  ['rotationSpeed', 'particle_initial_spin', 'rotation_rate'],
  ['acceleration', 'particle_motion_dynamic', 'linear_acceleration'],
  ['linearDrag', 'particle_motion_dynamic', 'linear_drag_coefficient'],
  ['rotationAcceleration', 'particle_motion_dynamic', 'rotation_acceleration'],
  ['rotationDrag', 'particle_motion_dynamic', 'rotation_drag_coefficient'],
  ['parametricOffset', 'particle_motion_parametric', 'relative_position'],
  ['parametricDirection', 'particle_motion_parametric', 'direction'],
  ['parametricRotation', 'particle_motion_parametric', 'rotation'],
  ['collisionRadius', 'particle_motion_collision', 'collision_radius'],
  ['collisionDrag', 'particle_motion_collision', 'collision_drag'],
  ['bounciness', 'particle_motion_collision', 'coefficient_of_restitution'],
  ['collisionCondition', 'particle_motion_collision', 'enabled'],
  ['expireOnContact', 'particle_motion_collision', 'expire_on_contact'],
  ['size', 'particle_appearance_billboard', 'size'],
  ['facing', 'particle_appearance_billboard', 'facing_camera_mode'],
  ['billboardDirection', 'particle_appearance_billboard', 'direction.mode'],
  ['minSpeed', 'particle_appearance_billboard', 'direction.min_speed_threshold'],
  ['billboardCustomDirection', 'particle_appearance_billboard', 'direction.custom_direction'],
  ['maxAge', 'particle_lifetime_expression', 'max_lifetime'],
  ['killExpression', 'particle_lifetime_expression', 'expiration_expression'],
  ['startVariables', 'emitter_initialization', 'creation_expression'],
  ['tickVariables', 'emitter_initialization', 'per_update_expression'],
  ['particleUpdate', 'particle_initialization', 'per_update_expression'],
  ['particleRender', 'particle_initialization', 'per_render_expression']
];

export function isBedrockParticleDocument(data) {
  return record(data?.particle_effect);
}

export function importParticleDocument(document, filename = '') {
  const effect = document?.particle_effect;
  if (
    !record(effect) ||
    !record(effect.description) ||
    (effect.description.identifier !== undefined && typeof effect.description.identifier !== 'string') ||
    !record(effect.components)
  )
    throw Error('无效的基岩版粒子文件：缺少标识符或组件');
  const fileStem = String(filename)
    .replaceAll('\\', '/')
    .split('/')
    .at(-1)
    .replace(/(?:\.particle)?\.json$/i, '');
  const fallbackName =
    fileStem
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9_.-]+/g, '_')
      .replace(/^[_.-]+|[_.-]+$/g, '') || 'particle';
  const data = createParticleEditorData(),
    v = data.values,
    c = effect.components;
  const read = (name) => c[componentName(name)];
  const assign = (id, value) => {
    if (value === undefined) return;
    v[id] = Array.isArray(v[id])
      ? v[id].map((fallback, axis) => (value?.[axis] === undefined ? fallback : text(value[axis])))
      : typeof v[id] === 'boolean'
        ? Boolean(value)
        : typeof v[id] === 'number'
          ? Number(value)
          : text(value);
  };
  v.identifier = effect.description.identifier?.trim() ? effect.description.identifier : `cubebricks:${fallbackName}`;
  v.material = effect.description.basic_render_parameters?.material || v.material;
  v.texturePath = effect.description.basic_render_parameters?.texture || '';
  for (const [id, name, path] of bindings) assign(id, path ? get(read(name), path) : read(name));
  if (v.billboardDirection === 'derive_from_velocity') v.billboardDirection = 'velocity';
  if (v.billboardDirection === 'custom_direction') v.billboardDirection = 'custom';
  for (const [id, [prefix, choices]] of Object.entries(variants)) {
    const choice = choices.find((choice) => read(prefix + choice) !== undefined);
    if (choice) v[id] = choice === 'entity_aabb' ? 'entity' : choice;
  }
  const shape = read('emitter_shape_' + (v.shapeMode === 'entity' ? 'entity_aabb' : v.shapeMode));
  if (shape) {
    assign('shapeOffset', shape.offset);
    assign('shapeRadius', shape.radius);
    assign('shapeSize', shape.half_dimensions);
    assign('planeNormal', shape.plane_normal);
    assign('surfaceOnly', shape.surface_only);
    if (Array.isArray(shape.direction)) {
      v.directionMode = 'custom';
      assign('direction', shape.direction);
    } else if (shape.direction) v.directionMode = shape.direction;
  }
  v.motionMode = read('particle_motion_parametric')
    ? 'parametric'
    : read('particle_motion_dynamic')
      ? 'dynamic'
      : 'static';
  v.rotationMode = read('particle_motion_parametric')?.rotation !== undefined ? 'parametric' : 'dynamic';
  v.collisionEnabled = read('particle_motion_collision') !== undefined;
  v.environmentLighting = read('particle_appearance_lighting') !== undefined;
  const billboard = read('particle_appearance_billboard') || {},
    uv = billboard.uv || {},
    flip = uv.flipbook;
  assign('facing', billboard.face_camera_mode);
  v.textureSize = [uv.texture_width ?? uv.texturewidth ?? 16, uv.texture_height ?? uv.textureheight ?? 16];
  v.uvMode = flip ? 'flipbook' : 'static';
  assign('uvStart', flip?.base_UV ?? uv.uv);
  assign('uvSize', flip?.size_UV ?? uv.uv_size);
  assign('uvStep', flip?.step_UV);
  assign('textureFps', flip?.frames_per_second);
  assign('textureMaxFrame', flip?.max_frame);
  assign('stretchToLifetime', flip?.stretch_to_lifetime);
  assign('textureLoop', flip?.loop);
  const color = read('particle_appearance_tinting')?.color;
  if (record(color) && color.gradient) {
    v.colorMode = 'gradient';
    v.colorGradient = pretty(color.gradient);
    assign('colorInterpolant', color.interpolant);
  } else if (typeof color === 'string' && /^#[\da-f]{6}([\da-f]{2})?$/i.test(color)) {
    v.color = color.length === 9 ? '#' + color.slice(3) : color;
    if (color.length === 9) v.colorAlpha = String(parseInt(color.slice(1, 3), 16) / 255);
  } else if (Array.isArray(color) && color.slice(0, 3).every((value) => typeof value === 'number')) {
    v.color =
      '#' +
      color
        .slice(0, 3)
        .map((value) =>
          Math.round(Math.max(0, Math.min(1, value)) * 255)
            .toString(16)
            .padStart(2, '0')
        )
        .join('');
    assign('colorAlpha', color[3]);
  } else if (color !== undefined) {
    v.colorMode = 'expression';
    v.colorExpression = pretty(color);
  }
  assign('killPlane', read('particle_kill_plane'));
  v.killInBlocks = pretty(read('particle_expire_if_in_blocks'));
  v.onlyInBlocks = pretty(read('particle_expire_if_not_in_blocks'));
  v.collisionEvents = pretty(read('particle_motion_collision')?.events);
  for (const owner of ['emitter', 'particle']) {
    const events = read(owner + '_lifetime_events');
    v[owner + 'Creation'] = pretty(events?.creation_event);
    v[owner + 'Expiration'] = pretty(events?.expiration_event);
    v[owner + 'Timeline'] = pretty(events?.timeline);
    if (owner === 'emitter') {
      v.travelDistance = pretty(events?.travel_distance_events);
      v.travelDistanceLoop = pretty(events?.looping_travel_distance_events);
    }
  }
  data.curves = Object.entries(effect.curves || {}).map(([name, curve], index) => ({
    id: 'curve_' + index,
    name,
    type: curve.type || 'linear',
    input: text(curve.input),
    range: text(curve.horizontal_range ?? 1),
    nodes: pretty(curve.nodes)
  }));
  data.events = Object.entries(effect.events || {}).map(([name, event], index) => ({
    id: 'event_' + index,
    name,
    expression: pretty(event.expression),
    effect: event.particle_effect?.effect || '',
    sound: event.sound_effect?.event_name || ''
  }));
  v.quickShape = { disc: 'ring', box: 'rain' }[v.shapeMode] || (v.directionMode === 'inwards' ? 'inward' : 'sphere');
  v.quickTiming = v.rateMode === 'instant' ? 'instant' : 'steady';
  for (const [target, source] of [
    ['quickSpeed', 'speed'],
    ['quickLifetime', 'maxAge'],
    ['quickAmount', v.rateMode === 'instant' ? 'spawnAmount' : 'spawnRate']
  ])
    if (Number.isFinite(Number(v[source]))) v[target] = Number(v[source]);
  v.fullbright = !v.environmentLighting;
  data.sourceDocument = structuredClone(document);
  data.importedValues = structuredClone(v);
  data.importedCurves = structuredClone(data.curves);
  data.importedEvents = structuredClone(data.events);
  const name = fileStem || v.identifier.split(':').at(-1);
  const project = {
    name,
    formatId: 'bedrock_particle',
    textureSize: [...v.textureSize],
    renderType: 'translucent',
    elements: [],
    groups: [],
    outliner: [],
    formatData: { particleEditor: data }
  };
  ensureParticleEditorData(project);
  data.importedValues = structuredClone(data.values);
  data.importedCurves = structuredClone(data.curves);
  data.importedEvents = structuredClone(data.events);
  return project;
}

// Keep the imported document intact until an actual field changes. Unknown
// components, nested event actions and expression forms survive preview edits.
export function particleEditorDocument(data) {
  const v = data.values,
    original = data.sourceDocument;
  const result = original
    ? structuredClone(original)
    : { format_version: '1.10.0', particle_effect: { description: {}, components: {} } };
  const effect = result.particle_effect,
    c = effect.components;
  const baseline = data.importedValues || createParticleEditorData().values;
  const fresh = !original,
    changed = (ids) => ids.some((id) => !same(v[id], baseline[id]));
  const read = (name) => c[componentName(name)];
  const write = (name, value) => {
    c[componentName(name)] = value;
  };
  const merge = (name, value) => write(name, { ...(record(read(name)) ? read(name) : {}), ...value });
  // Unnamed drafts can be edited and previewed, but their exported effect
  // needs the filename-derived identifier too. Preserve the source snapshot.
  if (fresh || changed(['identifier']) || !effect.description.identifier?.trim())
    effect.description.identifier = v.identifier;
  if (fresh || changed(['texturePath', 'material']))
    effect.description.basic_render_parameters = {
      ...effect.description.basic_render_parameters,
      material: v.material,
      texture: v.texturePath
    };
  const forced = new Set();
  for (const [id, [prefix, choices]] of Object.entries(variants))
    if (fresh || changed([id])) {
      for (const choice of choices) delete c[componentName(prefix + choice)];
      const name = prefix + (v[id] === 'entity' ? 'entity_aabb' : v[id]);
      write(name, {});
      forced.add(name);
    }
  if (fresh || changed(['motionMode', 'rotationMode'])) {
    for (const name of ['particle_motion_dynamic', 'particle_motion_parametric']) delete c[componentName(name)];
    if (v.motionMode !== 'static') {
      const name = 'particle_motion_' + v.motionMode;
      write(name, {});
      forced.add(name);
    }
    if (v.rotationMode === 'parametric') {
      forced.add('particle_motion_parametric');
      merge('particle_motion_parametric', {});
    }
  }
  if (fresh || changed(['collisionEnabled'])) {
    if (v.collisionEnabled) {
      merge('particle_motion_collision', {});
      forced.add('particle_motion_collision');
    } else delete c[componentName('particle_motion_collision')];
  }
  const allowed = (name) => {
    if (name === 'particle_motion_collision') return v.collisionEnabled;
    if (name === 'particle_motion_dynamic') return v.motionMode === 'dynamic';
    if (name === 'particle_motion_parametric') return v.motionMode === 'parametric' || v.rotationMode === 'parametric';
    if (name.startsWith('emitter_rate_')) return name === 'emitter_rate_' + v.rateMode;
    if (name.startsWith('emitter_lifetime_')) return name === 'emitter_lifetime_' + v.emitterLifetimeMode;
    return true;
  };
  for (const [id, name, path] of bindings) {
    if (!allowed(name) || !(fresh || forced.has(name) || changed([id]))) continue;
    if (name.endsWith('_initialization') && !v[id] && !read(name)) continue;
    const value =
      id === 'billboardDirection' && v[id] === 'velocity'
        ? 'derive_from_velocity'
        : id === 'billboardDirection' && v[id] === 'custom'
          ? 'custom_direction'
          : id === 'speed'
            ? parsed(v[id], scalar(v[id]))
            : vector(scalar(v[id]));
    if (!path) write(name, value);
    else {
      const object = record(read(name)) ? read(name) : {};
      put(object, path, value);
      write(name, object);
    }
  }
  const shapeFields = [
    'shapeMode',
    'shapeOffset',
    'shapeRadius',
    'shapeSize',
    'planeNormal',
    'surfaceOnly',
    'directionMode',
    'direction'
  ];
  if (fresh || changed(shapeFields)) {
    const name = 'emitter_shape_' + (v.shapeMode === 'entity' ? 'entity_aabb' : v.shapeMode);
    const shape = {
      offset: vector(v.shapeOffset),
      surface_only: v.surfaceOnly,
      direction: v.directionMode === 'custom' ? vector(v.direction) : v.directionMode
    };
    if (['sphere', 'disc'].includes(v.shapeMode)) shape.radius = scalar(v.shapeRadius);
    if (v.shapeMode === 'box') shape.half_dimensions = vector(v.shapeSize);
    if (v.shapeMode === 'disc') shape.plane_normal = vector(v.planeNormal);
    merge(name, shape);
  }
  const uvFields = [
    'uvMode',
    'textureSize',
    'uvStart',
    'uvSize',
    'uvStep',
    'textureFps',
    'textureMaxFrame',
    'stretchToLifetime',
    'textureLoop'
  ];
  if (fresh || changed(uvFields)) {
    const billboard = read('particle_appearance_billboard') || {},
      uv = { ...billboard.uv, texture_width: v.textureSize[0], texture_height: v.textureSize[1] };
    if (v.uvMode === 'flipbook')
      uv.flipbook = {
        ...uv.flipbook,
        base_UV: vector(v.uvStart),
        size_UV: vector(v.uvSize),
        step_UV: vector(v.uvStep),
        frames_per_second: v.textureFps,
        max_frame: scalar(v.textureMaxFrame),
        stretch_to_lifetime: v.stretchToLifetime,
        loop: v.textureLoop
      };
    else {
      delete uv.flipbook;
      uv.uv = vector(v.uvStart);
      uv.uv_size = vector(v.uvSize);
    }
    merge('particle_appearance_billboard', { uv });
  }
  if (fresh || changed(['environmentLighting'])) {
    if (v.environmentLighting) merge('particle_appearance_lighting', {});
    else delete c[componentName('particle_appearance_lighting')];
  }
  if (fresh || changed(['colorMode', 'color', 'colorAlpha', 'colorGradient', 'colorInterpolant', 'colorExpression'])) {
    const old = read('particle_appearance_tinting')?.color;
    const color =
      v.colorMode === 'gradient'
        ? {
            ...(record(old) ? old : {}),
            gradient: parsed(v.colorGradient, old?.gradient || {}),
            interpolant: scalar(v.colorInterpolant)
          }
        : v.colorMode === 'expression'
          ? parsed(v.colorExpression, v.colorExpression)
          : [1, 3, 5].map((index) => parseInt(v.color.slice(index, index + 2), 16) / 255).concat(scalar(v.colorAlpha));
    merge('particle_appearance_tinting', { color });
  }
  for (const [id, name] of [
    ['killPlane', 'particle_kill_plane'],
    ['killInBlocks', 'particle_expire_if_in_blocks'],
    ['onlyInBlocks', 'particle_expire_if_not_in_blocks']
  ])
    if (changed([id])) {
      const value = Array.isArray(v[id])
        ? vector(v[id])
        : parsed(
            v[id],
            v[id]
              .split(/[\n,]/)
              .map((value) => value.trim())
              .filter(Boolean)
          );
      if (value.length) write(name, value);
      else delete c[componentName(name)];
    }
  if (v.collisionEnabled && changed(['collisionEvents']))
    merge('particle_motion_collision', {
      events: parsed(v.collisionEvents, read('particle_motion_collision')?.events || [])
    });
  for (const owner of ['emitter', 'particle']) {
    const name = owner + '_lifetime_events';
    for (const [suffix, key] of [
      ['Creation', 'creation_event'],
      ['Expiration', 'expiration_event'],
      ['Timeline', 'timeline']
    ]) {
      const id = owner + suffix;
      if (changed([id])) merge(name, { [key]: parsed(v[id], v[id]) });
    }
  }
  for (const [id, key] of [
    ['travelDistance', 'travel_distance_events'],
    ['travelDistanceLoop', 'looping_travel_distance_events']
  ])
    if (changed([id]))
      merge('emitter_lifetime_events', { [key]: parsed(v[id], read('emitter_lifetime_events')?.[key] || []) });
  for (const kind of ['curves', 'events']) {
    const previous = data[kind === 'curves' ? 'importedCurves' : 'importedEvents'] || [];
    if (same(data[kind], previous)) continue;
    const entries = effect[kind] || {};
    for (const row of previous) delete entries[row.name];
    for (const row of data[kind]) {
      const before = previous.find((item) => item.id === row.id),
        native = original?.particle_effect?.[kind]?.[before?.name] || {};
      if (kind === 'curves')
        entries[row.name] = {
          ...native,
          type: row.type,
          input: scalar(row.input),
          horizontal_range: scalar(row.range),
          nodes: parsed(row.nodes, native.nodes || [0, 1])
        };
      else {
        const event = { ...native };
        if (row.expression || native.expression !== undefined) event.expression = row.expression;
        if (row.effect || native.particle_effect)
          event.particle_effect = { ...native.particle_effect, effect: row.effect };
        if (row.sound || native.sound_effect) event.sound_effect = { ...native.sound_effect, event_name: row.sound };
        entries[row.name] = event;
      }
    }
    effect[kind] = entries;
  }
  return result;
}
