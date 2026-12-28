import { Matrix3, Matrix4, Vector2, Vector3, Vector4 } from "@fourjs/math";
import {
  buildRenderList,
  buildUnculledViewRenderList,
  collectUnshadowedSceneLights,
  createSceneLights,
  isViewMirrored,
  renderItemFace,
  viewLayerMask,
  type Renderer,
  type RenderItem,
  type SceneLights,
} from "@fourjs/render";
import { clipDepthPlane, clipLineDepth } from "./clip-polygon.js";

type Root = Parameters<Renderer["render"]>[0];
type View = Parameters<Renderer["render"]>[1][number];

/** The clipper copies and interpolates the payload using the same homogeneous intersection parameter as the position. */
class ProjectorVertex extends Vector4 {
  readonly uv = new Vector2();
  readonly normal = new Vector3();
  readonly color = new Vector4();

  override copy(v: ProjectorVertex): this {
    this.uv.copy(v.uv);
    this.normal.copy(v.normal);
    this.color.copy(v.color);
    return super.copy(v);
  }

  override lerpVectors(
    a: ProjectorVertex,
    b: ProjectorVertex,
    t: number,
  ): this {
    this.uv.lerpVectors(a.uv, b.uv, t);
    this.normal.lerpVectors(a.normal, b.normal, t);
    this.color.lerpVectors(a.color, b.color, t);
    return super.lerpVectors(a, b, t);
  }
}

/** A projected CPU primitive. Vertices use normalized device coordinates after depth clipping. */
export interface ProjectedPrimitive {
  readonly item: RenderItem;
  readonly mode: "points" | "lines" | "triangles";
  readonly vertices: readonly Vector3[];
  readonly depth: number;
  /** Geometry UVs at each surviving vertex, including intersections. */
  readonly uvs?: readonly Vector2[];
  /** Unit world-space shading normals at the projected vertices. */
  readonly normals?: readonly Vector3[];
  /** Linear RGBA geometry colors in vertex order. */
  readonly colors?: readonly Vector4[];
}

/** Layer-selected draw records, lights and clipped primitives for a camera. */
export interface SceneProjection {
  readonly objects: readonly RenderItem[];
  readonly lights: SceneLights;
  readonly elements: readonly ProjectedPrimitive[];
}

/** Independent painter ordering for object origins and projected primitive depths. */
export interface SceneProjectionOptions {
  /** Resolved viewport dimensions for screen-sized geometry in normalized viewports. */
  readonly viewportPixels?: { readonly width: number; readonly height: number };
  readonly sortObjects?: boolean;
  readonly sortElements?: boolean;
}

interface MutableProjectedPrimitive {
  readonly item: RenderItem;
  readonly mode: "points" | "lines" | "triangles";
  readonly vertices: readonly Vector3[];
  readonly depth: number;
  uvs?: readonly Vector2[];
  normals?: readonly Vector3[];
  colors?: readonly Vector4[];
}

// Module-level scratch state — never exposed in returned objects.
const SCRATCH_VP = new Matrix4();
const SCRATCH_MVP = new Matrix4();
const SCRATCH_NORMAL_MATRIX = new Matrix3();
const CLIP_IN: ProjectorVertex[] = [
  new ProjectorVertex(),
  new ProjectorVertex(),
  new ProjectorVertex(),
];
const CLIP_LOWER: ProjectorVertex[] = [
  new ProjectorVertex(),
  new ProjectorVertex(),
  new ProjectorVertex(),
  new ProjectorVertex(),
];
const CLIP_UPPER: ProjectorVertex[] = [
  new ProjectorVertex(),
  new ProjectorVertex(),
  new ProjectorVertex(),
  new ProjectorVertex(),
  new ProjectorVertex(),
];

// Reusable indexed vertex projection scratch buffers.
let vertCapacity = 0;
let clipX = new Float64Array(0);
let clipY = new Float64Array(0);
let clipZ = new Float64Array(0);
let clipW = new Float64Array(0);
let ndcX = new Float64Array(0);
let ndcY = new Float64Array(0);
let ndcZ = new Float64Array(0);
let outMask = new Uint8Array(0);

function ensureVertexScratch(count: number): void {
  if (count <= vertCapacity) return;
  let next = vertCapacity > 0 ? vertCapacity : 1024;
  while (next < count) next *= 2;
  vertCapacity = next;
  clipX = new Float64Array(next);
  clipY = new Float64Array(next);
  clipZ = new Float64Array(next);
  clipW = new Float64Array(next);
  ndcX = new Float64Array(next);
  ndcY = new Float64Array(next);
  ndcZ = new Float64Array(next);
  outMask = new Uint8Array(next);
}

// Reusable typed-array merge sort scratch buffers.
let sortCapacity = 0;
let sortKeys = new Float64Array(0);
let sortIdxA = new Int32Array(0);
let sortIdxB = new Int32Array(0);

function ensureSortScratch(count: number): void {
  if (count <= sortCapacity) return;
  let next = sortCapacity > 0 ? sortCapacity : 1024;
  while (next < count) next *= 2;
  sortCapacity = next;
  sortKeys = new Float64Array(next);
  sortIdxA = new Int32Array(next);
  sortIdxB = new Int32Array(next);
}

/**
 * Stable bottom-up merge sort by ascending `-sign * depth` (uniform layer/order),
 * returning a freshly allocated array in sorted order.
 */
function sortUniformPrimitives(
  elements: ProjectedPrimitive[],
  sign: number,
): ProjectedPrimitive[] {
  const n = elements.length;
  ensureSortScratch(n);
  const keys = sortKeys;
  let src = sortIdxA;
  let dst = sortIdxB;
  const negSign = -sign;
  for (let i = 0; i < n; i++) {
    const k = negSign * elements[i].depth;
    if (k !== k) {
      elements.sort((a, b) => sign * (b.depth - a.depth));
      return elements;
    }
    keys[i] = k;
    src[i] = i;
  }

  for (let width = 1; width < n; width <<= 1) {
    const step = width << 1;
    for (let left = 0; left < n; left += step) {
      const mid = left + width < n ? left + width : n;
      const right = left + step < n ? left + step : n;
      let i = left;
      let j = mid;
      let out = left;
      while (i < mid && j < right) {
        const ia = src[i];
        const ib = src[j];
        if (keys[ia] <= keys[ib]) {
          dst[out++] = ia;
          i++;
        } else {
          dst[out++] = ib;
          j++;
        }
      }
      while (i < mid) dst[out++] = src[i++];
      while (j < right) dst[out++] = src[j++];
    }
    const tmp = src;
    src = dst;
    dst = tmp;
  }

  const sorted = new Array<ProjectedPrimitive>(n);
  for (let i = 0; i < n; i++) {
    sorted[i] = elements[src[i]];
  }
  return sorted;
}

/** Compute a normalized world-space normal vector from normalMatrix elements. */
function makeWorldNormal(
  normals: ArrayLike<number>,
  v: number,
  ne: ArrayLike<number>,
): Vector3 {
  const ox = normals[v];
  const oy = normals[v + 1];
  const oz = normals[v + 2];
  const tx = ne[0] * ox + ne[3] * oy + ne[6] * oz;
  const ty = ne[1] * ox + ne[4] * oy + ne[7] * oz;
  const tz = ne[2] * ox + ne[5] * oy + ne[8] * oz;
  const len = Math.sqrt(tx * tx + ty * ty + tz * tz);
  if (len > 0) {
    return new Vector3(tx / len, ty / len, tz / len);
  }
  return new Vector3(tx, ty, tz);
}

/** Load one vertex's clip position and attributes into a `ProjectorVertex` for depth clipping. */
function loadClipVertex(
  dst: ProjectorVertex,
  index: number,
  cx: number,
  cy: number,
  cz: number,
  cw: number,
  uvs: ArrayLike<number> | undefined,
  normals: ArrayLike<number> | undefined,
  colors: ArrayLike<number> | undefined,
  ne: ArrayLike<number>,
): void {
  dst.set(cx, cy, cz, cw);
  if (uvs !== undefined) {
    const u = index * 2;
    dst.uv.set(uvs[u], uvs[u + 1]);
  }
  if (normals !== undefined) {
    const v = index * 3;
    const ox = normals[v];
    const oy = normals[v + 1];
    const oz = normals[v + 2];
    const tx = ne[0] * ox + ne[3] * oy + ne[6] * oz;
    const ty = ne[1] * ox + ne[4] * oy + ne[7] * oz;
    const tz = ne[2] * ox + ne[5] * oy + ne[8] * oz;
    const len = Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (len > 0) dst.normal.set(tx / len, ty / len, tz / len);
    else dst.normal.set(tx, ty, tz);
  }
  if (colors !== undefined) {
    const c = index * 4;
    dst.color.set(colors[c], colors[c + 1], colors[c + 2], colors[c + 3]);
  }
}

/** Emit a clipped triangle polygon (3..5 vertices) from `CLIP_UPPER`. */
function emitClippedTriangle(
  elements: ProjectedPrimitive[],
  item: RenderItem,
  count: number,
  cullMode: number,
  flipWinding: boolean,
  hasUvs: boolean,
  hasNormals: boolean,
  hasColors: boolean,
): void {
  const vertices = new Array<Vector3>(count);
  let allLeft = true;
  let allRight = true;
  let allBottom = true;
  let allTop = true;
  let depthSum = 0;
  for (let k = 0; k < count; k++) {
    const p = CLIP_UPPER[k];
    const w = p.w;
    if (!(w > 0)) return;
    const x = p.x / w;
    const y = p.y / w;
    const z = p.z / w;
    if (!(x < -1)) allLeft = false;
    if (!(x > 1)) allRight = false;
    if (!(y < -1)) allBottom = false;
    if (!(y > 1)) allTop = false;
    depthSum += z;
    vertices[k] = new Vector3(x, y, z);
  }
  if (allLeft || allRight || allBottom || allTop) return;

  if (cullMode !== 0) {
    let area = 0;
    for (let k = 0; k < count; k++) {
      const a = vertices[k];
      const b = vertices[k + 1 < count ? k + 1 : 0];
      area += a.x * b.y - b.x * a.y;
    }
    const winding = flipWinding ? -area : area;
    if (cullMode === 1 ? winding <= 0 : winding >= 0) return;
  }

  const elem: MutableProjectedPrimitive = {
    item,
    mode: "triangles",
    vertices,
    depth: depthSum / count,
  };
  if (hasUvs) {
    const outUvs = new Array<Vector2>(count);
    for (let k = 0; k < count; k++) outUvs[k] = CLIP_UPPER[k].uv.clone();
    elem.uvs = outUvs;
  }
  if (hasNormals) {
    const outNormals = new Array<Vector3>(count);
    for (let k = 0; k < count; k++) {
      outNormals[k] = CLIP_UPPER[k].normal.clone().normalize();
    }
    elem.normals = outNormals;
  }
  if (hasColors) {
    const outColors = new Array<Vector4>(count);
    for (let k = 0; k < count; k++) outColors[k] = CLIP_UPPER[k].color.clone();
    elem.colors = outColors;
  }
  elements.push(elem);
}

/** Indexed triangle fast path: transform each unique vertex once and lazily share attributes per call. */
function projectIndexedTriangles(
  elements: ProjectedPrimitive[],
  item: RenderItem,
  positions: ArrayLike<number>,
  indices: ArrayLike<number>,
  uvs: ArrayLike<number> | undefined,
  normals: ArrayLike<number> | undefined,
  colors: ArrayLike<number> | undefined,
  vertCount: number,
  start: number,
  end: number,
  me: ArrayLike<number>,
  ne: ArrayLike<number>,
  lowerW: number,
  cullMode: number,
  flipWinding: boolean,
): void {
  ensureVertexScratch(vertCount);
  const cxArr = clipX;
  const cyArr = clipY;
  const czArr = clipZ;
  const cwArr = clipW;
  const nxArr = ndcX;
  const nyArr = ndcY;
  const nzArr = ndcZ;
  const maskArr = outMask;

  const m0 = me[0],
    m1 = me[1],
    m2 = me[2],
    m3 = me[3];
  const m4 = me[4],
    m5 = me[5],
    m6 = me[6],
    m7 = me[7];
  const m8 = me[8],
    m9 = me[9],
    m10 = me[10],
    m11 = me[11];
  const m12 = me[12],
    m13 = me[13],
    m14 = me[14],
    m15 = me[15];

  for (let i = 0, p = 0; i < vertCount; i++, p += 3) {
    const px = positions[p];
    const py = positions[p + 1];
    const pz = positions[p + 2];
    const cx = m0 * px + m4 * py + m8 * pz + m12;
    const cy = m1 * px + m5 * py + m9 * pz + m13;
    const cz = m2 * px + m6 * py + m10 * pz + m14;
    const cw = m3 * px + m7 * py + m11 * pz + m15;
    cxArr[i] = cx;
    cyArr[i] = cy;
    czArr[i] = cz;
    cwArr[i] = cw;
    let mask = 0;
    if (cz < -lowerW * cw) mask |= 1;
    if (cz > cw) mask |= 2;
    if (cw > 0 && cz === cz) {
      const x = cx / cw;
      const y = cy / cw;
      const z = cz / cw;
      nxArr[i] = x;
      nyArr[i] = y;
      nzArr[i] = z;
      if (x < -1) mask |= 8;
      else if (x > 1) mask |= 16;
      if (y < -1) mask |= 32;
      else if (y > 1) mask |= 64;
    } else {
      mask |= 4;
    }
    maskArr[i] = mask;
  }

  const cachedVerts = new Array<Vector3 | undefined>(vertCount);
  const cachedUvs =
    uvs !== undefined ? new Array<Vector2 | undefined>(vertCount) : undefined;
  const cachedNormals =
    normals !== undefined
      ? new Array<Vector3 | undefined>(vertCount)
      : undefined;
  const cachedColors =
    colors !== undefined
      ? new Array<Vector4 | undefined>(vertCount)
      : undefined;

  for (let t = start; t + 3 <= end; t += 3) {
    const ia = indices[t];
    const ib = indices[t + 1];
    const ic = indices[t + 2];
    const ma = maskArr[ia];
    const mb = maskArr[ib];
    const mc = maskArr[ic];

    if ((ma & mb & mc & 3) !== 0) continue;

    if (((ma | mb | mc) & 7) === 0) {
      if ((ma & mb & mc & 0x78) !== 0) continue;

      if (cullMode !== 0) {
        const ax = nxArr[ia];
        const ay = nyArr[ia];
        const bx = nxArr[ib];
        const by = nyArr[ib];
        const cx = nxArr[ic];
        const cy = nyArr[ic];
        const area =
          ax * by - bx * ay + (bx * cy - cx * by) + (cx * ay - ax * cy);
        const winding = flipWinding ? -area : area;
        if (cullMode === 1 ? winding <= 0 : winding >= 0) continue;
      }

      let va = cachedVerts[ia];
      if (va === undefined) {
        va = new Vector3(nxArr[ia], nyArr[ia], nzArr[ia]);
        cachedVerts[ia] = va;
      }
      let vb = cachedVerts[ib];
      if (vb === undefined) {
        vb = new Vector3(nxArr[ib], nyArr[ib], nzArr[ib]);
        cachedVerts[ib] = vb;
      }
      let vc = cachedVerts[ic];
      if (vc === undefined) {
        vc = new Vector3(nxArr[ic], nyArr[ic], nzArr[ic]);
        cachedVerts[ic] = vc;
      }

      const elem: MutableProjectedPrimitive = {
        item,
        mode: "triangles",
        vertices: [va, vb, vc],
        depth: (nzArr[ia] + nzArr[ib] + nzArr[ic]) / 3,
      };

      if (cachedUvs !== undefined && uvs !== undefined) {
        let ua = cachedUvs[ia];
        if (ua === undefined) {
          ua = new Vector2(uvs[ia * 2], uvs[ia * 2 + 1]);
          cachedUvs[ia] = ua;
        }
        let ub = cachedUvs[ib];
        if (ub === undefined) {
          ub = new Vector2(uvs[ib * 2], uvs[ib * 2 + 1]);
          cachedUvs[ib] = ub;
        }
        let uc = cachedUvs[ic];
        if (uc === undefined) {
          uc = new Vector2(uvs[ic * 2], uvs[ic * 2 + 1]);
          cachedUvs[ic] = uc;
        }
        elem.uvs = [ua, ub, uc];
      }

      if (cachedNormals !== undefined && normals !== undefined) {
        let na = cachedNormals[ia];
        if (na === undefined) {
          na = makeWorldNormal(normals, ia * 3, ne);
          cachedNormals[ia] = na;
        }
        let nb = cachedNormals[ib];
        if (nb === undefined) {
          nb = makeWorldNormal(normals, ib * 3, ne);
          cachedNormals[ib] = nb;
        }
        let nc = cachedNormals[ic];
        if (nc === undefined) {
          nc = makeWorldNormal(normals, ic * 3, ne);
          cachedNormals[ic] = nc;
        }
        elem.normals = [na, nb, nc];
      }

      if (cachedColors !== undefined && colors !== undefined) {
        let ca = cachedColors[ia];
        if (ca === undefined) {
          const o = ia * 4;
          ca = new Vector4(
            colors[o],
            colors[o + 1],
            colors[o + 2],
            colors[o + 3],
          );
          cachedColors[ia] = ca;
        }
        let cb = cachedColors[ib];
        if (cb === undefined) {
          const o = ib * 4;
          cb = new Vector4(
            colors[o],
            colors[o + 1],
            colors[o + 2],
            colors[o + 3],
          );
          cachedColors[ib] = cb;
        }
        let cc = cachedColors[ic];
        if (cc === undefined) {
          const o = ic * 4;
          cc = new Vector4(
            colors[o],
            colors[o + 1],
            colors[o + 2],
            colors[o + 3],
          );
          cachedColors[ic] = cc;
        }
        elem.colors = [ca, cb, cc];
      }

      elements.push(elem);
    } else {
      loadClipVertex(
        CLIP_IN[0],
        ia,
        cxArr[ia],
        cyArr[ia],
        czArr[ia],
        cwArr[ia],
        uvs,
        normals,
        colors,
        ne,
      );
      loadClipVertex(
        CLIP_IN[1],
        ib,
        cxArr[ib],
        cyArr[ib],
        czArr[ib],
        cwArr[ib],
        uvs,
        normals,
        colors,
        ne,
      );
      loadClipVertex(
        CLIP_IN[2],
        ic,
        cxArr[ic],
        cyArr[ic],
        czArr[ic],
        cwArr[ic],
        uvs,
        normals,
        colors,
        ne,
      );
      const lowerCount = clipDepthPlane(CLIP_IN, 3, CLIP_LOWER, 1, lowerW);
      if (lowerCount < 3) continue;
      const count = clipDepthPlane(CLIP_LOWER, lowerCount, CLIP_UPPER, -1, 1);
      if (count < 3) continue;
      emitClippedTriangle(
        elements,
        item,
        count,
        cullMode,
        flipWinding,
        uvs !== undefined,
        normals !== undefined,
        colors !== undefined,
      );
    }
  }
}

/** Direct triangle projection (non-indexed meshes or small indexed draw slices). */
function projectDirectTriangles(
  elements: ProjectedPrimitive[],
  item: RenderItem,
  positions: ArrayLike<number>,
  indices: ArrayLike<number> | undefined,
  uvs: ArrayLike<number> | undefined,
  normals: ArrayLike<number> | undefined,
  colors: ArrayLike<number> | undefined,
  start: number,
  end: number,
  me: ArrayLike<number>,
  ne: ArrayLike<number>,
  lowerW: number,
  cullMode: number,
  flipWinding: boolean,
): void {
  const m0 = me[0],
    m1 = me[1],
    m2 = me[2],
    m3 = me[3];
  const m4 = me[4],
    m5 = me[5],
    m6 = me[6],
    m7 = me[7];
  const m8 = me[8],
    m9 = me[9],
    m10 = me[10],
    m11 = me[11];
  const m12 = me[12],
    m13 = me[13],
    m14 = me[14],
    m15 = me[15];

  for (let t = start; t + 3 <= end; t += 3) {
    const ia = indices !== undefined ? indices[t] : t;
    const ib = indices !== undefined ? indices[t + 1] : t + 1;
    const ic = indices !== undefined ? indices[t + 2] : t + 2;

    const pa = ia * 3;
    const pax = positions[pa];
    const pay = positions[pa + 1];
    const paz = positions[pa + 2];
    const cax = m0 * pax + m4 * pay + m8 * paz + m12;
    const cay = m1 * pax + m5 * pay + m9 * paz + m13;
    const caz = m2 * pax + m6 * pay + m10 * paz + m14;
    const caw = m3 * pax + m7 * pay + m11 * paz + m15;

    const pb = ib * 3;
    const pbx = positions[pb];
    const pby = positions[pb + 1];
    const pbz = positions[pb + 2];
    const cbx = m0 * pbx + m4 * pby + m8 * pbz + m12;
    const cby = m1 * pbx + m5 * pby + m9 * pbz + m13;
    const cbz = m2 * pbx + m6 * pby + m10 * pbz + m14;
    const cbw = m3 * pbx + m7 * pby + m11 * pbz + m15;

    const pc = ic * 3;
    const pcx = positions[pc];
    const pcy = positions[pc + 1];
    const pcz = positions[pc + 2];
    const ccx = m0 * pcx + m4 * pcy + m8 * pcz + m12;
    const ccy = m1 * pcx + m5 * pcy + m9 * pcz + m13;
    const ccz = m2 * pcx + m6 * pcy + m10 * pcz + m14;
    const ccw = m3 * pcx + m7 * pcy + m11 * pcz + m15;

    const lowA = caz < -lowerW * caw;
    const lowB = cbz < -lowerW * cbw;
    const lowC = ccz < -lowerW * ccw;
    if (lowA && lowB && lowC) continue;
    const hiA = caz > caw;
    const hiB = cbz > cbw;
    const hiC = ccz > ccw;
    if (hiA && hiB && hiC) continue;

    if (
      !lowA &&
      !lowB &&
      !lowC &&
      !hiA &&
      !hiB &&
      !hiC &&
      caw > 0 &&
      cbw > 0 &&
      ccw > 0 &&
      caz === caz &&
      cbz === cbz &&
      ccz === ccz
    ) {
      const ax = cax / caw;
      const ay = cay / caw;
      const bx = cbx / cbw;
      const by = cby / cbw;
      const cx = ccx / ccw;
      const cy = ccy / ccw;
      if (
        (ax < -1 && bx < -1 && cx < -1) ||
        (ax > 1 && bx > 1 && cx > 1) ||
        (ay < -1 && by < -1 && cy < -1) ||
        (ay > 1 && by > 1 && cy > 1)
      ) {
        continue;
      }
      if (cullMode !== 0) {
        const area =
          ax * by - bx * ay + (bx * cy - cx * by) + (cx * ay - ax * cy);
        const winding = flipWinding ? -area : area;
        if (cullMode === 1 ? winding <= 0 : winding >= 0) continue;
      }

      const az = caz / caw;
      const bz = cbz / cbw;
      const cz = ccz / ccw;
      const elem: MutableProjectedPrimitive = {
        item,
        mode: "triangles",
        vertices: [
          new Vector3(ax, ay, az),
          new Vector3(bx, by, bz),
          new Vector3(cx, cy, cz),
        ],
        depth: (az + bz + cz) / 3,
      };
      if (uvs !== undefined) {
        elem.uvs = [
          new Vector2(uvs[ia * 2], uvs[ia * 2 + 1]),
          new Vector2(uvs[ib * 2], uvs[ib * 2 + 1]),
          new Vector2(uvs[ic * 2], uvs[ic * 2 + 1]),
        ];
      }
      if (normals !== undefined) {
        elem.normals = [
          makeWorldNormal(normals, pa, ne),
          makeWorldNormal(normals, pb, ne),
          makeWorldNormal(normals, pc, ne),
        ];
      }
      if (colors !== undefined) {
        const oa = ia * 4;
        const ob = ib * 4;
        const oc = ic * 4;
        elem.colors = [
          new Vector4(
            colors[oa],
            colors[oa + 1],
            colors[oa + 2],
            colors[oa + 3],
          ),
          new Vector4(
            colors[ob],
            colors[ob + 1],
            colors[ob + 2],
            colors[ob + 3],
          ),
          new Vector4(
            colors[oc],
            colors[oc + 1],
            colors[oc + 2],
            colors[oc + 3],
          ),
        ];
      }
      elements.push(elem);
    } else {
      loadClipVertex(
        CLIP_IN[0],
        ia,
        cax,
        cay,
        caz,
        caw,
        uvs,
        normals,
        colors,
        ne,
      );
      loadClipVertex(
        CLIP_IN[1],
        ib,
        cbx,
        cby,
        cbz,
        cbw,
        uvs,
        normals,
        colors,
        ne,
      );
      loadClipVertex(
        CLIP_IN[2],
        ic,
        ccx,
        ccy,
        ccz,
        ccw,
        uvs,
        normals,
        colors,
        ne,
      );
      const lowerCount = clipDepthPlane(CLIP_IN, 3, CLIP_LOWER, 1, lowerW);
      if (lowerCount < 3) continue;
      const count = clipDepthPlane(CLIP_LOWER, lowerCount, CLIP_UPPER, -1, 1);
      if (count < 3) continue;
      emitClippedTriangle(
        elements,
        item,
        count,
        cullMode,
        flipWinding,
        uvs !== undefined,
        normals !== undefined,
        colors !== undefined,
      );
    }
  }
}

/** Line segment projection with unclipped fast path. */
function projectLines(
  elements: ProjectedPrimitive[],
  item: RenderItem,
  positions: ArrayLike<number>,
  indices: ArrayLike<number> | undefined,
  uvs: ArrayLike<number> | undefined,
  normals: ArrayLike<number> | undefined,
  colors: ArrayLike<number> | undefined,
  start: number,
  end: number,
  me: ArrayLike<number>,
  ne: ArrayLike<number>,
  lowerW: number,
  sign: number,
): void {
  const m0 = me[0],
    m1 = me[1],
    m2 = me[2],
    m3 = me[3];
  const m4 = me[4],
    m5 = me[5],
    m6 = me[6],
    m7 = me[7];
  const m8 = me[8],
    m9 = me[9],
    m10 = me[10],
    m11 = me[11];
  const m12 = me[12],
    m13 = me[13],
    m14 = me[14],
    m15 = me[15];

  for (let t = start; t + 2 <= end; t += 2) {
    const ia = indices !== undefined ? indices[t] : t;
    const ib = indices !== undefined ? indices[t + 1] : t + 1;

    const pa = ia * 3;
    const pax = positions[pa];
    const pay = positions[pa + 1];
    const paz = positions[pa + 2];
    const cax = m0 * pax + m4 * pay + m8 * paz + m12;
    const cay = m1 * pax + m5 * pay + m9 * paz + m13;
    const caz = m2 * pax + m6 * pay + m10 * paz + m14;
    const caw = m3 * pax + m7 * pay + m11 * paz + m15;

    const pb = ib * 3;
    const pbx = positions[pb];
    const pby = positions[pb + 1];
    const pbz = positions[pb + 2];
    const cbx = m0 * pbx + m4 * pby + m8 * pbz + m12;
    const cby = m1 * pbx + m5 * pby + m9 * pbz + m13;
    const cbz = m2 * pbx + m6 * pby + m10 * pbz + m14;
    const cbw = m3 * pbx + m7 * pby + m11 * pbz + m15;

    const lowA = caz < -lowerW * caw;
    const lowB = cbz < -lowerW * cbw;
    if (lowA && lowB) continue;
    const hiA = caz > caw;
    const hiB = cbz > cbw;
    if (hiA && hiB) continue;

    if (
      !lowA &&
      !lowB &&
      !hiA &&
      !hiB &&
      caw > 0 &&
      cbw > 0 &&
      caz === caz &&
      cbz === cbz
    ) {
      const ax = cax / caw;
      const ay = cay / caw;
      const bx = cbx / cbw;
      const by = cby / cbw;
      if (
        (ax < -1 && bx < -1) ||
        (ax > 1 && bx > 1) ||
        (ay < -1 && by < -1) ||
        (ay > 1 && by > 1)
      ) {
        continue;
      }
      const az = caz / caw;
      const bz = cbz / cbw;
      const elem: MutableProjectedPrimitive = {
        item,
        mode: "lines",
        vertices: [new Vector3(ax, ay, az), new Vector3(bx, by, bz)],
        depth: sign * Math.max(sign * az, sign * bz),
      };
      if (uvs !== undefined) {
        elem.uvs = [
          new Vector2(uvs[ia * 2], uvs[ia * 2 + 1]),
          new Vector2(uvs[ib * 2], uvs[ib * 2 + 1]),
        ];
      }
      if (normals !== undefined) {
        elem.normals = [
          makeWorldNormal(normals, pa, ne),
          makeWorldNormal(normals, pb, ne),
        ];
      }
      if (colors !== undefined) {
        const oa = ia * 4;
        const ob = ib * 4;
        elem.colors = [
          new Vector4(
            colors[oa],
            colors[oa + 1],
            colors[oa + 2],
            colors[oa + 3],
          ),
          new Vector4(
            colors[ob],
            colors[ob + 1],
            colors[ob + 2],
            colors[ob + 3],
          ),
        ];
      }
      elements.push(elem);
    } else {
      loadClipVertex(
        CLIP_IN[0],
        ia,
        cax,
        cay,
        caz,
        caw,
        uvs,
        normals,
        colors,
        ne,
      );
      loadClipVertex(
        CLIP_IN[1],
        ib,
        cbx,
        cby,
        cbz,
        cbw,
        uvs,
        normals,
        colors,
        ne,
      );
      if (!clipLineDepth(CLIP_IN[0], CLIP_IN[1], lowerW)) continue;
      const p0 = CLIP_IN[0];
      const p1 = CLIP_IN[1];
      if (!(p0.w > 0) || !(p1.w > 0)) continue;
      const ax = p0.x / p0.w;
      const ay = p0.y / p0.w;
      const az = p0.z / p0.w;
      const bx = p1.x / p1.w;
      const by = p1.y / p1.w;
      const bz = p1.z / p1.w;
      if (
        (ax < -1 && bx < -1) ||
        (ax > 1 && bx > 1) ||
        (ay < -1 && by < -1) ||
        (ay > 1 && by > 1)
      ) {
        continue;
      }
      const elem: MutableProjectedPrimitive = {
        item,
        mode: "lines",
        vertices: [new Vector3(ax, ay, az), new Vector3(bx, by, bz)],
        depth: sign * Math.max(sign * az, sign * bz),
      };
      if (uvs !== undefined) {
        elem.uvs = [p0.uv.clone(), p1.uv.clone()];
      }
      if (normals !== undefined) {
        elem.normals = [
          p0.normal.clone().normalize(),
          p1.normal.clone().normalize(),
        ];
      }
      if (colors !== undefined) {
        elem.colors = [p0.color.clone(), p1.color.clone()];
      }
      elements.push(elem);
    }
  }
}

/** Point primitive projection. */
function projectPoints(
  elements: ProjectedPrimitive[],
  item: RenderItem,
  positions: ArrayLike<number>,
  indices: ArrayLike<number> | undefined,
  uvs: ArrayLike<number> | undefined,
  normals: ArrayLike<number> | undefined,
  colors: ArrayLike<number> | undefined,
  start: number,
  end: number,
  me: ArrayLike<number>,
  ne: ArrayLike<number>,
  lowerW: number,
): void {
  const m0 = me[0],
    m1 = me[1],
    m2 = me[2],
    m3 = me[3];
  const m4 = me[4],
    m5 = me[5],
    m6 = me[6],
    m7 = me[7];
  const m8 = me[8],
    m9 = me[9],
    m10 = me[10],
    m11 = me[11];
  const m12 = me[12],
    m13 = me[13],
    m14 = me[14],
    m15 = me[15];

  for (let t = start; t < end; t++) {
    const ia = indices !== undefined ? indices[t] : t;
    const pa = ia * 3;
    const px = positions[pa];
    const py = positions[pa + 1];
    const pz = positions[pa + 2];
    const cx = m0 * px + m4 * py + m8 * pz + m12;
    const cy = m1 * px + m5 * py + m9 * pz + m13;
    const cz = m2 * px + m6 * py + m10 * pz + m14;
    const cw = m3 * px + m7 * py + m11 * pz + m15;
    if (cz < -lowerW * cw || cz > cw || !(cw > 0)) continue;
    const x = cx / cw;
    const y = cy / cw;
    if (x < -1 || x > 1 || y < -1 || y > 1) continue;
    const z = cz / cw;
    const elem: MutableProjectedPrimitive = {
      item,
      mode: "points",
      vertices: [new Vector3(x, y, z)],
      depth: z,
    };
    if (uvs !== undefined) {
      elem.uvs = [new Vector2(uvs[ia * 2], uvs[ia * 2 + 1])];
    }
    if (normals !== undefined) {
      elem.normals = [makeWorldNormal(normals, pa, ne)];
    }
    if (colors !== undefined) {
      const oa = ia * 4;
      elem.colors = [
        new Vector4(colors[oa], colors[oa + 1], colors[oa + 2], colors[oa + 3]),
      ];
    }
    elements.push(elem);
  }
}

/** Project native static mesh, line and point positions without creating a DOM surface. */
export function projectScene(
  root: Root,
  view: View,
  options: SceneProjectionOptions = {},
): SceneProjection {
  const camera = view.camera;
  camera.updateViewMatrix();
  const vp = SCRATCH_VP.multiplyMatrices(
    camera.projectionMatrix,
    camera.viewMatrix,
  );
  const mirrored = isViewMirrored(camera.projectionMatrix, camera.viewMatrix);
  const objects = buildUnculledViewRenderList(
    buildRenderList(root, []),
    view,
    [],
    {
      width: options.viewportPixels?.width ?? view.width,
      height: options.viewportPixels?.height ?? view.height,
      nativePoints: true,
    },
  );
  const lights = collectUnshadowedSceneLights(
    root,
    createSceneLights(),
    viewLayerMask(view),
  );
  const range = camera.projectionDepthRange ?? "negative-one-to-one";
  const sign = range === "reversed-zero-to-one" ? -1 : 1;
  const lowerW = range === "negative-one-to-one" ? 1 : 0;
  const matrix = SCRATCH_MVP;
  const normalMatrix = SCRATCH_NORMAL_MATRIX;
  const elements: ProjectedPrimitive[] = [];

  function order(a: RenderItem, az: number, b: RenderItem, bz: number): number {
    return (
      a.renderLayer - b.renderLayer ||
      a.renderOrder - b.renderOrder ||
      sign * (bz - az)
    );
  }

  if (options.sortObjects !== false && objects.length > 1) {
    const depths = new Map<RenderItem, number>();
    for (let i = 0; i < objects.length; i++) {
      const item = objects[i];
      const m = matrix.multiplyMatrices(vp, item.worldMatrix).elements;
      depths.set(item, m[15] === 0 ? 0 : m[14] / m[15]);
    }
    objects.sort((a, b) => order(a, depths.get(a)!, b, depths.get(b)!));
  }

  let uniformLayerOrder = true;
  let firstLayer = 0;
  let firstOrder = 0;
  let hasLayerSample = false;

  for (let objIdx = 0; objIdx < objects.length; objIdx++) {
    const item = objects[objIdx];
    const kind = item.kind;
    if (
      kind !== "lit" &&
      kind !== "unlit" &&
      kind !== "standard" &&
      kind !== "sprite"
    ) {
      continue;
    }

    const { positions, indices, mode, normals, uvs, colors } = item.geometry;
    if (normals !== undefined) {
      normalMatrix.getNormalMatrix(item.worldMatrix);
    }
    const ne = normalMatrix.elements;
    const stride = mode === "triangles" ? 3 : mode === "lines" ? 2 : 1;
    const face = renderItemFace(item, mirrored);
    const cullMode = face % 3;
    const flipWinding = face >= 3;
    const start = item.drawStart ?? 0;
    const end =
      item.drawCount === undefined
        ? (indices?.length ?? positions.length / 3)
        : start + item.drawCount;

    const me = matrix.multiplyMatrices(vp, item.worldMatrix).elements;
    const countBefore = elements.length;
    const vertCount = (positions.length / 3) | 0;

    if (
      stride === 3 &&
      indices !== undefined &&
      end - start > vertCount &&
      vertCount > 0
    ) {
      projectIndexedTriangles(
        elements,
        item,
        positions,
        indices,
        uvs,
        normals,
        colors,
        vertCount,
        start,
        end,
        me,
        ne,
        lowerW,
        cullMode,
        flipWinding,
      );
    } else if (stride === 3) {
      projectDirectTriangles(
        elements,
        item,
        positions,
        indices,
        uvs,
        normals,
        colors,
        start,
        end,
        me,
        ne,
        lowerW,
        cullMode,
        flipWinding,
      );
    } else if (stride === 2) {
      projectLines(
        elements,
        item,
        positions,
        indices,
        uvs,
        normals,
        colors,
        start,
        end,
        me,
        ne,
        lowerW,
        sign,
      );
    } else {
      projectPoints(
        elements,
        item,
        positions,
        indices,
        uvs,
        normals,
        colors,
        start,
        end,
        me,
        ne,
        lowerW,
      );
    }

    if (elements.length > countBefore) {
      if (!hasLayerSample) {
        firstLayer = item.renderLayer;
        firstOrder = item.renderOrder;
        hasLayerSample = true;
      } else if (
        item.renderLayer !== firstLayer ||
        item.renderOrder !== firstOrder
      ) {
        uniformLayerOrder = false;
      }
    }
  }

  let finalElements = elements;
  if (options.sortElements !== false && elements.length > 1) {
    if (uniformLayerOrder) {
      finalElements = sortUniformPrimitives(elements, sign);
    } else {
      elements.sort((a, b) => order(a.item, a.depth, b.item, b.depth));
    }
  }
  return { objects, lights, elements: finalElements };
}
