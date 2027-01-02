import {
  BufferGeometry as NativeGeometry,
  mergeVertices,
} from "@fourjs/geometry";
import { BufferGeometry } from "../../geometry.js";
import {
  MAX_FLAG,
  TRI_INDEX,
  intersectionRayTriangle,
  tidy,
  triangleInsideSphere,
  type SculptVec3,
} from "./SculptorUtils.js";

/**
 * Editable triangle-mesh topology and spatial query structure backing
 * `SculptorTools` and `Sculptor`, initialized from compat or native geometry.
 */
export class SculptorMesh {
  #nbVertices = 0;
  #nbFaces = 0;
  #vertices = new Float32Array(0);
  #normals = new Float32Array(0);
  #faces = new Uint32Array(0);
  #triangles = new Uint32Array(0);
  #faceNormals = new Float32Array(0);
  #faceCenters = new Float32Array(0);
  #faceBoxes = new Float32Array(0);
  #faceLeaf = new Int32Array(0);
  #facePosInLeaf = new Int32Array(0);
  #verticesTagFlags = new Int32Array(0);
  #verticesSculptFlags = new Int32Array(0);
  #facesTagFlags = new Int32Array(0);
  #verticesOnEdge = new Uint8Array(0);
  #vertRingVert: number[][] = [];
  #vertRingFace: number[][] = [];
  #tagFlag = 1;
  #sculptFlag = 1;
  #topologyVersion = 0;

  /** Populates welded triangle arrays and adjacency rings from a geometry. */
  initFromGeometry(source: BufferGeometry | NativeGeometry): this {
    const raw = source instanceof BufferGeometry ? source.native : source;
    const temp = new NativeGeometry({
      positions: raw.positions.slice(),
      indices: raw.indices?.slice(),
    });
    const welded = mergeVertices(temp, 0);
    temp.dispose();
    try {
      const positions = welded.positions;
      // mergeVertices returns indexed geometry.
      const indices = welded.indices as NonNullable<typeof welded.indices>;
      this.#nbVertices = welded.vertexCount;
      this.#nbFaces = Math.floor(indices.length / 3);
      this.#vertices = positions.slice();
      this.#normals = new Float32Array(this.#nbVertices * 3);
      this.#triangles = new Uint32Array(this.#nbFaces * 3);
      this.#faces = new Uint32Array(this.#nbFaces * 4);
      for (let f = 0; f < this.#nbFaces; f++) {
        const a = indices[f * 3];
        const b = indices[f * 3 + 1];
        const c = indices[f * 3 + 2];
        this.#triangles[f * 3] = a;
        this.#triangles[f * 3 + 1] = b;
        this.#triangles[f * 3 + 2] = c;
        this.#faces[f * 4] = a;
        this.#faces[f * 4 + 1] = b;
        this.#faces[f * 4 + 2] = c;
        this.#faces[f * 4 + 3] = TRI_INDEX;
      }
      this.#allocateAuxiliary();
      this.updateTopology();
    } finally {
      welded.dispose();
    }
    return this;
  }

  #allocateAuxiliary(): void {
    this.#faceNormals = new Float32Array(this.#nbFaces * 3);
    this.#faceCenters = new Float32Array(this.#nbFaces * 3);
    this.#faceBoxes = new Float32Array(this.#nbFaces * 6);
    this.#faceLeaf = new Int32Array(this.#nbFaces);
    this.#facePosInLeaf = new Int32Array(this.#nbFaces);
    this.#verticesTagFlags = new Int32Array(this.#nbVertices);
    this.#verticesSculptFlags = new Int32Array(this.#nbVertices);
    this.#facesTagFlags = new Int32Array(this.#nbFaces);
    this.#verticesOnEdge = new Uint8Array(this.#nbVertices);
  }

  getNbVertices(): number {
    return this.#nbVertices;
  }
  getNbFaces(): number {
    return this.#nbFaces;
  }
  getNbTriangles(): number {
    return this.#nbFaces;
  }
  getVertices(): Float32Array {
    return this.#vertices;
  }
  getNormals(): Float32Array {
    return this.#normals;
  }
  getRenderNormals(): Float32Array {
    return this.#normals;
  }
  getFaces(): Uint32Array {
    return this.#faces;
  }
  getTriangles(): Uint32Array {
    return this.#triangles;
  }
  getFaceNormals(): Float32Array {
    return this.#faceNormals;
  }
  getFaceCenters(): Float32Array {
    return this.#faceCenters;
  }
  getFaceBoxes(): Float32Array {
    return this.#faceBoxes;
  }
  getFaceLeaf(): Int32Array {
    return this.#faceLeaf;
  }
  getFacePosInLeaf(): Int32Array {
    return this.#facePosInLeaf;
  }
  getVerticesTagFlags(): Int32Array {
    return this.#verticesTagFlags;
  }
  getVerticesSculptFlags(): Int32Array {
    return this.#verticesSculptFlags;
  }
  getFacesTagFlags(): Int32Array {
    return this.#facesTagFlags;
  }
  getVerticesOnEdge(): Uint8Array {
    return this.#verticesOnEdge;
  }
  getTopologyVersion(): number {
    return this.#topologyVersion;
  }
  getSculptFlag(): number {
    return this.#sculptFlag;
  }

  nextTagFlag(): number {
    if (this.#tagFlag >= MAX_FLAG) {
      this.#tagFlag = 1;
      this.#verticesTagFlags.fill(0);
      this.#facesTagFlags.fill(0);
    }
    return ++this.#tagFlag;
  }

  nextSculptFlag(): number {
    if (this.#sculptFlag >= MAX_FLAG) {
      this.#sculptFlag = 1;
      this.#verticesSculptFlags.fill(0);
    }
    return ++this.#sculptFlag;
  }

  markTopologyChanged(): void {
    this.#topologyVersion++;
  }

  addNbVertice(count: number): void {
    this.#nbVertices += count;
  }

  addNbFace(count: number): void {
    this.#nbFaces += count;
  }

  expandsVertices(extra: number): void {
    if (extra <= 0) return;
    const nextCap = this.#nbVertices + extra;
    const growFloat = (src: Float32Array, stride: number) => {
      const dst = new Float32Array(nextCap * stride);
      dst.set(src.subarray(0, this.#nbVertices * stride));
      return dst;
    };
    this.#vertices = growFloat(this.#vertices, 3);
    this.#normals = growFloat(this.#normals, 3);
    const nextTag = new Int32Array(nextCap);
    nextTag.set(this.#verticesTagFlags.subarray(0, this.#nbVertices));
    this.#verticesTagFlags = nextTag;
    const nextSculpt = new Int32Array(nextCap);
    nextSculpt.set(this.#verticesSculptFlags.subarray(0, this.#nbVertices));
    this.#verticesSculptFlags = nextSculpt;
    const nextEdge = new Uint8Array(nextCap);
    nextEdge.set(this.#verticesOnEdge.subarray(0, this.#nbVertices));
    this.#verticesOnEdge = nextEdge;
  }

  expandsFaces(extra: number): void {
    if (extra <= 0) return;
    const nextCap = this.#nbFaces + extra;
    const nextFaces = new Uint32Array(nextCap * 4);
    nextFaces.set(this.#faces.subarray(0, this.#nbFaces * 4));
    this.#faces = nextFaces;
    const nextTris = new Uint32Array(nextCap * 3);
    nextTris.set(this.#triangles.subarray(0, this.#nbFaces * 3));
    this.#triangles = nextTris;
    const nextFN = new Float32Array(nextCap * 3);
    nextFN.set(this.#faceNormals.subarray(0, this.#nbFaces * 3));
    this.#faceNormals = nextFN;
    const nextFC = new Float32Array(nextCap * 3);
    nextFC.set(this.#faceCenters.subarray(0, this.#nbFaces * 3));
    this.#faceCenters = nextFC;
    const nextFB = new Float32Array(nextCap * 6);
    nextFB.set(this.#faceBoxes.subarray(0, this.#nbFaces * 6));
    this.#faceBoxes = nextFB;
    const nextLeaf = new Int32Array(nextCap);
    nextLeaf.set(this.#faceLeaf.subarray(0, this.#nbFaces));
    this.#faceLeaf = nextLeaf;
    const nextPos = new Int32Array(nextCap);
    nextPos.set(this.#facePosInLeaf.subarray(0, this.#nbFaces));
    this.#facePosInLeaf = nextPos;
    const nextTag = new Int32Array(nextCap);
    nextTag.set(this.#facesTagFlags.subarray(0, this.#nbFaces));
    this.#facesTagFlags = nextTag;
  }

  reAllocateArrays(extra: number): void {
    if (extra > 0) {
      this.expandsVertices(extra);
      this.expandsFaces(extra);
    }
  }

  getVerticesRingVert(vertexIndex: number): readonly number[] {
    return this.#vertRingVert[vertexIndex] ?? [];
  }

  getVerticesRingFace(vertexIndex: number): readonly number[] {
    return this.#vertRingFace[vertexIndex] ?? [];
  }

  getFacesFromVertices(vertices: readonly number[]): number[] {
    const out: number[] = [];
    for (const v of vertices) {
      for (const f of this.getVerticesRingFace(v)) out.push(f);
    }
    return tidy(out);
  }

  getVerticesFromFaces(faces: readonly number[]): number[] {
    const out: number[] = [];
    for (const f of faces) {
      const i = f * 3;
      // Reserved capacity past the live face count is not a face.
      if (f >= 0 && f < this.#nbFaces) {
        out.push(
          this.#triangles[i],
          this.#triangles[i + 1],
          this.#triangles[i + 2],
        );
      }
    }
    return tidy(out);
  }

  updateRenderTriangles(): void {
    for (let f = 0; f < this.#nbFaces; f++) {
      this.#triangles[f * 3] = this.#faces[f * 4];
      this.#triangles[f * 3 + 1] = this.#faces[f * 4 + 1];
      this.#triangles[f * 3 + 2] = this.#faces[f * 4 + 2];
    }
  }

  updateVerticesOnEdge(): void {
    const edgeCount = new Map<string, number>();
    for (let f = 0; f < this.#nbFaces; f++) {
      const a = this.#triangles[f * 3];
      const b = this.#triangles[f * 3 + 1];
      const c = this.#triangles[f * 3 + 2];
      for (const [u, v] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        const key = u < v ? `${u}:${v}` : `${v}:${u}`;
        edgeCount.set(key, (edgeCount.get(key) ?? 0) + 1);
      }
    }
    this.#verticesOnEdge.fill(0);
    for (const [key, count] of edgeCount) {
      if (count === 1) {
        const [uStr, vStr] = key.split(":");
        this.#verticesOnEdge[Number(uStr)] = 1;
        this.#verticesOnEdge[Number(vStr)] = 1;
      }
    }
  }

  balanceOctree(): void {
    for (let f = 0; f < this.#nbFaces; f++) {
      this.#faceLeaf[f] = 0;
      this.#facePosInLeaf[f] = f;
    }
  }

  /** Recomputes face centers, boxes, face/vertex normals, and adjacency rings. */
  updateTopology(): void {
    this.updateRenderTriangles();
    this.#normals.fill(0);
    const ringV: Set<number>[] = Array.from(
      { length: this.#nbVertices },
      () => new Set<number>(),
    );
    const ringF: number[][] = Array.from(
      { length: this.#nbVertices },
      () => [],
    );

    for (let f = 0; f < this.#nbFaces; f++) {
      const a = this.#triangles[f * 3];
      const b = this.#triangles[f * 3 + 1];
      const c = this.#triangles[f * 3 + 2];
      const ax = this.#vertices[a * 3],
        ay = this.#vertices[a * 3 + 1],
        az = this.#vertices[a * 3 + 2];
      const bx = this.#vertices[b * 3],
        by = this.#vertices[b * 3 + 1],
        bz = this.#vertices[b * 3 + 2];
      const cx = this.#vertices[c * 3],
        cy = this.#vertices[c * 3 + 1],
        cz = this.#vertices[c * 3 + 2];

      this.#faceCenters[f * 3] = (ax + bx + cx) / 3;
      this.#faceCenters[f * 3 + 1] = (ay + by + cy) / 3;
      this.#faceCenters[f * 3 + 2] = (az + bz + cz) / 3;

      this.#faceBoxes[f * 6] = Math.min(ax, bx, cx);
      this.#faceBoxes[f * 6 + 1] = Math.min(ay, by, cy);
      this.#faceBoxes[f * 6 + 2] = Math.min(az, bz, cz);
      this.#faceBoxes[f * 6 + 3] = Math.max(ax, bx, cx);
      this.#faceBoxes[f * 6 + 4] = Math.max(ay, by, cy);
      this.#faceBoxes[f * 6 + 5] = Math.max(az, bz, cz);

      const abx = bx - ax,
        aby = by - ay,
        abz = bz - az;
      const acx = cx - ax,
        acy = cy - ay,
        acz = cz - az;
      const nx = aby * acz - abz * acy;
      const ny = abz * acx - abx * acz;
      const nz = abx * acy - aby * acx;
      const len = Math.hypot(nx, ny, nz) || 1;
      this.#faceNormals[f * 3] = nx / len;
      this.#faceNormals[f * 3 + 1] = ny / len;
      this.#faceNormals[f * 3 + 2] = nz / len;

      for (const v of [a, b, c]) {
        this.#normals[v * 3] += nx;
        this.#normals[v * 3 + 1] += ny;
        this.#normals[v * 3 + 2] += nz;
        ringF[v].push(f);
      }
      ringV[a].add(b).add(c);
      ringV[b].add(a).add(c);
      ringV[c].add(a).add(b);
    }

    for (let v = 0; v < this.#nbVertices; v++) {
      const i = v * 3;
      const len = Math.hypot(
        this.#normals[i],
        this.#normals[i + 1],
        this.#normals[i + 2],
      );
      if (len > 0) {
        this.#normals[i] /= len;
        this.#normals[i + 1] /= len;
        this.#normals[i + 2] /= len;
      }
    }
    this.#vertRingVert = ringV.map((s) => [...s]);
    this.#vertRingFace = ringF;
    this.updateVerticesOnEdge();
    this.balanceOctree();
    this.markTopologyChanged();
  }

  /** Intersects a local-space ray against all triangles and returns the nearest hit. */
  intersectRay(
    origin: SculptVec3,
    direction: SculptVec3,
  ): {
    distance: number;
    faceIndex: number;
    point: [number, number, number];
  } | null {
    let bestDist = Infinity;
    let bestFace = -1;
    const len = Math.hypot(direction[0], direction[1], direction[2]) || 1;
    const dx = direction[0] / len;
    const dy = direction[1] / len;
    const dz = direction[2] / len;

    for (let f = 0; f < this.#nbFaces; f++) {
      const a = this.#triangles[f * 3] * 3;
      const b = this.#triangles[f * 3 + 1] * 3;
      const c = this.#triangles[f * 3 + 2] * 3;
      const dist = intersectionRayTriangle(
        origin,
        [dx, dy, dz],
        [this.#vertices[a], this.#vertices[a + 1], this.#vertices[a + 2]],
        [this.#vertices[b], this.#vertices[b + 1], this.#vertices[b + 2]],
        [this.#vertices[c], this.#vertices[c + 1], this.#vertices[c + 2]],
      );
      if (dist !== null && dist < bestDist) {
        bestDist = dist;
        bestFace = f;
      }
    }
    if (bestFace < 0) return null;
    return {
      distance: bestDist,
      faceIndex: bestFace,
      point: [
        origin[0] + dx * bestDist,
        origin[1] + dy * bestDist,
        origin[2] + dz * bestDist,
      ],
    };
  }

  /** Returns indices of all faces intersecting a sphere `(center, radius)`. */
  intersectSphere(center: SculptVec3, radius: number): number[] {
    const hits: number[] = [];
    for (let f = 0; f < this.#nbFaces; f++) {
      const a = this.#triangles[f * 3] * 3;
      const b = this.#triangles[f * 3 + 1] * 3;
      const c = this.#triangles[f * 3 + 2] * 3;
      if (
        triangleInsideSphere(
          [this.#vertices[a], this.#vertices[a + 1], this.#vertices[a + 2]],
          [this.#vertices[b], this.#vertices[b + 1], this.#vertices[b + 2]],
          [this.#vertices[c], this.#vertices[c + 1], this.#vertices[c + 2]],
          center,
          radius,
        )
      ) {
        hits.push(f);
      }
    }
    return hits;
  }
}
