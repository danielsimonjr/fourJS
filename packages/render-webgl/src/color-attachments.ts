import type { BufferGeometry } from "@fourjs/geometry";
import {
  validateColorAttachments,
  type RenderTarget,
  type AttachmentShader,
} from "@fourjs/render";
import {
  GL,
  createLinkedProgram,
  type GlFramebuffer,
  type GlTexture,
  type GlRenderbuffer,
  type GlProgramHandle,
  type WebglContext,
} from "./gl-program.js";
import type { WebglRenderer } from "./webgl-renderer.js";
import { webglTargetResources } from "./target-resources.js";

const vertex = `#version 300 es
out vec2 uv;
void main(){uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(uv*2.0-1.0,0.0,1.0);}`;
const drawFramebuffer = 0x8ca9;
/** Draws one fragment per pixel to up to four independent native color targets. Call dispose when the shader is no longer needed. */
export class WebglColorAttachmentPass {
  private cache?: object;
  private context?: WebglContext;
  private program?: GlProgramHandle;
  constructor(private readonly shader: AttachmentShader) {}

  /** Writes fragment output location i into targets[i], leaving other renderer state and target depth untouched. */
  render(
    renderer: WebglRenderer,
    targets: readonly RenderTarget[],
    geometry?: BufferGeometry,
    drawFullscreen?: (gl: WebglContext, program: GlProgramHandle) => void,
    useTargetDepth = false,
  ): void {
    validateColorAttachments(targets);
    if (Boolean(geometry) !== Boolean(this.shader.meshVertex))
      throw new Error("Mesh vertex stages require geometry.");
    if (useTargetDepth && (targets.length !== 1 || !targets[0].depth))
      throw new RangeError("Depth compositing requires one target with depth.");
    const [gl, cache, , geometries] = renderer[webglTargetResources]();
    if (!gl || !cache || renderer.contextLost)
      throw new Error("A live renderer is required.");
    if (!gl.drawBuffers) throw new Error("WebGL 2 draw buffers unavailable.");
    const oldDraw = gl.getParameter(0x8ca6) as GlFramebuffer | null,
      oldRead = gl.getParameter(0x8caa) as GlFramebuffer | null;
    const oldTexture = gl.getParameter(0x8069) as GlTexture | null,
      oldRenderbuffer = gl.getParameter(0x8ca7) as GlRenderbuffer | null;
    let framebuffer: GlFramebuffer | null = null;
    try {
      const records = targets.map((t) => {
        const record = cache.acquire(t);
        if (!record) throw new Error("Unable to allocate a color attachment.");
        return record;
      });
      if (this.cache !== cache || !this.program) {
        this.dispose();
        this.program = createLinkedProgram(
          gl,
          "color attachments",
          this.shader.meshVertex?.glsl ?? vertex,
          this.shader.glsl,
        );
        this.context = gl;
        this.cache = cache;
      }
      if (useTargetDepth) {
        const record = records[0];
        gl.bindFramebuffer(
          drawFramebuffer,
          record.multisample?.framebuffer ?? record.framebuffer,
        );
      } else {
        framebuffer = gl.createFramebuffer();
        if (!framebuffer)
          throw new Error("Unable to allocate draw framebuffer.");
        gl.bindFramebuffer(drawFramebuffer, framebuffer);
        const buffers = records.map((r, i) => {
          const location = GL.COLOR_ATTACHMENT0 + i;
          if (r.multisample)
            gl.framebufferRenderbuffer(
              drawFramebuffer,
              location,
              GL.RENDERBUFFER,
              r.multisample.color,
            );
          else
            gl.framebufferTexture2D(
              drawFramebuffer,
              location,
              GL.TEXTURE_2D,
              r.texture,
              0,
            );
          return location;
        });
        gl.drawBuffers(buffers);
        if (
          gl.checkFramebufferStatus(drawFramebuffer) !== GL.FRAMEBUFFER_COMPLETE
        )
          throw new Error("Incomplete color attachment framebuffer.");
      }
      const oldDepthFunc = useTargetDepth ? Number(gl.getParameter(0x0b74)) : 0;
      const oldDepthMask = useTargetDepth && Boolean(gl.getParameter(0x0b72));
      const program = gl.getParameter(0x8b8d) as GlProgramHandle | null;
      const viewport = gl.getParameter(0x0ba2) as [
          number,
          number,
          number,
          number,
        ],
        mask = gl.getParameter(0x0c23) as [boolean, boolean, boolean, boolean];
      const flags = [
        GL.SCISSOR_TEST,
        GL.STENCIL_TEST,
        GL.DEPTH_TEST,
        GL.CULL_FACE,
        GL.BLEND,
        0x8c89,
      ];
      const enabled = flags.map((flag) => Boolean(gl.getParameter(flag)));
      try {
        flags.forEach((flag) => gl.disable(flag));
        if (useTargetDepth) {
          gl.enable(GL.DEPTH_TEST);
          gl.depthFunc(renderer.reversedDepthBuffer ? GL.GEQUAL : GL.LEQUAL);
          gl.depthMask(true);
        }
        gl.colorMask(true, true, true, true);
        gl.viewport(0, 0, targets[0].width, targets[0].height);
        gl.useProgram(this.program);
        if (geometry) {
          const vao = gl.getParameter(0x85b5) as object | null;
          const buffer = gl.getParameter(0x8894) as object | null;
          try {
            const record = geometries?.acquire(geometry);
            if (record) {
              gl.bindVertexArray(record.vertexArray);
              if (record.indexType === null)
                gl.drawArrays(record.mode, 0, record.count);
              else
                gl.drawElements(record.mode, record.count, record.indexType, 0);
            }
          } finally {
            gl.bindVertexArray(vao);
            gl.bindBuffer(GL.ARRAY_BUFFER, buffer);
          }
        } else if (drawFullscreen) drawFullscreen(gl, this.program);
        else gl.drawArrays(GL.TRIANGLES, 0, 3);
        for (const record of records) record.multisample?.resolve();
      } finally {
        if (useTargetDepth) {
          gl.disable(GL.DEPTH_TEST);
          gl.depthFunc(oldDepthFunc);
          gl.depthMask(oldDepthMask);
        }
        flags.forEach((flag, i) => {
          if (enabled[i]) gl.enable(flag);
        });
        gl.colorMask(...mask);
        gl.viewport(...viewport);
        gl.useProgram(program);
      }
    } finally {
      gl.bindFramebuffer(drawFramebuffer, oldDraw);
      gl.bindFramebuffer(0x8ca8, oldRead);
      gl.bindTexture(GL.TEXTURE_2D, oldTexture);
      gl.bindRenderbuffer(GL.RENDERBUFFER, oldRenderbuffer);
      if (framebuffer) gl.deleteFramebuffer(framebuffer);
    }
  }

  /** Releases the compiled program. */
  dispose(): void {
    if (this.program) this.context!.deleteProgram(this.program);
    this.cache = undefined;
    this.context = undefined;
    this.program = undefined;
  }
}
