import { remapUvPixels } from '../../texture/uv/uv-remap-raster.js';

let record;
self.onmessage = ({ data }) => {
  if (data.record) {
    record = data.record;
    return;
  }
  try {
    const { width, height, targetUid, sources } = data;
    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width < 1 ||
      height < 1 ||
      width > 16384 ||
      height > 16384 ||
      width * height > 64000000
    )
      throw Error('ui.uv-remap-too-large');
    const destination = { width, height, data: new Uint8ClampedArray(width * height * 4) };
    for (const source of sources) remapUvPixels(record, source.uid, source, targetUid, destination);
    self.postMessage({ destination }, [destination.data.buffer]);
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
