import { paintSelectionAllows } from './selection-controller.js';
import { createPaintAlphaSnapshot, paintSnapshotAlpha, releasePaintAlphaSnapshot } from './alpha-snapshot.js';

export function brushPreviewFilter(state, asset, canvas, alphaCanvas = canvas) {
  const snapshots = new Map();
  const alpha = (raster, x, y) => {
    if (!raster?.getContext) return 255;
    let snapshot = snapshots.get(raster);
    if (!snapshot) snapshots.set(raster, (snapshot = createPaintAlphaSnapshot(raster)));
    return paintSnapshotAlpha(snapshot, x, y);
  };
  return {
    allows(x, y) {
      return (
        paintSelectionAllows(state, asset._uid, x, y, canvas.width, canvas.height) &&
        (!state.alphaLock || alpha(canvas, x, y) !== 0) &&
        (!state.paintIgnoreTransparent || alpha(alphaCanvas, x, y) !== 0)
      );
    },
    release() {
      for (const snapshot of snapshots.values()) releasePaintAlphaSnapshot(snapshot);
    }
  };
}
