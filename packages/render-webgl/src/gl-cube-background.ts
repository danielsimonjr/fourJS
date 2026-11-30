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
uniform vec3 settings;
in vec3 direction;
out vec4 color;
void main() {
  vec4 value;
  float roughness = settings.y;
  if (roughness == 0.0) {
    value = texture(environment, direction);
  } else if (settings.z > 0.0) {
    value = textureLod(environment, direction, roughness * settings.z);
  } else {
    vec3 n = normalize(direction);
    vec3 t = normalize(cross(abs(n.z) < 0.99 ? vec3(0,0,1) : vec3(1,0,0), n));
    vec3 b = cross(n,t);
    float a2 = pow(roughness,4.0);
    float k = (1.0-a2)/(1.0+a2);
    vec4 sum = vec4(0);
    float weight = 0.0;
    for (int i=0; i<64; ++i) {
      float u = (float(i)+0.5)/64.0, phi = float(i)*2.39996323;
      float w = (1.0-u)/(1.0-k*u);
      vec3 l = n*w+sqrt(max(0.0,1.0-w*w))*(t*cos(phi)+b*sin(phi));
      sum += textureLod(environment,l,0.0)*w;
      weight += w;
    }
    value = sum / weight;
  }
  color = vec4(value.rgb * settings.x, value.a);
}`;

/** Fullscreen cube-map draw. Its uniforms carry ray direction and ignore camera translation. */
export class GlCubeBackground {
  readonly #matrix = new Float32Array(16);
  readonly #program;
  readonly #inverse;
  readonly #camera;
  readonly #sampler;
  readonly #settings;
  readonly #values = new Float32Array(3);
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
      this.#settings = requireUniform(
        gl,
        this.#program,
        "settings",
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
    intensity = 1,
    blurriness = 0,
    maxLod = 0,
  ): void {
    const gl = this.gl;
    gl.useProgram(this.#program);
    this.#matrix.set(inverseProjection.elements);
    gl.uniformMatrix4fv(this.#inverse, false, this.#matrix);
    this.#matrix.set(cameraWorld.elements);
    gl.uniformMatrix4fv(this.#camera, false, this.#matrix);
    this.#values[0] = intensity;
    this.#values[1] = blurriness;
    this.#values[2] = maxLod;
    gl.uniform3fv(this.#settings, this.#values);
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
