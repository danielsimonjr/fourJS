import { transformTangent } from "./transform-tangent.js";
import { BufferGeometry, MAX_MORPH_TARGETS } from "./buffer-geometry.js";

/** Adds one absolute morph target relative to the untouched bind stream. */
function accumulateMorph(
  base: Float32Array,
  target: Float32Array,
  out: Float32Array,
  weight: number,
): void {
  for (let i = 0; i < base.length; i++)
    out[i] += (target[i] - base[i]) * weight;
}

/**
 * Reusable CPU linear-blend skinning (§54, RFC 0003).
 *
 * Update with `Skeleton.jointMatrices` after updating the skeleton. The output
 * is independent geometry suitable for bounds, picking, and rendering. Its
 * positions and normals already incorporate morph weights and joint transforms.
 * Source vertices remain in bind pose. Changes to source topology require a
 * new instance. Other attributes are copied once at construction.
 *
 * Determinism is **same-runtime**: vertices, influences and matrix elements
 * are accumulated in ascending index order using JavaScript arithmetic, then
 * rounded to Float32 on output. This is not a GPU readback and does not modify
 * simulation transforms. Weights are used as authored, never normalized.
 *
 * **Skip when unchanged:** a copy of the last palette and the source geometry
 * `version` and morph weights are kept; an `update` with an identical palette (element-wise,
 * early exit) and unchanged source version returns the output untouched, so
 * its version is not bumped and renderers skip re-upload. Bind matrices are
 * folded into the palette (`Skeleton.jointMatrices`), so a bind change shows
 * up as a palette difference. Edits to the source or to the output must
 * `markDirty()` to be seen.
 */
export class CpuSkinning {
  readonly geometry: BufferGeometry;

  readonly #source: BufferGeometry;

  readonly #matrix = new Float64Array(16);

  readonly #lastWeights = new Float32Array(MAX_MORPH_TARGETS);

  #lastPalette: Float32Array | null = null;

  #lastSourceVersion = -1;

  /** `output.version` after the last re-skin; a consumer edit to the output bumps it. */
  #lastOutputVersion = -1;

  constructor(source: BufferGeometry) {
    if (source.joints === undefined || source.weights === undefined) {
      throw new TypeError("CPU skinning requires joints and weights.");
    }
    this.#source = source;
    // Only the final pose reaches consumers. Keep authored morph and joint
    // streams on the source, where future weight or palette updates read them.
    this.geometry = new BufferGeometry({
      positions: source.positions.slice(),
      normals: source.normals?.slice(),
      tangents: source.tangents?.slice(),
      uvs: source.uvs?.slice(),
      uvs1: source.uvs1?.slice(),
      colors: source.colors?.slice(),
      indices: source.indices?.slice(),
      mode: source.mode,
    });
  }

  /** Applies weighted bind-space morphs before the joint palette, reusing the output. */
  update(palette: Float32Array, morphWeights?: Float32Array): BufferGeometry {
    const source = this.#source;
    const output = this.geometry;
    const joints = source.joints;
    const weights = source.weights;
    const normals = source.normals;
    const outNormals = output.normals;
    if (
      source.disposed ||
      output.disposed ||
      source.positions.length !== output.positions.length ||
      (source.tangents === undefined) !== (output.tangents === undefined) ||
      (normals === undefined) !== (outNormals === undefined) ||
      joints === undefined ||
      weights === undefined ||
      palette.length === 0 ||
      palette.length % 16 !== 0
    ) {
      throw new TypeError("CPU skinning topology or palette is invalid.");
    }
    // Validate before writing so a bad input cannot leave a partially updated mesh.
    for (let i = 0; i < palette.length; i += 1) {
      if (!Number.isFinite(palette[i])) {
        throw new TypeError("CPU skinning palette must be finite.");
      }
    }
    for (let i = 0; i < joints.length; i += 1) {
      if (joints[i] >= palette.length / 16 || !Number.isFinite(weights[i])) {
        throw new TypeError(
          "CPU skinning influence is outside the palette or nonfinite.",
        );
      }
    }
    let weightsChanged = false;
    let hasMorph = false;
    for (let i = 0; i < MAX_MORPH_TARGETS; i++) {
      const weight = morphWeights?.[i] ?? 0;
      if (!Number.isFinite(weight))
        throw new TypeError("CPU morph weights must be finite.");
      if (this.#lastWeights[i] !== weight) weightsChanged = true;
      if (weight !== 0) hasMorph = true;
    }
    const last = this.#lastPalette;
    if (
      !weightsChanged &&
      last !== null &&
      last.length === palette.length &&
      this.#lastSourceVersion === source.version &&
      this.#lastOutputVersion === output.version
    ) {
      let same = true;
      for (let i = 0; i < palette.length; i += 1) {
        if (last[i] !== palette[i]) {
          same = false;
          break;
        }
      }
      if (same) {
        return output;
      }
    }
    let positions = source.positions;
    let inputNormals = normals;
    if (hasMorph) {
      positions = output.positions;
      positions.set(source.positions);
      if (normals && outNormals) {
        outNormals.set(normals);
        inputNormals = outNormals;
      }
      for (let i = 0; i < MAX_MORPH_TARGETS; i++) {
        const weight = morphWeights?.[i] ?? 0;
        if (weight === 0) continue;
        const extra = source.extraMorphTargets?.[i - 1];
        const target = i === 0 ? source.positions1 : extra?.positions;
        const targetNormals = i === 0 ? source.normals1 : extra?.normals;
        if (target)
          accumulateMorph(source.positions, target, positions, weight);
        if (normals && outNormals && targetNormals)
          accumulateMorph(normals, targetNormals, outNormals, weight);
      }
    }
    const m = this.#matrix;
    for (let vertex = 0; vertex < source.vertexCount; vertex += 1) {
      m.fill(0);
      for (let influence = 0; influence < 4; influence += 1) {
        const index = vertex * 4 + influence;
        const offset = joints[index] * 16;
        const weight = weights[index];
        for (let element = 0; element < 16; element += 1) {
          m[element] = m[element] + palette[offset + element] * weight;
        }
      }
      const p = vertex * 3;
      const x = positions[p];
      const y = positions[p + 1];
      const z = positions[p + 2];
      output.positions[p] = m[0] * x + m[4] * y + m[8] * z + m[12];
      output.positions[p + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      output.positions[p + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      if (inputNormals !== undefined && outNormals !== undefined) {
        // Cofactor matrix / determinant is the inverse transpose. A singular
        // blend has no normal transform: use zero instead of propagating NaN.
        const a = m[0],
          b = m[4],
          c = m[8];
        const d = m[1],
          e = m[5],
          f = m[9];
        const g = m[2],
          h = m[6],
          i = m[10];
        const determinant =
          a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
        const inverse = determinant === 0 ? 0 : 1 / determinant;
        const nx = inputNormals[p],
          ny = inputNormals[p + 1],
          nz = inputNormals[p + 2];
        const tx =
          ((e * i - f * h) * nx + (f * g - d * i) * ny + (d * h - e * g) * nz) *
          inverse;
        const ty =
          ((c * h - b * i) * nx + (a * i - c * g) * ny + (b * g - a * h) * nz) *
          inverse;
        const tz =
          ((b * f - c * e) * nx + (c * d - a * f) * ny + (a * e - b * d) * nz) *
          inverse;
        const length = Math.sqrt(tx * tx + ty * ty + tz * tz);
        const scale = length === 0 ? 0 : 1 / length;
        outNormals[p] = tx * scale;
        outNormals[p + 1] = ty * scale;
        outNormals[p + 2] = tz * scale;
      }
      if (source.tangents && output.tangents)
        transformTangent(
          source.tangents,
          output.tangents,
          vertex,
          m,
          outNormals,
        );
    }
    if (last === null || last.length !== palette.length) {
      this.#lastPalette = new Float32Array(palette.length);
    }
    (this.#lastPalette as Float32Array).set(palette);
    for (let i = 0; i < MAX_MORPH_TARGETS; i++)
      this.#lastWeights[i] = morphWeights?.[i] ?? 0;
    this.#lastSourceVersion = source.version;
    output.markDirty();
    this.#lastOutputVersion = output.version;
    return output;
  }

  /** Releases the owned output; the caller retains ownership of the source. */
  dispose(): void {
    this.geometry.dispose();
  }
}
