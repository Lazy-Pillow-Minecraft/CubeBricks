// Keep the CPU mesh's 12-float layout intact. Only GPU records append a compact
// normalized-ushort UV clamp rectangle, shared by all vertices of a triangle.
export const SCENE_VERTEX_BYTES = 56;

function texelRange(low, high, size) {
  // UVs have passed through Float32 storage; tolerate rounding at pixel edges.
  const epsilon = size * 1e-7;
  let first = Math.floor(low * size + epsilon),
    last = Math.ceil(high * size - epsilon) - 1;
  if (last < first) first = last = Math.floor((low + high) * 0.5 * size);
  const center = (pixel) => (Math.max(0, Math.min(size - 1, pixel)) + 0.5) / size;
  return [Math.round(center(first) * 65535), Math.round(center(last) * 65535)];
}

export function packSceneVertices(vertices, textureSize = [1, 1]) {
  const count = vertices.length / 12;
  const packed = new ArrayBuffer(count * SCENE_VERTEX_BYTES);
  const floats = new Float32Array(packed),
    shorts = new Uint16Array(packed);
  const width = Math.max(1, textureSize[0]),
    height = Math.max(1, textureSize[1]);
  for (let first = 0; first < count; first += 3) {
    const end = Math.min(count, first + 3);
    let minU = Infinity,
      minV = Infinity,
      maxU = -Infinity,
      maxV = -Infinity;
    for (let vertex = first; vertex < end; vertex++) {
      const u = vertices[vertex * 12 + 10],
        v = vertices[vertex * 12 + 11];
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    const [left, right] = texelRange(minU, maxU, width),
      [bottom, top] = texelRange(minV, maxV, height);
    for (let vertex = first; vertex < end; vertex++) {
      const offset = vertex * 14;
      for (let channel = 0; channel < 12; channel++) floats[offset + channel] = vertices[vertex * 12 + channel];
      shorts[offset * 2 + 24] = left;
      shorts[offset * 2 + 25] = bottom;
      shorts[offset * 2 + 26] = right;
      shorts[offset * 2 + 27] = top;
    }
  }
  return new Uint8Array(packed);
}
