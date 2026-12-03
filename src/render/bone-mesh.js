import { readObjMesh } from './obj-mesh.js';
import { rotateVector } from '../utils/math/rotation.js';
import { BoneDisplayLayer } from './bone-display-layer.js';
import { boneEdges, boneEdgeFrame, boneWorldPoint, BONE_JOINT_SCALE as JOINT_SCALE } from '../common/core/bone-tree.js';
import { boneMeshVertices, boneOutlineVertices } from './bone-geometry.js';
export { boneMeshVertices } from './bone-geometry.js';

let meshesPromise;
export function boneBoundsPoints(bone, project) {
  const points = [];
  for (const joint of bone.joints)
    for (const x of [-0.951058, 0.951058])
      for (const y of [-1, 1])
        for (const z of [-1, 1])
          points.push(
            rotateVector(
              [x, y, z].map((value) => value * JOINT_SCALE),
              joint.rotation || [0, 0, 0]
            ).map((value, i) => value + joint.position[i])
          );
  for (const { head, tail } of boneEdges(bone)) {
    const frame = boneEdgeFrame(head.position, tail.position);
    if (frame)
      for (const x of [-1, 1])
        for (const y of [-1, 6.801178]) for (const z of [-1, 1]) points.push(frame.point([x, y, z]));
  }
  return points.map((point) => boneWorldPoint(bone, point, project));
}

export function loadBoneMeshes() {
  return (meshesPromise ||= Promise.all(
    ['body', 'joint'].map(async (name) => {
      const response = await fetch(new URL(`../assets/bone/${name}.obj`, import.meta.url));
      if (!response.ok) throw Error(`Could not load bone ${name}`);
      return readObjMesh(await response.text());
    })
  ).then(([body, joint]) => ({ body, joint })));
}

export function boneMeshParts(meshes) {
  // Blender object origins do not define connection points. Derive both end
  // centres from the actual body vertices, and centre the joint mesh on each.
  const centers = [meshes.body.min[1], meshes.body.max[1]].map((y) => {
    const points = meshes.body.positions.filter((point) => Math.abs(point[1] - y) < 1e-6);
    return [0, 1, 2].map((axis) => points.reduce((sum, point) => sum + point[axis], 0) / points.length);
  });
  const jointCenter = meshes.joint.min.map((value, i) => (value + meshes.joint.max[i]) / 2);
  return [
    { mesh: meshes.body, offset: [0, 0, 0], scale: 1 },
    ...centers.map((center) => ({
      mesh: meshes.joint,
      offset: center.map((value, i) => value - jointCenter[i] * JOINT_SCALE),
      scale: JOINT_SCALE
    }))
  ];
}

// Static helpers have their own buffers. They never enter the surface picking
// index, UV generation, modifier evaluation or exported geometry.
export class BoneMeshRenderer {
  constructor(renderer) {
    this.renderer = renderer;
    this.buffers = new Map();
    this.ready = loadBoneMeshes()
      .then((meshes) => {
        this.meshes = meshes;
        renderer.onBoneMeshReady?.();
      })
      .catch((error) => {
        console.error('Bone mesh load failed', error);
      });
  }
  draw(bones, camera, matrix, { layered = false, project } = {}) {
    if (!this.meshes || camera.captureModelOnly) return;
    if (layered && bones.some((bone) => bone.visible !== false)) {
      this.layer ||= new BoneDisplayLayer(this.renderer);
      this.layer.draw(() => this.drawGeometry(bones, matrix, project, camera));
    } else {
      this.layer?.dispose();
      this.layer = null;
      this.drawGeometry(bones, matrix, project, camera);
    }
  }
  drawGeometry(bones, matrix, project, camera) {
    const renderer = this.renderer,
      gl = renderer.gl,
      used = new Set();
    const color = renderer.selectionOutline || [0.8, 0.8, 0.85];
    for (const bone of bones) {
      if (bone.visible === false) continue;
      used.add(bone.uid);
      const selectedJointUid = camera.boneEditOwnerUid === bone.uid ? camera.boneEditJointUid : null;
      const chain = project?.getGroupChain(bone.uid) || [];
      const selected =
        !camera.boneEditOwnerUid &&
        (camera.selectedUids?.has(bone.uid) || chain.some((group) => camera.selectedUids?.has(group.uid)));
      const key = JSON.stringify([
        bone.position,
        bone.rotation,
        bone.joints,
        color,
        selectedJointUid,
        selected,
        chain.map((group) => [group.pivot, group.rotation, group._animationPose])
      ]);
      let entry = this.buffers.get(bone.uid);
      if (!entry) {
        entry = { buffer: gl.createBuffer() };
        this.buffers.set(bone.uid, entry);
      }
      if (entry.key !== key) {
        const vertices = boneMeshVertices(this.meshes, bone, color, project, selectedJointUid, selected);
        renderer.uploadBuffer(entry.buffer, vertices, gl.STATIC_DRAW);
        entry.count = vertices.length / 12;
        entry.key = key;
      }
      renderer.drawBuffer(entry.buffer, entry.count, gl.TRIANGLES, matrix, {
        renderMode: 1,
        cull: false,
        depthWrite: true,
        shade: true
      });
      entry.selected = Boolean(selected);
      entry.selectedJointUid = selectedJointUid;
      entry.outlineCount = 0;
      if (selected || selectedJointUid) {
        const frame = renderer.lastCameraState,
          outlineKey = `${key}:${JSON.stringify([frame.eye, frame.forward, frame.projection])}`;
        if (entry.outlineKey !== outlineKey) {
          const vertices = boneOutlineVertices(this.meshes, bone, color, project, frame, selectedJointUid, selected);
          entry.outlineBuffer ||= gl.createBuffer();
          renderer.uploadBuffer(entry.outlineBuffer, vertices, gl.DYNAMIC_DRAW);
          entry.cachedOutlineCount = vertices.length / 12;
          entry.outlineKey = outlineKey;
        }
        entry.outlineCount = entry.cachedOutlineCount;
        renderer.drawBuffer(entry.outlineBuffer, entry.outlineCount, gl.LINES, matrix, {
          renderMode: 0,
          cull: false,
          depthWrite: false,
          shade: false
        });
      }
    }
    for (const [uid, entry] of this.buffers)
      if (!used.has(uid)) {
        // A subsequent empty scene may go straight to a screen-space composite.
        // Do not leave enabled attributes referring to a buffer being deleted.
        for (const buffer of [entry.buffer, entry.outlineBuffer].filter(Boolean)) {
          for (const location of [
            renderer.positionLocation,
            renderer.colorLocation,
            renderer.normalLocation,
            renderer.uvLocation
          ]) {
            if (location >= 0 && gl.getVertexAttrib(location, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING) === buffer)
              gl.disableVertexAttribArray(location);
          }
          gl.deleteBuffer(buffer);
        }
        renderer.lastVertexLayoutBuffer = null;
        this.buffers.delete(uid);
      }
  }
}
