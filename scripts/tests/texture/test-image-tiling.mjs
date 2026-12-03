import assert from 'node:assert/strict';
import {
  imageTiling,
  imageTileTurns,
  imageSourcePoint,
  imageSourceUv,
  imageDisplayUv,
  imagePaintBounds
} from '../../../src/texture/image/image-tiling.js';
import { modelFormatRegistry } from '../../../src/common/config/model-formats.js';
import { newProjectDefaults, prepareNewProjectData } from '../../../src/project/new-project-options.js';
import { CubeBricksProject } from '../../../src/model.js';
import { createImageSymmetry } from '../../../src/texture/image/image-symmetry.js';
import { ConfigRegistry } from '../../../src/common/core/config-registry.js';
import { ConfigKey, configRegistry } from '../../../src/common/config/app-config.js';

const format = modelFormatRegistry.get('image');
const project = new CubeBricksProject(
  prepareNewProjectData(format, 'en', {
    ...newProjectDefaults(format, 'en'),
    name: 'Tile',
    textureWidth: 16,
    textureHeight: 8
  })
);
assert.notEqual(format.status, 'placeholder');
assert.deepEqual([project.elements.length, project.groups.length], [0, 0]);
assert.deepEqual(project.textureSize, [16, 8]);
assert.equal(imageTiling(project), false);
assert.equal(imageSourcePoint(project, [-1, 2], 16, 8), null);
project.formatData.imageEditor = { tiled: true, rotated: true, pixelGrid: true };
assert.deepEqual(imagePaintBounds(project, 16, 8), { minX: -16, minY: -8, maxX: 32, maxY: 16 });
assert.equal(imageSourcePoint(project, [-17, 0], 16, 8), null);
assert.equal(imageSourcePoint(project, [32, 0], 16, 8), null);
assert.deepEqual(
  [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0]
  ].map(([x, y]) => imageTileTurns(project, x, y)),
  [0, 1, 2, 3]
);
for (const [width, height] of [
  [8, 8],
  [16, 8],
  [7, 11]
]) {
  for (let row = -1; row <= 1; row++)
    for (let col = -1; col <= 1; col++) {
      const seen = new Set();
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const display = [col * width + x, row * height + y];
          const source = imageSourcePoint(project, display, width, height);
          assert.ok(source[0] >= 0 && source[0] < width && source[1] >= 0 && source[1] < height);
          seen.add(source.join());
          const continuous = imageSourceUv(
            project,
            display.map((v) => v + 0.5),
            width,
            height,
            [col, row]
          );
          assert.deepEqual(source, continuous.map(Math.floor));
          const back = imageDisplayUv(project, continuous, width, height, [col, row]);
          back.forEach((v, i) => assert.ok(Math.abs(v - display[i] - 0.5) < 1e-9));
        }
      if (width === height) assert.equal(seen.size, width * height, 'quarter turns preserve every square texel');
    }
}
project.formatData.imageEditor.rotated = false;
assert.deepEqual(imageSourcePoint(project, [16, 3], 16, 8), [0, 3]);
assert.deepEqual(imageSourcePoint(project, [-1, 3], 16, 8), [15, 3]);
const restored = new CubeBricksProject(JSON.parse(JSON.stringify(project)));
assert.deepEqual(restored.formatData.imageEditor, project.formatData.imageEditor);
assert.deepEqual(restored.textureSize, [16, 8]);
assert.equal(imageTiling({ formatId: 'bedrock_entity', formatData: project.formatData }), false);
assert.equal(createImageSymmetry(project, 8, 8), null);
project.formatData.imageEditor.symmetryX = true;
assert.deepEqual(createImageSymmetry(project, 8, 8)(1, 2), [
  [1, 2],
  [6, 2]
]);
project.formatData.imageEditor.symmetryY = true;
assert.deepEqual(createImageSymmetry(project, 8, 8)(1, 2), [
  [1, 2],
  [6, 2],
  [1, 5],
  [6, 5]
]);
project.formatData.imageEditor.symmetryX = false;
project.formatData.imageEditor.symmetryY = false;
project.formatData.imageEditor.symmetryRadial = true;
assert.deepEqual(createImageSymmetry(project, 8, 8)(1, 2), [
  [1, 2],
  [5, 1],
  [6, 5],
  [2, 6]
]);
project.formatData.imageEditor.symmetryX = true;
assert.equal(createImageSymmetry(project, 8, 8)(1, 2).length, 8);
assert.deepEqual(createImageSymmetry(project, 7, 7)(3, 3), [[3, 3]], 'central texel is emitted only once');
assert.deepEqual(
  createImageSymmetry(project, 8, 8)(-1, 2),
  [],
  'clipped brush pixels do not reappear inside the image'
);
for (const [width, height] of [
  [8, 8],
  [7, 7],
  [9, 13]
]) {
  const symmetry = createImageSymmetry(project, width, height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const points = symmetry(x, y);
      assert.equal(points.length, new Set(points.map((p) => p.join())).size);
      assert.ok(
        points.every(
          ([px, py]) => Number.isInteger(px) && Number.isInteger(py) && px >= 0 && px < width && py >= 0 && py < height
        )
      );
    }
}
assert.equal(createImageSymmetry({ formatId: 'bedrock_entity', formatData: project.formatData }, 8, 8), null);
const saved = new Map();
const storage = { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
const preferences = new ConfigRegistry({ storage });
preferences.registerMany(configRegistry.list());
const previous = preferences.exportValues();
preferences.set(ConfigKey.PAINT_IMAGE_BUCKET_SCOPE, 'contiguous');
const reopened = new ConfigRegistry({ storage });
reopened.registerMany(configRegistry.list());
assert.equal(reopened.get(ConfigKey.PAINT_IMAGE_BUCKET_SCOPE), 'contiguous', 'image bucket selection survives restart');
for (const [key, value] of Object.entries(previous))
  if (key !== ConfigKey.PAINT_IMAGE_BUCKET_SCOPE)
    assert.deepEqual(reopened.get(key), value, 'saving the image bucket leaves other preferences intact');
assert.throws(() => preferences.set(ConfigKey.PAINT_IMAGE_BUCKET_SCOPE, 'face'));
console.log(
  'Image tiling: all nine cells, quarter turns, rectangular images, continuous gestures and project round-trip passed.'
);
