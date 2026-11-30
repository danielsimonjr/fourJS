import { RenderTargetCache } from "./gl-render-target.js";
import { RenderTarget } from "@fourjs/render";
import { GL, type GlTexture, type GlFramebuffer } from "./gl-program.js";
import { webglTargetResources } from "./target-resources.js";
import type { WebglRenderer } from "./webgl-renderer.js";

/** Six independently renderable square depth images, sampleable by a native samplerCube. */
export class WebglDepthCube {
  /** Native cube texture owned by this resource. */
  readonly texture: GlTexture;
  private readonly framebufferCache: RenderTargetCache;
  private readonly surface: RenderTarget;
  private readonly resources;
  private disposed = false;

  constructor(
    private readonly renderer: WebglRenderer,
    readonly size: number,
  ) {
    const resources = renderer[webglTargetResources]();
    const [gl, cache] = resources;
    if (!gl || !cache || renderer.contextLost)
      throw new Error("A live renderer is required.");
    if (
      !Number.isInteger(size) ||
      size < 1 ||
      size > Number(gl.getParameter(0x851c))
    )
      throw new RangeError("Invalid depth cube size.");
    this.resources = resources;
    this.framebufferCache = new RenderTargetCache(gl);

    const texture = gl.createTexture();
    if (!texture) throw new Error("Depth cube allocation failed.");
    this.texture = texture;
    const previous = gl.getParameter(0x8514) as GlTexture | null;
    try {
      gl.bindTexture(GL.TEXTURE_CUBE_MAP, texture);
      for (let face = 0; face < 6; face++)
        gl.texImage2D(
          GL.TEXTURE_CUBE_MAP_POSITIVE_X + face,
          0,
          renderer.reversedDepthBuffer
            ? GL.DEPTH_COMPONENT32F
            : GL.DEPTH_COMPONENT24,
          size,
          size,
          0,
          GL.DEPTH_COMPONENT,
          renderer.reversedDepthBuffer ? GL.FLOAT : GL.UNSIGNED_INT,
          null,
        );
      for (const wrap of [
        GL.TEXTURE_WRAP_S,
        GL.TEXTURE_WRAP_T,
        GL.TEXTURE_WRAP_R,
      ])
        gl.texParameteri(GL.TEXTURE_CUBE_MAP, wrap, GL.CLAMP_TO_EDGE);
      for (const filter of [GL.TEXTURE_MIN_FILTER, GL.TEXTURE_MAG_FILTER])
        gl.texParameteri(GL.TEXTURE_CUBE_MAP, filter, GL.NEAREST);
    } catch (error) {
      gl.deleteTexture(texture);
      throw error;
    } finally {
      gl.bindTexture(GL.TEXTURE_CUBE_MAP, previous);
    }
    this.surface = new RenderTarget({
      width: size,
      height: size,
      depth: false,
    });
  }

  /** Renders to one cube face in +X, -X, +Y, -Y, +Z, -Z order using the supplied camera views. */
  renderFace(
    face: number,
    root: Parameters<WebglRenderer["render"]>[0],
    views: Parameters<WebglRenderer["render"]>[1],
    interpolation?: Parameters<WebglRenderer["render"]>[2],
  ): void {
    const [gl, cache] = this.resources;
    if (
      this.disposed ||
      !gl ||
      !cache ||
      this.renderer.contextLost ||
      this.renderer[webglTargetResources]()[1] !== cache
    )
      throw new Error("Depth cube is unavailable.");
    if (!Number.isInteger(face) || face < 0 || face > 5)
      throw new RangeError("Invalid depth cube face.");
    const oldDraw = gl.getParameter(0x8ca6) as GlFramebuffer | null;
    const oldRead = gl.getParameter(0x8caa) as GlFramebuffer | null;
    try {
      const record = this.framebufferCache.acquire(this.surface);
      if (!record) throw new Error("Depth framebuffer allocation failed.");
      gl.bindFramebuffer(GL.FRAMEBUFFER, record.framebuffer);
      gl.framebufferTexture2D(
        GL.FRAMEBUFFER,
        GL.DEPTH_ATTACHMENT,
        GL.TEXTURE_CUBE_MAP_POSITIVE_X + face,
        this.texture,
        0,
      );
      if (gl.checkFramebufferStatus(GL.FRAMEBUFFER) !== GL.FRAMEBUFFER_COMPLETE)
        throw new Error("Incomplete depth framebuffer.");
      this.renderer.render(root, views, interpolation, {
        framebuffer: record.framebuffer,
        width: this.size,
        height: this.size,
        stencil: false,
      });
    } finally {
      gl.bindFramebuffer(0x8ca9, oldDraw);
      gl.bindFramebuffer(0x8ca8, oldRead);
    }
  }
  /** Releases all owned texture storage. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const [gl, cache] = this.resources;
    this.surface.dispose();
    if (
      cache &&
      (this.renderer[webglTargetResources]()[1] === cache || cache.disposed) &&
      !this.renderer.contextLost
    ) {
      this.framebufferCache.dispose();
      gl?.deleteTexture(this.texture);
    }
  }
}
