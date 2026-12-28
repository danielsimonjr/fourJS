import {
  requireUniform,
  type GlProgramHandle,
  type GlUniformLocation,
  type WebglContext,
} from "./gl-program.js";

/** The geometry VAO binds base UVs at location two for colour, ID and shadow passes. */
export const CUTOUT_VERTEX_INPUT =
  "layout(location = 2) in vec4 uv;\nout vec4 maskUv;\nlayout(location = 3) in vec4 vertexColor;\nout float maskColorAlpha;";

/** The mask's base texture uses the default sampler unit zero. */
export const CUTOUT_FRAGMENT = `in vec4 maskUv;
in float maskColorAlpha;
uniform sampler2D maskMap;
uniform vec3 maskParameters;
uniform vec4 maskUvRows[2];
void applyCutout() {
  if (maskParameters.z == 0.0) return;
  float alpha = maskParameters.x;
  vec2 uv=maskUvRows[0].w==1.0 ? maskUv.zw : maskUv.xy;
  if (maskParameters.z != 2.0) alpha *= texture(maskMap, uv + vec2(dot(maskUvRows[0].xyz, vec3(uv, 1.0)), dot(maskUvRows[1].xyz, vec3(uv, 1.0)))).a;
  if (maskParameters.z >= 2.0) alpha *= maskColorAlpha;
  if (alpha < maskParameters.y) discard;
}`;

/** Updates the base-alpha, cutoff and enable uniforms of an auxiliary mesh pass. */
export class GlCutoutUniforms {
  readonly #location: GlUniformLocation;
  readonly #values = new Float32Array(3);
  readonly #rows = new Float32Array(8);
  readonly #program: GlProgramHandle;
  readonly #label: string;
  #uvLocation: GlUniformLocation | null = null;
  readonly #gl: WebglContext;

  constructor(gl: WebglContext, program: GlProgramHandle, label: string) {
    this.#gl = gl;
    this.#program = program;
    this.#label = label;
    this.#location = requireUniform(gl, program, "maskParameters", label);
  }

  /** Whether alpha cutout masking is currently enabled on the program. */
  get active(): boolean {
    return this.#values[2] !== 0;
  }

  /** Null disables texture masking. A fresh unmasked program needs no uniform upload. */
  set(
    factor: number,
    cutoff: number | null,
    rows?: Float32Array | null,
    map = true,
    vertexColors = false,
  ): void {
    const values = this.#values;
    if (cutoff === null && values[2] === 0) return;
    if (cutoff !== null && (rows || this.#uvLocation !== null)) {
      this.#uvLocation ??= requireUniform(
        this.#gl,
        this.#program,
        "maskUvRows[0]",
        this.#label,
      );
      for (let i = 0; i < this.#rows.length; i++)
        this.#rows[i] = rows?.[i] ?? 0;
      this.#gl.uniform4fv(this.#uvLocation, this.#rows);
    }
    values[0] = factor;
    values[1] = cutoff ?? 0;
    values[2] = cutoff === null ? 0 : Number(map) + 2 * Number(vertexColors);
    this.#gl.uniform3fv(this.#location, values);
  }
}
