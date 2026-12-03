import { sub, mul, dot, cross, unit, planeBasis, IDENTITY } from './math.js';

// Return orthonormal billboard axes in editor world space, independent of
// animated bone scale. Degenerate camera/direction vectors keep a finite basis.
export function billboardAxes(mode, position, direction, camera, emitterBasis = IDENTITY, spin = 0) {
  const towards = unit(sub(camera.eye, position), mul(camera.forward, -1));
  const d = unit(direction, [0, 1, 0]);
  let x, y;
  const aimed = (normal) => {
    const basis = planeBasis(normal);
    x = basis[0];
    y = basis[1];
  };
  switch (mode) {
    case 'rotate_y':
      aimed(unit([-camera.forward[0], 0, -camera.forward[2]], [0, 0, 1]));
      break;
    case 'lookat_y':
      aimed(unit([towards[0], 0, towards[2]], [0, 0, 1]));
      break;
    case 'lookat_xyz':
      aimed(towards);
      break;
    case 'lookat_direction':
      y = d;
      x = unit(cross(y, towards), planeBasis(y)[0]);
      break;
    case 'direction_x':
      x = d;
      y = unit(sub([0, 1, 0], mul(x, x[1])), planeBasis(x)[0]);
      break;
    case 'direction_y':
      y = d;
      x = unit(sub([0, 1, 0], mul(y, y[1])), planeBasis(y)[0]);
      break;
    case 'direction_z':
      aimed(d);
      break;
    case 'emitter_transform_xy':
      x = unit(emitterBasis[0]);
      y = unit(emitterBasis[1]);
      break;
    case 'emitter_transform_xz':
      x = unit(emitterBasis[0]);
      y = unit(emitterBasis[2]);
      break;
    case 'emitter_transform_yz':
      x = unit(emitterBasis[1]);
      y = unit(emitterBasis[2]);
      break;
    default:
      x = unit(camera.right, [1, 0, 0]);
      y = unit(camera.up, [0, 1, 0]);
  }
  // Remove numeric skew without changing the chosen primary axis.
  y = unit(sub(y, mul(x, dot(y, x))), planeBasis(x)[0]);
  const a = (spin * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return [x.map((v, i) => v * c + y[i] * s), y.map((v, i) => v * c - x[i] * s)];
}
