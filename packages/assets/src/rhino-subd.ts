/**
 * Decoder for ON_SubD class data in 3DM archives.
 *
 * The record layout follows ON_SubDimple::Read and the component Read functions
 * in openNURBS 8. Copyright (c) 1993-2026 Robert McNeel & Associates. All
 * rights reserved. openNURBS, Rhinoceros, and Rhino3D are registered trademarks
 * of Robert McNeel & Associates. The original is provided "as is" without
 * express or implied warranty. See http://www.opennurbs.org.
 */
import type { RhinoArchiveReader } from "./rhino-archive.js";
import { rhinoError } from "./rhino-error.js";
import {
  isSmoothEdge,
  type SubDLevel,
  type SubDLists,
} from "./rhino-subd-level.js";
import { subdControlNetMesh, type RhinoSubDMesh } from "./rhino-subd-mesh.js";
import { refineSubD, subdSharpness } from "./rhino-subd-refine.js";

export type { RhinoSubDMesh } from "./rhino-subd-mesh.js";

/** Marks the end of the optional fields of a component. */
const END = 255;
/** Precedes an optional field stored as an anonymous chunk. */
const CHUNK = 254;
/** ON_SubDVertex::MaximumEdgeCount, which also limits face counts and face edges. */
const MAXIMUM_LINKS = 0xfff0;
/** ON_UNSET_VALUE, a finite number that openNURBS does not accept as a coordinate. */
const UNSET = 1.23432101234321e308;

const VERTEX_TAGS = 4;
/** Fewest bytes that a component record can use. */
const VERTEX_BYTES = 46;
const EDGE_BYTES = 53;
const FACE_BYTES = 24;

function invalid(): never {
  rhinoError("Invalid 3DM SubD.");
}

/** Reads the size of the next optional field: absent (0), the expected size, or END. */
function fieldSize(reader: RhinoArchiveReader, expected: number): number {
  const size = reader.u8();
  if (size !== 0 && size !== expected && size !== END) invalid();
  return size;
}

/** Skips optional fields of known sizes. Returns true if the component ended among them. */
function skipFields(
  reader: RhinoArchiveReader,
  sizes: readonly number[],
): boolean {
  for (const expected of sizes) {
    const size = fieldSize(reader, expected);
    if (size === END) return true;
    reader.skip(size);
  }
  return false;
}

/** Skips fields added by later versions. */
function finishFields(reader: RhinoArchiveReader): void {
  for (;;) {
    const size = reader.u8();
    if (size === END) return;
    if (size === CHUNK) reader.anonymousChunk(() => undefined);
    else reader.skip(size);
  }
}

/** Ends a component, whose archives before version 7 have a zero byte here. */
function finish(reader: RhinoArchiveReader): void {
  if (reader.archiveVersion >= 70) finishFields(reader);
  else if (reader.u8() !== 0) invalid();
}

/** Reads the common header and stores any saved subdivision point. */
function readBase(
  reader: RhinoArchiveReader,
  archiveId: number,
  index: number,
  levelIndex: number,
  saved: Float64Array | undefined,
): void {
  if (reader.u32() !== archiveId) invalid();
  // Skip the id, because archive order is id order.
  reader.skip(4);
  if (reader.u16() !== levelIndex) invalid();
  if (reader.archiveVersion >= 70) {
    // Displacement, group and symmetry references.
    if (!skipFields(reader, [24, 4, 5])) finishFields(reader);
    return;
  }
  const flag = reader.u8();
  if (flag !== 0) {
    const point = reader.point();
    if (
      flag === 4 &&
      saved &&
      point.every((x) => Number.isFinite(x) && Math.abs(x) !== UNSET)
    )
      saved.set(point, 3 * index);
  }
  if (reader.u8() !== 0) reader.skip(24);
}

/** Collects one list of component references per component. */
class ListBuilder {
  readonly #start: Uint32Array;
  readonly #items: number[] = [];
  readonly #first: number;
  readonly #end: number;
  #count = 0;

  /** References must be archive ids from `first` up to but not including `end`. */
  constructor(lists: number, first: number, end: number) {
    this.#start = new Uint32Array(lists + 1);
    this.#first = first;
    this.#end = end;
  }

  /** Reads one component reference with its direction bit. */
  reference(reader: RhinoArchiveReader): number {
    const id = reader.u32(),
      flags = reader.u8();
    if (id < this.#first || id >= this.#end)
      rhinoError("Invalid 3DM SubD component reference.");
    return 2 * (id - this.#first) + (flags & 1);
  }

  /**
   * Reads a counted list. Edges keep or drop their direction bits. Faces have no
   * direction at a vertex, so "none" refuses one.
   */
  add(
    reader: RhinoArchiveReader,
    count: number,
    direction: "keep" | "drop" | "none",
  ): void {
    if (reader.u16() !== count) invalid();
    for (let i = 0; i < count; i++) {
      const item = this.reference(reader);
      if (direction === "none" && item & 1) invalid();
      this.#items.push(direction === "keep" ? item : item >>> 1);
    }
    this.#start[++this.#count] = this.#items.length;
  }

  finish(): SubDLists {
    return { start: this.#start, items: Uint32Array.from(this.#items) };
  }
}

function linkCount(reader: RhinoArchiveReader): number {
  const count = reader.u16();
  if (count > MAXIMUM_LINKS) invalid();
  return count;
}

/** Skips the surface points that older versions stored and never used. */
function skipSurfacePoints(reader: RhinoArchiveReader, faces: number): void {
  if (reader.u8() === 0) return;
  const count = reader.u32();
  if (count === 0 || count > faces) invalid();
  reader.skip(count * 101);
}

function skipTexturePoints(reader: RhinoArchiveReader, edges: number): void {
  const size = fieldSize(reader, 4);
  if (size === END) return;
  if (size !== 0) {
    if (reader.u32() !== Math.floor(edges / 10)) invalid();
    for (let left = edges; left > 0; left -= 10) {
      const bytes = 24 * Math.min(left, 10);
      if (reader.u8() !== bytes) invalid();
      reader.skip(bytes);
    }
  }
  finishFields(reader);
}

/**
 * Refuses a level whose lists disagree with each other. Rhino always writes both
 * directions of each link, and refinement relies on them.
 */
function checkTopology(level: SubDLevel): void {
  const { edgeVertices, vertexEdges, vertexFaces, edgeFaces, faceEdges } =
    level;
  const damaged = (): never => rhinoError("Inconsistent 3DM SubD topology.");
  if (
    vertexEdges.items.length !== edgeVertices.length ||
    vertexFaces.items.length !== faceEdges.items.length ||
    edgeFaces.items.length !== faceEdges.items.length
  )
    damaged();
  // Each edge must be listed once at each of its two ends.
  const ends = new Uint8Array(edgeVertices.length);
  for (let vertex = 0; vertex + 1 < vertexEdges.start.length; vertex++)
    for (
      let at = vertexEdges.start[vertex];
      at < vertexEdges.start[vertex + 1];
      at++
    ) {
      const edge = vertexEdges.items[at],
        end = edgeVertices[2 * edge] === vertex ? 2 * edge : 2 * edge + 1;
      if (edgeVertices[end] !== vertex || ends[end]++ > 0) damaged();
    }
  // Faces are compared through sorted lists of their uses.
  const faceCount = faceEdges.start.length - 1;
  const edgeUses = new Float64Array(faceEdges.items.length),
    vertexUses = new Float64Array(faceEdges.items.length);
  for (let face = 0; face < faceCount; face++) {
    const first = faceEdges.start[face],
      end = faceEdges.start[face + 1];
    for (let at = first; at < end; at++) {
      const item = faceEdges.items[at],
        next = faceEdges.items[at + 1 < end ? at + 1 : first];
      if (edgeVertices[item ^ 1] !== edgeVertices[next]) damaged();
      edgeUses[at] = item * faceCount + face;
      vertexUses[at] = edgeVertices[item] * faceCount + face;
    }
  }
  const matches = (
    uses: Float64Array,
    { start, items }: SubDLists,
    key: (owner: number, item: number) => number,
  ) => {
    const listed = new Float64Array(items.length);
    for (let owner = 0; owner + 1 < start.length; owner++)
      for (let at = start[owner]; at < start[owner + 1]; at++)
        listed[at] = key(owner, items[at]);
    listed.sort();
    uses.sort();
    return uses.every((use, i) => use === listed[i]);
  };
  if (
    !matches(
      edgeUses,
      edgeFaces,
      (edge, item) => (2 * edge + (item & 1)) * faceCount + (item >>> 1),
    ) ||
    !matches(
      vertexUses,
      vertexFaces,
      (vertex, face) => vertex * faceCount + face,
    )
  )
    damaged();
}

function readLevel(reader: RhinoArchiveReader, levelIndex: number): SubDLevel {
  return reader.anonymousChunk(({ major, minor }) => {
    if (major !== 1 || minor < 1 || reader.u16() !== levelIndex) invalid();
    // Subdivision type and the control net bounding box.
    reader.skip(3 + 48);
    const firstVertex = reader.u32(),
      firstEdge = reader.u32(),
      firstFace = reader.u32(),
      end = reader.u32();
    if (
      firstVertex !== 1 ||
      firstEdge < firstVertex ||
      firstFace < firstEdge ||
      end < firstFace
    )
      invalid();
    const vertexCount = firstEdge - firstVertex,
      edgeCount = firstFace - firstEdge,
      faceCount = end - firstFace;
    if (
      vertexCount * VERTEX_BYTES +
        edgeCount * EDGE_BYTES +
        faceCount * FACE_BYTES >
      reader.available
    )
      rhinoError("3DM SubD component count exceeds its data.");
    const saved =
      reader.archiveVersion < 70
        ? {
            vertices: new Float64Array(3 * vertexCount).fill(NaN),
            edges: new Float64Array(3 * edgeCount).fill(NaN),
            faces: new Float64Array(3 * faceCount).fill(NaN),
          }
        : undefined;

    const points = new Float64Array(3 * vertexCount),
      vertexTags = new Uint8Array(vertexCount),
      vertexEdges = new ListBuilder(vertexCount, firstEdge, firstFace),
      vertexFaces = new ListBuilder(vertexCount, firstFace, end);
    for (let i = 0; i < vertexCount; i++) {
      readBase(reader, firstVertex + i, i, levelIndex, saved?.vertices);
      vertexTags[i] = reader.u8();
      if (vertexTags[i] > VERTEX_TAGS) invalid();
      points.set(reader.point(), 3 * i);
      const edges = linkCount(reader),
        faces = linkCount(reader);
      skipSurfacePoints(reader, faces);
      vertexEdges.add(reader, edges, "drop");
      vertexFaces.add(reader, faces, "none");
      finish(reader);
    }

    const edgeVertices = new Uint32Array(2 * edgeCount),
      edgeTags = new Uint8Array(edgeCount),
      coefficients = new Float64Array(2 * edgeCount),
      sharpness = new Float32Array(2 * edgeCount),
      ends = new ListBuilder(0, firstVertex, firstEdge),
      edgeFaces = new ListBuilder(edgeCount, firstFace, end);
    for (let i = 0; i < edgeCount; i++) {
      readBase(reader, firstEdge + i, i, levelIndex, saved?.edges);
      const tag = (edgeTags[i] = reader.u8());
      if (tag !== 0 && tag !== 2 && !isSmoothEdge(tag)) invalid();
      const faces = linkCount(reader);
      coefficients[2 * i] = reader.f64();
      coefficients[2 * i + 1] = reader.f64();
      const startSharpness = reader.f64();
      if (reader.u16() !== 2) invalid();
      edgeVertices[2 * i] = ends.reference(reader) >>> 1;
      edgeVertices[2 * i + 1] = ends.reference(reader) >>> 1;
      edgeFaces.add(reader, faces, "keep");
      if (reader.archiveVersion >= 80) {
        // Version 7 writes a start sharpness that openNURBS does not apply.
        const size = reader.u8();
        if (size === END) continue;
        if (size !== 8) invalid();
        const endSharpness = reader.f64();
        if (isSmoothEdge(tag))
          sharpness.set(subdSharpness(startSharpness, endSharpness), 2 * i);
      }
      finish(reader);
    }

    const faceEdges = new ListBuilder(faceCount, firstEdge, firstFace);
    for (let i = 0; i < faceCount; i++) {
      readBase(reader, firstFace + i, i, levelIndex, saved?.faces);
      // Level zero face id and an obsolete parent id.
      reader.skip(8);
      const edges = linkCount(reader);
      faceEdges.add(reader, edges, "keep");
      if (reader.archiveVersion < 70) finish(reader);
      // Packing rectangle, material, color and pack id.
      else if (!skipFields(reader, [34, 4, 4, 4]))
        skipTexturePoints(reader, edges);
    }
    // A flag for cached meshes, which no version writes.
    reader.u8();
    return {
      points,
      vertexTags,
      vertexEdges: vertexEdges.finish(),
      vertexFaces: vertexFaces.finish(),
      edgeVertices,
      edgeTags,
      coefficients,
      sharpness,
      edgeFaces: edgeFaces.finish(),
      faceEdges: faceEdges.finish(),
      saved,
    };
  });
}

/** Reads the most refined stored level, which is the one Rhino displays. */
function readActiveLevel(reader: RhinoArchiveReader): SubDLevel | undefined {
  const flag = reader.u8();
  if (flag === 0) return;
  if (flag !== 1) invalid();
  return reader.anonymousChunk(({ major }) => {
    if (major !== 1) invalid();
    const count = reader.u32();
    // Obsolete maximum ids and bounding box.
    reader.skip(12 + 48);
    let level: SubDLevel | undefined;
    for (let i = 0; i < count; i++) level = readLevel(reader, i);
    // Texture mapping, symmetry and face packing follow and do not affect the mesh.
    return level;
  });
}

/**
 * Counts triangles from the face corners of the authored cage and refuses
 * refinement that cannot fit the remaining budget. Returns false without faces.
 */
function fitsBudget(
  level: SubDLevel,
  subdivisionLevel: number,
  remaining: number,
): boolean {
  // One quad per original face corner after the first Catmull-Clark step, then
  // four per quad. At level zero an n-gon can fan into n triangles. Each fully
  // split triangle stores three positions, three normals and three indices.
  const trianglesPerCorner =
    subdivisionLevel === 0 ? 1 : 2 * 4 ** (subdivisionLevel - 1);
  const bytesPerTriangle = 3 * (3 + 3 + 1) * Float32Array.BYTES_PER_ELEMENT;
  const maximumCorners = Math.floor(
    remaining / (bytesPerTriangle * trianglesPerCorner),
  );
  const { start } = level.faceEdges;
  for (let face = 1; face < start.length; face++) {
    if (start[face] - start[face - 1] < 3) rhinoError("Invalid 3DM SubD face.");
    if (start[face] > maximumCorners)
      rhinoError("3DM SubD refinement exceeds maximumDecodedBytes.");
  }
  if (start.length < 2) return false;
  // Edges without faces also split, so bound the vertices they add to the output.
  if (24 * level.edgeTags.length * (2 ** subdivisionLevel - 1) > remaining)
    rhinoError("3DM SubD refinement exceeds maximumDecodedBytes.");
  return true;
}

/**
 * Decodes the display mesh of a SubD whose class data starts at the reader.
 * Level zero shows the control cage, and each further level applies one global
 * Catmull-Clark step. Returns undefined when there is nothing to display.
 */
export function decodeRhinoSubD(
  reader: RhinoArchiveReader,
  subdivisionLevel: number,
  reserve: (bytes: number) => void,
  remaining: () => number,
): RhinoSubDMesh | undefined {
  let level = readActiveLevel(reader);
  if (!level || !fitsBudget(level, subdivisionLevel, remaining())) return;
  checkTopology(level);
  for (let i = 0; i < subdivisionLevel; i++) level = refineSubD(level);
  return subdControlNetMesh(level, reserve);
}
