import type { Matrix4 } from "@fourjs/math";
import {
  GL,
  createLinkedProgram,
  requireUniform,
  type GlTexture,
  type WebglContext,
} from "./gl-program.js";
const vertex = `#version 300 es
uniform mat4 transform;
out vec2 uv;
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  uv = (transform * vec4(corner,0.0,1.0)).xy;
  gl_Position = vec4(corner*2.0-1.0,1.0,1.0);
}`;
const fragment = `#version 300 es
precision highp float;
uniform sampler2D image;
uniform float intensity;
in vec2 uv;
out vec4 color;
void main() {
  vec4 sampleColor = texture(image,uv);
  color = vec4(sampleColor.rgb*intensity,sampleColor.a);
}`;
/** Draws a camera-independent texture across the active viewport. */
export class GlTextureBackground {
  readonly #program;
  readonly #transform;
  readonly #intensity;
  readonly #image;
  readonly #matrix = new Float32Array(16);
  constructor(private readonly gl: WebglContext) {
    const label = "texture background";
    this.#program = createLinkedProgram(gl, label, vertex, fragment);
    try {
      this.#transform = requireUniform(gl, this.#program, "transform", label);
      this.#intensity = requireUniform(gl, this.#program, "intensity", label);
      this.#image = requireUniform(gl, this.#program, "image", label);
    } catch (error) {
      gl.deleteProgram(this.#program);
      throw error;
    }
  }
  draw(texture: GlTexture, transform: Matrix4, intensity: number): void {
    const gl = this.gl;
    gl.useProgram(this.#program);
    this.#matrix.set(transform.elements);
    gl.uniformMatrix4fv(this.#transform, false, this.#matrix);
    gl.uniform1f(this.#intensity, intensity);
    gl.uniform1i(this.#image, 0);
    gl.bindTexture(GL.TEXTURE_2D, texture);
    try {
      gl.bindVertexArray(null);
      gl.drawArrays(GL.TRIANGLES, 0, 3);
    } finally {
      gl.bindTexture(GL.TEXTURE_2D, null);
    }
  }
  dispose(): void {
    this.gl.deleteProgram(this.#program);
  }
}
