// Read the static OBJ mesh data used by editor helpers. Material/texture paths
// are intentionally ignored; helper colours come from the editor theme.
export function readObjMesh(source) {
  const positions = [],
    normals = [],
    triangles = [],
    faces = [];
  const index = (value, count) => (Number(value) < 0 ? count + Number(value) : Number(value) - 1);
  for (const raw of source.split(/\r?\n/)) {
    const [kind, ...parts] = raw.replace(/#.*/, '').trim().split(/\s+/);
    if (kind === 'v' || kind === 'vn') {
      const vector = parts.slice(0, 3).map(Number);
      if (vector.length !== 3 || !vector.every(Number.isFinite)) throw Error('Invalid OBJ vector');
      (kind === 'v' ? positions : normals).push(vector);
    } else if (kind === 'f') {
      const face = parts.map((part) => {
        const [v, , n] = part.split('/');
        const point = positions[index(v, positions.length)],
          normal = n ? normals[index(n, normals.length)] : null;
        if (!point || (n && !normal)) throw Error('Invalid OBJ face index');
        return { point, normal };
      });
      if (face.length < 3) throw Error('Invalid OBJ polygon');
      faces.push(face.map((vertex) => vertex.point));
      for (let i = 1; i + 1 < face.length; i++) {
        const vertices = [face[0], face[i], face[i + 1]],
          [a, b, c] = vertices.map((vertex) => vertex.point);
        const u = b.map((v, j) => v - a[j]),
          v = c.map((value, j) => value - a[j]);
        const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const magnitude = Math.hypot(...cross);
        if (magnitude < 1e-10) continue;
        const normal = cross.map((value) => value / magnitude);
        triangles.push(...vertices.map((vertex) => ({ point: vertex.point, normal: vertex.normal || normal })));
      }
    }
  }
  if (!positions.length || !triangles.length) throw Error('Empty OBJ mesh');
  const min = [0, 1, 2].map((i) => Math.min(...positions.map((point) => point[i])));
  const max = [0, 1, 2].map((i) => Math.max(...positions.map((point) => point[i])));
  return { positions, triangles, faces, min, max };
}
