import assert from 'node:assert/strict';
import { CubeBricksProject, Cube, Group } from '../../../src/model.js';
import { createAnimationAssets } from '../../../src/animation/io/assets-controller.js';
import { exportBedrockAnimations, importBedrockAnimations } from '../../../src/animation/io/bedrock.js';
import { createAnimationPoseSampler } from '../../../src/animation/preview/pose-sampler.js';
import { molangTokens } from '../../../src/common/molang/syntax.js';
import { installedBlockbenchRuntime } from './support/blockbench-runtime.mjs';

const names = new Map([['bone', 'bone']]),
  bb = installedBlockbenchRuntime();
const near = (actual, expected, detail) =>
  actual.forEach((v, axis) =>
    assert.ok(Math.abs(v - expected[axis]) < 2e-6, `${detail} axis ${axis}: ${v} != ${expected[axis]}`)
  );
const project = new CubeBricksProject({
  name: 'door',
  formatId: 'bedrock_entity',
  elements: [new Cube({ uid: 'cube' })],
  groups: [new Group({ uid: 'bone', name: 'bone', children: ['cube'] })],
  outliner: ['bone'],
  animations: [
    {
      name: 'door',
      fps: 24,
      length: 91,
      tracks: {
        bone: {
          position: [0, 39, 42, 88, 91].map((frame, i) => ({
            frame,
            value: [
              [0, 0, 0],
              [0, 0, 0],
              [1, 0, 0],
              [-29, 0, 0],
              [-28, 0, 0]
            ][i]
          })),
          transitions: {
            position: [
              { from: 0, to: 39, type: 'linear' },
              { from: 39, to: 42, type: 'catmullrom' },
              { from: 42, to: 88, type: 'step', args: [40] },
              { from: 88, to: 91, type: 'easeinbounce' }
            ]
          }
        }
      }
    }
  ]
});

// Exercise the actual controller used by both the animation card button and
// the main export dialog. Inspect what it gives the desktop file saver.
const previousWindow = globalThis.window;
let payload = null;
globalThis.window = {
  cubeBricksDesktop: {
    async exportProject(value) {
      payload = value;
      return true;
    }
  }
};
const nodes = new Map(
  ['#animationImportInput', '#animationImport', '#animationExport'].map((id) => [id, { addEventListener() {} }])
);
const messages = [];
const controller = createAnimationAssets({
  state: { project, projectHomeActive: false },
  $: (selector) => nodes.get(selector),
  activeClip: () => project.animations[0],
  onImported() {},
  toast: (value) => messages.push(value)
});
try {
  for (const gecko of [false, true]) {
    project.formatData.geckoLib = gecko;
    const before = JSON.stringify(project);
    await controller.exportAnimations();
    assert.equal(messages.at(-1), 'ui.animation-exported');
    assert.equal(payload.assetType, 'animation');
    assert.equal(payload.extension, 'json');
    const actual = JSON.parse(payload.modelContent);
    assert.deepEqual(
      actual,
      JSON.parse(JSON.stringify(exportBedrockAnimations(project.animations, names, project.name, { gecko })))
    );
    assert.equal(JSON.stringify(project), before, 'JSON export does not mutate source animation/format');
    const channel = actual.animations['animation.door.door'].bones.bone.position;
    assert.ok(channel[String(88 / 24)], 'the actual save payload retains full timestamp precision');
    assert.equal(!!channel['1.75'].vector, gecko, 'the project toggle controls the actual file dialect');
  }
} finally {
  globalThis.window = previousWindow;
}

// These comparisons used to bypass formatting on all-linear channels and on
// unchanged imported data. Cover both bound and unresolved imported bones.
const importedDocument = {
  format_version: '1.8.0',
  animations: {
    test: {
      bones: {
        bone: { position: ['q.anim_time<=.5?1:2', '.5', '1e-7'], custom: 'keep' },
        unresolved: { position: ['q.anim_time>=.5?3:4', '.25', '1e-8'] }
      }
    }
  }
};
const imported = importBedrockAnimations(importedDocument, project, names);
const original = JSON.stringify(imported);
const native = exportBedrockAnimations(imported, names);
for (const bone of Object.values(native.animations.test.bones)) {
  assert.ok(bone.position[0].startsWith('return '), 'cached native formulas also protect axis conversion');
  for (const source of bone.position)
    assert.ok(
      molangTokens(source)
        .filter((t) => t.kind === 'number')
        .every((t) => !t.text.startsWith('.') && !/e/i.test(t.text))
    );
}
assert.equal(native.animations.test.bones.bone.custom, 'keep');
assert.equal(JSON.stringify(imported), original, 'formatting cached native channels leaves imported sources intact');
if (bb) {
  const sampler = createAnimationPoseSampler();
  for (const frame of [0, 3, 12, 18, 24]) {
    const expected = sampler.sample(project, imported[0], 'bone', frame).position;
    const values = native.animations.test.bones.bone.position.map((value, axis) =>
      bb.evaluate(axis === 0 ? bb.invert(value) : value, frame / 24)
    );
    near(values, expected, `native JSON imported by BB at ${frame}`);
  }
}

const cachedGecko = importBedrockAnimations(
  {
    animations: {
      test: {
        bones: {
          bone: { position: { '0': { vector: [1, 2, 3] }, '1': { vector: [4, 5, 6], easing: 'easeInQuint' } } },
          unresolved: { position: { '0': { vector: [1, 2, 3] }, '1': { vector: [4, 5, 6], easing: 'catmullrom' } } }
        }
      }
    }
  },
  project,
  names
);
const geckoOutput = exportBedrockAnimations(cachedGecko, names, 'test', { gecko: true });
for (const bone of Object.values(geckoOutput.animations.test.bones)) {
  assert.equal(bone.position['1'].easing, 'linear', 'cached Gecko paths also compile incompatible easing');
  assert.ok(bone.position['1'].vector.some((v) => typeof v === 'string'));
}

// BB's importer applies invertMolang to Bedrock vectors too, not just BBmodels.
// Test the pure JSON pre/post interpolation with its installed real interpreter.
if (bb) {
  const doc = exportBedrockAnimations(project.animations, names);
  const channel = doc.animations['animation.model.door'].bones.bone.position;
  const keys = Object.entries(channel).map(([time, entry]) => ({
    time: Number(time),
    ...(Array.isArray(entry) ? { pre: entry, post: entry } : entry)
  }));
  const sampler = createAnimationPoseSampler();
  for (let frame = 0.125; frame < 91; frame += 0.125) {
    if ([39, 42, 88].includes(frame)) continue;
    const time = frame / 24,
      i = Math.max(
        0,
        keys.findLastIndex((k) => k.time <= time)
      ),
      left = keys[i],
      right = keys[i + 1];
    const read = (values) => values.map((v, axis) => bb.evaluate(axis === 0 ? bb.invert(v) : v, time));
    const a = read(left.post),
      b = read(right.pre),
      u = (time - left.time) / (right.time - left.time);
    near(
      a.map((v, axis) => v + (b[axis] - v) * u),
      sampler.sample(project, project.animations[0], 'bone', frame).position,
      `Bedrock JSON ${frame}`
    );
  }
}
console.log(
  `Animation JSON: actual save payload, both dialects, cached native channels, unresolved bones${bb ? ', installed BB interpreter + JSON axis conversion' : ''} passed.`
);
