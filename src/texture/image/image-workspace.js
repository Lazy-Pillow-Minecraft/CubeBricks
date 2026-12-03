import { drawImageTile, imageTileTurns, imageTiling } from './image-tiling.js';

export function createImageWorkspace({
  state,
  $,
  updateTextureStageTransform,
  getTextureViewLayout,
  markDirty,
  finishPaintSelection
}) {
  const viewport = $('#viewport');
  const host = document.createElement('div');
  host.className = 'image-editor-host';
  viewport.append(host);
  const tiles = document.createElement('canvas');
  tiles.className = 'image-tile-preview';
  tiles.setAttribute('aria-hidden', 'true');
  tiles.hidden = true;
  tiles.width = tiles.height = 1;
  const right = $('[data-dock-zone="right"]');
  const previewTitle = $('#texturePreview').title;
  const panels = [
    ['imagePicker', '選色器', 'inspector-section'],
    ['imageLayers', '圖層', 'texture-layers-panel'],
    ['imagePalette', '色卡', 'bottom-dock'],
    ['imageTextures', '貼圖', 'texture-panel']
  ];
  for (const [id, label, className] of panels) {
    const panel = document.createElement('section');
    panel.dataset.panel = id;
    panel.className = `dock-panel panel-section image-dock ${className}`;
    panel.hidden = true;
    panel.innerHTML = `<div class="panel-heading panel-drag-handle"><strong>${label}</strong><div class="panel-heading-actions"></div></div>`;
    right.append(panel);
  }
  // Only content moves; each workspace keeps its own handles and layout state.
  const transfers = [
    ['#texturePreview', host],
    ['#inspector', $('[data-panel="imagePicker"]')],
    ['.texture-layer-panel-scroll', $('[data-panel="imageLayers"]')],
    ['#textureFrameProgress', $('[data-panel="imageLayers"]')],
    ['.palette-control-strip', $('[data-panel="imagePalette"]')],
    ['[data-dock-view="palette"]', $('[data-panel="imagePalette"]')],
    ['.texture-control-strip', $('[data-panel="imageTextures"]')],
    ['#textureList', $('[data-panel="imageTextures"]')]
  ].map(([selector, destination]) => {
    const element = $(selector),
      anchor = document.createComment(`image-workspace:${selector}`);
    element.before(anchor);
    return { element, anchor, destination };
  });
  const options = document.createElement('div');
  options.className = 'image-workspace-options';
  options.innerHTML = `<label class="toolbar-check"><input type="checkbox" id="imageTileToggle"/>ui.image-tile-mode</label>
    <label class="toolbar-check"><input type="checkbox" id="imageRotateTilesToggle"/>ui.image-rotation-seamless</label>
    <label class="toolbar-check"><input type="checkbox" id="imagePixelGridToggle"/>像素網格</label>
    <label class="toolbar-check"><input type="checkbox" id="imageSymmetryXToggle"/>ui.image-symmetry-x</label>
    <label class="toolbar-check"><input type="checkbox" id="imageSymmetryYToggle"/>ui.image-symmetry-y</label>
    <label class="toolbar-check"><input type="checkbox" id="imageSymmetryRadialToggle"/>ui.image-symmetry-radial</label>`;
  $('.workspace-option-items').append(options);
  let active = false,
    project = null,
    composite = null,
    frame = null;

  function releaseTilePreview() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    tiles.hidden = true;
    tiles.remove();
    // The shared preview returns to model docks. Neither its image-only
    // bitmap nor the screen-sized backing store belongs to those docks.
    if (tiles.width !== 1 || tiles.height !== 1) tiles.width = tiles.height = 1;
    composite = null;
  }

  function sync() {
    const next = state.project.formatId === 'image' && !state.projectHomeActive;
    if (next !== active) {
      active = next;
      for (const { element, anchor, destination } of transfers) {
        if (active) destination.append(element);
        else anchor.after(element);
      }
      if (active) $('#texturePreview').prepend(tiles);
      else releaseTilePreview();
    }
    document.body.dataset.imageProject = String(active);
    $('#texturePreview').title = active ? 'ui.image-navigation-help' : previewTitle;
    if (project !== state.project) {
      project = state.project;
      composite = null;
    }
    const settings = state.project.formatData?.imageEditor || {};
    $('#imageTileToggle').checked = Boolean(settings.tiled);
    $('#imageRotateTilesToggle').checked = Boolean(settings.rotated);
    $('#imageRotateTilesToggle').disabled = !settings.tiled;
    $('#imagePixelGridToggle').checked = Boolean(settings.pixelGrid);
    $('#imageSymmetryXToggle').checked = Boolean(settings.symmetryX);
    $('#imageSymmetryYToggle').checked = Boolean(settings.symmetryY);
    $('#imageSymmetryRadialToggle').checked = Boolean(settings.symmetryRadial);
    $('#texturePreview').classList.toggle('image-tiles-active', active && imageTiling(project));
    redraw();
  }

  function redraw() {
    if (!active || frame !== null) return;
    frame = requestAnimationFrame(draw);
  }

  function draw() {
    frame = null;
    if (!active) return;
    const layout = getTextureViewLayout();
    if (!layout) return;
    const preview = $('#texturePreview'),
      settings = project.formatData?.imageEditor || {};
    const tiled = imageTiling(project),
      grid = Boolean(settings.pixelGrid);
    tiles.hidden = !tiled && !grid;
    if (tiles.hidden) return;
    // Screen-sized output avoids allocating nine full-resolution texture copies.
    const ratio = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(preview.clientWidth * ratio));
    const h = Math.max(1, Math.round(preview.clientHeight * ratio));
    if (tiles.width !== w) tiles.width = w;
    if (tiles.height !== h) tiles.height = h;
    const ctx = tiles.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, w / ratio, h / ratio);
    ctx.imageSmoothingEnabled = false;
    const source =
      composite || (!$('#textureLayerComposite').hidden ? $('#textureLayerComposite') : $('#textureCanvas'));
    if (!state.textureAssets.length) {
      tiles.hidden = true;
      return;
    }
    const overlay = $('#paintSelectionTextureOverlay');
    const gradient = $('#textureGradientPreview');
    const sources = [source, !gradient.hidden && gradient, !overlay.hidden && overlay.width > 1 && overlay].filter(
      Boolean
    );
    const { left, top, scale, textureWidth, textureHeight } = layout;
    const tw = textureWidth * scale,
      th = textureHeight * scale;
    const limit = tiled ? 1 : 0;
    for (let row = -limit; row <= limit; row++)
      for (let column = -limit; column <= limit; column++) {
        const x = left + column * tw,
          y = top + row * th;
        if (x > w / ratio || y > h / ratio || x + tw < 0 || y + th < 0) continue;
        if (tiled) {
          drawImageTile(ctx, sources, x, y, tw, th, imageTileTurns(project, column, row));
        }
        if (grid && scale >= 5) {
          ctx.strokeStyle = 'rgba(128,128,128,.28)';
          ctx.lineWidth = 1 / ratio;
          ctx.beginPath();
          for (
            let px = Math.max(0, Math.ceil(-x / scale));
            px <= Math.min(textureWidth, (w / ratio - x) / scale);
            px++
          ) {
            ctx.moveTo(x + px * scale, y);
            ctx.lineTo(x + px * scale, y + th);
          }
          for (
            let py = Math.max(0, Math.ceil(-y / scale));
            py <= Math.min(textureHeight, (h / ratio - y) / scale);
            py++
          ) {
            ctx.moveTo(x, y + py * scale);
            ctx.lineTo(x + tw, y + py * scale);
          }
          ctx.stroke();
        }
      }
    if (tiled) {
      ctx.strokeStyle = getComputedStyle(preview).getPropertyValue('--accent').trim();
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1;
      ctx.strokeRect(left, top, tw, th);
    }
  }

  for (const [id, key] of [
    ['imageTileToggle', 'tiled'],
    ['imageRotateTilesToggle', 'rotated'],
    ['imagePixelGridToggle', 'pixelGrid'],
    ['imageSymmetryXToggle', 'symmetryX'],
    ['imageSymmetryYToggle', 'symmetryY'],
    ['imageSymmetryRadialToggle', 'symmetryRadial']
  ]) {
    $(`#${id}`).addEventListener('change', () => {
      finishPaintSelection();
      const data = state.project.formatData;
      data.imageEditor = { ...data.imageEditor, [key]: $(`#${id}`).checked };
      sync();
      updateTextureStageTransform();
      markDirty();
    });
  }
  window.addEventListener('cubebricks:texture-view-change', redraw);
  window.addEventListener('cubebricks:project-home', sync);
  window.addEventListener('cubebricks:texture-change', () => {
    composite = null;
    sync();
  });
  window.addEventListener('cubebricks:texture-preview', (event) => {
    if (event.detail.asset?._uid !== state.activeTextureUid) return;
    composite = event.detail.source;
    redraw();
  });
  let resizeFrame = null;
  new ResizeObserver(() => {
    if (!active || resizeFrame !== null) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = null;
      if (active) updateTextureStageTransform();
    });
  }).observe(host);
  return { sync };
}
