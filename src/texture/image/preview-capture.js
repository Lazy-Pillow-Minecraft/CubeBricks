import { pendingPaintCommit } from '../../paint/commit-order.js';
import { drawImageTile, imageTileTurns, imageTiling } from './image-tiling.js';

export const TEXTURE_PREVIEW_SCALE = 16;

export function texturePreviewDimensions(width, height, project) {
  const factor = TEXTURE_PREVIEW_SCALE * (imageTiling(project) ? 3 : 1);
  const output = { width: width * factor, height: height * factor };
  // Check before allocating: never silently change the requested pixel scale.
  if (
    !Number.isSafeInteger(output.width) ||
    !Number.isSafeInteger(output.height) ||
    output.width < 1 ||
    output.height < 1 ||
    output.width > 16384 ||
    output.height > 16384 ||
    output.width * output.height > 67108864
  )
    throw new Error('ui.texture-preview-too-large');
  return output;
}

export function renderTexturePreviewImage(source, project) {
  const size = texturePreviewDimensions(source.width, source.height, project);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('ui.texture-preview-too-large');
  context.imageSmoothingEnabled = false;
  const tiled = imageTiling(project),
    limit = tiled ? 1 : 0;
  const width = source.width * TEXTURE_PREVIEW_SCALE,
    height = source.height * TEXTURE_PREVIEW_SCALE;
  for (let row = -limit; row <= limit; row++)
    for (let column = -limit; column <= limit; column++)
      drawImageTile(
        context,
        [source],
        (column + limit) * width,
        (row + limit) * height,
        width,
        height,
        imageTileTurns(project, column, row)
      );
  return canvas;
}

export function createTexturePreviewCapture({ state, $, textureCanvas, showCaptureImage, toast }) {
  return async function captureTexturePreview() {
    const project = state.project,
      asset = state.textureAssets.find((asset) => asset._uid === state.activeTextureUid);
    if (!asset) return toast('ui.no-texture');
    try {
      await pendingPaintCommit(project);
      // Commits schedule the visible composite update. Snapshot after that frame,
      // without retaining the source canvas or changing its layer/selection data.
      await new Promise((resolve) => requestAnimationFrame(resolve));
      if (state.project !== project || state.activeTextureUid !== asset._uid || state.projectHomeActive) return;
      const composite = $('#textureLayerComposite');
      const source = composite && !composite.hidden ? composite : textureCanvas;
      const output = renderTexturePreviewImage(source, project);
      showCaptureImage(output, {
        mode: 'texture',
        name: `${(asset.name || project.name || 'texture').replace(/\.[^.]+$/, '')}-preview.png`
      });
    } catch (error) {
      toast(error.message);
    }
  };
}
