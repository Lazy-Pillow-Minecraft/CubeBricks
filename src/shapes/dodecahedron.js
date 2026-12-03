import { constrainBuiltinShape } from '../common/core/procedural-format.js';
import { SURFACE_RELIEF_DEFAULTS } from '../utils/shape/surface-relief.js';
import { DODECAHEDRON_UNIT_FACES, regularPolyhedronVertices } from '../utils/shape/polyhedron-geometry.js';
export default {
  id: 'dodecahedron',
  label: '正十二面體',
  icon: 'dodecahedron',
  cullInternalFaces: true,
  defaults: { radius: 4, snapMode: 'edge', ...SURFACE_RELIEF_DEFAULTS },
  constrainFormat: constrainBuiltinShape,
  supportsFormat: (rules) => !rules.javaBlock || !rules.singleAxisRotation,
  getSnapVertices(shape) {
    return regularPolyhedronVertices(shape, DODECAHEDRON_UNIT_FACES);
  },
  generate(shape, api) {
    return api.regularPolyhedron(api.dodecahedronFaces, false);
  }
};
