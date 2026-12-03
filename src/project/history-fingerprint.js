import { createHistoryFingerprintClient } from './history-fingerprint-client.js';
// Opaque/alpha pixel witnesses from the actual editable raster establish a
// difference without decoding two entire PNGs on the undo keypress.
const encodedCanvases = new Set(),
  pixelDifferences = [];
let canvasBytes = 0,
  witnessBytes = 0;
const witnessLimit = 32 * 1024 * 1024;
export function noteCanvasHistoryImage(before, after, { alpha = false, opaque = false } = {}) {
  if (typeof after !== 'string') return;
  if (typeof before === 'string' && before !== after && (alpha || (opaque && encodedCanvases.has(before)))) {
    pixelDifferences.push([before, after]);
    witnessBytes += before.length + after.length;
    while (pixelDifferences.length > 16 || witnessBytes > witnessLimit) {
      const [a, b] = pixelDifferences.shift();
      witnessBytes -= a.length + b.length;
    }
  }
  if (!encodedCanvases.has(after)) {
    encodedCanvases.add(after);
    canvasBytes += after.length;
  }
  while (encodedCanvases.size > 20 || canvasBytes > witnessLimit) {
    const oldest = encodedCanvases.values().next().value;
    encodedCanvases.delete(oldest);
    canvasBytes -= oldest.length;
  }
}
export function knownDifferentHistoryImages(before, after) {
  return (
    before !== after &&
    pixelDifferences.some(([a, b]) => (a === before && b === after) || (a === after && b === before))
  );
}
export const historyImageFingerprint = createHistoryFingerprintClient();
