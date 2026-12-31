import {
  BufferGeometry,
  copyGeometryDrawState,
  copyGeometryStreams,
} from "./buffer-geometry.js";
import type { BufferAttribute } from "./buffer-attribute.js";
import { createIndices } from "./primitive-support.js";

const F64_SCRATCH = new Float64Array(1);
const U32_SCRATCH = new Uint32Array(F64_SCRATCH.buffer);
const INT32_SENTINEL = -2147483648; // Outside valid cached bucket range [-2147483647, 2147483647].

function hashDouble(h: number, value: number): number {
  if (value === 0) return Math.imul(h ^ 0x13579bdf, 0x9e3779b1);
  if (value !== value) return Math.imul(h ^ 0x7fc00000, 0x9e3779b1);
  F64_SCRATCH[0] = value;
  h = Math.imul(h ^ U32_SCRATCH[0], 0x9e3779b1);
  return Math.imul(h ^ U32_SCRATCH[1], 0x9e3779b1);
}

function hashSafeInt(h: number, bucket: number): number {
  if (bucket >= -2147483648 && bucket <= 2147483647) {
    return Math.imul(h ^ (bucket | 0), 0x9e3779b1);
  }
  const hi = Math.floor(bucket / 4294967296) | 0;
  const lo = bucket | 0;
  h = Math.imul(h ^ hi, 0x9e3779b1);
  return Math.imul(h ^ lo, 0x9e3779b1);
}

function exactEqual(a: number, b: number): boolean {
  return a === b || (a !== a && b !== b);
}

function quantizedEqual(
  a: number,
  b: number,
  tolerance: number,
  multiplier: number,
  truncateBuckets: boolean,
): boolean {
  const ba = truncateBuckets
    ? Math.trunc(a * multiplier + 0.5)
    : Math.round(a / tolerance);
  const bb = truncateBuckets
    ? Math.trunc(b * multiplier + 0.5)
    : Math.round(b / tolerance);
  const safeA = Number.isSafeInteger(ba);
  const safeB = Number.isSafeInteger(bb);
  if (safeA !== safeB) return false;
  return safeA ? ba === bb : exactEqual(a, b);
}

interface BuiltinStream {
  readonly data: Float32Array | Uint16Array;
  readonly u32: Uint32Array | null;
  readonly width: number;
  readonly quantize: boolean;
}

interface NamedStream {
  readonly attr: BufferAttribute;
  readonly width: number;
  readonly useGetter: boolean;
  readonly quantize: boolean;
}

/**
 * Welds vertices with matching base, skin and morph attributes into an indexed mesh.
 * Positive tolerance quantizes floating components to the nearest grid cell by default.
 * Set truncateBuckets to use r187's truncation of value / tolerance + 0.5,
 * including decoded normalized custom fields. This differs for negative inputs.
 * Zero uses exact component equality. Joint indices always use exact equality.
 * Output vertices retain the values of the first occurrence in draw order.
 */
export function mergeVertices(
  source: BufferGeometry,
  tolerance = 1e-4,
  truncateBuckets = false,
): BufferGeometry {
  return weldGeometryStreams(
    source,
    tolerance,
    true,
    truncateBuckets && tolerance > 0,
  );
}

/** Internal welding kernel; callers rebuilding base normals can disregard that stream when matching vertices. */
export function weldGeometryStreams(
  source: BufferGeometry,
  tolerance: number,
  includeBaseNormals: boolean,
  truncateBuckets = false,
): BufferGeometry {
  if (source.disposed)
    throw new TypeError("Cannot merge vertices in a disposed geometry.");
  if (!Number.isFinite(tolerance) || tolerance < 0)
    throw new RangeError("Vertex tolerance must be finite and nonnegative.");

  const builtins: BuiltinStream[] = [];
  let totalComponents = 0;
  function addBuiltin(
    stream: Float32Array | Uint16Array | undefined,
    width: number,
  ): void {
    if (!stream) return;
    const isFloat = !(stream instanceof Uint16Array);
    builtins.push({
      data: stream,
      u32: isFloat
        ? new Uint32Array(stream.buffer, stream.byteOffset, stream.length)
        : null,
      width,
      quantize: isFloat && tolerance > 0,
    });
    totalComponents += width;
  }
  addBuiltin(source.positions, 3);
  if (includeBaseNormals) addBuiltin(source.normals, 3);
  addBuiltin(source.tangents, 4);
  addBuiltin(source.uvs, 2);
  addBuiltin(source.uvs1, 2);
  addBuiltin(source.colors, 4);
  addBuiltin(source.joints, 4);
  addBuiltin(source.weights, 4);
  addBuiltin(source.positions1, 3);
  addBuiltin(source.normals1, 3);
  addBuiltin(source.tangents1, 3);
  if (source.extraMorphTargets) {
    for (const target of source.extraMorphTargets) {
      addBuiltin(target.positions, 3);
      addBuiltin(target.normals, 3);
      addBuiltin(target.tangents, 3);
    }
  }

  const named: NamedStream[] = [];
  if (source.attributes) {
    for (const [, attribute] of source.attributes.entries()) {
      if (attribute.rate !== "vertex") continue;
      named.push({
        attr: attribute,
        width: attribute.itemSize,
        useGetter: truncateBuckets || !!attribute.isFloat16BufferAttribute,
        quantize:
          tolerance > 0 &&
          ((truncateBuckets && attribute.normalized) ||
            !!attribute.isFloat16BufferAttribute ||
            attribute.array instanceof Float32Array),
      });
      totalComponents += attribute.itemSize;
    }
  }

  const vertexCount = source.vertexCount;
  // The table reserves two slots per vertex and uses signed 32-bit masks.
  if (vertexCount > 2 ** 30)
    throw new RangeError("Vertex table exceeds the signed slot range.");
  const drawCount = source.drawCount;
  const srcIndices = source.indices;
  const remap = new Int32Array(vertexCount).fill(-1);
  const drawOrder = new Uint32Array(drawCount);
  const unique = new Uint32Array(vertexCount);
  let uniqueCount = 0;

  let tableSize = 16;
  const targetSize = vertexCount * 2;
  while (tableSize < targetSize) tableSize *= 2;
  const mask = tableSize - 1;
  const table = new Int32Array(tableSize).fill(-1);
  const uniqueHashes = new Int32Array(vertexCount);

  if (tolerance === 0 && named.length === 0) {
    // Fast exact-equality path for built-in streams (zero float rounding, direct Uint32 bit hashing).
    const numStreams = builtins.length;
    for (let i = 0; i < drawCount; i++) {
      const vertex = srcIndices !== undefined ? srcIndices[i] : i;
      let index = remap[vertex];
      if (index < 0) {
        let h = 2166136261 | 0;
        for (let s = 0; s < numStreams; s++) {
          const stream = builtins[s];
          const w = stream.width;
          const base = vertex * w;
          const u32 = stream.u32;
          if (u32 !== null) {
            for (let c = 0; c < w; c++) {
              let bits = u32[base + c];
              if (bits === 0x80000000) bits = 0;
              else if (
                (bits & 0x7f800000) === 0x7f800000 &&
                (bits & 0x007fffff) !== 0
              )
                bits = 0x7fc00000;
              h = Math.imul(h ^ bits, 0x9e3779b1);
            }
          } else {
            const data = stream.data;
            for (let c = 0; c < w; c++) {
              h = Math.imul(h ^ data[base + c], 0x9e3779b1);
            }
          }
        }
        h ^= h >>> 16;

        let slot = h & mask;
        for (let probe = 1; ; probe++) {
          const uid = table[slot];
          if (uid < 0) {
            index = uniqueCount++;
            unique[index] = vertex;
            uniqueHashes[index] = h;
            table[slot] = index;
            break;
          }
          if (uniqueHashes[uid] === h) {
            const other = unique[uid];
            let match = true;
            for (let s = 0; s < numStreams; s++) {
              const stream = builtins[s];
              const w = stream.width;
              const data = stream.data;
              const aBase = vertex * w;
              const bBase = other * w;
              for (let c = 0; c < w; c++) {
                const va = data[aBase + c];
                const vb = data[bBase + c];
                if (va !== vb && !(va !== va && vb !== vb)) {
                  match = false;
                  break;
                }
              }
              if (!match) break;
            }
            if (match) {
              index = uid;
              break;
            }
          }
          slot = (slot + probe) & mask;
        }
        remap[vertex] = index;
      }
      drawOrder[i] = index;
    }
  } else {
    // General path supporting positive tolerance (quantized buckets) and/or named attributes.
    const multiplier = 1 / tolerance;
    const numBuiltins = builtins.length;
    const numNamed = named.length;
    const curQ = new Int32Array(totalComponents);
    let uniqueQ = new Int32Array(Math.min(vertexCount, 4096) * totalComponents);

    for (let i = 0; i < drawCount; i++) {
      const vertex = srcIndices !== undefined ? srcIndices[i] : i;
      let index = remap[vertex];
      if (index < 0) {
        let h = 2166136261 | 0;
        let qIdx = 0;
        let hasSentinel = false;

        for (let s = 0; s < numBuiltins; s++) {
          const stream = builtins[s];
          const w = stream.width;
          const base = vertex * w;
          if (stream.quantize) {
            const data = stream.data;
            for (let c = 0; c < w; c++) {
              const value = data[base + c];
              const bucket = truncateBuckets
                ? Math.trunc(value * multiplier + 0.5)
                : Math.round(value / tolerance);
              if (bucket > INT32_SENTINEL && bucket <= 2147483647) {
                const bi = bucket | 0;
                curQ[qIdx++] = bi;
                h = Math.imul(h ^ bi, 0x9e3779b1);
              } else {
                curQ[qIdx++] = INT32_SENTINEL;
                hasSentinel = true;
                h = Number.isSafeInteger(bucket)
                  ? hashSafeInt(h, bucket)
                  : hashDouble(h ^ 0x5a5a5a5a, value);
              }
            }
          } else if (stream.u32 !== null) {
            const u32 = stream.u32;
            for (let c = 0; c < w; c++) {
              let bits = u32[base + c];
              if (bits === 0x80000000) bits = 0;
              else if (
                (bits & 0x7f800000) === 0x7f800000 &&
                (bits & 0x007fffff) !== 0
              )
                bits = 0x7fc00000;
              curQ[qIdx++] = bits | 0;
              h = Math.imul(h ^ bits, 0x9e3779b1);
            }
          } else {
            const data = stream.data;
            for (let c = 0; c < w; c++) {
              const v = data[base + c];
              curQ[qIdx++] = v;
              h = Math.imul(h ^ v, 0x9e3779b1);
            }
          }
        }

        for (let s = 0; s < numNamed; s++) {
          const ns = named[s];
          const attr = ns.attr;
          const w = ns.width;
          const arr = attr.array;
          const base = vertex * w;
          for (let c = 0; c < w; c++) {
            const value = ns.useGetter
              ? attr.getComponent(vertex, c)
              : arr[base + c];
            if (ns.quantize) {
              const bucket = truncateBuckets
                ? Math.trunc(value * multiplier + 0.5)
                : Math.round(value / tolerance);
              if (bucket > INT32_SENTINEL && bucket <= 2147483647) {
                const bi = bucket | 0;
                curQ[qIdx++] = bi;
                h = Math.imul(h ^ bi, 0x9e3779b1);
              } else {
                curQ[qIdx++] = INT32_SENTINEL;
                hasSentinel = true;
                h = Number.isSafeInteger(bucket)
                  ? hashSafeInt(h, bucket)
                  : hashDouble(h ^ 0x5a5a5a5a, value);
              }
            } else {
              curQ[qIdx++] = INT32_SENTINEL;
              hasSentinel = true;
              h = hashDouble(h, value);
            }
          }
        }
        h ^= h >>> 16;

        let slot = h & mask;
        for (let probe = 1; ; probe++) {
          const uid = table[slot];
          if (uid < 0) {
            index = uniqueCount++;
            unique[index] = vertex;
            uniqueHashes[index] = h;
            table[slot] = index;
            const needed = (index + 1) * totalComponents;
            if (needed > uniqueQ.length) {
              const nextCap = Math.min(
                vertexCount * totalComponents,
                Math.max(needed, uniqueQ.length * 2),
              );
              const grown = new Int32Array(nextCap);
              grown.set(uniqueQ);
              uniqueQ = grown;
            }
            uniqueQ.set(curQ, index * totalComponents);
            break;
          }
          if (uniqueHashes[uid] === h) {
            const uBase = uid * totalComponents;
            let match = true;
            for (let k = 0; k < totalComponents; k++) {
              if (curQ[k] !== uniqueQ[uBase + k]) {
                match = false;
                break;
              }
            }
            if (match && hasSentinel) {
              // Verify any component that fell back to INT32_SENTINEL with exact semantics.
              const other = unique[uid];
              let k = 0;
              for (let s = 0; s < numBuiltins && match; s++) {
                const stream = builtins[s];
                const w = stream.width;
                const data = stream.data;
                const aBase = vertex * w;
                const bBase = other * w;
                for (let c = 0; c < w; c++, k++) {
                  if (curQ[k] !== INT32_SENTINEL) continue;
                  const va = data[aBase + c];
                  const vb = data[bBase + c];
                  // Exact floats normalize -0, so only a quantized stream can have this sentinel.
                  if (
                    !quantizedEqual(
                      va,
                      vb,
                      tolerance,
                      multiplier,
                      truncateBuckets,
                    )
                  ) {
                    match = false;
                    break;
                  }
                }
              }
              for (let s = 0; s < numNamed && match; s++) {
                const ns = named[s];
                const attr = ns.attr;
                const w = ns.width;
                const arr = attr.array;
                const aBase = vertex * w;
                const bBase = other * w;
                for (let c = 0; c < w; c++, k++) {
                  if (curQ[k] !== INT32_SENTINEL) continue;
                  const va = ns.useGetter
                    ? attr.getComponent(vertex, c)
                    : arr[aBase + c];
                  const vb = ns.useGetter
                    ? attr.getComponent(other, c)
                    : arr[bBase + c];
                  const eq = ns.quantize
                    ? quantizedEqual(
                        va,
                        vb,
                        tolerance,
                        multiplier,
                        truncateBuckets,
                      )
                    : exactEqual(va, vb);
                  if (!eq) {
                    match = false;
                    break;
                  }
                }
              }
            }
            if (match) {
              index = uid;
              break;
            }
          }
          slot = (slot + probe) & mask;
        }
        remap[vertex] = index;
      }
      drawOrder[i] = index;
    }
  }

  const indices = createIndices(drawOrder.length, uniqueCount);
  indices.set(drawOrder);
  return copyGeometryDrawState(
    source,
    copyGeometryStreams(source, unique.subarray(0, uniqueCount), indices),
  );
}
