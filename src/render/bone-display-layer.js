// Above/below policies need a separate depth buffer: disabling depth testing
// would also remove occlusion between the body and its two ball joints.
export class BoneDisplayLayer {
  constructor(renderer) {
    this.renderer = renderer;
    const gl = renderer.gl;
    this.texture = gl.createTexture();
    this.depth = gl.createRenderbuffer();
    this.framebuffer = gl.createFramebuffer();
    this.width = this.height = 0;
  }

  draw(drawGeometry) {
    const renderer = this.renderer,
      gl = renderer.gl;
    const target = gl.getParameter(gl.FRAMEBUFFER_BINDING),
      viewport = gl.getParameter(gl.VIEWPORT);
    const width = viewport[2],
      height = viewport[3];
    try {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
      if (width !== this.width || height !== this.height) {
        this.width = width;
        this.height = height;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, width, height);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
          throw new Error('Unable to create the bone display render target.');
      }
      gl.viewport(0, 0, width, height);
      gl.depthMask(true);
      gl.clearColor(0, 0, 0, 0);
      gl.clearDepth(1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      drawGeometry();
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.viewport(...viewport);
    }

    // Composite colour only. In particular, never clear/overwrite model depth
    // or the cached locked-element texture used by fast hover redraws.
    gl.useProgram(renderer.copyProgram);
    renderer.currentProgram = renderer.copyProgram;
    renderer.lastVertexLayoutBuffer = null;
    gl.bindBuffer(gl.ARRAY_BUFFER, renderer.postQuadBuffer);
    gl.enableVertexAttribArray(renderer.copyPositionLocation);
    gl.vertexAttribPointer(renderer.copyPositionLocation, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform1i(renderer.copyTextureLocation, 0);
    gl.depthMask(false);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  }

  dispose() {
    const gl = this.renderer.gl;
    gl.deleteFramebuffer(this.framebuffer);
    gl.deleteRenderbuffer(this.depth);
    gl.deleteTexture(this.texture);
  }
}
