import {
  requireUniform,
  type GlProgramHandle,
  type GlUniformLocation,
  type WebglContext,
} from "./gl-program.js";

/** The geometry VAO binds base UVs at location two for colour, ID and shadow passes. */
export const CUTOUT_VERTEX_INPUT =
  "layout(location = 2) in vec2 uv;\nout vec2 maskUv;";

/** The mask's base texture uses the default sampler unit zero. */
export const CUTOUT_FRAGMENT = `in vec2 maskUv;
uniform sampler2D maskMap;
uniform vec3 maskParameters;
void applyCutout() {
  if (maskParameters.z != 0.0 && texture(maskMap, maskUv).a * maskParameters.x < maskParameters.y) discard;
}`;

/** Updates the base-alpha, cutoff and enable uniforms of an auxiliary mesh pass. */
export class GlCutoutUniforms {
  readonly #location: GlUniformLocation;
  readonly #values = new Float32Array(3);
  readonly #gl: WebglContext;

  constructor(gl: WebglContext, program: GlProgramHandle, label: string) {
    this.#gl = gl;
    this.#location = requireUniform(gl, program, "maskParameters", label);
  }

  /** Null disables texture masking. A fresh unmasked program needs no uniform upload. */
  set(factor: number, cutoff: number | null): void {
    const values = this.#values;
    if (cutoff === null && values[2] === 0) return;
    values[0] = factor;
    values[1] = cutoff ?? 0;
    values[2] = cutoff === null ? 0 : 1;
    this.#gl.uniform3fv(this.#location, values);
  }
}
