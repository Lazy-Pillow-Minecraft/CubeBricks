// Column-major affine matrices used by both animation drawing and picking.
export function groupMatrix(group, rest = false) {
  const pose = rest ? null : group._animationPose,
    pivot = group.pivot;
  const angles = group.rotation || [0, 0, 0];
  const x = ((angles[0] + (pose?.rotation[0] || 0)) * Math.PI) / 180;
  const y = ((angles[1] + (pose?.rotation[1] || 0)) * Math.PI) / 180;
  const z = ((angles[2] + (pose?.rotation[2] || 0)) * Math.PI) / 180;
  const cx = Math.cos(x),
    sx = Math.sin(x),
    cy = Math.cos(y),
    sy = Math.sin(y),
    cz = Math.cos(z),
    sz = Math.sin(z);
  const scale = pose?.scale || [1, 1, 1];
  const m = [
    cy * cz * scale[0],
    cy * sz * scale[0],
    -sy * scale[0],
    0,
    (sx * sy * cz - cx * sz) * scale[1],
    (sx * sy * sz + cx * cz) * scale[1],
    sx * cy * scale[1],
    0,
    (cx * sy * cz + sx * sz) * scale[2],
    (cx * sy * sz - sx * cz) * scale[2],
    cx * cy * scale[2],
    0,
    0,
    0,
    0,
    1
  ];
  for (let axis = 0; axis < 3; axis++)
    m[12 + axis] =
      pivot[axis] + (pose?.position[axis] || 0) - m[axis] * pivot[0] - m[4 + axis] * pivot[1] - m[8 + axis] * pivot[2];
  return m;
}

export function reflectedMatrix(m) {
  return (
    m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]) < 0
  );
}

// Compare values as well as references: tests and some property editors update
// a pose vector in place. No temporary vector is needed for unchanged bones.
export function boneChanged(bone) {
  const { group, values } = bone,
    pose = group._animationPose;
  let changed = false,
    offset = 0;
  for (let part = 0; part < 5; part++) {
    const vector =
      part === 0
        ? group.pivot
        : part === 1
          ? group.rotation
          : part === 2
            ? pose?.position
            : part === 3
              ? pose?.rotation
              : pose?.scale;
    for (let axis = 0; axis < 3; axis++) {
      const value = vector?.[axis] ?? (offset >= 12 ? 1 : 0);
      if (values[offset] !== value) {
        values[offset] = value;
        changed = true;
      }
      offset++;
    }
  }
  return changed;
}
