import { constrainBuiltinShape } from '../common/core/procedural-format.js';
import { SURFACE_RELIEF_DEFAULTS, surfaceReliefAngle, exteriorCubeFaces } from '../utils/shape/surface-relief.js';

function prismDimensions(shape) {
  const radius = Math.max(0.001, Number(shape.parameters.radius) || 0);
  const height = Math.max(0, Number(shape.parameters.height) || 0);
  const sides = Math.max(3, Math.round(Number(shape.parameters.sides) || 3));
  const halfTurn = Math.PI / sides,
    hollow = shape.parameters.innerRadiusEnabled === true;
  const outerApothem = radius * Math.cos(halfTurn),
    edgeLength = 2 * radius * Math.sin(halfTurn);
  const innerValue = Math.max(0, Number(shape.parameters.innerRadius) || 0);
  const innerRadius = !hollow
    ? 0
    : shape.parameters.innerRadiusMode === 'depth'
      ? Math.max(0, outerApothem - Math.min(outerApothem, innerValue))
      : Math.max(0, Math.min(outerApothem - 0.001, innerValue));
  return { radius, height, sides, hollow, outerApothem, edgeLength, innerRadius };
}

function capRelief(shape, height, length) {
  const requested = (surfaceReliefAngle(shape.parameters) * Math.PI) / 180;
  const tilt = Math.min(requested, Math.atan2(height / 2, length));
  return { degrees: (tilt * 180) / Math.PI, insetDepth: length * Math.tan(tilt), capLength: length / Math.cos(tilt) };
}

export default {
  id: 'polygon_prism',
  label: '多邊形柱體',
  icon: 'polygon-prism',
  cullInternalFaces: true,
  defaults: {
    radius: 4,
    height: 8,
    sides: 8,
    cubeSize: 1,
    innerRadiusEnabled: false,
    innerRadiusMode: 'radius',
    innerRadius: 2,
    snapMode: 'edge',
    ...SURFACE_RELIEF_DEFAULTS
  },
  constrainFormat: constrainBuiltinShape,
  getSnapVertices(shape) {
    const { radius, height, sides, hollow, outerApothem, innerRadius } = prismDimensions(shape);
    const vertices = [];
    const ring = (r, bottom, top) => {
      for (let i = 0; i < sides; i++) {
        const angle = Math.PI / 2 + (i * Math.PI * 2) / sides;
        vertices.push([Math.cos(angle) * r, bottom, Math.sin(angle) * r]);
        if (top !== bottom) vertices.push([Math.cos(angle) * r, top, Math.sin(angle) * r]);
      }
    };
    ring(radius, 0, height);
    if (hollow && innerRadius > 0) {
      const { insetDepth } = capRelief(shape, height, outerApothem - innerRadius);
      ring(innerRadius / Math.cos(Math.PI / sides), insetDepth, height - insetDepth);
    }
    return vertices;
  },
  generate(shape, { Cube }) {
    const { height, sides, hollow, outerApothem, edgeLength, innerRadius } = prismDimensions(shape);
    const relief = shape.parameters.preventZFighting === true;
    const mergedOpposites = !relief && !hollow && sides % 2 === 0;
    return Array.from({ length: mergedOpposites ? sides / 2 : sides }, (_, index) => {
      const angle = Math.PI / 2 + ((index + 0.5) * Math.PI * 2) / sides;
      const radial = [Math.cos(angle), Math.sin(angle)];
      const startRadius = mergedOpposites ? -outerApothem : innerRadius;
      const cubeLength = outerApothem - startRadius;
      const midpointRadius = (startRadius + outerApothem) / 2;
      const midpoint = radial.map((value) => value * midpointRadius);
      const base = {
        name: `${shape.name}_${index + 1}`,
        position: [midpoint[0] - edgeLength / 2, 0, midpoint[1] - cubeLength / 2],
        size: [edgeLength, height, cubeLength],
        pivot: [midpoint[0], height / 2, midpoint[1]],
        rotation: [0, (Math.atan2(radial[0], radial[1]) * 180) / Math.PI, 0],
        uvMode: shape.uvMode,
        uvNormalized: shape.uvNormalized,
        autoUv: shape.autoUv,
        exported: shape.exported,
        locked: shape.locked,
        shade: shape.shade,
        color: shape.color
      };
      // Side walls are independent rectangles. Only cap panels assemble into
      // a polygon; merged opposite panels contribute two perimeter edges.
      const topEdges = mergedOpposites
        ? [
            [0, 1],
            [2, 3]
          ]
        : [[2, 3]];
      const bottomEdges = mergedOpposites
        ? [
            [0, 1],
            [2, 3]
          ]
        : [[0, 1]];
      if (!relief)
        return [
          new Cube({
            ...base,
            faces: {
              ...exteriorCubeFaces(['up', 'down', 'south', ...(hollow || mergedOpposites ? ['north'] : [])]),
              up: { templateEdges: topEdges },
              down: { templateEdges: bottomEdges }
            }
          })
        ];

      // Side walls never share a Cube with a sloping cap. This keeps both rim
      // polygons fixed and the outer wall vertical, even at exaggerated angles.
      // Shallow prisms limit the effective tilt so their caps cannot cross.
      const { degrees, insetDepth, capLength } = capRelief(shape, height, cubeLength);
      const edge = radial.map((value) => value * outerApothem);
      const cubes = [new Cube({ ...base, name: `${base.name}_side`, faces: exteriorCubeFaces(['south']) })];
      for (const top of [true, false]) {
        const y = top ? height : 0;
        cubes.push(
          new Cube({
            ...base,
            name: `${base.name}_${top ? 'top' : 'bottom'}`,
            position: [edge[0] - edgeLength / 2, top ? height / 2 : 0, edge[1] - capLength],
            size: [edgeLength, height / 2, capLength],
            pivot: [edge[0], y, edge[1]],
            rotation: [top ? -degrees : degrees, base.rotation[1], 0],
            faces: {
              ...exteriorCubeFaces([top ? 'up' : 'down']),
              [top ? 'up' : 'down']: { templateEdges: top ? topEdges : bottomEdges }
            }
          })
        );
      }
      if (hollow && innerRadius > 0)
        cubes.push(
          new Cube({
            ...base,
            name: `${base.name}_inner`,
            position: [base.position[0], insetDepth, base.position[2]],
            size: [edgeLength, Math.max(0, height - 2 * insetDepth), cubeLength],
            faces: exteriorCubeFaces(['north'])
          })
        );
      return cubes;
    }).flat();
  }
};
