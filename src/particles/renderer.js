import { billboardAxes } from './facing.js';
import { editorPoint, editorDirection, add, mul, dot, sub } from './math.js';
import { pushVertex } from '../render/vertex-data.js';

// Reuse CB's scene shader/depth convention. Particles never enter the model
// geometry cache, selection BVH or export mesh. One upload/draw per texture run.
export class ParticleRenderer {
  constructor(renderer) {
    this.renderer = renderer;
    this.textures = new Map();
    this.projectUuid = null;
  }
  releaseTexture(url, entry) {
    this.textures.delete(url);
    if (entry.image) {
      entry.image.onload = entry.image.onerror = null;
      entry.image.src = '';
      entry.image = null;
    }
    if (entry.texture) this.renderer.gl.deleteTexture(entry.texture);
  }
  forgetProject(projectUuid) {
    if (this.projectUuid !== projectUuid) return;
    for (const [url, entry] of this.textures) this.releaseTexture(url, entry);
    this.projectUuid = null;
  }
  texture(url, onReady, report) {
    if (!url) return null;
    if (this.textures.has(url)) return this.textures.get(url).texture;
    const image = new Image(),
      entry = { texture: null, image };
    this.textures.set(url, entry);
    image.onload = () => {
      if (this.textures.get(url) !== entry) return;
      const gl = this.renderer.gl,
        active = gl.getParameter(gl.ACTIVE_TEXTURE);
      gl.activeTexture(gl.TEXTURE0);
      const old = gl.getParameter(gl.TEXTURE_BINDING_2D);
      entry.texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, entry.texture);
      const flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL),
        premultiplied = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiplied);
      gl.bindTexture(gl.TEXTURE_2D, old);
      gl.activeTexture(active);
      image.onload = image.onerror = null;
      entry.image = null;
      onReady?.();
    };
    image.onerror = () => {
      if (this.textures.get(url) !== entry) return;
      image.onload = image.onerror = null;
      entry.image = null;
      report?.(`Missing particle texture: ${url.slice(0, 200)}`);
    };
    image.src = url;
    // A project may contain arbitrarily many texture versions after edits.
    while (this.textures.size > 64) {
      const [key, item] = this.textures.entries().next().value;
      this.releaseTexture(key, item);
    }
    return null;
  }
  draw(preview, camera, matrix) {
    const projectUuid = preview?.project?.projectUuid || preview?.active?.project?.projectUuid || null;
    if (this.projectUuid !== projectUuid) {
      this.forgetProject(this.projectUuid);
      this.projectUuid = projectUuid;
    }
    if (!preview?.system) return;
    const renderer = this.renderer,
      gl = renderer.gl;
    const particles = [...preview.particles()].map((p) => ({ ...p, world: editorPoint(p.position) }));
    particles.sort(
      (a, b) => dot(sub(b.world, camera.eye), camera.forward) - dot(sub(a.world, camera.eye), camera.forward)
    );
    let vertices = [],
      currentTexture = null,
      currentMaterial = null;
    const flush = () => {
      if (!vertices.length) return;
      renderer.drawVertices(vertices, gl.TRIANGLES, matrix, {
        renderMode: 2,
        alphaMode: currentMaterial === 'particles_alpha' ? 1 : 3,
        depthWrite: false,
        cull: false,
        blend: true,
        additive: currentMaterial === 'particles_add',
        texture: currentTexture,
        tintTexture: true
      });
      vertices = [];
    };
    for (const p of particles) {
      const texture = this.texture(preview.texture(p.texture), preview.onReady, (message) =>
        preview.system?.issue(message)
      );
      if (!texture) {
        if (!preview.texture(p.texture)) preview.system.issue(`Missing particle texture: ${p.texture}`);
        continue;
      }
      if (texture !== currentTexture || p.material !== currentMaterial) {
        flush();
        currentTexture = texture;
        currentMaterial = p.material;
      }
      const a = p.appearance;
      if (!a.size.every(Number.isFinite) || a.color[3] <= 0 || p.world.some((v) => !Number.isFinite(v))) continue;
      const axes = billboardAxes(
        a.mode,
        p.world,
        editorDirection(p.direction),
        camera,
        p.basis.map(editorDirection),
        p.rotation
      );
      const x = mul(axes[0], Math.abs(a.size[0]) * 16),
        y = mul(axes[1], Math.abs(a.size[1]) * 16);
      const points = [
        add(p.world, add(mul(x, -1), y)),
        add(p.world, add(x, y)),
        add(p.world, add(mul(x, -1), mul(y, -1))),
        add(p.world, add(x, mul(y, -1)))
      ];
      const [u, v, u2, v2] = a.uv,
        uv = [
          [u, v],
          [u2, v],
          [u, v2],
          [u2, v2]
        ];
      for (const index of [0, 2, 1, 2, 3, 1]) pushVertex(vertices, points[index], a.color, [0, 0, 0], uv[index]);
    }
    flush();
  }
}
