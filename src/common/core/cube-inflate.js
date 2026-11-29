const ZERO_OFFSET = Object.freeze([0, 0, 0]);

// Inflate the directed from/to endpoints before sorting bounds or rotating.
// The signed length is size + 2*inflate on EACH axis: positive inflation grows
// positive dimensions and shrinks negative dimensions in a mixed-sign Cube.
export function inflatedCubeEndpoints(position, size, inflate = 0, offset = ZERO_OFFSET) {
  return {
    from: position.map((value, axis) => value + offset[axis] - inflate),
    to: position.map((value, axis) => value + offset[axis] + size[axis] + inflate)
  };
}
