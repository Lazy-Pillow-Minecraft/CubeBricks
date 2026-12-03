// Authoring fields are project-owned. Texture references come from the user's
// imports; this editor ships no sprite presets or example particle projects.
const field = (id, zh, en, type = 'expression', value = '0', options = null, when = null) => ({
  id,
  label: [zh, en],
  type,
  value,
  options,
  when
});
const group = (id, zh, en, fields = [], collection = null) => ({ id, label: [zh, en], fields, collection });
const page = (id, zh, en, icon, groups) => ({ id, label: [zh, en], icon, groups });
const option = (value, zh, en) => ({ value, label: [zh, en] });
const mode = (id, zh, en, value, options) => field(id, zh, en, 'select', value, options);
const check = (id, zh, en, value = false) => field(id, zh, en, 'checkbox', value);
const vector = (id, zh, en, value = ['0', '0', '0']) => field(id, zh, en, 'vector', value);
const num = (id, zh, en, value) => field(id, zh, en, 'number', value);

export const PARTICLE_PAGES = [
  page('setup', '快速設定', 'Quick Setup', 'home-tools', [
    group('quick-shape', '形狀與運動', 'Shape & Motion', [
      field('quickShape', '形狀', 'Shape', 'choices', 'sphere', [
        option('sphere', '球體', 'Sphere'),
        option('rain', '雨', 'Rain'),
        option('ring', '圓環', 'Ring'),
        option('inward', '向中心聚集', 'Gravitate to Center')
      ]),
      num('quickSpeed', '速度', 'Speed', 0)
    ]),
    group('quick-time', '時序', 'Timing', [
      field('quickTiming', '發射方式', 'Emission', 'choices', 'steady', [
        option('instant', '爆發', 'Burst'),
        option('steady', '持續', 'Steady')
      ]),
      num('quickAmount', '數量', 'Amount', 4),
      num('quickLifetime', '粒子壽命', 'Particle Lifetime', 2)
    ]),
    group('quick-physics', '物理', 'Physics', [
      field('quickPhysics', '物理類型', 'Physics Type', 'choices', 'none', [
        option('none', '無', 'None'),
        option('solid', '固體', 'Solid'),
        option('smoke', '煙霧', 'Smoke'),
        option('ball', '彈球', 'Ball'),
        option('paper', '紙片', 'Paper')
      ]),
      check('randomRotation', '隨機旋轉', 'Random Rotation'),
      check('fullbright', '自發光', 'Glow in the Dark', true)
    ])
  ]),
  page('file', '文件', 'File', 'save', [
    group('identity', '粒子效果', 'Particle Effect', [
      field('identifier', '標識符', 'Identifier', 'text', 'cubebricks:particle')
    ]),
    group('space', '空間', 'Space', [
      check('localPosition', '局部位置', 'Local Position'),
      check('localRotation', '局部旋轉', 'Local Rotation'),
      check('localVelocity', '局部速度', 'Local Velocity')
    ])
  ]),
  page('emitter', '發射器', 'Emitter', 'particle', [
    group('rate', '發射數量', 'Spawn Amount', [
      mode('rateMode', '模式', 'Mode', 'steady', [
        option('steady', '持續', 'Steady'),
        option('instant', '瞬間', 'Instant'),
        option('manual', '手動', 'Manual')
      ]),
      field('spawnRate', '發射速率', 'Rate', 'expression', '4', null, { rateMode: 'steady' }),
      field('spawnAmount', '數量', 'Amount', 'expression', '4', null, { rateMode: 'instant' }),
      field('maxParticles', '最大數量', 'Maximum', 'expression', '100', null, { rateMode: ['steady', 'manual'] })
    ]),
    group('emitter-life', '發射器壽命', 'Emitter Lifetime', [
      mode('emitterLifetimeMode', '模式', 'Mode', 'looping', [
        option('looping', '循環', 'Looping'),
        option('once', '單次', 'Once'),
        option('expression', '表達式', 'Expression')
      ]),
      field('activeTime', '啟用時間', 'Active Time', 'expression', '2', null, {
        emitterLifetimeMode: ['looping', 'once']
      }),
      field('sleepTime', '休眠時間', 'Sleep Time', 'expression', '0', null, { emitterLifetimeMode: 'looping' }),
      field('activationExpression', '啟用條件', 'Activation', 'expression', '1', null, {
        emitterLifetimeMode: 'expression'
      }),
      field('expirationExpression', '結束條件', 'Expiration', 'expression', '0', null, {
        emitterLifetimeMode: 'expression'
      })
    ]),
    group('shape', '發射形狀', 'Spawn Shape', [
      mode('shapeMode', '模式', 'Mode', 'sphere', [
        option('point', '點', 'Point'),
        option('sphere', '球體', 'Sphere'),
        option('box', '方盒', 'Box'),
        option('disc', '圓盤', 'Disc'),
        option('entity', '實體邊界', 'Entity Bounds')
      ]),
      vector('shapeOffset', '偏移', 'Offset'),
      field('shapeRadius', '半徑', 'Radius', 'expression', '1', null, { shapeMode: ['sphere', 'disc'] }),
      { ...vector('shapeSize', '方盒尺寸', 'Box Size', ['1', '1', '1']), when: { shapeMode: 'box' } },
      { ...vector('planeNormal', '平面法向', 'Plane Normal', ['0', '1', '0']), when: { shapeMode: 'disc' } },
      check('surfaceOnly', '僅表面', 'Surface Only')
    ])
  ]),
  page('motion', '運動', 'Motion', 'motion', [
    group('motion', '運動', 'Motion', [
      mode('motionMode', '模式', 'Mode', 'dynamic', [
        option('dynamic', '動態', 'Dynamic'),
        option('parametric', '參數化', 'Parametric'),
        option('static', '靜態', 'Static')
      ]),
      mode('directionMode', '方向', 'Direction', 'outwards', [
        option('outwards', '向外', 'Outwards'),
        option('inwards', '向內', 'Inwards'),
        option('custom', '自訂', 'Custom')
      ]),
      { ...vector('direction', '自訂方向', 'Custom Direction', ['0', '1', '0']), when: { directionMode: 'custom' } },
      field('speed', '初始速度', 'Initial Speed', 'expression', '0'),
      { ...vector('acceleration', '加速度', 'Acceleration'), when: { motionMode: 'dynamic' } },
      field('linearDrag', '線性阻力', 'Linear Drag', 'expression', '0', null, { motionMode: 'dynamic' }),
      { ...vector('parametricOffset', '位置偏移', 'Position Offset'), when: { motionMode: 'parametric' } },
      {
        ...vector('parametricDirection', '方向向量', 'Direction Vector', ['0', '1', '0']),
        when: { motionMode: 'parametric' }
      }
    ]),
    group('rotation', '旋轉', 'Rotation', [
      mode('rotationMode', '模式', 'Mode', 'dynamic', [
        option('dynamic', '動態', 'Dynamic'),
        option('parametric', '參數化', 'Parametric')
      ]),
      field('initialRotation', '初始旋轉', 'Initial Rotation'),
      field('rotationSpeed', '旋轉速度', 'Rotation Speed'),
      field('rotationAcceleration', '旋轉加速度', 'Rotation Acceleration'),
      field('rotationDrag', '旋轉阻力', 'Rotation Drag'),
      field('parametricRotation', '旋轉表達式', 'Rotation Expression', 'expression', '0', null, {
        rotationMode: 'parametric'
      })
    ]),
    group('collision', '碰撞', 'Collision', [
      check('collisionEnabled', '啟用碰撞', 'Enable Collision'),
      field('collisionRadius', '碰撞半徑', 'Collision Radius', 'expression', '0.1'),
      field('collisionDrag', '碰撞阻力', 'Collision Drag'),
      field('bounciness', '彈性', 'Bounciness'),
      field('collisionCondition', '碰撞條件', 'Collision Condition', 'expression', '1'),
      field('collisionEvents', '碰撞事件', 'Collision Events', 'text', ''),
      check('expireOnContact', '接觸後消失', 'Expire on Contact')
    ])
  ]),
  page('appearance', '外觀', 'Appearance', 'gradient', [
    group('appearance', '外觀', 'Appearance', [
      field('size', '尺寸', 'Size', 'vector2', ['0.1', '0.1']),
      mode('material', '材質', 'Material', 'particles_alpha', [
        option('particles_alpha', '半透明', 'Alpha'),
        option('particles_blend', '混合', 'Blend'),
        option('particles_add', '相加', 'Additive'),
        option('particles_opaque', '不透明', 'Opaque')
      ]),
      mode('facing', '朝向', 'Facing', 'rotate_xyz', [
        option('rotate_xyz', '始終面向鏡頭', 'Rotate XYZ'),
        option('rotate_y', '繞 Y 軸面向鏡頭', 'Rotate Y'),
        option('lookat_xyz', '朝向鏡頭位置', 'Look at XYZ'),
        option('lookat_y', '繞 Y 軸朝向鏡頭', 'Look at Y'),
        option('direction_x', '沿 X 軸方向', 'Direction X'),
        option('direction_y', '沿 Y 軸方向', 'Direction Y'),
        option('direction_z', '沿 Z 軸方向', 'Direction Z'),
        option('emitter_transform_xy', '發射器 XY 平面', 'Emitter XY'),
        option('emitter_transform_xz', '發射器 XZ 平面', 'Emitter XZ'),
        option('emitter_transform_yz', '發射器 YZ 平面', 'Emitter YZ')
      ]),
      mode('billboardDirection', '朝向來源', 'Direction Source', 'velocity', [
        option('velocity', '速度方向', 'Velocity'),
        option('custom', '自訂', 'Custom')
      ]),
      field('minSpeed', '最小速度', 'Minimum Speed', 'expression', '0.01', null, { billboardDirection: 'velocity' }),
      {
        ...vector('billboardCustomDirection', '自訂方向', 'Custom Direction', ['0', '1', '0']),
        when: { billboardDirection: 'custom' }
      },
      check('environmentLighting', '環境光照', 'Environment Lighting')
    ]),
    group('color', '顏色', 'Color', [
      mode('colorMode', '顏色模式', 'Color Mode', 'solid', [
        option('solid', '單色', 'Solid'),
        option('gradient', '漸變', 'Gradient'),
        option('expression', '表達式', 'Expression')
      ]),
      field('color', '顏色', 'Color', 'color', '#ffffff', null, { colorMode: 'solid' }),
      field('colorAlpha', '不透明度', 'Opacity', 'expression', '1'),
      field(
        'colorInterpolant',
        '插值',
        'Interpolant',
        'expression',
        'variable.particle_age / variable.particle_lifetime',
        null,
        { colorMode: 'gradient' }
      ),
      field('colorGradient', '漸變色標', 'Gradient Stops', 'multiline', '0: #ffffff\n1: #ffffff', null, {
        colorMode: 'gradient'
      }),
      field('colorExpression', '顏色表達式', 'Color Expression', 'script', '', null, { colorMode: 'expression' })
    ])
  ]),
  page('texture', '紋理與 UV', 'Texture & UV', 'texture-import', [
    group('texture', '紋理', 'Texture', [field('texturePath', '紋理路徑', 'Texture Path', 'text', '')], 'texture'),
    group('uv', 'UV', 'UV', [
      mode('uvMode', '模式', 'Mode', 'static', [
        option('static', '靜態', 'Static'),
        option('flipbook', '手翻書', 'Flipbook')
      ]),
      field('textureSize', '紋理尺寸', 'Texture Size', 'number2', [16, 16]),
      field('uvStart', '起點', 'UV Start', 'vector2', ['0', '0']),
      field('uvSize', '寬高', 'UV Size', 'vector2', ['16', '16']),
      { ...field('uvStep', '逐幀位移', 'Frame Step', 'vector2', ['0', '16']), when: { uvMode: 'flipbook' } },
      { ...num('textureFps', '幀率', 'FPS', 8), when: { uvMode: 'flipbook' } },
      field('textureMaxFrame', '最大幀', 'Maximum Frame', 'expression', '1', null, { uvMode: 'flipbook' }),
      { ...check('stretchToLifetime', '延展至粒子壽命', 'Stretch to Lifetime'), when: { uvMode: 'flipbook' } },
      { ...check('textureLoop', '循環', 'Loop'), when: { uvMode: 'flipbook' } }
    ])
  ]),
  page('lifetime', '時間', 'Time', 'animation', [
    group('lifetime', '粒子壽命', 'Particle Lifetime', [
      field('maxAge', '最大存活時間', 'Maximum Age', 'expression', '2'),
      field('killExpression', '消失條件', 'Expiration Expression'),
      field('killPlane', '消失平面', 'Expiration Plane', 'vector4', ['0', '1', '0', '0']),
      field('killInBlocks', '進入方塊時消失', 'Expire in Blocks', 'multiline', ''),
      field('onlyInBlocks', '僅存活於指定方塊', 'Only in Blocks', 'multiline', '')
    ])
  ]),
  page('events', '事件', 'Events', 'keyframe', [
    group('events', '事件', 'Events', [], 'events'),
    group('emitter-events', '發射器事件觸發', 'Emitter Event Triggers', [
      field('emitterCreation', '建立時', 'On Creation', 'text', ''),
      field('emitterExpiration', '結束時', 'On Expiration', 'text', ''),
      field('travelDistance', '行進距離', 'Travel Distance', 'multiline', ''),
      field('travelDistanceLoop', '循環行進距離', 'Looping Travel Distance', 'multiline', ''),
      field('emitterTimeline', '時間軸', 'Timeline', 'multiline', '')
    ]),
    group('particle-events', '粒子事件觸發', 'Particle Event Triggers', [
      field('particleCreation', '建立時', 'On Creation', 'text', ''),
      field('particleExpiration', '結束時', 'On Expiration', 'text', ''),
      field('particleTimeline', '時間軸', 'Timeline', 'multiline', '')
    ])
  ]),
  page('variables', '變量與曲線', 'Variables & Curves', 'variables', [
    group('variables', '變量', 'Variables', [
      field('startVariables', '初始化變量', 'Creation Expression', 'script', ''),
      field('tickVariables', '每幀更新', 'Per-update Expression', 'script', ''),
      field('particleUpdate', '粒子更新', 'Particle Update', 'script', ''),
      field('particleRender', '粒子渲染', 'Particle Render', 'script', '')
    ]),
    group('curves', '曲線', 'Curves', [], 'curves')
  ])
];

export const PARTICLE_FIELDS = new Map(
  PARTICLE_PAGES.flatMap((page) => page.groups.flatMap((group) => group.fields)).map((field) => [field.id, field])
);
export function createParticleEditorData() {
  return {
    version: 1,
    values: Object.fromEntries([...PARTICLE_FIELDS].map(([id, field]) => [id, structuredClone(field.value)])),
    curves: [],
    events: [],
    textureSource: null
  };
}

const preparedData = new WeakSet();
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const sourceText = (value, fallback = '') => (typeof value === 'string' ? value.slice(0, 16384) : fallback);

export function ensureParticleEditorData(project) {
  if (!record(project.formatData)) project.formatData = {};
  if (!record(project.formatData.particleEditor)) project.formatData.particleEditor = createParticleEditorData();
  const data = project.formatData.particleEditor;
  if (preparedData.has(data)) return data;
  if (!record(data.values)) data.values = {};
  for (const [id, field] of PARTICLE_FIELDS) {
    const value = data.values[id],
      fallback = field.value;
    if (Array.isArray(fallback)) {
      data.values[id] = fallback.map((component, axis) =>
        typeof component === 'number'
          ? Number.isFinite(value?.[axis])
            ? value[axis]
            : component
          : sourceText(value?.[axis], component)
      );
    } else if (typeof fallback === 'boolean') data.values[id] = typeof value === 'boolean' ? value : fallback;
    else if (typeof fallback === 'number') data.values[id] = Number.isFinite(value) ? value : fallback;
    else if (field.options)
      data.values[id] =
        field.options.some((option) => option.value === value) ||
        (data.sourceDocument && data.importedValues?.[id] === value && typeof value === 'string')
          ? value
          : fallback;
    else data.values[id] = sourceText(value, fallback);
  }
  for (const kind of ['curves', 'events']) {
    const used = new Set();
    data[kind] = (Array.isArray(data[kind]) ? data[kind] : [])
      .filter(record)
      .slice(0, 256)
      .map((row) => {
        let id = sourceText(row.id).slice(0, 128);
        if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id) || used.has(id)) id = crypto.randomUUID();
        used.add(id);
        const name = sourceText(row.name);
        const imported = data.importedCurves?.find((item) => item.id === id);
        return kind === 'curves'
          ? {
              id,
              name,
              type:
                ['linear', 'catmull_rom', 'bezier', 'bezier_chain'].includes(row.type) || imported?.type === row.type
                  ? sourceText(row.type, 'linear')
                  : 'linear',
              input: sourceText(row.input),
              range: sourceText(row.range, '1'),
              nodes: sourceText(row.nodes, '0, 1')
            }
          : {
              id,
              name,
              expression: sourceText(row.expression),
              effect: sourceText(row.effect),
              sound: sourceText(row.sound)
            };
      });
  }
  if (typeof data.textureSource !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/i.test(data.textureSource))
    data.textureSource = null;
  data.version = 1;
  preparedData.add(data);
  return data;
}
export function particleFieldVisible(field, values) {
  return (
    !field.when ||
    Object.entries(field.when).every(([id, allowed]) =>
      (Array.isArray(allowed) ? allowed : [allowed]).includes(values[id])
    )
  );
}

export function updateParticleField(data, id, value) {
  data.values[id] = value;
  const v = data.values;
  if (id === 'quickShape') {
    v.shapeMode = { sphere: 'sphere', rain: 'box', ring: 'disc', inward: 'sphere' }[value];
    v.directionMode = value === 'rain' ? 'custom' : value === 'inward' ? 'inwards' : 'outwards';
    if (value === 'rain') v.direction = ['0', '-1', '0'];
  }
  if (id === 'quickSpeed') v.speed = String(value);
  if (id === 'quickTiming') v.rateMode = value;
  if (id === 'quickAmount' || id === 'quickTiming')
    v[v.quickTiming === 'steady' ? 'spawnRate' : 'spawnAmount'] = String(v.quickAmount);
  if (id === 'quickLifetime') v.maxAge = String(value);
  if (id === 'randomRotation') v.initialRotation = value ? 'math.random(0, 360)' : '0';
  if (id === 'fullbright') v.environmentLighting = !value;
  if (id === 'quickPhysics') {
    v.acceleration =
      value === 'none'
        ? ['0', '0', '0']
        : value === 'smoke'
          ? ['0', '1', '0']
          : value === 'paper'
            ? ['0', '-0.5', '0']
            : ['0', '-9.8', '0'];
    v.collisionEnabled = value === 'solid' || value === 'ball';
    v.linearDrag = value === 'smoke' ? '1' : value === 'paper' ? '0.5' : '0';
    v.bounciness = value === 'ball' ? '0.6' : '0';
  }
}
