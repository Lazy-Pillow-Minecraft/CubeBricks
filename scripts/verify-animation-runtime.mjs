import { createFramePlayback } from '../src/texture/frames/frame-playback-controller.js';
import { splitTextureAnimation } from '../src/texture/assets/animation-import.js';
import { activeTextureFrame, selectTextureFrame, textureFramePosition } from '../src/common/core/frame-links.js';
import {
  compositeLayers,
  flipbookFrame,
  layerDisplayRows,
  layerRasterCache
} from '../src/common/core/texture-features.js';
import { bindPaintCanvas, boundPaintLayer } from '../src/paint/canvas-layer-binding.js';
import { createPaintStrokeController } from '../src/paint/stroke-controller.js';
import { snapshotEditableTexture } from '../src/texture/save/source-snapshot.js';
import { createLayerThumbnailUpdates } from '../src/texture/layers/layer-thumbnail-controller.js';

export async function verifyAnimationRuntime() {
  const check = (value, message) => {
      if (!value) throw Error(message);
    },
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const root = document.createElement('div');
  root.style.cssText = 'position:fixed;left:80px;top:80px;width:240px;z-index:9999';
  root.innerHTML =
    '<div id="textureFrameProgress" class="texture-frame-progress"><div class="texture-frame-track"><input id="textureFramePosition" type="range" min="0" step="0.001"><div id="textureFrameTicks" class="texture-frame-ticks"></div></div><div class="texture-frame-status"><span id="textureFramePositionLabel"></span><button id="textureFramePlay"></button><span id="textureFrameTotalLabel"></span></div></div>';
  document.body.append(root);
  const $ = (selector) => root.querySelector(selector),
    asset = (id) => ({
      _uid: id,
      animation: {
        enabled: true,
        fps: 4,
        interpolate: true,
        frames: [0, 1, 2].map((i) => ({ uid: id + i, name: String(i) }))
      }
    });
  const a = asset('a'),
    b = asset('b'),
    state = { textureAssets: [a, b] },
    changes = [];
  let active = a;
  const playback = createFramePlayback({
    $,
    state,
    activeTextureAsset: () => active,
    getAllTextureAssets: () => state.textureAssets,
    onChange: (change) => changes.push(change)
  });
  try {
    playback.render();
    const track = $('.texture-frame-track').getBoundingClientRect(),
      status = $('.texture-frame-status').getBoundingClientRect(),
      button = $('#textureFramePlay').getBoundingClientRect();
    check(track.bottom <= status.top, 'timeline is above its controls');
    check(
      Math.abs(button.x + button.width / 2 - (status.x + status.width / 2)) < 1,
      'play button is centered independently of frame digits'
    );
    check(
      $('#textureFramePositionLabel').textContent === '1' && $('#textureFrameTotalLabel').textContent === '3',
      'current and total frame labels are separate'
    );
    $('#textureFramePositionLabel').textContent = '100000000000';
    $('#textureFrameTotalLabel').textContent = '100000000000000';
    check(
      $('.texture-frame-track').getBoundingClientRect().width === track.width,
      'long frame numbers do not change timeline length'
    );
    check(
      getComputedStyle($('#textureFrameTicks')).overflowX === 'hidden' &&
        getComputedStyle($('#textureFrameTicks').firstElementChild, '::before').height === '6px',
      'frame marks are clipped to the rail and match its thickness'
    );
    playback.render();
    $('#textureFramePlay').click();
    await wait(90);
    const initial = textureFramePosition(a);
    active = b;
    playback.render();
    check($('#textureFramePlay').getAttribute('aria-pressed') === 'false', 'another texture starts paused');
    $('#textureFramePlay').click();
    await wait(100);
    check(textureFramePosition(a) > initial && textureFramePosition(b) > 0.1, 'both textures advance independently');
    $('#textureFramePlay').click();
    const paused = textureFramePosition(b);
    await wait(90);
    check(
      textureFramePosition(b) === paused && textureFramePosition(a) > initial,
      'pausing one texture leaves the other playing'
    );
    active = a;
    playback.render();
    $('#textureFrameTicks [data-frame-index="2"]').click();
    window.dispatchEvent(new Event('blur'));
    document.dispatchEvent(new Event('visibilitychange'));
    selectTextureFrame(a, a.animation.frames[1].uid);
    await wait(70);
    check(
      playback.isPlaying(a) && textureFramePosition(a) > 1,
      'seek, selection, blur and background events do not pause'
    );
    check(
      changes.some((change) => change.asset === a) && changes.some((change) => change.asset === b),
      'updates identify the animated texture'
    );
    const restored = structuredClone(a);
    state.textureAssets[0] = restored;
    active = restored;
    await wait(60);
    check(playback.isPlaying(restored), 'replacing a texture during undo keeps its logical playback state');
    $('#textureFramePlay').click();
  } finally {
    state.textureAssets = [];
    root.remove();
    await wait(25);
  }
  const image = document.createElement('canvas');
  image.width = 16;
  image.height = 8;
  const context = image.getContext('2d');
  ['#ff0000', '#00ff00', '#0000ff', '#ffff00'].forEach((color, index) => {
    context.fillStyle = color;
    context.fillRect((index % 2) * 8, Math.floor(index / 2) * 4, 8, 4);
  });
  const imported = splitTextureAnimation(image, {
    animation: { width: 8, height: 4, frametime: 4, interpolate: true, frames: [2, { index: 0, time: 8 }, 2] }
  });
  imported._uid = 'imported';
  check(
    imported.layers.length === 4 && imported.layers.every((layer) => layer.parentUid === null),
    'sprite sheet becomes a flat layer list'
  );
  check(imported.uvWidth === 8 && imported.uvHeight === 4, 'texture keeps single-frame dimensions');
  check(
    imported.animation.fps === 5 && imported.animation.interpolate && imported.animation.frames[1].duration === 2,
    'metadata keeps timing and interpolation'
  );
  check(
    imported.animation.frames[0].layerUids[0] === imported.animation.frames[2].layerUids[0] &&
      imported.animation.frames[0].uid !== imported.animation.frames[2].uid,
    'repeated sequence entries share a raster layer, not frame identity'
  );
  const order = layerDisplayRows(imported.layers).map(({ layer }) => layer.uid);
  check(
    order[0] === imported.animation.frames[0].layerUids[0] && order[1] === imported.animation.frames[1].layerUids[0],
    'imported layer order follows first use in the frame sequence'
  );
  const sequential = splitTextureAnimation(image, { animation: { width: 8, height: 4 } });
  check(
    layerDisplayRows(sequential.layers).every(
      ({ layer }, index) => layer.uid === sequential.animation.frames[index].layerUids[0]
    ),
    'default imported layers and frames have identical top-to-bottom order'
  );
  const pixel = (canvas) => [...canvas.getContext('2d').getImageData(0, 0, 1, 1).data].join(',');
  check(
    pixel(flipbookFrame(imported, compositeLayers(imported))) === '0,0,255,255',
    'first imported frame uses its configured cell'
  );
  selectTextureFrame(imported, imported.animation.frames[1].uid);
  check(
    pixel(flipbookFrame(imported, compositeLayers(imported))) === '255,0,0,255',
    'configured frame order is preserved'
  );
  const paint = document.createElement('canvas');
  paint.width = 8;
  paint.height = 4;
  paint.getContext('2d').fillStyle = '#ff00ff';
  paint.getContext('2d').fillRect(0, 0, 8, 4);
  const originalLayer = imported.layers.find((layer) => layer.uid === imported.animation.frames[1].paintLayerUid),
    targetLayer = imported.layers.find((layer) => layer.uid === imported.animation.frames[0].paintLayerUid);
  const original = originalLayer.source,
    target = targetLayer.uid;
  bindPaintCanvas(imported, paint, target);
  const stroke = createPaintStrokeController({
    state: { activeTextureUid: 'other' },
    $$: () => [],
    paintHitAlphaCache: new Map(),
    syncRendererTextureAsset() {},
    markDirty() {}
  });
  stroke.commitPaintedTextureAsset(imported, paint);
  check(
    originalLayer.source === original && targetLayer.source === paint.toDataURL('image/png'),
    'a stroke commits to its starting layer even after playback changes frames'
  );
  check(!boundPaintLayer(imported, paint), 'completed strokes release their layer binding');
  const shared = document.createElement('canvas');
  shared.width = shared.height = 2;
  const ctx = shared.getContext('2d');
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(0, 0, 2, 2);
  const textureA = {},
    textureB = {};
  const savedA = snapshotEditableTexture(textureA, shared, shared);
  ctx.fillStyle = '#0000ff';
  ctx.fillRect(0, 0, 2, 2);
  const savedB = snapshotEditableTexture(textureB, shared, shared);
  check(
    pixel(savedA) === '255,0,0,255' && pixel(savedB) === '0,0,255,255',
    'switching a shared canvas does not replace another texture cache'
  );
  ctx.fillStyle = '#00ff00';
  ctx.fillRect(0, 0, 1, 1);
  snapshotEditableTexture(textureB, shared, shared, { x: 0, y: 0, width: 1, height: 1 });
  check(
    pixel(savedA) === '255,0,0,255' && pixel(savedB) === '0,255,0,255',
    'partial uploads remain isolated between textures'
  );
  const thumbRoot = document.createElement('div');
  thumbRoot.innerHTML =
    '<div data-layer-row="thumb-group"><canvas class="texture-layer-thumb" width="27" height="27"></canvas></div><div data-layer-row="thumb-layer"><canvas class="texture-layer-thumb" width="27" height="27"></canvas></div>';
  const raster = document.createElement('canvas');
  raster.width = raster.height = 4;
  const rasterContext = raster.getContext('2d');
  rasterContext.fillStyle = '#ff0000';
  rasterContext.fillRect(0, 0, 4, 4);
  const thumbnailAsset = {
    layers: [
      { uid: 'thumb-group', type: 'group' },
      { uid: 'thumb-layer', parentUid: 'thumb-group', source: raster.toDataURL() }
    ]
  };
  layerRasterCache.set('thumb-layer', { canvas: raster, savedSource: thumbnailAsset.layers[1].source });
  const thumbnails = createLayerThumbnailUpdates({ activeTextureAsset: () => thumbnailAsset, root: () => thumbRoot });
  thumbnails.queue(thumbnailAsset, 'thumb-layer');
  await wait(40);
  const groupThumb = thumbRoot.querySelector('[data-layer-row="thumb-group"] canvas'),
    leafThumb = thumbRoot.querySelector('[data-layer-row="thumb-layer"] canvas');
  check(
    pixel(groupThumb) === '255,0,0,255' && pixel(leafThumb) === '255,0,0,255',
    'initial layer and group thumbnails are rendered'
  );
  rasterContext.fillStyle = '#0000ff';
  rasterContext.fillRect(0, 0, 4, 4);
  thumbnails.queue(thumbnailAsset, 'thumb-layer');
  await wait(40);
  check(
    pixel(groupThumb) === '0,0,255,255' && pixel(leafThumb) === '0,0,255,255',
    'in-place paint updates layer and parent thumbnails without changing selection'
  );
  layerRasterCache.delete('thumb-layer');
  thumbRoot.remove();
  return [
    'two-row timeline layout',
    'stable timeline width',
    'contained frame marks',
    'imported layer/frame order',
    'live layer/group thumbnails',
    'independent texture playback',
    'explicit-only pause',
    'clickable frame ticks',
    'mcmeta image slicing',
    'custom frame order and duration',
    'shared image links',
    'stroke target across frame changes',
    'isolated editable-canvas snapshots'
  ];
}
