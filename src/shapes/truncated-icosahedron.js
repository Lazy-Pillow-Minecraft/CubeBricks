import { constrainBuiltinShape } from '../common/core/procedural-format.js';
import { SURFACE_RELIEF_DEFAULTS } from '../utils/shape/surface-relief.js';
import { TRUNCATED_ICOSAHEDRON_UNIT_FACES, regularPolyhedronVertices } from '../utils/shape/polyhedron-geometry.js';
export default {
  id: 'truncated_icosahedron',
  label: '足球（截角二十面體）',
  icon: 'truncated-icosahedron',
  cullInternalFaces: true,
  defaults: { radius: 4, snapMode: 'edge', ...SURFACE_RELIEF_DEFAULTS },
  constrainFormat: constrainBuiltinShape,
  supportsFormat: (rules) => !rules.javaBlock || !rules.singleAxisRotation,
  getSnapVertices(shape) {
    return regularPolyhedronVertices(shape, TRUNCATED_ICOSAHEDRON_UNIT_FACES);
  },
  generate(shape, api) {
    return api.regularPolyhedron(api.truncatedIcosahedronFaces, true);
  }
};
