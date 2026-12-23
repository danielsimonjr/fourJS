/**
 * Geometry records of a Rhino 3DM object table.
 *
 * Follows openNURBS `ON_Brep::Read`, `ON_Extrusion::Read`, `ON_MeshCache::Read`,
 * `ON_TextDot::Read`, `ON_InstanceRef::Read` and
 * `ON_BinaryArchive::Internal_ConvertObject`. See rhino-archive.ts for its notice.
 */
import {
  TCODE_ANONYMOUS_CHUNK,
  type RhinoArchiveReader,
  type RhinoPoint3,
} from "./rhino-archive.js";
import { readRhinoCurve } from "./rhino-curves.js";
import { rhinoError } from "./rhino-error.js";
import { readRhinoLight, type RhinoLight } from "./rhino-light.js";
import {
  readRhinoMesh,
  readRhinoMeshUserData,
  readRhinoPointCloud,
  rhinoMeshPrimitive,
  type RhinoMeshData,
  type RhinoPrimitive,
} from "./rhino-mesh.js";
import { rhinoSha1 } from "./rhino-sha1.js";
import { decodeRhinoSubD } from "./rhino-subd.js";
import { trimRhinoText } from "./rhino-text.js";

const CLASS_POINT = "c3101a1d-f157-11d3-bfe7-0010830122f0";
const CLASS_POINT_CLOUD = "2488f347-f8fa-11d3-bfec-0010830122f0";
const CLASS_MESH = "4ed7d4e4-e947-11d3-bfe5-0010830122f0";
const CLASS_EXTRUSION = "36f53175-72b8-4d47-bf1f-b4e6fc24f4b9";
const CLASS_SUBD = "f09ba4d9-455b-42c3-ba3b-e6ccacef853b";
const CLASS_TEXT_DOT = "74198302-cdf4-4f95-9609-6d684f22ab37";
const CLASS_LIGHT = "85a08513-f383-11d3-bfe7-0010830122f0";
const CLASS_INSTANCE_REFERENCE = "f9cfb638-b9d4-4340-87e3-c56e7865d96a";
/** ON_Brep, followed by three identifiers from early toolkits. */
const CLASS_BREP = [
  "60b5dbc5-e660-11d3-bfe4-0010830122f0",
  "0705fdef-3e2a-11d4-800e-0010830122f0",
  "2d4cfedb-3e2a-11d4-800e-0010830122f0",
  "f06fc243-a32a-4608-9dd8-a7d2c4ce2a36",
];
/** Rhino 2 annotations that openNURBS converts to other classes. */
const CLASS_V2_TEXT_DOT = "8bd94e19-59e1-11d4-8018-0010830122f0";
const CLASS_V2_ANNOTATION_ARROW = "8bd94e1a-59e1-11d4-8018-0010830122f0";

const USER_DATA_EXTRUSION_MESHES = "a8130a3e-e4f3-4cb0-bb8a-f10a473912d0";
const USER_DATA_SUBD_PROXY = "2868b9cd-28ae-4ea7-8073-bd390b3e97c8";

const DEFAULT_FONT_FACE = "Arial";
const DEFAULT_FONT_HEIGHT = 14;
const MINIMUM_FONT_HEIGHT = 3;

/** Everything one geometry record contributes to an object. */
export interface RhinoGeometry {
  primitives: RhinoPrimitive[];
  textDot?: {
    readonly text: string;
    readonly fontFace: string;
    readonly fontHeight: number;
    readonly point: readonly number[];
  };
  light?: RhinoLight;
  /** Identification from the light itself, which its table record relies on. */
  lightId?: string;
  lightName?: string;
  instance?: {
    readonly definitionId: string;
    readonly transform: readonly number[];
  };
}

/** Loader settings and document context that a geometry record needs. */
export interface RhinoGeometryOptions {
  readonly subdivisionLevel: number;
  readonly castsShadows: boolean;
  /** Tells whether a block definition exists, so that its references can be shown. */
  isDefinition(id: string): boolean;
}

/** One display mesh: `mesh` is missing when it is stored but has no faces. */
interface CachedMesh {
  readonly mesh?: RhinoMeshData;
}

function checkVersion(reader: RhinoArchiveReader): number {
  const { major, minor } = reader.packedVersion();
  if (major !== 1) rhinoError("Unsupported 3DM geometry version.");
  return minor;
}

/** Reads a nested mesh object, or returns undefined for any other class. */
function readMeshObject(reader: RhinoArchiveReader): CachedMesh | undefined {
  let mesh: RhinoMeshData | undefined;
  const isMesh = reader.object(
    (classId) => {
      if (classId !== CLASS_MESH) return false;
      mesh = readRhinoMesh(reader);
      return true;
    },
    (header) => readRhinoMeshUserData(reader, mesh, header),
  );
  return isMesh ? { mesh } : undefined;
}

/** ON_Extrusion::Read(), reduced to the first cached display mesh. */
function readExtrusion(reader: RhinoArchiveReader): CachedMesh | undefined {
  return reader.anonymousChunk(({ major, minor }) => {
    if (major !== 1) rhinoError("Unsupported 3DM extrusion.");
    // Archives before version 60 keep their meshes in user data.
    if (minor < 3) return;
    // Profile curve.
    reader.skipChunk();
    // Path, its interval, up direction, two mitre flags and normals, path
    // domain, transposed flag, profile count and two cap flags.
    reader.skip(48 + 16 + 24 + 2 + 48 + 16 + 1 + 4 + 2);
    return reader.anonymousChunk(() => {
      // Each cached mesh follows a nonzero byte.
      if (reader.u8() === 0) return;
      return reader.anonymousChunk(() => {
        reader.skip(16);
        return readMeshObject(reader);
      });
    });
  });
}

/** ON_V5ExtrusionDisplayMeshCache::Read(): the render mesh, or else the analysis mesh. */
function readExtrusionMeshes(
  reader: RhinoArchiveReader,
): CachedMesh | undefined {
  const render = readMeshObject(reader);
  return render?.mesh ? render : readMeshObject(reader);
}

/** Appends one optional cached mesh per face, unless the face already has one. */
function readFaceMeshes(
  reader: RhinoArchiveReader,
  meshes: (CachedMesh | undefined)[],
): void {
  for (let i = 0; i < meshes.length; i++)
    if (reader.u8() !== 0) {
      if (meshes[i]) reader.skipChunk();
      else meshes[i] = readMeshObject(reader);
    }
}

/** ON_Brep::Read(), reduced to the display mesh stored for each face. */
function readBrep(reader: RhinoArchiveReader): (CachedMesh | undefined)[] {
  const { major, minor } = reader.packedVersion();
  if (major === 2) return readOldBrep(reader, minor);
  if (major !== 3) rhinoError("Unsupported 3DM Brep.");
  // Two curve arrays, surfaces, vertices, edges, trims and loops.
  for (let i = 0; i < 7; i++)
    reader.chunk(TCODE_ANONYMOUS_CHUNK, () => undefined);
  const faces = reader.chunk(TCODE_ANONYMOUS_CHUNK, () => {
    checkVersion(reader);
    return reader.count(20);
  });
  reader.skip(48);
  const meshes: (CachedMesh | undefined)[] = Array.from({ length: faces });
  if (minor >= 1)
    // Render meshes, then analysis meshes.
    for (let i = 0; i < 2; i++)
      reader.chunk(TCODE_ANONYMOUS_CHUNK, () => readFaceMeshes(reader, meshes));
  return meshes;
}

/** ON_Brep::ReadOld200(): the trimmed surfaces of Rhino 2. */
function readOldBrep(
  reader: RhinoArchiveReader,
  minor: number,
): (CachedMesh | undefined)[] {
  const faces = reader.count(1),
    edges = reader.count(1),
    loops = reader.count(1),
    trims = reader.count(1);
  if (!faces || !edges || !loops || !trims) rhinoError("Invalid 3DM Brep.");
  // Solid flag and bounding box.
  reader.skip(4 + 48);
  // One composite curve per trim in parameter space, then one per edge.
  for (let i = 0; i < trims + edges; i++) {
    checkVersion(reader);
    const segments = reader.count(8);
    reader.skip(8 + 48);
    reader.skip(8 * reader.count(8));
    for (let n = 0; n < segments; n++) reader.skipChunk();
  }
  for (let i = 0; i < faces; i++) {
    checkVersion(reader);
    const dimension = reader.count(1),
      rational = reader.i32() !== 0;
    // Both orders, vertex counts, reserved flags and the bounding box.
    reader.skip(16 + 8 + 48);
    for (let n = 0; n < 2; n++) reader.skip(8 * reader.count(8));
    reader.skip(reader.count(8) * 8 * (dimension + (rational ? 1 : 0)));
  }
  for (let i = 0; i < faces; i++) {
    // Index, material, orientation, type and bounding box.
    reader.skip(16 + 48);
    for (let loop = reader.count(44); loop > 0; loop--) {
      // Index, type and bounding box in parameter space.
      reader.skip(8 + 32);
      reader.skip(41 * reader.count(41));
    }
  }
  const meshes: (CachedMesh | undefined)[] = Array.from({ length: faces });
  readFaceMeshes(reader, meshes);
  if (minor >= 1) readFaceMeshes(reader, meshes);
  return meshes;
}

/**
 * ON_SubDMeshProxyUserData: archives that predate SubD objects store one as a
 * mesh that carries it. Fingerprints tell whether that mesh was edited since.
 */
function readSubDProxy(
  reader: RhinoArchiveReader,
  mesh: RhinoMeshData,
  fingerprints: () => readonly Uint8Array[],
  subdivisionLevel: number,
): { primitive?: RhinoPrimitive } | undefined {
  return reader.anonymousChunk(({ major }) => {
    if (major !== 1) rhinoError("Unsupported 3DM SubD proxy.");
    if (!reader.bool()) return;
    const matches = reader.lookAhead(() => {
      if (reader.u8() === 0) return false;
      reader.chunk(TCODE_ANONYMOUS_CHUNK, () => undefined);
      const faces = reader.u32(),
        vertices = reader.u32();
      if (
        faces !== mesh.faces.length / 4 ||
        vertices !== mesh.positions.length / 3
      )
        return false;
      return fingerprints().every((digest) => {
        const expected = reader.anonymousChunk(() => reader.take(20));
        return digest.every((b, i) => b === expected[i]);
      });
    });
    return matches
      ? { primitive: readSubD(reader, subdivisionLevel) }
      : undefined;
  });
}

/** Returns a function that hashes the faces and vertices of a mesh once. */
function meshFingerprints(mesh: RhinoMeshData): () => readonly Uint8Array[] {
  let digests: readonly Uint8Array[] | undefined;
  return () =>
    (digests ??= [mesh.faces, mesh.positions].map(
      ({ buffer, byteOffset, byteLength }) =>
        rhinoSha1(new Uint8Array(buffer, byteOffset, byteLength)),
    ));
}

function readSubD(
  reader: RhinoArchiveReader,
  subdivisionLevel: number,
): RhinoPrimitive | undefined {
  const mesh = decodeRhinoSubD(
    reader,
    subdivisionLevel,
    (bytes) => reader.reserve(bytes),
    () => reader.remaining(),
  );
  if (!mesh) return;
  const { positions, normals, uvs, colors, indices } = mesh;
  return { mode: "triangles", positions, normals, uvs, colors, indices };
}

function textDot(
  reader: RhinoArchiveReader,
  text: string,
  fontFace: string,
  fontHeight: number,
  point: RhinoPoint3,
): RhinoGeometry["textDot"] {
  if (!point.every(Number.isFinite)) rhinoError("Invalid 3DM text dot.");
  reader.reserve(4 * 8 + 4 + 2 * (text.length + fontFace.length));
  return { text, fontFace, fontHeight, point };
}

/** ON_TextDot::Read() */
function readTextDot(reader: RhinoArchiveReader): RhinoGeometry["textDot"] {
  checkVersion(reader);
  const point = reader.point(),
    height = reader.i32(),
    text = reader.string(),
    fontFace = trimRhinoText(reader.string()) || DEFAULT_FONT_FACE;
  return textDot(
    reader,
    text,
    fontFace,
    height >= MINIMUM_FONT_HEIGHT ? height : DEFAULT_FONT_HEIGHT,
    point,
  );
}

/** ON_InstanceRef::Read(), whose matrix is stored by rows. */
function readInstance(
  reader: RhinoArchiveReader,
  options: RhinoGeometryOptions,
): RhinoGeometry["instance"] {
  checkVersion(reader);
  const definitionId = reader.uuid();
  if (!options.isDefinition(definitionId)) return;
  reader.reserve(16 * 8);
  const rows = reader.f64Array(16);
  // Placements have always been exposed in single precision.
  const transform = rows.map((_, i) =>
    Math.fround(rows[(i % 4) * 4 + (i >> 2)]),
  );
  if (!transform.every(Number.isFinite))
    rhinoError("Invalid 3DM block transform.");
  return { definitionId, transform };
}

/** Converts points to single precision, which must keep them finite. */
function finitePositions(...points: RhinoPoint3[]): Float32Array {
  const positions = Float32Array.from(points.flat());
  if (!positions.every(Number.isFinite)) rhinoError("Invalid 3DM point.");
  return positions;
}

function readPoint(reader: RhinoArchiveReader): RhinoPrimitive {
  checkVersion(reader);
  reader.reserve(12);
  return { mode: "points", positions: finitePositions(reader.point()) };
}

/**
 * Reads the class record of one object. Classes without a display form leave
 * the result empty, and their record is skipped.
 */
export function readRhinoGeometry(
  reader: RhinoArchiveReader,
  options: RhinoGeometryOptions,
): RhinoGeometry {
  const result: RhinoGeometry = { primitives: [] };
  let mesh: RhinoMeshData | undefined,
    cached: CachedMesh | undefined,
    proxy: ReturnType<typeof readSubDProxy>,
    fingerprints: ReturnType<typeof meshFingerprints> | undefined,
    extrusion = false;
  const add = (primitive: RhinoPrimitive | undefined) => {
    if (primitive) result.primitives.push(primitive);
  };
  reader.object(
    (classId) => {
      if (classId === CLASS_MESH) mesh = readRhinoMesh(reader);
      else if (classId === CLASS_POINT) add(readPoint(reader));
      else if (classId === CLASS_POINT_CLOUD) add(readRhinoPointCloud(reader));
      else if (classId === CLASS_EXTRUSION) {
        extrusion = true;
        cached = readExtrusion(reader);
      } else if (CLASS_BREP.includes(classId)) {
        for (const face of readBrep(reader))
          if (face?.mesh) add(rhinoMeshPrimitive(face.mesh));
      } else if (classId === CLASS_SUBD)
        add(readSubD(reader, options.subdivisionLevel));
      else if (classId === CLASS_TEXT_DOT) result.textDot = readTextDot(reader);
      else if (classId === CLASS_INSTANCE_REFERENCE)
        result.instance = readInstance(reader, options);
      else if (classId === CLASS_LIGHT) {
        const { id, name, light } = readRhinoLight(
          reader,
          options.castsShadows,
        );
        result.light = light;
        result.lightId = id;
        result.lightName = name;
      } else if (classId === CLASS_V2_TEXT_DOT) {
        checkVersion(reader);
        const point = reader.point();
        result.textDot = textDot(
          reader,
          reader.string(),
          DEFAULT_FONT_FACE,
          DEFAULT_FONT_HEIGHT,
          point,
        );
      } else if (classId === CLASS_V2_ANNOTATION_ARROW) {
        checkVersion(reader);
        reader.reserve(2 * 12 + 8);
        const positions = finitePositions(reader.point(), reader.point());
        add({ mode: "lines", positions, indices: Uint32Array.of(0, 1) });
      } else if (
        !readRhinoCurve(reader, classId, (positions, indices) =>
          add({ mode: "lines", positions, indices }),
        )
      )
        result.primitives = [];
    },
    (header) => {
      if (extrusion && header.classId === USER_DATA_EXTRUSION_MESHES)
        cached ??= readExtrusionMeshes(reader);
      else if (mesh && header.classId === USER_DATA_SUBD_PROXY)
        proxy ??= readSubDProxy(
          reader,
          mesh,
          // One mesh can carry many proxies that do not match it.
          (fingerprints ??= meshFingerprints(mesh)),
          options.subdivisionLevel,
        );
      else readRhinoMeshUserData(reader, mesh, header);
    },
  );
  if (proxy) add(proxy.primitive);
  else if (mesh) add(rhinoMeshPrimitive(mesh));
  if (cached?.mesh) add(rhinoMeshPrimitive(cached.mesh));
  return result;
}
