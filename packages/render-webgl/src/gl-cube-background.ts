import type { Matrix4 } from "@fourjs/math";
import {
  GL,
  createLinkedProgram,
  requireUniform,
  type WebglContext,
  type GlTexture,
} from "./gl-program.js";

const vertex = `#version 300 es
uniform mat4 inverseProjection;
uniform mat4 cameraWorld;
out vec3 direction;
void main() {
  vec2 xy = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  vec4 nearPoint = inverseProjection * vec4(xy, -1.0, 1.0);
  vec4 middle = inverseProjection * vec4(xy, 0.0, 1.0);
  direction = mat3(cameraWorld) * (middle.xyz * nearPoint.w - nearPoint.xyz * middle.w);
  gl_Position = vec4(xy, 1.0, 1.0);
}`;
const fragment = `#version 300 es
precision highp float;
uniform samplerCube environment;
in vec3 direction;
out vec4 color;
void main() { color = texture(environment, direction); }`;

/** Fullscreen cube-map draw. Its uniforms carry ray direction and ignore camera translation. */
export class GlCubeBackground {
  readonly #matrix = new Float32Array(16);
  readonly #program;
  readonly #inverse;
  readonly #camera;
  readonly #sampler;
  constructor(private readonly gl: WebglContext) {
    this.#program = createLinkedProgram(
      gl,
      "cube background",
      vertex,
      fragment,
    );
    try {
      this.#inverse = requireUniform(
        gl,
        this.#program,
        "inverseProjection",
        "cube background",
      );
      this.#camera = requireUniform(
        gl,
        this.#program,
        "cameraWorld",
        "cube background",
      );
      this.#sampler = requireUniform(
        gl,
        this.#program,
        "environment",
        "cube background",
      );
    } catch (error) {
      gl.deleteProgram(this.#program);
      throw error;
    }
  }

  /** Draws into the active viewport using texture unit zero. */
  draw(
    texture: GlTexture,
    inverseProjection: Matrix4,
    cameraWorld: Matrix4,
  ): void {
    const gl = this.gl;
    gl.useProgram(this.#program);
    this.#matrix.set(inverseProjection.elements);
    gl.uniformMatrix4fv(this.#inverse, false, this.#matrix);
    this.#matrix.set(cameraWorld.elements);
    gl.uniformMatrix4fv(this.#camera, false, this.#matrix);
    gl.uniform1i(this.#sampler, 0);
    gl.bindTexture(GL.TEXTURE_CUBE_MAP, texture);
    try {
      gl.bindVertexArray(null);
      gl.drawArrays(GL.TRIANGLES, 0, 3);
    } finally {
      gl.bindTexture(GL.TEXTURE_CUBE_MAP, null);
    }
  }

  /** Releases the linked program while its context is live. */
  dispose(): void {
    this.gl.deleteProgram(this.#program);
  }
}
