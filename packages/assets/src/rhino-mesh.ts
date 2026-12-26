/**
 * Display meshes and point clouds stored in a Rhino 3DM file.
 *
 * Follows openNURBS `ON_Mesh::Read`, `ON_Mesh::ComputeVertexNormals` and
 * `ON_PointCloud::Read`. See rhino-archive.ts for its notice.
 */
import {
  TCODE_ANONYMOUS_CHUNK,
  type RhinoArchiveReader,
  type RhinoUserDataHeader,
} from "./rhino-archive.js";
import { rhinoError } from "./rhino-error.js";
import { linearMeshChannel } from "./mesh-loader-support.js";

/** Native triangle, line or point attributes in the file's original model coordinates. */
export interface RhinoPrimitive {
  readonly mode: "triangles" | "lines" | "points";
  readonly positions: Float32Array;
  readonly normals?: Float32Array;
  readonly uvs?: Float32Array;
  readonly colors?: Float32Array;
  readonly indices?: Uint32Array;
}

/** ON_V5_MeshDoubleVertices: exact vertices attached by archives before version 60. */
const USER_DATA_DOUBLE_VERTICES = "17f24e75-21be-4a7b-9f3d-7f85225247e3";
/** The smallest positive normalized double, ON_DBL_MIN. */
const DOUBLE_MINIMUM = 2.2250738585072014e-308;

const LINEAR_CHANNEL = /* @__PURE__ */ Float32Array.from(
  { length: 256 },
  (_, value) => linearMeshChannel(Math.fround(value / 255)),
);

/** Mesh attributes read from class data. Normals can still wait for user data. */
export interface RhinoMeshData {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
  /** Four vertices per face, with a triangle's last vertex repeated. */
  readonly faces: Int32Array;
  readonly normals: Float32Array | undefined;
  readonly uvs: Float32Array | undefined;
  readonly colors: Float32Array | undefined;
  /** Exact vertices, when stored. They only refine computed normals. */
  exact: Float64Array | undefined;
}

function floats(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Float32Array.from({ length: bytes.length / 4 }, (_, i) =>
    view.getFloat32(i * 4, true),
  );
}
function doubles(bytes: Uint8Array): Float64Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Float64Array.from({ length: bytes.length / 8 }, (_, i) =>
    view.getFloat64(i * 8, true),
  );
}
/** Converts stored color bytes to linear light with an opaque alpha. */
function linearColors(bytes: Uint8Array): Float32Array {
  const colors = new Float32Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 4) {
    for (let j = 0; j < 3; j++) colors[i + j] = LINEAR_CHANNEL[bytes[i + j]];
    colors[i + 3] = 1;
  }
  return colors;
}
function finite(...arrays: readonly (Float32Array | undefined)[]): boolean {
  return arrays.every((a) => !a || a.every(Number.isFinite));
}

/** ON_Mesh::ReadFaceArray() */
function readFaces(reader: RhinoArchiveReader, count: number): Int32Array {
  const size = reader.i32();
  if (size !== 1 && size !== 2 && size !== 4)
    rhinoError("Invalid 3DM mesh index size.");
  if (count > reader.available / (4 * size))
    rhinoError("3DM array count exceeds its data.");
  // Each stored index expands to an Int32, even in byte-indexed meshes.
  reader.reserve(count * 4 * Int32Array.BYTES_PER_ELEMENT);
  const bytes = reader.take(count * 4 * size);
  if (size === 1) return Int32Array.from(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Int32Array.from({ length: count * 4 }, (_, i) =>
    size === 2 ? view.getUint16(i * 2, true) : view.getInt32(i * 4, true),
  );
}

/** ON_MeshFace::IsValid(): a triangle or quad with distinct vertices in range. */
function isFace(faces: Int32Array, at: number, vertices: number): boolean {
  const a = faces[at],
    b = faces[at + 1],
    c = faces[at + 2],
    d = faces[at + 3];
  return (
    Math.min(a, b, c, d) >= 0 &&
    Math.max(a, b, c, d) < vertices &&
    a !== b &&
    b !== c &&
    c !== a &&
    (c === d || (a !== d && b !== d))
  );
}

/** Splits quads into the triangles 0-1-2 and 2-3-0, after charging their indices. */
function triangulate(
  faces: Int32Array,
  vertices: number,
  reserve: (bytes: number) => void,
): Uint32Array {
  let count = 0,
    broken = false;
  for (let i = 0; i < faces.length; i += 4)
    if (isFace(faces, i, vertices))
      count += faces[i + 2] === faces[i + 3] ? 3 : 6;
    else broken = true;
  if (count > 0 && broken) rhinoError("Invalid 3DM display mesh faces.");
  reserve(4 * count);
  const indices = new Uint32Array(count);
  if (count > 0)
    for (let i = 0, n = 0; i < faces.length; i += 4) {
      const c = faces[i + 2],
        d = faces[i + 3];
      indices[n++] = faces[i];
      indices[n++] = faces[i + 1];
      indices[n++] = c;
      if (c === d) continue;
      indices[n++] = c;
      indices[n++] = d;
      indices[n++] = faces[i];
    }
  return indices;
}

/**
 * ON_Mesh::Read(). Charges the decoded attributes before it expands them, and
 * returns undefined for a mesh without vertices or faces.
 */
export function readRhinoMesh(
  reader: RhinoArchiveReader,
): RhinoMeshData | undefined {
  const { major, minor } = reader.packedVersion();
  if (major !== 1 && major !== 3) rhinoError("Unsupported 3DM mesh.");
  const vertices = reader.i32(),
    faceCount = reader.i32();
  if (vertices < 0 || faceCount < 0) rhinoError("Invalid 3DM mesh size.");
  // Texture and surface domains and scale, three bounding boxes, closed flag.
  reader.skip(4 * 16 + 16 + 24 + 24 + 16 + 4);
  // Meshing parameters and four curvature statistics.
  for (let i = 0; i < 5; i++)
    if (reader.u8()) reader.chunk(TCODE_ANONYMOUS_CHUNK, () => undefined);
  const faces = readFaces(reader, faceCount);
  const indices = triangulate(faces, vertices, (bytes) =>
    reader.reserve(bytes),
  );
  if (vertices === 0 || indices.length === 0) return;

  /** Reads one optional attribute after charging its decoded size. */
  function attribute<T>(
    components: number,
    decodedBytes: number,
    convert: (bytes: Uint8Array) => T,
  ): T | undefined {
    if (major === 1) {
      const count = reader.count(components * 4);
      if (count === 0) return;
      reader.reserve(vertices * decodedBytes);
      const bytes = reader.take(count * components * 4);
      return count === vertices ? convert(bytes) : undefined;
    }
    // Every buffer starts with its size, which is zero for a missing attribute.
    if (reader.peekU32() === 0) {
      reader.skip(4);
      return;
    }
    reader.reserve(vertices * decodedBytes);
    return convert(reader.compressedBuffer(vertices * components * 4, true));
  }
  // Normals are always part of the result, stored or computed.
  reader.reserve(4 * vertices * 3);
  const positions = attribute(3, 12, floats);
  if (!positions) rhinoError("3DM mesh has no vertices.");
  const normals = attribute(3, 0, floats),
    uvs = attribute(2, 8, floats);
  if (major === 1) reader.skip(16 * reader.count(16));
  else reader.skipCompressedBuffer();
  const colors = attribute(1, 28, linearColors);
  if (!finite(positions, normals, uvs))
    rhinoError("Invalid 3DM display mesh attributes.");
  return {
    positions,
    indices,
    faces,
    normals,
    uvs,
    colors,
    exact:
      normals || major === 1 || minor < 7
        ? undefined
        : readExactVertices(reader, minor, vertices),
  };
}

/** Reaches the double precision vertices added by mesh version 3.7. */
function readExactVertices(
  reader: RhinoArchiveReader,
  minor: number,
  vertices: number,
): Float64Array | undefined {
  // Packed texture rotation, mapping identifier and surface parameters.
  reader.skip(4 + 16);
  reader.skipCompressedBuffer();
  // The rest was only written from version 200606010 on, starting with the
  // mapping tag.
  if (reader.openNurbsVersion < 200606010) return;
  reader.chunk(TCODE_ANONYMOUS_CHUNK, () => undefined);
  // Manifold, orientation and solid flags.
  reader.skip(3);
  // N-gons.
  if (reader.bool()) reader.chunk(TCODE_ANONYMOUS_CHUNK, () => undefined);
  if (!reader.bool()) return;
  return reader.anonymousChunk(({ major }) => {
    if (major !== 1) rhinoError("Unsupported 3DM mesh vertices.");
    const count = reader.u32();
    // Only a buffer for the same vertices has a use. Any other size is claimed
    // by the file alone, so it is skipped without being expanded.
    if (count === 0 || count !== vertices) return;
    reader.reserve(count * 24);
    return doubles(reader.compressedBuffer(count * 24, true));
  });
}

/** Accepts the double precision vertices that older archives keep in user data. */
export function readRhinoMeshUserData(
  reader: RhinoArchiveReader,
  mesh: RhinoMeshData | undefined,
  { classId }: RhinoUserDataHeader,
): void {
  if (classId !== USER_DATA_DOUBLE_VERTICES || !mesh || mesh.normals) return;
  reader.anonymousChunk(() => {
    // Vertex counts and checksums of both precisions.
    reader.skip(16);
    const count = reader.count(24);
    if (!mesh.exact && count * 3 === mesh.positions.length) {
      reader.reserve(count * 24);
      mesh.exact = doubles(reader.take(count * 24));
    }
  });
}

/** ON_3dVector::Length(), whose scaling affects the last bit of the result. */
function length3(x: number, y: number, z: number): number {
  let a = Math.abs(x),
    b = Math.abs(y),
    c = Math.abs(z);
  if (b >= a && b >= c) [a, b] = [b, a];
  else if (c >= a && c >= b) [a, c] = [c, a];
  if (a > DOUBLE_MINIMUM) {
    b /= a;
    c /= a;
    return a * Math.sqrt(1 + b * b + c * c);
  }
  return a > 0 && Number.isFinite(a) ? a : 0;
}

/** ON_Mesh::ComputeFaceNormals() and ComputeVertexNormals() */
function computeNormals({
  positions,
  faces,
  exact,
}: RhinoMeshData): Float32Array {
  // Double precision vertices only count when they round to the stored ones.
  const source =
    exact?.length === positions.length &&
    exact.every((value, i) => Math.fround(value) === positions[i])
      ? exact
      : positions;
  const single = source === positions;
  const difference = (to: number, from: number, axis: number) => {
    const d = source[3 * to + axis] - source[3 * from + axis];
    return single ? Math.fround(d) : d;
  };
  const faceNormals = new Float32Array((faces.length / 4) * 3);
  for (let i = 0; i < faces.length; i += 4) {
    const [p, q, r, s] = faces.subarray(i, i + 4);
    const ax = difference(r, p, 0),
      ay = difference(r, p, 1),
      az = difference(r, p, 2);
    const bx = difference(s, q, 0),
      by = difference(s, q, 1),
      bz = difference(s, q, 2);
    const x = ay * bz - by * az,
      y = az * bx - bz * ax,
      z = ax * by - bx * ay;
    const length = length3(x, y, z);
    if (!Number.isFinite(length) || length <= DOUBLE_MINIMUM) continue;
    faceNormals.set([x / length, y / length, z / length], (i / 4) * 3);
  }
  // openNURBS adds the faces around a vertex from last to first in single precision.
  const normals = new Float32Array(positions.length);
  for (let i = faces.length - 4; i >= 0; i -= 4) {
    const corners = faces[i + 2] === faces[i + 3] ? 3 : 4;
    for (let corner = 0; corner < corners; corner++)
      for (let axis = 0; axis < 3; axis++)
        normals[3 * faces[i + corner] + axis] +=
          faceNormals[(i / 4) * 3 + axis];
  }
  for (let i = 0; i < normals.length; i += 3) {
    const x = normals[i],
      y = normals[i + 1],
      z = normals[i + 2];
    const length = length3(x, y, z);
    if (length > 0) normals.set([x / length, y / length, z / length], i);
    else normals.set([0, 0, 1], i);
  }
  return normals;
}

/** Completes a mesh once its user data has been read. */
export function rhinoMeshPrimitive(mesh: RhinoMeshData): RhinoPrimitive {
  const { positions, indices, uvs, colors } = mesh;
  const normals = mesh.normals ?? computeNormals(mesh);
  return { mode: "triangles", positions, normals, uvs, colors, indices };
}

/** ON_PointCloud::Read() */
export function readRhinoPointCloud(
  reader: RhinoArchiveReader,
): RhinoPrimitive | undefined {
  const { major, minor } = reader.packedVersion();
  if (major !== 1) rhinoError("Unsupported 3DM point cloud.");
  const count = reader.count(24);
  if (count === 0) return;
  const vectors = () => {
    reader.reserve(count * 12);
    return Float32Array.from(doubles(reader.take(count * 24)));
  };
  const positions = vectors();
  // Plane with its equation, bounding box and flags.
  reader.skip(16 * 8 + 48 + 4);
  let normals: Float32Array | undefined, colors: Float32Array | undefined;
  if (minor >= 1) {
    const normalCount = reader.count(24);
    if (normalCount === count) normals = vectors();
    else reader.skip(normalCount * 24);
    const colorCount = reader.count(4);
    if (colorCount === count) {
      reader.reserve(count * 28);
      colors = linearColors(reader.take(count * 4));
    }
  }
  if (!finite(positions, normals)) rhinoError("Invalid 3DM point cloud.");
  return {
    mode: "points",
    positions,
    normals,
    uvs: undefined,
    colors,
    indices: undefined,
  };
}
