import { readBoundedBytes } from "./bounded-body.js";
import { splitMeshPolygon } from "./mesh-polygon.js";
import { FourError } from "@fourjs/core";
import type { AssetLoader } from "./asset-manager.js";
import {
  linearMeshChannel,
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";

/** Contiguous vertices sharing the same OBJ object, groups, material and smoothing setting. */
export interface ObjRange {
  readonly objectName: string;
  readonly groups: readonly string[];
  readonly material: string;
  readonly smoothing: string;
  readonly firstVertex: number;
  readonly vertexCount: number;
}

/** Expanded, independent line segments ready for native BufferGeometry. */
export interface ObjLineData {
  readonly mode: "lines";
  readonly positions: Float32Array;
  readonly uvs?: Float32Array;
  readonly colors?: Float32Array;
  readonly ranges: readonly ObjRange[];
}

/** Point-list positions, optional colors and per-object draw ranges. */
export interface ObjPointData {
  readonly mode: "points";
  readonly positions: Float32Array;
  readonly colors?: Float32Array;
  readonly ranges: readonly ObjRange[];
}

/** Indexless triangle attributes for BufferGeometry, plus any line and point primitives. */
export interface ObjAsset {
  readonly lines?: ObjLineData;
  readonly points?: ObjPointData;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs?: Float32Array;
  readonly colors?: Float32Array;
  readonly ranges: readonly ObjRange[];
  /** Material filenames in declaration order. Loading them is an application decision. */
  readonly materialLibraries: readonly string[];
}

/** Limits for loading Wavefront OBJ meshes. */
export type ObjLoaderOptions = MeshLoaderOptions;

/** Refuses malformed OBJ input with a source line when available. */
function objError(message: string, line?: number): FourError {
  return new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    context: { loader: "obj", line },
  });
}

function isObjSpace(c: number): boolean {
  return (
    c === 32 ||
    c === 9 ||
    c === 13 ||
    c === 10 ||
    c === 11 ||
    c === 12 ||
    (c >= 160 &&
      (c === 160 || c === 0xfeff || /\s/.test(String.fromCharCode(c))))
  );
}

/** Matches `/^[+-]?[0-9]+$/` on a slice without allocating a substring or regex match. */
function isValidObjInt(s: string, start: number, end: number): boolean {
  if (start >= end) return false;
  let i = start;
  const first = s.charCodeAt(i);
  if (first === 43 || first === 45) {
    i++;
    if (i >= end) return false;
  }
  for (; i < end; i++) {
    const c = s.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return true;
}

/** Matches `/^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[Ee][+-]?[0-9]+)?$/` on a slice. */
function isValidObjFloat(s: string, start: number, end: number): boolean {
  if (start >= end) return false;
  let i = start;
  let c = s.charCodeAt(i);
  if (c === 43 || c === 45) {
    i++;
    if (i >= end) return false;
    c = s.charCodeAt(i);
  }
  let digits = false;
  while (i < end && c >= 48 && c <= 57) {
    digits = true;
    i++;
    if (i < end) c = s.charCodeAt(i);
  }
  if (i < end && c === 46) {
    i++;
    while (i < end) {
      c = s.charCodeAt(i);
      if (c < 48 || c > 57) break;
      digits = true;
      i++;
    }
  }
  if (!digits) return false;
  if (i < end && (c === 69 || c === 101)) {
    i++;
    if (i >= end) return false;
    c = s.charCodeAt(i);
    if (c === 43 || c === 45) {
      i++;
      if (i >= end) return false;
    }
    if (i >= end) return false;
    for (; i < end; i++) {
      c = s.charCodeAt(i);
      if (c < 48 || c > 57) return false;
    }
  }
  return i === end;
}

/**
 * Scans OBJ records sequentially without allocating generator objects or per-line
 * token arrays. Token byte spans live in reusable `starts`/`ends` buffers.
 */
function forEachObjRecord(
  text: string,
  visit: (
    src: string,
    opStart: number,
    opEnd: number,
    argCount: number,
    starts: Int32Array,
    ends: Int32Array,
    line: number,
  ) => void,
): void {
  const len = text.length;
  let offset = 0;
  let line = 0;
  let continued = "";
  let starts = new Int32Array(32);
  let ends = new Int32Array(32);

  while (offset < len) {
    let end = text.indexOf("\n", offset);
    if (end === -1) end = len;
    line++;
    if (continued.length + end - offset > 65536)
      throw objError("OBJ record exceeds 65536 characters.", line);

    // Scan the current line (bounded by `end`, never past it!) for '#' comments.
    let recEnd = end;
    for (let i = offset; i < end; i++) {
      if (text.charCodeAt(i) === 35) {
        recEnd = i;
        break;
      }
    }
    while (recEnd > offset && isObjSpace(text.charCodeAt(recEnd - 1))) recEnd--;

    const nextOffset = end + 1;
    if (recEnd > offset && text.charCodeAt(recEnd - 1) === 92) {
      continued += text.slice(offset, recEnd - 1) + " ";
      offset = nextOffset;
      continue;
    }

    let src: string;
    let pos: number;
    let limit: number;
    if (continued.length > 0) {
      src = continued + text.slice(offset, recEnd);
      continued = "";
      pos = 0;
      limit = src.length;
    } else {
      src = text;
      pos = offset;
      limit = recEnd;
    }
    offset = nextOffset;

    while (pos < limit && isObjSpace(src.charCodeAt(pos))) pos++;
    if (pos >= limit) continue;

    const opStart = pos;
    while (pos < limit && !isObjSpace(src.charCodeAt(pos))) pos++;
    const opEnd = pos;

    let argCount = 0;
    while (pos < limit) {
      while (pos < limit && isObjSpace(src.charCodeAt(pos))) pos++;
      if (pos >= limit) break;
      const aStart = pos;
      while (pos < limit && !isObjSpace(src.charCodeAt(pos))) pos++;
      if (argCount === starts.length) {
        const nextStarts = new Int32Array(starts.length * 2);
        const nextEnds = new Int32Array(ends.length * 2);
        nextStarts.set(starts);
        nextEnds.set(ends);
        starts = nextStarts;
        ends = nextEnds;
      }
      starts[argCount] = aStart;
      ends[argCount] = pos;
      argCount++;
    }

    visit(src, opStart, opEnd, argCount, starts, ends, line);
  }
  if (continued) throw objError("Unterminated continued OBJ record.", line);
}

/** Interprets one positive absolute or negative relative index against records seen so far. */
function resolveObjIndexSlice(
  src: string,
  start: number,
  end: number,
  count: number,
  line: number,
): number {
  if (!isValidObjInt(src, start, end))
    throw objError("OBJ index is outside its declared stream.", line);
  // Fast integer parsing for common short indices (<= 15 digits, guaranteed safe integer).
  let value: number;
  const len = end - start;
  if (len <= 15) {
    let i = start;
    let neg = false;
    const first = src.charCodeAt(i);
    if (first === 45) {
      neg = true;
      i++;
    } else if (first === 43) {
      i++;
    }
    let acc = 0;
    for (; i < end; i++) acc = acc * 10 + (src.charCodeAt(i) - 48);
    value = neg ? -acc : acc;
  } else {
    value = Number(src.slice(start, end));
    if (!Number.isSafeInteger(value))
      throw objError("OBJ index is outside its declared stream.", line);
  }
  if (value === 0 || value > count || value < -count)
    throw objError("OBJ index is outside its declared stream.", line);
  return value > 0 ? value - 1 : count + value;
}

const POW10 = [
  1, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14,
  1e15,
];

/** Converts a decimal component slice to its finite native float32 representation in one pass. */
function objFloatSlice(
  src: string,
  start: number,
  end: number,
  line: number,
): number {
  if (start >= end) throw objError("Invalid OBJ float32 component.", line);
  let i = start;
  let neg = false;
  let c = src.charCodeAt(i);
  if (c === 45) {
    neg = true;
    i++;
    if (i >= end) throw objError("Invalid OBJ float32 component.", line);
    c = src.charCodeAt(i);
  } else if (c === 43) {
    i++;
    if (i >= end) throw objError("Invalid OBJ float32 component.", line);
    c = src.charCodeAt(i);
  }
  let mantissa = 0;
  let digits = 0;
  let fracDigits = 0;
  while (i < end && c >= 48 && c <= 57) {
    if (digits < 16) mantissa = mantissa * 10 + (c - 48);
    digits++;
    i++;
    if (i < end) c = src.charCodeAt(i);
  }
  if (i < end && c === 46) {
    i++;
    while (i < end) {
      c = src.charCodeAt(i);
      if (c < 48 || c > 57) break;
      if (digits < 16) {
        mantissa = mantissa * 10 + (c - 48);
        fracDigits++;
      }
      digits++;
      i++;
    }
  }
  if (digits === 0) throw objError("Invalid OBJ float32 component.", line);
  // Fast IEEE-754 exact path: no exponent and <= 15 total digits (mantissa < 10^15 < 2^53).
  if (i === end && digits <= 15 && fracDigits <= 15) {
    const num = fracDigits === 0 ? mantissa : mantissa / POW10[fracDigits];
    return Math.fround(neg ? -num : num);
  }
  if (!isValidObjFloat(src, start, end))
    throw objError("Invalid OBJ float32 component.", line);
  const value = Math.fround(Number(src.slice(start, end)));
  if (!Number.isFinite(value))
    throw objError("Invalid OBJ float32 component.", line);
  return value;
}

/** Preflights source and triangulated array sizes before allocating either. */
function measureObj(text: string, budget: number) {
  let vertices = 0,
    normals = 0,
    uvs = 0,
    drawVertices = 0,
    lineVertices = 0,
    pointVertices = 0;
  let metadataSlots = 0,
    bytes = 0;
  let textured = false,
    colored = false,
    lineTextured = false;
  forEachObjRecord(
    text,
    (src, opStart, opEnd, argCount, starts, ends, line) => {
      const opLen = opEnd - opStart;
      const c0 = src.charCodeAt(opStart);
      if (opLen === 1) {
        if (c0 === 118) {
          // "v"
          if (
            argCount !== 3 &&
            argCount !== 4 &&
            argCount !== 6 &&
            argCount !== 7
          )
            throw objError("Expected xyz, optional w or vertex colors.", line);
          if (argCount >= 6) colored = true;
          vertices++;
        } else if (c0 === 102) {
          // "f"
          if (argCount < 3)
            throw objError("OBJ face needs at least three corners.", line);
          drawVertices += 3 * (argCount - 2);
          if (!textured) {
            for (let i = 0; i < argCount; i++) {
              const aStart = starts[i];
              const aEnd = ends[i];
              let slash = -1;
              for (let k = aStart; k < aEnd; k++) {
                if (src.charCodeAt(k) === 47) {
                  slash = k;
                  break;
                }
              }
              if (
                slash > aStart &&
                slash + 1 < aEnd &&
                src.charCodeAt(slash + 1) !== 47
              ) {
                textured = true;
                break;
              }
            }
          }
        } else if (c0 === 108) {
          // "l"
          if (argCount < 2)
            throw objError("OBJ line needs at least two vertices.", line);
          lineVertices += 2 * (argCount - 1);
          if (!lineTextured) {
            for (let i = 0; i < argCount; i++) {
              const aStart = starts[i];
              const aEnd = ends[i];
              for (let k = aStart; k < aEnd; k++) {
                if (src.charCodeAt(k) === 47) {
                  lineTextured = true;
                  break;
                }
              }
              if (lineTextured) break;
            }
          }
        } else if (c0 === 112) {
          // "p"
          if (argCount === 0)
            throw objError("OBJ point record needs a vertex.", line);
          pointVertices += argCount;
        } else if (c0 === 111 || c0 === 103 || c0 === 115) {
          // "o" | "g" | "s"
          metadataSlots += argCount + 1;
        } else {
          throw objError(
            "Unsupported OBJ mesh record: " +
              src.slice(opStart, Math.min(opEnd, opStart + 32)),
            line,
          );
        }
      } else if (opLen === 2 && c0 === 118) {
        const c1 = src.charCodeAt(opStart + 1);
        if (c1 === 110) {
          // "vn"
          if (argCount !== 3)
            throw objError("Expected a three-component OBJ normal.", line);
          normals++;
        } else if (c1 === 116) {
          // "vt"
          if (argCount < 1 || argCount > 3)
            throw objError("Expected one to three texture coordinates.", line);
          uvs++;
        } else {
          throw objError(
            "Unsupported OBJ mesh record: " +
              src.slice(opStart, Math.min(opEnd, opStart + 32)),
            line,
          );
        }
      } else {
        const op = src.slice(opStart, opEnd);
        if (op === "usemtl" || op === "mtllib") {
          metadataSlots += argCount + 1;
        } else {
          throw objError(
            "Unsupported OBJ mesh record: " + op.slice(0, 32),
            line,
          );
        }
      }
      const floats =
        (vertices + normals) * 3 +
        uvs * 2 +
        drawVertices * 6 +
        (lineVertices + pointVertices) * 3 +
        (lineTextured ? lineVertices * 2 : 0) +
        (textured ? drawVertices * 2 : 0) +
        (colored
          ? (vertices + drawVertices + lineVertices + pointVertices) * 4
          : 0);
      bytes = floats * 4 + metadataSlots * 8;
      if (bytes > budget)
        throw objError(
          "OBJ attributes and metadata exceed maximumDecodedBytes.",
          line,
        );
    },
  );
  return {
    scratchBytes: budget - bytes,
    vertices,
    normals,
    uvs,
    drawVertices,
    textured,
    colored,
    lineVertices,
    pointVertices,
    lineTextured,
  };
}

/** The separate OBJ indices for one face corner; a missing optional attribute uses -1. */
interface Corner {
  position: number;
  uv: number;
  normal: number;
}

/** Allocates one expanded attribute stream and its range bookkeeping. */
function objOutput(
  positions: Float32Array,
  colors?: Float32Array,
  uvs?: Float32Array,
) {
  return {
    positions,
    colors,
    uvs,
    ranges: [] as ObjRange[],
    written: 0,
    rangeStart: 0,
  };
}

/** Parses a mesh, retaining fan ordering for convex faces. */
function decodeObj(text: string, budget: number): ObjAsset {
  const size = measureObj(text, budget);
  const points = new Float32Array(size.vertices * 3);
  const texels = new Float32Array(size.uvs * 2);
  const directions = new Float32Array(size.normals * 3);
  const vertexColors = size.colored
    ? new Float32Array(size.vertices * 4).fill(1)
    : undefined;
  const positions = new Float32Array(size.drawVertices * 3);
  const normals = new Float32Array(size.drawVertices * 3);
  const uvs = size.textured
    ? new Float32Array(size.drawVertices * 2)
    : undefined;
  const colors = size.colored
    ? new Float32Array(size.drawVertices * 4)
    : undefined;
  const triangles = objOutput(positions, colors, uvs);
  const lines = objOutput(
    new Float32Array(size.lineVertices * 3),
    size.colored ? new Float32Array(size.lineVertices * 4) : undefined,
    size.lineTextured ? new Float32Array(size.lineVertices * 2) : undefined,
  );
  const implicitPoints =
    size.drawVertices + size.lineVertices + size.pointVertices === 0;
  const samples = objOutput(
    implicitPoints ? points : new Float32Array(size.pointVertices * 3),
    implicitPoints
      ? vertexColors
      : size.colored
        ? new Float32Array(size.pointVertices * 4)
        : undefined,
  );
  const outputs = [triangles, lines, samples];
  const materialLibraries: string[] = [];
  let pointCount = 0,
    uvCount = 0,
    normalCount = 0;
  let objectName = "",
    material = "",
    smoothing = "1";
  let groups: string[] = [];
  // Scratch space is returned after each face, so the corner tests of concave
  // polygons draw on one allowance for the whole file.
  let triangulationWork = budget;

  /** Closes the prior nonempty range before changing its metadata. */
  function finishRange(): void {
    for (const output of outputs) {
      if (output.written > output.rangeStart) {
        output.ranges.push({
          objectName,
          groups,
          material,
          smoothing,
          firstVertex: output.rangeStart,
          vertexCount: output.written - output.rangeStart,
        });
        output.rangeStart = output.written;
      }
    }
  }

  /** Appends one vertex with its optional source color and texture coordinates. */
  function emit(
    output: ReturnType<typeof objOutput>,
    position: number,
    uv = -1,
  ): void {
    const vertex = output.written++;
    const pDst = vertex * 3;
    const pSrc = position * 3;
    output.positions[pDst] = points[pSrc];
    output.positions[pDst + 1] = points[pSrc + 1];
    output.positions[pDst + 2] = points[pSrc + 2];
    if (output.uvs && uv >= 0) {
      output.uvs[vertex * 2] = texels[uv * 2];
      output.uvs[vertex * 2 + 1] = texels[uv * 2 + 1];
    }
    if (output.colors && vertexColors) {
      const cDst = vertex * 4;
      const cSrc = position * 4;
      output.colors[cDst] = vertexColors[cSrc];
      output.colors[cDst + 1] = vertexColors[cSrc + 1];
      output.colors[cDst + 2] = vertexColors[cSrc + 2];
      output.colors[cDst + 3] = vertexColors[cSrc + 3];
    }
  }

  // Scratch slots for zero-allocation corner parsing on triangle faces.
  let parsedPos = 0,
    parsedUv = -1,
    parsedNorm = -1;

  /** Parses v, v/vt, v//vn or v/vt/vn directly from a slice into scratch slots. */
  function parseCornerSlice(
    src: string,
    start: number,
    end: number,
    line: number,
  ): void {
    let s1 = -1;
    let s2 = -1;
    for (let k = start; k < end; k++) {
      if (src.charCodeAt(k) === 47) {
        if (s1 < 0) s1 = k;
        else if (s2 < 0) s2 = k;
        else throw objError("Invalid OBJ face reference.", line);
      }
    }
    if (s1 < 0) {
      parsedPos = resolveObjIndexSlice(src, start, end, pointCount, line);
      parsedUv = -1;
      parsedNorm = -1;
      return;
    }
    if (s2 < 0) {
      if (s1 + 1 === end) throw objError("Invalid OBJ face reference.", line);
      parsedPos = resolveObjIndexSlice(src, start, s1, pointCount, line);
      parsedUv = resolveObjIndexSlice(src, s1 + 1, end, uvCount, line);
      parsedNorm = -1;
      return;
    }
    if (s2 + 1 === end) throw objError("Invalid OBJ face reference.", line);
    parsedPos = resolveObjIndexSlice(src, start, s1, pointCount, line);
    parsedUv =
      s2 > s1 + 1 ? resolveObjIndexSlice(src, s1 + 1, s2, uvCount, line) : -1;
    parsedNorm = resolveObjIndexSlice(src, s2 + 1, end, normalCount, line);
  }

  function cornerSlice(
    src: string,
    start: number,
    end: number,
    line: number,
  ): Corner {
    parseCornerSlice(src, start, end, line);
    return { position: parsedPos, uv: parsedUv, normal: parsedNorm };
  }

  /** Emits one triangle directly from scalar indices, computing face normal only when needed. */
  function emitTriangle(
    p0: number,
    uv0: number,
    n0: number,
    p1: number,
    uv1: number,
    n1: number,
    p2: number,
    uv2: number,
    n2: number,
  ): void {
    const base = triangles.written;
    triangles.written = base + 3;
    const dst = base * 3;
    const i = p0 * 3,
      j = p1 * 3,
      k = p2 * 3;
    positions[dst] = points[i];
    positions[dst + 1] = points[i + 1];
    positions[dst + 2] = points[i + 2];
    positions[dst + 3] = points[j];
    positions[dst + 4] = points[j + 1];
    positions[dst + 5] = points[j + 2];
    positions[dst + 6] = points[k];
    positions[dst + 7] = points[k + 1];
    positions[dst + 8] = points[k + 2];

    if (uvs) {
      const uDst = base * 2;
      if (uv0 >= 0) {
        uvs[uDst] = texels[uv0 * 2];
        uvs[uDst + 1] = texels[uv0 * 2 + 1];
      }
      if (uv1 >= 0) {
        uvs[uDst + 2] = texels[uv1 * 2];
        uvs[uDst + 3] = texels[uv1 * 2 + 1];
      }
      if (uv2 >= 0) {
        uvs[uDst + 4] = texels[uv2 * 2];
        uvs[uDst + 5] = texels[uv2 * 2 + 1];
      }
    }

    if (colors && vertexColors) {
      const cDst = base * 4;
      const c0 = p0 * 4,
        c1 = p1 * 4,
        c2 = p2 * 4;
      colors[cDst] = vertexColors[c0];
      colors[cDst + 1] = vertexColors[c0 + 1];
      colors[cDst + 2] = vertexColors[c0 + 2];
      colors[cDst + 3] = vertexColors[c0 + 3];
      colors[cDst + 4] = vertexColors[c1];
      colors[cDst + 5] = vertexColors[c1 + 1];
      colors[cDst + 6] = vertexColors[c1 + 2];
      colors[cDst + 7] = vertexColors[c1 + 3];
      colors[cDst + 8] = vertexColors[c2];
      colors[cDst + 9] = vertexColors[c2 + 1];
      colors[cDst + 10] = vertexColors[c2 + 2];
      colors[cDst + 11] = vertexColors[c2 + 3];
    }

    if (n0 >= 0 && n1 >= 0 && n2 >= 0) {
      const d0 = n0 * 3,
        d1 = n1 * 3,
        d2 = n2 * 3;
      normals[dst] = directions[d0];
      normals[dst + 1] = directions[d0 + 1];
      normals[dst + 2] = directions[d0 + 2];
      normals[dst + 3] = directions[d1];
      normals[dst + 4] = directions[d1 + 1];
      normals[dst + 5] = directions[d1 + 2];
      normals[dst + 6] = directions[d2];
      normals[dst + 7] = directions[d2 + 1];
      normals[dst + 8] = directions[d2 + 2];
      return;
    }

    const ax = points[j] - points[i],
      ay = points[j + 1] - points[i + 1],
      az = points[j + 2] - points[i + 2];
    const bx = points[k] - points[i],
      by = points[k + 1] - points[i + 1],
      bz = points[k + 2] - points[i + 2];
    const nx = ay * bz - az * by,
      ny = az * bx - ax * bz,
      nz = ax * by - ay * bx;
    const lenSq = nx * nx + ny * ny + nz * nz;
    const length =
      lenSq > 0 && Number.isFinite(lenSq)
        ? Math.sqrt(lenSq)
        : Math.hypot(nx, ny, nz) || 1;
    const fnx = nx / length;
    const fny = ny / length;
    const fnz = nz / length;

    if (n0 >= 0) {
      const d0 = n0 * 3;
      normals[dst] = directions[d0];
      normals[dst + 1] = directions[d0 + 1];
      normals[dst + 2] = directions[d0 + 2];
    } else {
      normals[dst] = fnx;
      normals[dst + 1] = fny;
      normals[dst + 2] = fnz;
    }
    if (n1 >= 0) {
      const d1 = n1 * 3;
      normals[dst + 3] = directions[d1];
      normals[dst + 4] = directions[d1 + 1];
      normals[dst + 5] = directions[d1 + 2];
    } else {
      normals[dst + 3] = fnx;
      normals[dst + 4] = fny;
      normals[dst + 5] = fnz;
    }
    if (n2 >= 0) {
      const d2 = n2 * 3;
      normals[dst + 6] = directions[d2];
      normals[dst + 7] = directions[d2 + 1];
      normals[dst + 8] = directions[d2 + 2];
    } else {
      normals[dst + 6] = fnx;
      normals[dst + 7] = fny;
      normals[dst + 8] = fnz;
    }
  }

  forEachObjRecord(
    text,
    (src, opStart, opEnd, argCount, starts, ends, line) => {
      const opLen = opEnd - opStart;
      const c0 = src.charCodeAt(opStart);
      if (opLen === 1) {
        if (c0 === 118) {
          // "v"
          const pOut = pointCount * 3;
          points[pOut] = objFloatSlice(src, starts[0], ends[0], line);
          points[pOut + 1] = objFloatSlice(src, starts[1], ends[1], line);
          points[pOut + 2] = objFloatSlice(src, starts[2], ends[2], line);
          if (argCount === 4) {
            objFloatSlice(src, starts[3], ends[3], line);
          } else if (vertexColors && argCount >= 6) {
            for (let i = 3; i < argCount; i++) {
              const value = objFloatSlice(src, starts[i], ends[i], line);
              if (value < 0 || value > 1)
                throw objError("OBJ colors must be in the unit range.", line);
              vertexColors[pointCount * 4 + i - 3] =
                i === 6 ? value : linearMeshChannel(value);
            }
          }
          pointCount++;
          if (implicitPoints) samples.written++;
          return;
        }
        if (c0 === 102) {
          // "f"
          if (argCount === 3) {
            parseCornerSlice(src, starts[0], ends[0], line);
            const p0 = parsedPos,
              uv0 = parsedUv,
              n0 = parsedNorm;
            parseCornerSlice(src, starts[1], ends[1], line);
            const p1 = parsedPos,
              uv1 = parsedUv,
              n1 = parsedNorm;
            parseCornerSlice(src, starts[2], ends[2], line);
            emitTriangle(
              p0,
              uv0,
              n0,
              p1,
              uv1,
              n1,
              parsedPos,
              parsedUv,
              parsedNorm,
            );
            return;
          }
          // Keep corner indices separate from the shared position indices so UV and normal seams survive triangulation.
          let available = size.scratchBytes;
          const reserve = (count: number) => {
            if (count > available)
              throw objError("OBJ polygon exceeds maximumDecodedBytes.", line);
            available -= count;
          };
          reserve(argCount * (12 + 8 + 24));
          const corners = new Array<Corner>(argCount);
          const xyz = new Float32Array(argCount * 3);
          const ids = new Array<number>(argCount);
          for (let i = 0; i < argCount; i++) {
            const c = cornerSlice(src, starts[i], ends[i], line);
            corners[i] = c;
            const p = c.position * 3;
            xyz[i * 3] = points[p];
            xyz[i * 3 + 1] = points[p + 1];
            xyz[i * 3 + 2] = points[p + 2];
            ids[i] = i;
          }
          splitMeshPolygon(
            ids,
            xyz,
            (face) => {
              const a = corners[face[0]];
              for (let i = 1; i + 1 < face.length; i++) {
                const b = corners[face[i]];
                const c = corners[face[i + 1]];
                emitTriangle(
                  a.position,
                  a.uv,
                  a.normal,
                  b.position,
                  b.uv,
                  b.normal,
                  c.position,
                  c.uv,
                  c.normal,
                );
              }
            },
            reserve,
            (reason) => {
              throw objError(reason, line);
            },
            ids,
            (cornersCount) => {
              if (cornersCount > triangulationWork)
                throw objError(
                  "OBJ polygons exceed maximumDecodedBytes.",
                  line,
                );
              triangulationWork -= cornersCount;
            },
          );
          return;
        }
        if (c0 === 108) {
          // "l"
          parseCornerSlice(src, starts[0], ends[0], line);
          if (parsedNorm !== -1)
            throw objError(
              "OBJ lines accept only position and UV references.",
              line,
            );
          let prevPos = parsedPos;
          let prevUv = parsedUv;
          for (let i = 1; i < argCount; i++) {
            parseCornerSlice(src, starts[i], ends[i], line);
            if (parsedNorm !== -1)
              throw objError(
                "OBJ lines accept only position and UV references.",
                line,
              );
            emit(lines, prevPos, prevUv);
            emit(lines, parsedPos, parsedUv);
            prevPos = parsedPos;
            prevUv = parsedUv;
          }
          return;
        }
        if (c0 === 112) {
          // "p"
          for (let i = 0; i < argCount; i++)
            emit(
              samples,
              resolveObjIndexSlice(src, starts[i], ends[i], pointCount, line),
            );
          return;
        }
        finishRange();
        const args = new Array<string>(argCount);
        for (let i = 0; i < argCount; i++)
          args[i] = src.slice(starts[i], ends[i]);
        if (c0 === 111) objectName = args.join(" ");
        else if (c0 === 103) groups = args;
        else smoothing = args.join(" ");
        return;
      }
      if (opLen === 2 && c0 === 118) {
        const c1 = src.charCodeAt(opStart + 1);
        if (c1 === 116) {
          // "vt"
          texels[uvCount * 2] = objFloatSlice(src, starts[0], ends[0], line);
          texels[uvCount * 2 + 1] =
            argCount >= 2 ? objFloatSlice(src, starts[1], ends[1], line) : 0;
          if (argCount === 3) objFloatSlice(src, starts[2], ends[2], line);
          uvCount++;
          return;
        }
        // "vn"
        const nOut = normalCount * 3;
        directions[nOut] = objFloatSlice(src, starts[0], ends[0], line);
        directions[nOut + 1] = objFloatSlice(src, starts[1], ends[1], line);
        directions[nOut + 2] = objFloatSlice(src, starts[2], ends[2], line);
        normalCount++;
        return;
      }
      const op = src.slice(opStart, opEnd);
      const args = new Array<string>(argCount);
      for (let i = 0; i < argCount; i++)
        args[i] = src.slice(starts[i], ends[i]);
      if (op === "mtllib") {
        materialLibraries.push(...args);
      } else {
        finishRange();
        if (op === "usemtl") material = args.join(" ");
        else smoothing = args.join(" ");
      }
    },
  );
  finishRange();
  return {
    positions,
    normals,
    uvs,
    colors,
    ranges: triangles.ranges,
    materialLibraries,
    lines: lines.written
      ? {
          mode: "lines",
          positions: lines.positions,
          colors: lines.colors,
          uvs: lines.uvs,
          ranges: lines.ranges,
        }
      : undefined,
    points: samples.written
      ? {
          mode: "points",
          positions: samples.positions,
          colors: samples.colors,
          ranges: samples.ranges,
        }
      : undefined,
  };
}

/** Creates an OBJ loader for triangle fans, connected polylines and point sets. */
export function createObjLoader(
  options: ObjLoaderOptions = {},
): AssetLoader<ObjAsset> & {
  /** Decode an in-memory file with the same byte limits as a network request. */
  parse(bytes: ArrayBuffer): ObjAsset;
} {
  const { maximumBytes, maximumDecodedBytes, decode } = meshLoaderSettings(
    options,
    "OBJ",
  );
  function parse(bytes: ArrayBuffer): ObjAsset {
    if (bytes.byteLength > maximumBytes)
      throw objError("OBJ exceeds maximumBytes.");
    if (!decode)
      throw new FourError("ASSET_LOAD_FAILED", "OBJ needs a UTF-8 decoder.");
    return decodeObj(decode(bytes), maximumDecodedBytes);
  }
  return {
    parse,
    name: "obj",
    /** Loads and validates OBJ data into native vertex attributes. */
    async load(response) {
      const bytes = await readBoundedBytes(response, maximumBytes, () => {
        throw objError("OBJ exceeds maximumBytes.");
      });

      return parse(bytes);
    },
  };
}
