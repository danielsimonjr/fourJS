import {
  scalarVolumeParameters,
  type ScalarVolume,
  type RenderTarget,
} from "@fourjs/render";
import type { Camera } from "@fourjs/scene";
import { WebglColorAttachmentPass } from "./color-attachments.js";
import {
  GL,
  type GlTexture,
  type GlProgramHandle,
  requireUniform,
} from "./gl-program.js";
import { scalarVolumeGlsl } from "./scalar-volume-shader.js";
import { webglTargetResources } from "./target-resources.js";
import type { WebglRenderer } from "./webgl-renderer.js";

/** Projects a borrowed native scalar 3D texture into a color target on WebGL2. */
export class WebglScalarVolumePass {
  readonly #pass = new WebglColorAttachmentPass({
    glsl: scalarVolumeGlsl,
    wgsl: "",
  });
  /** Projects into the target, optionally preserving scene color and testing the volume exit against target depth. */
  render(
    renderer: WebglRenderer,
    target: RenderTarget,
    volume: ScalarVolume,
    camera: Camera,
  ): void {
    const params = scalarVolumeParameters(
      volume,
      camera,
      renderer.reversedDepthBuffer,
    );
    const [, , textures] = renderer[webglTargetResources]();
    this.#pass.render(
      renderer,
      [target],
      undefined,
      (gl, program: GlProgramHandle) => {
        const active = Number(gl.getParameter(0x84e0));
        gl.activeTexture(GL.TEXTURE0);
        const oldData = gl.getParameter(0x806a) as GlTexture | null;
        gl.activeTexture(GL.TEXTURE0 + 1);
        const oldMap = gl.getParameter(0x8069) as GlTexture | null;
        try {
          gl.activeTexture(GL.TEXTURE0);
          const data = textures?.acquireResource(volume.data);
          if (!data) throw new Error("Scalar texture unavailable.");
          gl.bindTexture(GL.TEXTURE_3D, data.texture);
          gl.activeTexture(GL.TEXTURE0 + 1);
          const color = textures?.acquireResource(volume.colorMap);
          if (!color) throw new Error("Color map unavailable.");
          gl.bindTexture(GL.TEXTURE_2D, color.texture);
          const uniform = (name: string) =>
            requireUniform(gl, program, name, "scalar volume");
          gl.uniform1i(uniform("scalarData"), 0);
          gl.uniform1i(uniform("colorMap"), 1);
          gl.uniform4fv(uniform("p[0]"), params);
          gl.drawArrays(GL.TRIANGLES, 0, 3);
        } finally {
          gl.activeTexture(GL.TEXTURE0);
          gl.bindTexture(GL.TEXTURE_3D, oldData);
          gl.activeTexture(GL.TEXTURE0 + 1);
          gl.bindTexture(GL.TEXTURE_2D, oldMap);
          gl.activeTexture(active);
        }
      },
      volume.depthComposite,
    );
  }
  /** Releases the compiled program; the input textures and output target stay caller-owned. */
  dispose(): void {
    this.#pass.dispose();
  }
}
