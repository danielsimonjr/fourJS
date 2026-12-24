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

const DECIMAL = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[Ee][+-]?[0-9]+)?$/;
const INTEGER = /^[+-]?[0-9]+$/;

/** Refuses malformed OBJ input with a source line when available. */
function objError(message: string, line?: number): FourError {
  return new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    context: { loader: "obj", line },
  });
}

/** Reads records sequentially so a file cannot allocate one JS object per line before preflight. */
function* records(
  text: string,
): Generator<{ op: string; args: string[]; line: number }> {
  let offset = 0;
  let line = 0;
  let continued = "";
  while (offset < text.length) {
    let end = text.indexOf("\n", offset);
    if (end === -1) end = text.length;
    line++;
    if (continued.length + end - offset > 65536)
      throw objError("OBJ record exceeds 65536 characters.", line);
    const physical = text.slice(offset, end);
    offset = end + 1;
    const comment = physical.indexOf("#");
    const part = (
      comment < 0 ? physical : physical.slice(0, comment)
    ).trimEnd();
    if (part.endsWith("\\")) {
      continued += part.slice(0, -1) + " ";
      continue;
    }
    const record = (continued + part).trim();
    continued = "";
    if (record.length === 0) continue;
    const [op, ...args] = record.split(/\s+/);
    yield { op, args, line };
  }
  if (continued) throw objError("Unterminated continued OBJ record.", line);
}

/** Interprets one positive absolute or negative relative index against records seen so far. */
function resolveObjIndex(token: string, count: number, line: number): number {
  const value = Number(token);
  if (
    !INTEGER.test(token) ||
    !Number.isSafeInteger(value) ||
    value === 0 ||
    value > count ||
    value < -count
  )
    throw objError("OBJ index is outside its declared stream.", line);
  return value > 0 ? value - 1 : count + value;
}

/** Converts a decimal component to its finite native float32 representation. */
function objFloat(token: string, line: number): number {
  const value = Math.fround(Number(token));
  if (!DECIMAL.test(token) || !Number.isFinite(value))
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
  for (const { op, args, line } of records(text)) {
    switch (op) {
      case "v":
        if (![3, 4, 6, 7].includes(args.length))
          throw objError("Expected xyz, optional w or vertex colors.", line);
        colored ||= args.length >= 6;
        vertices++;
        break;
      case "vn":
        if (args.length !== 3)
          throw objError("Expected a three-component OBJ normal.", line);
        normals++;
        break;
      case "vt":
        if (args.length < 1 || args.length > 3)
          throw objError("Expected one to three texture coordinates.", line);
        uvs++;
        break;
      case "f":
        if (args.length < 3)
          throw objError("OBJ face needs at least three corners.", line);
        drawVertices += 3 * (args.length - 2);
        textured ||= args.some((token) => /^[^/]+\/[^/]+/.test(token));
        break;
      case "l":
        if (args.length < 2)
          throw objError("OBJ line needs at least two vertices.", line);
        lineVertices += 2 * (args.length - 1);
        lineTextured ||= args.some((token) => token.includes("/"));
        break;
      case "p":
        if (args.length === 0)
          throw objError("OBJ point record needs a vertex.", line);
        pointVertices += args.length;
        break;
      case "o":
      case "g":
      case "usemtl":
      case "s":
      case "mtllib":
        metadataSlots += args.length + 1;
        break;
      default:
        throw objError("Unsupported OBJ mesh record: " + op.slice(0, 32), line);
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
  }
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
    for (let axis = 0; axis < 3; axis++)
      output.positions[vertex * 3 + axis] = points[position * 3 + axis];
    if (output.uvs && uv >= 0) {
      output.uvs[vertex * 2] = texels[uv * 2];
      output.uvs[vertex * 2 + 1] = texels[uv * 2 + 1];
    }
    if (output.colors && vertexColors) {
      for (let axis = 0; axis < 4; axis++)
        output.colors[vertex * 4 + axis] = vertexColors[position * 4 + axis];
    }
  }

  /** Reads v, v/vt, v//vn or v/vt/vn with independent relative index streams. */
  function corner(token: string, line: number): Corner {
    const fields = token.split("/");
    if (fields.length > 3 || fields[fields.length - 1] === "")
      throw objError("Invalid OBJ face reference.", line);
    return {
      position: resolveObjIndex(fields[0], pointCount, line),
      uv: fields[1] ? resolveObjIndex(fields[1], uvCount, line) : -1,
      normal: fields[2] ? resolveObjIndex(fields[2], normalCount, line) : -1,
    };
  }

  /** Emits one face triangle and fills any missing normals with its unit face normal. */
  function triangle(a: Corner, b: Corner, c: Corner): void {
    const i = a.position * 3,
      j = b.position * 3,
      k = c.position * 3;
    const ax = points[j] - points[i],
      ay = points[j + 1] - points[i + 1],
      az = points[j + 2] - points[i + 2];
    const bx = points[k] - points[i],
      by = points[k + 1] - points[i + 1],
      bz = points[k + 2] - points[i + 2];
    const nx = ay * bz - az * by,
      ny = az * bx - ax * bz,
      nz = ax * by - ay * bx;
    const length = Math.hypot(nx, ny, nz) || 1;
    for (const v of [a, b, c]) {
      const written = triangles.written;
      emit(triangles, v.position, v.uv);
      if (v.normal >= 0) {
        for (let axis = 0; axis < 3; axis++)
          normals[written * 3 + axis] = directions[v.normal * 3 + axis];
      } else {
        normals[written * 3] = nx / length;
        normals[written * 3 + 1] = ny / length;
        normals[written * 3 + 2] = nz / length;
      }
    }
  }

  for (const { op, args, line } of records(text)) {
    if (op === "v" || op === "vt" || op === "vn") {
      const components = args.map((token) => objFloat(token, line));
      if (op === "v") {
        for (let i = 0; i < 3; i++) points[pointCount * 3 + i] = components[i];
        if (vertexColors && components.length >= 6) {
          for (let i = 3; i < components.length; i++) {
            const value = components[i];
            if (value < 0 || value > 1)
              throw objError("OBJ colors must be in the unit range.", line);
            vertexColors[pointCount * 4 + i - 3] =
              i === 6 ? value : linearMeshChannel(value);
          }
        }
        pointCount++;
        if (implicitPoints) samples.written++;
      } else if (op === "vt") {
        texels[uvCount * 2] = components[0];
        texels[uvCount * 2 + 1] = components[1] ?? 0;
        uvCount++;
      } else {
        directions.set(components, normalCount * 3);
        normalCount++;
      }
    } else if (op === "f") {
      if (args.length === 3) {
        triangle(
          corner(args[0], line),
          corner(args[1], line),
          corner(args[2], line),
        );
        continue;
      }
      // Keep corner indices separate from the shared position indices so UV and normal seams survive triangulation.
      let available = size.scratchBytes;
      const reserve = (count: number) => {
        if (count > available)
          throw objError("OBJ polygon exceeds maximumDecodedBytes.", line);
        available -= count;
      };
      reserve(args.length * (12 + 8 + 24));
      const corners = args.map((token) => corner(token, line));
      const xyz = new Float32Array(corners.length * 3);
      const ids = corners.map((c, i) => {
        xyz.set(points.subarray(c.position * 3, c.position * 3 + 3), i * 3);
        return i;
      });
      splitMeshPolygon(
        ids,
        xyz,
        (face) => {
          for (let i = 1; i + 1 < face.length; i++)
            triangle(corners[face[0]], corners[face[i]], corners[face[i + 1]]);
        },
        reserve,
        (reason) => {
          throw objError(reason, line);
        },
        ids,
        (corners) => {
          if (corners > triangulationWork)
            throw objError("OBJ polygons exceed maximumDecodedBytes.", line);
          triangulationWork -= corners;
        },
      );
    } else if (op === "l") {
      let previous = corner(args[0], line);
      if (previous.normal !== -1)
        throw objError(
          "OBJ lines accept only position and UV references.",
          line,
        );
      for (let i = 1; i < args.length; i++) {
        const current = corner(args[i], line);
        if (current.normal !== -1)
          throw objError(
            "OBJ lines accept only position and UV references.",
            line,
          );
        emit(lines, previous.position, previous.uv);
        emit(lines, current.position, current.uv);
        previous = current;
      }
    } else if (op === "p") {
      for (const token of args)
        emit(samples, resolveObjIndex(token, pointCount, line));
    } else if (op === "mtllib") {
      materialLibraries.push(...args);
    } else {
      finishRange();
      if (op === "o") objectName = args.join(" ");
      else if (op === "g") groups = args;
      else if (op === "usemtl") material = args.join(" ");
      else smoothing = args.join(" ");
    }
  }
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
): AssetLoader<ObjAsset> {
  const { maximumBytes, maximumDecodedBytes, decode } = meshLoaderSettings(
    options,
    "OBJ",
  );
  return {
    name: "obj",
    /** Loads and validates OBJ data into native vertex attributes. */
    async load(response) {
      const bytes = await readBoundedBytes(response, maximumBytes, () => {
        throw objError("OBJ exceeds maximumBytes.");
      });

      if (!decode)
        throw new FourError("ASSET_LOAD_FAILED", "OBJ needs a UTF-8 decoder.");
      return decodeObj(decode(bytes), maximumDecodedBytes);
    },
  };
}
