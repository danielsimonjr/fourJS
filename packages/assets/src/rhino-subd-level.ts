/**
 * Flat storage and topology walks for one level of an openNURBS SubD.
 *
 * The sector walk and the component rules follow ON_SubDSectorIterator and
 * ON_SubDimple in openNURBS 8. Copyright (c) 1993-2026 Robert McNeel &
 * Associates. All rights reserved. openNURBS, Rhinoceros, and Rhino3D are
 * registered trademarks of Robert McNeel & Associates. The original is provided
 * "as is" without express or implied warranty. See http://www.opennurbs.org.
 */

/** ON_SubDVertexTag. Zero marks an unset tag. */
export const VERTEX_SMOOTH = 1;
export const VERTEX_CREASE = 2;
export const VERTEX_CORNER = 3;
export const VERTEX_DART = 4;

/** ON_SubDEdgeTag. SmoothX joins two tagged vertices. Zero marks an unset tag. */
export const EDGE_SMOOTH = 1;
export const EDGE_CREASE = 2;
export const EDGE_SMOOTH_X = 4;

/** Marks an edge that is missing from the face being searched. */
const NONE = 0xffffffff;

/** Lists stored back to back. List i spans items[start[i]] up to items[start[i + 1]]. */
export interface SubDLists {
  readonly start: Uint32Array;
  readonly items: Uint32Array;
}

/** Subdivision points stored by archives older than version 7. NaN marks a missing point. */
export interface SubDSavedPoints {
  readonly vertices: Float64Array;
  readonly edges: Float64Array;
  readonly faces: Float64Array;
}

/**
 * Components in archive order, which is also increasing id order. List order is
 * significant because it fixes the order of floating-point sums.
 */
export interface SubDLevel {
  readonly points: Float64Array;
  readonly vertexTags: Uint8Array;
  /** Edge indices around each vertex. */
  readonly vertexEdges: SubDLists;
  /** Face indices around each vertex. */
  readonly vertexFaces: SubDLists;
  /** Start and end vertex of each edge. */
  readonly edgeVertices: Uint32Array;
  readonly edgeTags: Uint8Array;
  /** Sector coefficient at each end of each edge. */
  readonly coefficients: Float64Array;
  /** Sharpness at each end of each edge. Zero when the edge is not sharp. */
  readonly sharpness: Float32Array;
  /** Twice the face index, plus one when the face uses the edge backwards. */
  readonly edgeFaces: SubDLists;
  /** Twice the edge index, plus one when the face uses the edge backwards. */
  readonly faceEdges: SubDLists;
  readonly saved?: SubDSavedPoints;
}

/** Whether an edge tag is smooth, including one next to a crease at both ends. */
export function isSmoothEdge(tag: number): boolean {
  return tag === EDGE_SMOOTH || tag === EDGE_SMOOTH_X;
}

/** Returns how many faces meet at an edge. */
export function edgeFaceCount(level: SubDLevel, edge: number): number {
  return level.edgeFaces.start[edge + 1] - level.edgeFaces.start[edge];
}

/** Returns the vertex where corner `at` of the flat face edge list starts. */
export function cornerVertex(level: SubDLevel, at: number): number {
  // A packed edge reference has the layout of an index into edgeVertices.
  return level.edgeVertices[level.faceEdges.items[at]];
}

/**
 * Finds where each edge appears in its first two faces. Entry 2 * edge + i is
 * the position within the face, not within the flat list.
 */
export function edgeCorners(level: SubDLevel): Uint32Array {
  const corners = new Uint32Array(level.edgeVertices.length).fill(NONE);
  const { start, items } = level.faceEdges;
  const { start: faceStart, items: faces } = level.edgeFaces;
  for (let face = 0; face + 1 < start.length; face++)
    // Going backwards leaves the first use when a face repeats an edge.
    for (let at = start[face + 1] - 1; at >= start[face]; at--) {
      const edge = items[at] >>> 1,
        first = faceStart[edge],
        count = Math.min(2, faceStart[edge + 1] - first);
      for (let i = 0; i < count; i++)
        if (faces[first + i] >>> 1 === face)
          corners[2 * edge + i] = at - start[face];
    }
  return corners;
}

/** ON_SubDSectorIterator: visits the faces around a vertex between two creases. */
export class SubDSectorWalk {
  /** Current face, or -1 after the walk stops. */
  face = -1;
  /** Edges beside the current face, as edge * 2 + end at the center, or -1. */
  readonly sides: [number, number] = [-1, -1];
  /** How many times the walk has been asked to cross an edge. */
  steps = 0;
  readonly #level: SubDLevel;
  readonly #corners: Uint32Array;
  #center = 0;
  #reversed = 0;

  constructor(level: SubDLevel, corners: Uint32Array) {
    this.#level = level;
    this.#corners = corners;
  }

  /** Starts at one corner of a face. Returns false if its two edges do not meet. */
  begin(face: number, corner: number): boolean {
    const { edgeVertices, faceEdges } = this.#level;
    const first = faceEdges.start[face],
      count = faceEdges.start[face + 1] - first;
    const leaving = faceEdges.items[first + corner],
      entering = faceEdges.items[first + ((corner + count - 1) % count)] ^ 1;
    this.#center = edgeVertices[leaving];
    if (this.#center !== edgeVertices[entering]) return false;
    this.face = face;
    this.sides[0] = leaving;
    this.sides[1] = entering;
    this.#reversed = 0;
    return true;
  }

  #atCenter(edge: number): number {
    const { edgeVertices } = this.#level;
    if (edgeVertices[2 * edge] === this.#center) return 2 * edge;
    if (edgeVertices[2 * edge + 1] === this.#center) return 2 * edge + 1;
    return -1;
  }

  #stop(): false {
    this.face = -1;
    this.sides[0] = -1;
    return false;
  }

  /** Crosses the edge on side 1 (next) or 0 (previous). Returns false at a crease or damaged edge. */
  step(side: 0 | 1): boolean {
    const { edgeTags, edgeFaces, faceEdges } = this.#level;
    this.steps++;
    if (this.sides[side] < 0) return this.#stop();
    const edge = this.sides[side] >>> 1;
    if (
      edgeFaceCount(this.#level, edge) !== 2 ||
      edgeTags[edge] === EDGE_CREASE
    ) {
      this.sides[1 - side] = this.sides[side];
      this.sides[side] = -1;
      this.face = -1;
      return false;
    }
    const at = edgeFaces.start[edge];
    let i = 0;
    if (edgeFaces.items[at] >>> 1 !== this.face) {
      if (edgeFaces.items[at + 1] >>> 1 !== this.face) return this.#stop();
      i = 1;
    }
    const from = edgeFaces.items[at + i],
      to = edgeFaces.items[at + 1 - i];
    let corner = this.#corners[2 * edge + 1 - i];
    if (corner === NONE) return this.#stop();
    this.face = to >>> 1;
    if ((from & 1) === (to & 1)) this.#reversed ^= 1;
    const back = 1 - side;
    this.sides[back] = this.#atCenter(edge);
    const first = faceEdges.start[this.face],
      count = faceEdges.start[this.face + 1] - first;
    corner = (corner + (back === this.#reversed ? count - 1 : 1)) % count;
    this.sides[side] = this.#atCenter(faceEdges.items[first + corner] >>> 1);
    if (this.sides[0] < 0 || this.sides[1] < 0) return this.#stop();
    return true;
  }

  /** IncrementToCrease(-1): moves to the face that follows a crease. Returns false if there is none. */
  rewind(): boolean {
    const { start } = this.#level.vertexEdges;
    const limit = start[this.#center + 1] - start[this.#center],
      first = this.face;
    for (let i = 0; i < limit; i++) {
      const edge = this.sides[0] >>> 1;
      if (
        edgeFaceCount(this.#level, edge) !== 2 ||
        this.#level.edgeTags[edge] === EDGE_CREASE
      )
        return true;
      if (!this.step(0) || this.face === first) return false;
    }
    return false;
  }
}
