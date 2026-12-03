import { groupMatrix, reflectedMatrix, boneChanged } from './matrices.js';
import { matrixDeterminant } from '../../model/transform-math.js';
import {
  identity,
  multiply,
  transform,
  rayTriangleDistance,
  projectScreenPoint,
  normalizeScreenRect,
  screenPolygonIntersectsRect
} from '../../render/viewport-math.js';
import { buildFaceBvh, queryFaceBvh, rayBoundsDistance } from '../../render/face-bvh.js';
import { getMinecraftRenderType, getSurfaceRenderMode, RenderPass } from '../../render/render-types.js';
import { projectCullsBackfaces, faceAcceptsInteraction } from '../../render/face-culling.js';
import { buildAnimationBatches, drawAnimationBatches, releaseAnimationBatches } from './mesh-batches.js';
import { performanceMonitor } from '../../utils/performance-monitor.js';

const point = (matrix, p) => transform(matrix, [...p, 1]).slice(0, 3);
const ROOT_MATRIX = identity();
const affine4 = ({ matrix: m, translation: t }) => [
  m[0][0],
  m[1][0],
  m[2][0],
  0,
  m[0][1],
  m[1][1],
  m[2][1],
  0,
  m[0][2],
  m[1][2],
  m[2][2],
  0,
  ...t,
  1
];
function inverse(matrix) {
  const m = [
    [matrix[0], matrix[4], matrix[8]],
    [matrix[1], matrix[5], matrix[9]],
    [matrix[2], matrix[6], matrix[10]]
  ];
  if (Math.abs(matrixDeterminant(m)) < 1e-10) return null;
  const [a, b, c] = m,
    determinant = matrixDeterminant(m);
  const inverseMatrix = [
    [b[1] * c[2] - b[2] * c[1], a[2] * c[1] - a[1] * c[2], a[1] * b[2] - a[2] * b[1]],
    [b[2] * c[0] - b[0] * c[2], a[0] * c[2] - a[2] * c[0], a[2] * b[0] - a[0] * b[2]],
    [b[0] * c[1] - b[1] * c[0], a[1] * c[0] - a[0] * c[1], a[0] * b[1] - a[1] * b[0]]
  ].map((row) => row.map((value) => value / determinant));
  const translation = inverseMatrix.map((row) => -row.reduce((sum, value, i) => sum + value * matrix[12 + i], 0));
  return affine4({ matrix: inverseMatrix, translation });
}
function mergeVertices(source, ranges) {
  const result = new Float32Array(ranges.reduce((sum, range) => sum + range.count * 12, 0));
  let offset = 0;
  for (const range of ranges) {
    result.set(
      source.subarray
        ? source.subarray(range.start * 12, (range.start + range.count) * 12)
        : source.slice(range.start * 12, (range.start + range.count) * 12),
      offset
    );
    offset += range.count * 12;
  }
  return result;
}

function surfaceMatrix(surface) {
  if (surface.version !== surface.entry.version) {
    surface.matrix = multiply(surface.entry.matrix, surface.instance.transform);
    surface.version = surface.entry.version;
    surface.inverseVersion = -1;
  }
  return surface.matrix;
}

// The editor's rest meshes remain untouched. Bounded idle jobs prepare a shared
// matrix palette (or ordinary group buffers on older drivers). Playback uploads
// matrices only; picking owns separate, lazily prepared spatial indices.
export class AnimationMeshCache {
  constructor(renderer) {
    this.renderer = renderer;
    this.generation = 0;
    this.entries = [];
  }
  invalidate() {
    this.pending?.cancel();
    this.pending = null;
    this.generation++;
    this.source = null;
    for (const entry of this.entries)
      for (const key of ['triangles', 'edges']) if (entry[key]) this.renderer.gl.deleteBuffer(entry[key]);
    releaseAnimationBatches(this.renderer, this.batches);
    this.entries = [];
    this.batches = [];
    this.bones = null;
    this.vertexCache?.clear();
    this.instances = [];
    this.instanceSource = null;
  }
  ready(project, source) {
    return this.project === project && this.source === source && this.builtGeneration === this.generation;
  }
  ensure(project, source, instances = []) {
    if (source && this.source === source && this.builtGeneration === this.generation) {
      this.project = project;
      this.setInstances(instances);
      return;
    }
    if (
      !source ||
      this.ready(project, source) ||
      (this.pending?.source === source && this.pending.generation === this.generation)
    )
      return;
    this.pending?.cancel();
    const { renderer } = this,
      generation = this.generation;
    const grouped = new Map();
    for (const element of project.elements) {
      const uid = project.getParentGroup(element.uid)?.uid || null;
      if (!grouped.has(uid)) grouped.set(uid, []);
      grouped.get(uid).push(element.uid);
    }
    const queue = [...grouped],
      entries = [],
      pending = { source, generation };
    this.pending = pending;
    // Capture rest transforms without changing persistent group properties.
    const restWorld = new Map();
    const world = (uid) => {
      if (!uid) return identity();
      if (restWorld.has(uid)) return restWorld.get(uid);
      const group = project.getNode(uid),
        parent = project.getParentGroup(uid);
      const matrix = multiply(world(parent?.uid), groupMatrix(group, true));
      restWorld.set(uid, matrix);
      return matrix;
    };
    for (const [uid] of queue) world(uid);
    const release = (items) =>
      items.forEach((entry) => {
        if (entry.triangles) renderer.gl.deleteBuffer(entry.triangles);
        if (entry.edges) renderer.gl.deleteBuffer(entry.edges);
      });
    let scheduled = null;
    const idle = typeof requestIdleCallback === 'function';
    const schedule = (callback) => {
      scheduled = idle ? requestIdleCallback(callback, { timeout: 100 }) : setTimeout(callback, 0);
    };
    const batches = [],
      palette = renderer.animationPaletteSize > 0;
    // Yield inside large groups too. Buffer uploads are bounded separately by
    // the palette builder's vertex limit.
    const prepare = function* () {
      for (const [uid, uids] of queue) {
        const triangleRanges = uids.map((id) => source.triangleRanges.get(id)).filter(Boolean);
        const edgeRanges = uids.map((id) => source.edgeRanges.get(id)).filter(Boolean);
        const min = [Infinity, Infinity, Infinity],
          max = [-Infinity, -Infinity, -Infinity];
        let processed = 0;
        for (const id of uids)
          for (const p of source.ownerPoints.get(id) || []) {
            for (let i = 0; i < 3; i++) {
              min[i] = Math.min(min[i], p[i]);
              max[i] = Math.max(max[i], p[i]);
            }
            if (++processed % 1024 === 0) yield;
          }
        const bounds = Number.isFinite(min[0])
          ? Array.from({ length: 8 }, (_, bits) => min.map((value, axis) => (bits & (1 << axis) ? max[axis] : value)))
          : [];
        // Allocate only after the yielding bounds pass. Cancellation midway
        // through a large group must not strand buffers outside entries.
        let triangles, edges;
        if (!palette) {
          triangles = renderer.gl.createBuffer();
          edges = renderer.gl.createBuffer();
          renderer.uploadBuffer(triangles, mergeVertices(source.triangles, triangleRanges), renderer.gl.STATIC_DRAW);
          renderer.uploadBuffer(edges, mergeVertices(source.edges, edgeRanges), renderer.gl.STATIC_DRAW);
        }
        // Face BVHs are built lazily on the first pick of a candidate group.
        entries.push({
          uid,
          uids: new Set(uids),
          triangles,
          edges,
          triangleRanges,
          edgeRanges,
          ancestors: uid ? [uid, ...project.getGroupChain(uid).map((group) => group.uid)] : [],
          triangleCount: triangleRanges.reduce((sum, range) => sum + range.count, 0),
          edgeCount: edgeRanges.reduce((sum, range) => sum + range.count, 0),
          bounds,
          min,
          max,
          version: 0,
          inverseRest: uid ? inverse(restWorld.get(uid)) : identity()
        });
        yield;
      }
      if (palette)
        for (const batch of buildAnimationBatches(renderer, source, entries)) {
          batches.push(batch);
          yield;
        }
    };
    const job = prepare();
    pending.cancel = () => {
      if (scheduled !== null) {
        if (idle) cancelIdleCallback(scheduled);
        else clearTimeout(scheduled);
        scheduled = null;
      }
      job.return();
      release(entries);
      entries.length = 0;
      releaseAnimationBatches(renderer, batches);
      batches.length = 0;
    };
    const work = () => {
      scheduled = null;
      if (this.pending !== pending || this.generation !== generation || renderer.staticCache !== source) {
        pending.cancel();
        if (this.pending === pending) this.pending = null;
        return;
      }
      const started = performance.now();
      let done = false;
      do {
        done = job.next().done;
      } while (!done && performance.now() - started < 4);
      if (!done) return schedule(work);
      release(this.entries);
      this.entries = entries;
      this.source = source;
      this.project = project;
      releaseAnimationBatches(renderer, this.batches);
      this.batches = batches;
      this.poseProject = null;
      this.bones = null;
      this.instanceSource = null;
      this.setInstances(instances);
      this.builtGeneration = generation;
      this.pending = null;
      this.onReady?.();
    };
    schedule(work);
  }
  updateMatrices() {
    if (this.poseProject !== this.project || !this.bones) {
      this.poseProject = this.project;
      this.bones = new Map();
      this.boneOrder = [];
      this.vertexCache?.clear();
      for (const entry of this.entries) entry.boneVersion = -1;
      const add = (group) => {
        if (this.bones.has(group.uid)) return this.bones.get(group.uid);
        const parent = this.project.getParentGroup(group.uid);
        const bone = { group, parent: parent ? add(parent) : null, values: new Float64Array(15).fill(NaN), version: 0 };
        this.bones.set(group.uid, bone);
        this.boneOrder.push(bone);
        return bone;
      };
      for (const group of this.project.groups) add(group);
    }
    for (const bone of this.boneOrder) {
      const changed = boneChanged(bone),
        parentVersion = bone.parent?.version || 0;
      if (!changed && bone.parentVersion === parentVersion) continue;
      bone.parentVersion = parentVersion;
      bone.version++;
      bone.matrix = multiply(bone.parent?.matrix || ROOT_MATRIX, groupMatrix(bone.group));
    }
    for (const entry of this.entries) {
      const bone = this.bones.get(entry.uid),
        version = bone?.version || 0;
      if (entry.matrix && entry.boneVersion === version) continue;
      entry.boneVersion = version;
      entry.version++;
      entry.matrix = multiply(bone?.matrix || ROOT_MATRIX, entry.inverseRest);
      entry.reflected = reflectedMatrix(entry.matrix);
    }
    this.vertexCache ||= new Map();
  }
  setInstances(instances) {
    if (this.instanceSource === instances || (!instances.length && this.instanceSource?.length === 0)) return;
    this.instances = this.instanceSource = instances;
    const byUid = new Map();
    for (const entry of this.entries) {
      entry.generated = [];
      for (const uid of entry.uids) byUid.set(uid, entry);
    }
    for (const instance of instances) {
      const grouped = new Map();
      for (const uid of instance.sourceUids) {
        const entry = byUid.get(uid);
        if (!entry) continue;
        let surface = grouped.get(entry);
        if (!surface) {
          surface = { entry, instance, uids: new Set(), triangleRanges: [], edgeRanges: [] };
          grouped.set(entry, surface);
          entry.generated.push(surface);
        }
        surface.uids.add(uid);
        for (const [key, cubeKey] of [
          ['triangleRanges', 'cubeTriangleRanges'],
          ['edgeRanges', 'cubeEdgeRanges']
        ]) {
          const indices = instance.cubeIndices?.[uid];
          surface[key].push(
            ...(indices ? indices.map((i) => this.source[cubeKey]?.get(uid)?.[i]) : [this.source[key].get(uid)]).filter(
              Boolean
            )
          );
        }
      }
      for (const surface of grouped.values())
        for (const key of ['triangleRanges', 'edgeRanges'])
          surface[key === 'triangleRanges' ? 'triangleCount' : 'edgeCount'] = surface[key].reduce(
            (sum, range) => sum + range.count,
            0
          );
    }
    this.vertexCache?.clear();
  }
  draw(camera, viewProjection, { baseOnly = false, generatedOnly = false, surfaces = true, outlines = true } = {}) {
    const started = performanceMonitor.enabled ? performance.now() : 0;
    this.updateMatrices();
    if (performanceMonitor.enabled) performanceMonitor.record('animation.matrices', performance.now() - started);
    const renderer = this.renderer,
      { gl } = renderer,
      project = this.project;
    const pipeline = getMinecraftRenderType(project.renderType),
      wire = camera.renderMode === 'wireframe';
    const options = {
      cull: !wire && projectCullsBackfaces(project),
      renderMode: wire ? 0 : getSurfaceRenderMode(camera.renderMode),
      alphaMode: camera.renderMode === 'textured' ? pipeline.alphaMode : 0,
      blend: camera.renderMode === 'textured' && pipeline.pass === RenderPass.TRANSLUCENT
    };
    // Preserve the original surface order for translucency and generated
    // geometry. Opaque unmodified rigs use a handful of matrix-palette draws.
    if (this.batches?.length && !this.instances?.length && !generatedOnly && !options.blend) {
      drawAnimationBatches(renderer, this.batches, camera, viewProjection, options, { surfaces, outlines });
      return;
    }
    for (const entry of this.entries) {
      const selected =
        camera.selectedUids?.has(entry.uid) ||
        (entry.uid && project.getGroupChain(entry.uid).some((group) => camera.selectedUids?.has(group.uid)));
      if (surfaces && !generatedOnly)
        for (const segment of entry.segments || [{ batch: entry }]) {
          const ranges = entry.segments ? [wire ? segment.edges : segment.triangles] : null;
          renderer.drawBuffer(
            wire ? segment.batch.edges : segment.batch.triangles,
            ranges ? ranges[0].count : wire ? entry.edgeCount : entry.triangleCount,
            wire ? gl.LINES : gl.TRIANGLES,
            viewProjection,
            {
              ...options,
              ranges,
              depthWrite: !options.blend,
              flipWinding: entry.reflected,
              modelTransform: entry.matrix
            }
          );
        }
      if (outlines && !generatedOnly && selected && !wire)
        for (const segment of entry.segments || [{ batch: entry }]) {
          renderer.drawBuffer(segment.batch.edges, segment.edges?.count ?? entry.edgeCount, gl.LINES, viewProjection, {
            depthWrite: false,
            cull: false,
            renderMode: 0,
            modelTransform: entry.matrix,
            ranges: entry.segments ? [segment.edges] : null,
            colorOverride: [...renderer.selectionOutline, 1]
          });
        }
      if (!surfaces || baseOnly || camera.modifierResultGhost) continue;
      for (const surface of entry.generated || []) {
        const { instance } = surface,
          ranges = wire ? surface.edgeRanges : surface.triangleRanges;
        if (ranges.length)
          renderer.drawBuffer(
            wire ? renderer.staticWireBuffer : renderer.staticTriangleBuffer,
            wire ? surface.edgeCount : surface.triangleCount,
            wire ? gl.LINES : gl.TRIANGLES,
            viewProjection,
            {
              ...options,
              ranges,
              flipWinding: entry.reflected !== instance.reflected,
              modelTransform: surfaceMatrix(surface)
            }
          );
      }
    }
  }
  vertices(uid) {
    this.updateMatrices();
    const cached = this.vertexCache?.get(uid);
    if (cached && [...cached.dependencies].every(([entry, version]) => entry.version === version)) return cached.points;
    const node = this.project.getNode(uid),
      uids = node?.type === 'group' ? this.project.getDescendantElementUids(uid) : [uid];
    const wanted = new Set(uids),
      result = [],
      dependencies = new Map();
    for (const surface of this.surfaces())
      for (const id of surface.uids)
        if (wanted.has(id)) {
          const entry = surface.entry || surface;
          dependencies.set(entry, entry.version);
          const points = surface.instance
            ? (surface.instance.cubeIndices?.[id] || (this.source.cubePoints.get(id) || []).map((_, i) => i)).flatMap(
                (index) => this.source.cubePoints.get(id)?.[index] || []
              )
            : this.source.ownerPoints.get(id) || [];
          for (const p of points) result.push({ uid: id, point: point(surface.matrix, p) });
        }
    this.vertexCache?.set(uid, { points: result, dependencies });
    return result;
  }
  pick(ray) {
    let best = null;
    for (const surface of this.surfaces(this.renderer.lastCameraInput?.modifierResultGhost !== true)) {
      if (!surface.inverse) continue;
      const origin = point(surface.inverse, ray.origin),
        end = point(
          surface.inverse,
          ray.origin.map((value, axis) => value + ray.direction[axis])
        );
      const direction = end.map((value, axis) => value - origin[axis]);
      const entry = surface.entry || surface;
      if (entry.min && rayBoundsDistance(origin, direction, entry.min, entry.max) === null) continue;
      if (!entry.faceBvh)
        entry.faceBvh =
          entry.uids.size >= this.source.ownerPoints.size / 2
            ? this.source.faceBvh
            : buildFaceBvh(
                [...entry.uids].flatMap(
                  (uid) =>
                    this.source.facesByUid?.get(uid) ||
                    this.source.faceBvh?.entriesByUid?.get(uid)?.map((item) => item.face) ||
                    []
                )
              );
      for (const face of queryFaceBvh(entry.faceBvh || this.source.faceBvh, { origin, direction })) {
        if (!surface.uids.has(face.uid) || !faceAcceptsInteraction(face, this.project, direction)) continue;
        if (
          surface.instance?.cubeIndices?.[face.uid] &&
          !surface.instance.cubeIndices[face.uid].includes(face.cubeIndex ?? 0)
        )
          continue;
        const quad = face.quad.map((p) => point(surface.matrix, p));
        for (const [a, b, c] of [
          [0, 2, 1],
          [2, 3, 1]
        ]) {
          const distance = rayTriangleDistance(ray.origin, ray.direction, quad[a], quad[b], quad[c]);
          if (distance !== null && distance > 0 && (!best || distance < best.distance))
            best = {
              uid: face.uid,
              faceName: face.faceName,
              distance,
              point: ray.origin.map((v, i) => v + ray.direction[i] * distance),
              facePoints: quad
            };
        }
      }
    }
    return best;
  }
  projectionExtent(selection, origin, axis) {
    let extent = 0;
    for (const entry of this.entries) {
      if (
        !selection.has(entry.uid) &&
        !(entry.uid && this.project.getGroupChain(entry.uid).some((group) => selection.has(group.uid)))
      )
        continue;
      for (const p of entry.bounds) {
        const world = point(entry.matrix, p);
        extent = Math.max(
          extent,
          Math.abs(world.reduce((sum, value, index) => sum + (value - origin[index]) * axis[index], 0))
        );
      }
    }
    return extent;
  }
  selectRect(rect, matrix, viewport) {
    const result = new Set(),
      box = normalizeScreenRect(rect);
    for (const surface of this.surfaces(this.renderer.lastCameraInput?.modifierResultGhost !== true))
      for (const uid of surface.uids) {
        const points = (this.source.ownerPoints.get(uid) || []).map((p) =>
          projectScreenPoint(point(surface.matrix, p), matrix, viewport.width, viewport.height)
        );
        if (points.length && points.some((p) => !p.behind) && screenPolygonIntersectsRect(points, box)) result.add(uid);
      }
    return [...result];
  }
  *surfaces(includeGenerated = true) {
    this.updateMatrices();
    for (const entry of this.entries) {
      if (entry.inverseVersion !== entry.version) {
        entry.inverse = inverse(entry.matrix);
        entry.inverseVersion = entry.version;
      }
      yield entry;
      if (!includeGenerated) continue;
      for (const surface of entry.generated || []) {
        surfaceMatrix(surface);
        if (surface.inverseVersion !== surface.version) {
          surface.inverse = inverse(surface.matrix);
          surface.inverseVersion = surface.version;
        }
        yield surface;
      }
    }
  }
}
