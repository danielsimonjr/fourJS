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

/** Indexless triangle attributes for BufferGeometry, plus the original draw ranges. */
export interface ObjAsset {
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
    drawVertices = 0;
  let metadataSlots = 0;
  let textured = false,
    colored = false;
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
      (textured ? drawVertices * 2 : 0) +
      (colored ? (vertices + drawVertices) * 4 : 0);
    if (floats * 4 + metadataSlots * 8 > budget)
      throw objError(
        "OBJ attributes and metadata exceed maximumDecodedBytes.",
        line,
      );
  }
  return { vertices, normals, uvs, drawVertices, textured, colored };
}

/** The separate OBJ indices for one face corner; a missing optional attribute uses -1. */
interface Corner {
  position: number;
  uv: number;
  normal: number;
}

/** Parses a mesh using the triangle-fan ordering of Three.js OBJLoader. */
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
  const ranges: ObjRange[] = [],
    materialLibraries: string[] = [];
  let pointCount = 0,
    uvCount = 0,
    normalCount = 0,
    written = 0,
    rangeStart = 0;
  let objectName = "",
    material = "",
    smoothing = "1";
  let groups: string[] = [];

  /** Closes the prior nonempty range before changing its metadata. */
  function finishRange(): void {
    if (written > rangeStart)
      ranges.push({
        objectName,
        groups,
        material,
        smoothing,
        firstVertex: rangeStart,
        vertexCount: written - rangeStart,
      });
    rangeStart = written;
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
      for (let axis = 0; axis < 3; axis++)
        positions[written * 3 + axis] = points[v.position * 3 + axis];
      if (v.normal >= 0) {
        for (let axis = 0; axis < 3; axis++)
          normals[written * 3 + axis] = directions[v.normal * 3 + axis];
      } else {
        normals[written * 3] = nx / length;
        normals[written * 3 + 1] = ny / length;
        normals[written * 3 + 2] = nz / length;
      }
      if (uvs && v.uv >= 0) {
        uvs[written * 2] = texels[v.uv * 2];
        uvs[written * 2 + 1] = texels[v.uv * 2 + 1];
      }
      if (colors && vertexColors) {
        for (let axis = 0; axis < 4; axis++)
          colors[written * 4 + axis] = vertexColors[v.position * 4 + axis];
      }
      written++;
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
      } else if (op === "vt") {
        texels[uvCount * 2] = components[0];
        texels[uvCount * 2 + 1] = components[1] ?? 0;
        uvCount++;
      } else {
        directions.set(components, normalCount * 3);
        normalCount++;
      }
    } else if (op === "f") {
      const a = corner(args[0], line);
      let b = corner(args[1], line);
      for (let i = 2; i < args.length; i++) {
        const c = corner(args[i], line);
        triangle(a, b, c);
        b = c;
      }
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
  return { positions, normals, uvs, colors, ranges, materialLibraries };
}

/** Creates an OBJ polygon mesh loader. Faces use a triangle fan; line and point primitives are refused. */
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
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength > maximumBytes)
        throw objError("OBJ exceeds maximumBytes.");
      if (!decode)
        throw new FourError("ASSET_LOAD_FAILED", "OBJ needs a UTF-8 decoder.");
      return decodeObj(decode(bytes), maximumDecodedBytes);
    },
  };
}
