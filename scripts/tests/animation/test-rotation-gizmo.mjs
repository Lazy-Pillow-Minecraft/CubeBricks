import assert from 'node:assert/strict';
import { CubeBricksProject, Group } from '../../../src/model.js';
import { setGroupAnimationPose } from '../../../src/animation/model.js';
import { createTransformContext } from '../../../src/editor/transform-context.js';
import { createTransformTargets } from '../../../src/editor/transform-targets.js';
import { createGizmoController } from '../../../src/screen/gizmo/gizmo-controller.js';
import { buildCameraState, projectScreenPoint } from '../../../src/render/viewport-math.js';
import { WebGLSceneRenderer } from '../../../src/render/webgl-renderer.js';

const noop = () => {},
  width = 900,
  height = 700;
const project = new CubeBricksProject({
  formatId: 'bedrock_entity',
  groups: [
    new Group({ uid: 'parent', rotation: [20, -25, 15], children: ['child'] }),
    new Group({ uid: 'child', rotation: [10, 20, -15], pivot: [0, 0, 0] })
  ],
  outliner: ['parent']
});
const item = project.getNode('child'),
  parent = project.getNode('parent');
const state = {
  project,
  mode: 'animate',
  tool: 'rotate',
  selectedUid: item.uid,
  selectedUids: new Set([item.uid]),
  transformSpace: 'self',
  rotationMode: 'pose'
};
const attributes = new Map(),
  controls = { children: [] };
const svg = {
  children: [],
  childElementCount: 1,
  style: {},
  classList: { add: noop, remove: noop },
  setAttribute: (key, value) => attributes.set(key, value),
  removeAttribute: (key) => attributes.delete(key),
  hasAttribute: (key) => attributes.has(key),
  querySelector: (selector) => (selector === '[data-gizmo-controls]' ? controls : null),
  querySelectorAll: () => [],
  contains: () => false,
  getBoundingClientRect: () => ({ left: 0, top: 0, width, height })
};
let camera;
const renderer = {
  getCameraFrame: () => camera,
  projectPoint: (point) => projectScreenPoint(point, camera.matrix, width, height)
};
const context = createTransformContext({
  state,
  $: () => svg,
  $$: () => [],
  sceneRenderer: renderer,
  subdivisionOwner: () => null,
  selected: () => item,
  selectedElementUids: () => [],
  selectedTopLevelNodes: () => [item],
  deepestCommonSelectionGroup: () => null,
  isBezierElement: () => false,
  isShapeElement: () => false
});
const gizmo = createGizmoController({
  state,
  $: () => svg,
  sceneCanvas: svg,
  sceneRenderer: renderer,
  selected: () => item,
  isBezierElement: () => false,
  isShapeElement: () => false,
  ...context,
  selectedMirrorGuideGroup: () => null,
  isEffectivelyLocked: () => false,
  finiteWorldGuideMarkup: () => ''
});
const points = (path) =>
  [...path.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)].map((match) => [Number(match[1]), Number(match[2])]);
const results = [];
let perspectiveOffset = false;
for (const projection of ['orthographic', 'perspective'])
  for (const mode of ['pose', 'euler'])
    for (const position of [
      [0, 0, 0],
      [16, 6, -12],
      [-15, -4, 10],
      [20, 8, 20]
    ]) {
      camera = buildCameraState(
        { projection, yaw: 0.7, pitch: 0.4, zoom: 1, target: [0, 0, 0], panX: 0, panY: 0 },
        width / height,
        width,
        height
      );
      state.rotationMode = mode;
      setGroupAnimationPose(parent, { position: [0, 0, 0], rotation: [22, -18, 35], scale: [3, 0.25, -2] });
      setGroupAnimationPose(item, { position, rotation: [35, 60, -40], scale: [7, 0.1, 4] });
      context.clearCache();
      gizmo.updateTransformGizmo();
      const center = state.gizmoCenter,
        radial = (point) => Math.hypot(point[0] - center.x, point[1] - center.y);
      const sphere = /class="gizmo-visible rotation-sphere" d="([^"]+)"/.exec(svg.innerHTML);
      const outline = points(sphere[1]),
        radius = Math.max(...outline.map(radial));
      const inside = (point) => {
        let positive = false,
          negative = false;
        for (let index = 0; index < outline.length - 1; index++) {
          const a = outline[index],
            b = outline[index + 1];
          const cross = (b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]);
          if (cross > 0.05) positive = true;
          if (cross < -0.05) negative = true;
        }
        return !(positive && negative);
      };
      if (projection === 'perspective' && Math.max(...outline.map(radial)) - Math.min(...outline.map(radial)) > 1)
        perspectiveOffset = true;
      const visible = [
        ...svg.innerHTML.matchAll(/class="gizmo-visible rotate-(?:ring|handle)"[^>]* d="([^"]+)"/g)
      ].flatMap((match) => points(match[1]));
      const hovered = [...svg.innerHTML.matchAll(/class="gizmo-visible rotate-handle"[^>]* d="([^"]+)"/g)].flatMap(
        (match) => {
          const polygon = points(match[1]),
            center = [0, 1].map((axis) => polygon.reduce((sum, point) => sum + point[axis], 0) / polygon.length);
          return polygon.map((point) => point.map((value, axis) => center[axis] + (value - center[axis]) * 1.28));
        }
      );
      results.push({
        projection,
        mode,
        position,
        radius,
        visible: Math.max(...visible.map(radial)),
        hovered: Math.max(...hovered.map(radial))
      });
      assert.ok(visible.length && hovered.length, 'fixture includes real projected rings and visible handles');
      assert.ok(
        visible.every(inside),
        `projected sphere contains every ring and handle: ${projection}/${mode}/${position}`
      );
      assert.ok(
        hovered.every(inside),
        `hover enlargement remains inside the projected sphere: ${projection}/${mode}/${position}`
      );
    }
assert.ok(
  perspectiveOffset,
  'perspective silhouette follows the sphere instead of using a screen-centered enclosing circle'
);
console.log(
  `Rotation gizmo: ${results.length} perspective/orthographic, pose/Euler and animated hierarchy states keep rings and enlarged handles inside the envelope.`
);

// A single selected group has no center or pivot in the selection context.
// Its handles still need the same preview transform as its descendants.
setGroupAnimationPose(parent, null);
setGroupAnimationPose(item, null);
state.mode = 'edit';
state.tool = 'move';
context.clearCache();
const geometryCenter = [3, 5, -2];
renderer.getSelectionBounds = () => ({ center: geometryCenter });
renderer.transformSelectionPreviewPoint = WebGLSceneRenderer.prototype.transformSelectionPreviewPoint;
const targets = createTransformTargets({ state, ...context, isShapeElement: () => false, subdivisionOwner: () => null });
const selectionContext = context.getSelectionTransformContext();
assert.equal(selectionContext.center, null);
const target = targets.captureTransformTarget(item);
const drag = { type: 'transform', item, batchPreview: true, targets: [target], selectionContext };
state.dragging = drag;
renderer.selectionPreviewTransform = targets.translationMatrix([4, -2, 6]);
gizmo.updateTransformGizmo();
assert.deepEqual(state.gizmoOrigin, [7, 3, 4], 'a single group handle moves during GPU preview');
assert.deepEqual(geometryCenter, [3, 5, -2], 'preview leaves cached bounds intact');

state.tool = 'rotate';
const axis = [0, 1, 0], degrees = 37;
drag.previewCommit = { type: 'rotate', axis, degrees };
renderer.selectionPreviewTransform = targets.rotationMatrixAroundAxis(axis, degrees, target.worldAnchor);
const originalRotation = [...item.rotation];
for (const mode of ['pose', 'euler']) {
  state.rotationMode = mode;
  gizmo.updateTransformGizmo();
  const previewAxes = state.gizmoAxes.map(({ vector }) => vector);
  assert.deepEqual(item.rotation, originalRotation, 'drawing rotation handles leaves the model untouched');
  targets.applyTargetRotation(target, axis, degrees);
  state.dragging = null;
  const committedAxes = context.getTransformAxes(item);
  assert.deepEqual(previewAxes, committedAxes, `local ${mode} handles show the committed orientation before release`);
  item.rotation = [...originalRotation];
  state.dragging = drag;
}
state.transformSpace = 'global';
gizmo.updateTransformGizmo();
assert.deepEqual(state.gizmoAxes.map(({ vector }) => vector), [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
console.log('Group handle position and local rotation axes track the GPU preview.');
