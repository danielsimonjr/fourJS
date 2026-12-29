import {
  GEOMETRY_SKINNING_WASM_THRESHOLD,
  runWasmVertexSkinningF32,
} from "@fourjs/wasm-kernels/geometry-skinning";
import { BufferGeometry, MAX_MORPH_TARGETS } from "./buffer-geometry.js";

// The kernel accumulates four weighted palette terms in Float32. Keep their
// products in the normal range and leave two bits of headroom for the sum.
function safeBlendCoefficient(value: number): boolean {
  const magnitude = Math.abs(value);
  return magnitude === 0 || (magnitude >= 2 ** -62 && magnitude <= 2 ** 62);
}

/** Adds one absolute morph target relative to the untouched bind stream. */
function accumulateMorph(
  base: Float32Array,
  target: Float32Array,
  out: Float32Array,
  weight: number,
): void {
  const len = base.length;
  for (let i = 0; i < len; i++) out[i] += (target[i] - base[i]) * weight;
}

// Draw ranges and groups can be edited without invalidating vertex buffers.
function syncPoseDrawState(
  source: BufferGeometry,
  output: BufferGeometry,
): void {
  Object.assign(output.drawRange, source.drawRange);
  if (source.drawRange.instanceCount === undefined)
    delete output.drawRange.instanceCount;
  for (let i = 0; i < source.groups.length; i++) {
    const group = source.groups[i];
    if (output.groups[i]) Object.assign(output.groups[i], group);
    else output.groups.push({ ...group });
  }
  output.groups.length = source.groups.length;
}

// Keep shader inputs by reference so their independent upload versions keep tracking external edits.
function syncPoseAttributes(
  source: BufferGeometry,
  output: BufferGeometry,
): void {
  for (const [name] of output.attributes?.entries() ?? []) {
    if (!source.getAttribute(name)) output.deleteAttribute(name);
  }
  for (const [name, field] of source.attributes?.entries() ?? []) {
    if (output.getAttribute(name) !== field) output.setAttribute(name, field);
  }
}

function poseGeometry(source: BufferGeometry): BufferGeometry {
  const output = new BufferGeometry({
    positions: source.positions.slice(),
    normals: source.normals?.slice(),
    tangents: source.tangents?.slice(),
    uvs: source.uvs?.slice(),
    uvs1: source.uvs1?.slice(),
    colors: source.colors?.slice(),
    indices: source.indices?.slice(),
    mode: source.mode,
  });
  syncPoseDrawState(source, output);
  syncPoseAttributes(source, output);
  return output;
}

/** Writes bind-space positions, normals, and tangent xyz using the same weights. */
function writeMorphPose(
  source: BufferGeometry,
  output: BufferGeometry,
  weights: Float32Array,
): void {
  output.positions.set(source.positions);
  if (source.normals) output.normals!.set(source.normals);
  if (source.tangents) output.tangents!.set(source.tangents);
  for (let i = 0; i < MAX_MORPH_TARGETS; i++) {
    const weight = weights[i] ?? 0;
    if (!weight) continue;
    const extra = source.extraMorphTargets?.[i - 1];
    const positions = i === 0 ? source.positions1 : extra?.positions;
    const normals = i === 0 ? source.normals1 : extra?.normals;
    const tangents = i === 0 ? source.tangents1 : extra?.tangents;
    if (positions)
      accumulateMorph(source.positions, positions, output.positions, weight);
    if (normals && source.normals && output.normals)
      accumulateMorph(source.normals, normals, output.normals, weight);
    if (tangents && source.tangents && output.tangents) {
      const srcT = source.tangents;
      const outT = output.tangents;
      const len = tangents.length;
      for (let n = 0, j = 0; n < len; n += 3, j += 4) {
        outT[j] += (tangents[n] - srcT[j]) * weight;
        outT[j + 1] += (tangents[n + 1] - srcT[j + 1]) * weight;
        outT[j + 2] += (tangents[n + 2] - srcT[j + 2]) * weight;
      }
    }
  }
}

/** Cached posed geometry for an unskinned morphing mesh. */
export class CpuMorphing {
  readonly #source: BufferGeometry;
  #output: BufferGeometry | undefined;
  #version = -1;
  #outputVersion = -1;
  #weights = new Float32Array();
  constructor(source: BufferGeometry) {
    this.#source = source;
  }
  update(weights: Float32Array): BufferGeometry {
    const source = this.#source;
    if (source.disposed) throw new TypeError("Cannot pose disposed geometry.");
    for (let i = 0; i < weights.length; i++) {
      const w = weights[i];
      if (w - w !== 0) throw new TypeError("CPU morph weights must be finite.");
    }
    if (
      this.#version !== source.version ||
      !this.#output ||
      this.#output.disposed
    ) {
      this.#output?.dispose();
      this.#output = poseGeometry(source);
      this.#version = source.version;
      this.#outputVersion = -1;
    }
    const output = this.#output;
    syncPoseDrawState(source, output);
    let changed =
      this.#outputVersion !== output.version ||
      weights.length !== this.#weights.length;
    if (!changed) {
      for (let i = 0; i < weights.length; i++) {
        if (weights[i] !== this.#weights[i]) {
          changed = true;
          break;
        }
      }
    }
    if (changed) {
      if (this.#outputVersion !== output.version)
        syncPoseAttributes(source, output);
      writeMorphPose(source, output, weights);
      if (this.#weights.length !== weights.length)
        this.#weights = weights.slice();
      else this.#weights.set(weights);
      output.markDirty();
      this.#outputVersion = output.version;
    }
    return output;
  }
  dispose(): void {
    this.#output?.dispose();
  }
}

/** Override the direction policy for node shaders that consume the unnormalized linear blend. */
export type SkinDirections = (
  matrix: Float64Array,
  vertex: number,
  normals: Float32Array | undefined,
  outNormals: Float32Array | undefined,
  tangents: Float32Array | undefined,
  outTangents: Float32Array | undefined,
) => void;

/**
 * Reusable CPU linear-blend skinning (§54, RFC 0003).
 *
 * Update with `Skeleton.jointMatrices` after updating the skeleton. The output
 * is independent geometry suitable for bounds, picking, and rendering. Its
 * positions and normals already incorporate morph weights and joint transforms.
 * Source vertices remain in bind pose. Changes to source topology require a
 * new instance. Static vertex attributes follow source geometry revisions.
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

  constructor(
    source: BufferGeometry,
    private readonly directions?: SkinDirections,
  ) {
    if (source.joints === undefined || source.weights === undefined) {
      throw new TypeError("CPU skinning requires joints and weights.");
    }
    this.#source = source;
    // Only the final pose reaches consumers. Keep authored morph and joint
    // streams on the source, where future weight or palette updates read them.
    this.geometry = poseGeometry(source);
  }

  /** Applies weighted bind-space morphs before the joint palette, reusing the output. */
  update(palette: Float32Array, morphWeights?: Float32Array): BufferGeometry {
    const source = this.#source;
    const output = this.geometry;
    const joints = source.joints;
    const weights = source.weights;
    const normals = source.normals;
    const outNormals = output.normals;
    const palLen = palette.length;
    if (
      source.disposed ||
      output.disposed ||
      source.positions.length !== output.positions.length ||
      (source.tangents === undefined) !== (output.tangents === undefined) ||
      (normals === undefined) !== (outNormals === undefined) ||
      joints === undefined ||
      weights === undefined ||
      palLen === 0 ||
      (palLen & 15) !== 0
    ) {
      throw new TypeError("CPU skinning topology or palette is invalid.");
    }
    let useKernel = source.vertexCount >= GEOMETRY_SKINNING_WASM_THRESHOLD;
    // Validate before writing so a bad input cannot leave a partially updated mesh.
    for (let i = 0; i < palLen; i += 1) {
      const v = palette[i];
      if (v - v !== 0) {
        throw new TypeError("CPU skinning palette must be finite.");
      }
      if (useKernel && !safeBlendCoefficient(v)) useKernel = false;
    }
    const jointCount = palLen >>> 4;
    const jLen = joints.length;
    for (let i = 0; i < jLen; i += 1) {
      const w = weights[i];
      if (joints[i] >= jointCount || w - w !== 0) {
        throw new TypeError(
          "CPU skinning influence is outside the palette or nonfinite.",
        );
      }
      if (useKernel && !safeBlendCoefficient(w)) useKernel = false;
    }
    let weightsChanged = false;
    let hasMorph = false;
    for (let i = 0; i < MAX_MORPH_TARGETS; i++) {
      const weight = morphWeights?.[i] ?? 0;
      if (weight - weight !== 0)
        throw new TypeError("CPU morph weights must be finite.");
      if (this.#lastWeights[i] !== weight) weightsChanged = true;
      if (weight !== 0) hasMorph = true;
    }
    syncPoseDrawState(source, output);
    const last = this.#lastPalette;
    if (
      !weightsChanged &&
      last !== null &&
      last.length === palLen &&
      this.#lastSourceVersion === source.version &&
      this.#lastOutputVersion === output.version
    ) {
      let same = true;
      for (let i = 0; i < palLen; i += 1) {
        if (last[i] !== palette[i]) {
          same = false;
          break;
        }
      }
      if (same) {
        return output;
      }
    }
    if (
      this.#lastSourceVersion !== source.version ||
      this.#lastOutputVersion !== output.version
    ) {
      syncPoseAttributes(source, output);
      output.uvs = source.uvs?.slice();
      output.uvs1 = source.uvs1?.slice();
      output.colors = source.colors?.slice();
      output.indices = source.indices?.slice();
      output.mode = source.mode;
    }
    let positions = source.positions;
    let inputNormals = normals;
    let inputTangents = source.tangents;
    const outPositions = output.positions;
    const outTangents = output.tangents;
    if (hasMorph && morphWeights) {
      writeMorphPose(source, output, morphWeights);
      positions = outPositions;
      inputNormals = outNormals;
      inputTangents = outTangents;
    }

    const vertexCount = source.vertexCount;
    const customDirections = this.directions;
    if (customDirections) {
      const m = this.#matrix;
      for (
        let vertex = 0, p = 0, jBase = 0;
        vertex < vertexCount;
        vertex += 1, p += 3, jBase += 4
      ) {
        m.fill(0);
        for (let influence = 0; influence < 4; influence += 1) {
          const weight = weights[jBase + influence];
          if (weight === 0) continue;
          const offset = joints[jBase + influence] << 4;
          for (let element = 0; element < 16; element += 1) {
            m[element] = m[element] + palette[offset + element] * weight;
          }
        }
        const x = positions[p];
        const y = positions[p + 1];
        const z = positions[p + 2];
        outPositions[p] = m[0] * x + m[4] * y + m[8] * z + m[12];
        outPositions[p + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
        outPositions[p + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
        customDirections(
          m,
          vertex,
          inputNormals,
          outNormals,
          inputTangents,
          outTangents,
        );
      }
    } else if (
      useKernel &&
      runWasmVertexSkinningF32(
        positions,
        inputNormals,
        inputTangents,
        joints,
        weights,
        palette,
        outPositions,
        outNormals,
        outTangents,
        vertexCount,
      )
    ) {
      // Completed in WASM SIMD micro-module.
    } else {
      const hasNormals = inputNormals !== undefined && outNormals !== undefined;
      const hasTangents =
        inputTangents !== undefined && outTangents !== undefined;
      for (
        let vertex = 0, p = 0, jBase = 0;
        vertex < vertexCount;
        vertex += 1, p += 3, jBase += 4
      ) {
        let m0 = 0,
          m1 = 0,
          m2 = 0;
        let m4 = 0,
          m5 = 0,
          m6 = 0;
        let m8 = 0,
          m9 = 0,
          m10 = 0;
        let m12 = 0,
          m13 = 0,
          m14 = 0;

        const w0 = weights[jBase];
        if (w0 !== 0) {
          const o = joints[jBase] << 4;
          m0 += palette[o] * w0;
          m1 += palette[o + 1] * w0;
          m2 += palette[o + 2] * w0;
          m4 += palette[o + 4] * w0;
          m5 += palette[o + 5] * w0;
          m6 += palette[o + 6] * w0;
          m8 += palette[o + 8] * w0;
          m9 += palette[o + 9] * w0;
          m10 += palette[o + 10] * w0;
          m12 += palette[o + 12] * w0;
          m13 += palette[o + 13] * w0;
          m14 += palette[o + 14] * w0;
        }
        const w1 = weights[jBase + 1];
        if (w1 !== 0) {
          const o = joints[jBase + 1] << 4;
          m0 += palette[o] * w1;
          m1 += palette[o + 1] * w1;
          m2 += palette[o + 2] * w1;
          m4 += palette[o + 4] * w1;
          m5 += palette[o + 5] * w1;
          m6 += palette[o + 6] * w1;
          m8 += palette[o + 8] * w1;
          m9 += palette[o + 9] * w1;
          m10 += palette[o + 10] * w1;
          m12 += palette[o + 12] * w1;
          m13 += palette[o + 13] * w1;
          m14 += palette[o + 14] * w1;
        }
        const w2 = weights[jBase + 2];
        if (w2 !== 0) {
          const o = joints[jBase + 2] << 4;
          m0 += palette[o] * w2;
          m1 += palette[o + 1] * w2;
          m2 += palette[o + 2] * w2;
          m4 += palette[o + 4] * w2;
          m5 += palette[o + 5] * w2;
          m6 += palette[o + 6] * w2;
          m8 += palette[o + 8] * w2;
          m9 += palette[o + 9] * w2;
          m10 += palette[o + 10] * w2;
          m12 += palette[o + 12] * w2;
          m13 += palette[o + 13] * w2;
          m14 += palette[o + 14] * w2;
        }
        const w3 = weights[jBase + 3];
        if (w3 !== 0) {
          const o = joints[jBase + 3] << 4;
          m0 += palette[o] * w3;
          m1 += palette[o + 1] * w3;
          m2 += palette[o + 2] * w3;
          m4 += palette[o + 4] * w3;
          m5 += palette[o + 5] * w3;
          m6 += palette[o + 6] * w3;
          m8 += palette[o + 8] * w3;
          m9 += palette[o + 9] * w3;
          m10 += palette[o + 10] * w3;
          m12 += palette[o + 12] * w3;
          m13 += palette[o + 13] * w3;
          m14 += palette[o + 14] * w3;
        }

        const x = positions[p];
        const y = positions[p + 1];
        const z = positions[p + 2];
        outPositions[p] = m0 * x + m4 * y + m8 * z + m12;
        outPositions[p + 1] = m1 * x + m5 * y + m9 * z + m13;
        outPositions[p + 2] = m2 * x + m6 * y + m10 * z + m14;

        let determinant = 0;
        if (hasNormals || hasTangents) {
          const ei_fh = m5 * m10 - m9 * m6;
          const di_fg = m1 * m10 - m9 * m2;
          const dh_eg = m1 * m6 - m5 * m2;
          determinant = m0 * ei_fh - m4 * di_fg + m8 * dh_eg;
          if (inputNormals !== undefined && outNormals !== undefined) {
            const inverse = determinant === 0 ? 0 : 1 / determinant;
            const nx = inputNormals[p];
            const ny = inputNormals[p + 1];
            const nz = inputNormals[p + 2];
            const tx = (ei_fh * nx + -di_fg * ny + dh_eg * nz) * inverse;
            const ty =
              ((m8 * m6 - m4 * m10) * nx +
                (m0 * m10 - m8 * m2) * ny +
                (m4 * m2 - m0 * m6) * nz) *
              inverse;
            const tz =
              ((m4 * m9 - m8 * m5) * nx +
                (m8 * m1 - m0 * m9) * ny +
                (m0 * m5 - m4 * m1) * nz) *
              inverse;
            const length = Math.sqrt(tx * tx + ty * ty + tz * tz);
            const scale = length === 0 ? 0 : 1 / length;
            outNormals[p] = tx * scale;
            outNormals[p + 1] = ty * scale;
            outNormals[p + 2] = tz * scale;
          }
          if (inputTangents !== undefined && outTangents !== undefined) {
            const ti = jBase;
            const sx = inputTangents[ti];
            const sy = inputTangents[ti + 1];
            const sz = inputTangents[ti + 2];
            let tx = m0 * sx + m4 * sy + m8 * sz;
            let ty = m1 * sx + m5 * sy + m9 * sz;
            let tz = m2 * sx + m6 * sy + m10 * sz;
            if (outNormals !== undefined) {
              const nx = outNormals[p];
              const ny = outNormals[p + 1];
              const nz = outNormals[p + 2];
              const dot = tx * nx + ty * ny + tz * nz;
              tx -= dot * nx;
              ty -= dot * ny;
              tz -= dot * nz;
            }
            const lenSq = tx * tx + ty * ty + tz * tz;
            const length =
              lenSq > 1e-300 && lenSq < 1e300
                ? Math.sqrt(lenSq)
                : Math.hypot(tx, ty, tz);
            if (length) {
              const invLen = 1 / length;
              outTangents[ti] = tx * invLen;
              outTangents[ti + 1] = ty * invLen;
              outTangents[ti + 2] = tz * invLen;
            } else {
              outTangents[ti] = 0;
              outTangents[ti + 1] = 0;
              outTangents[ti + 2] = 0;
            }
            outTangents[ti + 3] =
              determinant < 0 ? -inputTangents[ti + 3] : inputTangents[ti + 3];
          }
        }
      }
    }
    if (last === null || last.length !== palLen) {
      this.#lastPalette = new Float32Array(palLen);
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
