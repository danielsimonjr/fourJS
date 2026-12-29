/**
 * Picking and hit testing (§71) — the bounds tier.
 *
 * §71 asks for "one unified picking API [covering] 2D and 3D" over seven
 * strategies (analytic primitives, bounding volumes, path geometry,
 * ray/triangle, pixel alpha, GPU identifier buffer, custom callbacks). This
 * module ships the **bounding-volume** strategy, which is the one every other
 * strategy is built on top of: a camera ray from a normalized device
 * coordinate, tested against an axis-aligned box per candidate, nearest hit
 * first.
 *
 * ```ts
 * const hits: PickHit[] = [];            // allocated once, reused every pick
 * pick(camera, ndcX, ndcY, pickables, hits);
 * const nearest = hits[0];               // undefined when nothing was hit
 * ```
 *
 * ## Why the candidates are passed in (`Pickable`), not read off the scene
 *
 * `@fourjs/input` depends on `core`, `math`, and `scene` only (plan §3.1). It may
 * not import `@fourjs/render` or `@fourjs/geometry`, so it cannot see `Renderable`
 * or `BufferGeometry` and therefore cannot discover a node's bounds by itself —
 * and reversing that edge to let it try would put input below the renderer in
 * the layering, which the matrix forbids.
 *
 * The consequence is a better API rather than a worse one: picking takes a
 * **structural** candidate list, so anything with a box can be picked — a
 * renderable, a UI rectangle (§73), a collider's local AABB (§21), a hand-built
 * hot zone with no drawn geometry at all. The layer that *does* see geometry
 * builds the list:
 *
 * ```ts
 * // in the application, which may import @fourjs/geometry:
 * const bounds = renderable.geometry.computeBounds();
 * pickables.push({
 *   node: renderable,
 *   boundsMin: bounds.min,
 *   boundsMax: bounds.max,
 * });
 * ```
 *
 * `boundsMin`/`boundsMax` are **local** — the node's own space, before its
 * transform — which is exactly what `BufferGeometry.computeBounds()` returns
 * and exactly what a collider descriptor carries. Nothing has to be recomputed
 * when a node moves; a candidate list is rebuilt only when the *set* of
 * candidates changes.
 *
 * ## `node.hitTestMode` (§71; A-11's analytic tier, adopted RFC 0005 Q3)
 *
 * Since 2026-08-29 `Node.hitTestMode` exists and {@link pick} dispatches on it
 * per candidate:
 *
 * - **`null`** — the default, §71's *"the engine should select the cheapest
 *   valid method"*: the box test, refined by whatever data the candidate
 *   carries ({@link Pickable.triangles} first, then {@link Pickable.alphaMask}
 *   sampled at the refined distance). A candidate carrying neither is the
 *   plain bounds tier, byte-for-byte what it was before the field existed.
 * - **`"bounds"`** — the box alone; attached refinement data is deliberately
 *   ignored, because the author forced the cheapest method.
 * - **`"geometry"`** — exact ray/triangle against
 *   {@link Pickable.triangles}, which must be present (§85).
 * - **`"pixel"`** — the box hit must land on a present texel of
 *   {@link Pickable.alphaMask}, which must be present (§85).
 * - **`"gpu"`** — the candidate is skipped before its box is even tested:
 *   RFC 0005's id-buffer pass is that strategy's implementation, reached
 *   through {@link PickProvider}, and one pointer event must not resolve the
 *   node twice.
 *
 * A node absent from the candidate list is still not pickable at all — the
 * honest spelling of `hitTestMode = "none"`, unchanged.
 *
 * §71's remaining strategy names collapse into these tiers rather than into
 * code of their own. **Analytic primitive testing** and **path geometry
 * testing** are the `"geometry"` tier fed with a shape's tessellation: a §50
 * circle's parameters reach picking as the triangles `toPath()` + the fill
 * tessellator already produce for drawing, so what draws is what picks —
 * §51's flattening tolerance included — through one exact code path instead
 * of a per-primitive zoo. **Ray/triangle intersection** is that tier's own
 * name. The **GPU identifier buffer** landed with RFC 0005 (2026-08-28) in
 * `@fourjs/render` / `@fourjs/render-webgl`, adapted by `four`'s
 * `createPickProvider`; **pixel-alpha testing** for CPU-resident texels is
 * {@link Pickable.alphaMask} (alternative D). Custom rays use the candidate's runtime callback after the bounds test.
 *
 * ## Why the box test runs in local space
 *
 * A candidate's box is tested by transforming the **ray** into the node's local
 * space (through the inverse of its world matrix) rather than by transforming
 * the **box** into world space. The two are not equivalent:
 *
 * - Transforming eight corners and taking their world-space extent produces an
 *   axis-aligned box that *contains* the rotated box and is strictly larger
 *   whenever the rotation is not a multiple of a quarter turn — a thin bar
 *   rotated 45° inflates into a square with roughly half its area empty.
 *   Everything in that empty margin becomes a false hit.
 * - Transforming the ray instead tests the true **oriented** box. It is exact
 *   under any affine transform — rotation, non-uniform scale, shear from a
 *   parent — and it costs one matrix inversion per candidate instead of eight
 *   point transforms plus a min/max fold.
 *
 * It also makes the returned distance come out right for free. The local ray
 * direction is deliberately **not** re-normalized: writing the local ray as
 * `O_local + t · D_local` with `D_local = M⁻¹ · d_world`, applying `M` gives
 * `O_world + t · d_world`, so with a unit `d_world` the parameter `t` solved in
 * local space *is* the world-space distance, whatever the node's scale. No
 * correction factor, no second transform to measure with.
 *
 * ## Allocation (plan D7)
 *
 * Both entry points are allocation-free in the steady state: module-level
 * scratch for the ray and the inverse matrix, and hit objects pooled per `out`
 * array exactly as `@fourjs/render`'s render list pools its items. Nothing here
 * is re-entrant — single-threaded input handling never calls user code
 * mid-pick.
 */

import type { StaticTriangleIndex } from "./static-triangle-index.js";
import {
  createPreparedRay,
  encodeTriangleSide,
  intersectTrianglePrepared,
  prepareRay,
  validateTriangleDrawRange,
  type TrianglePickSurface,
  type TrianglePickPool,
  type TrianglePickSide,
  type PickableTriangles,
} from "./triangle-data.js";
import { assertAlphaMask, samplePickAlpha } from "./pick-alpha.js";
import type { PrimitivePickGeometry } from "./primitive-pick.js";
import type { PickHit } from "./pick-data.js";
import type { PickableAlphaMask } from "./pick-alpha.js";
export type { PickHit } from "./pick-data.js";
export type { PickableAlphaMask } from "./pick-alpha.js";
import { FourError } from "@fourjs/core";
import { Matrix4, Vector3, type DepthRange, type OBB } from "@fourjs/math";
import {
  isLODVisible,
  resolveWorldTransform,
  type Camera,
  type Node,
} from "@fourjs/scene";

/** {@link rayBoxParameter}'s "no intersection" sentinel; every hit has `t >= 0`. */
const MISS = -1;

/** Combined `cameraWorld · inverseProjection`, rebuilt by every ray. */
const unprojection = new Matrix4();

/** Far-plane unprojection, subtracted from the origin to get the direction. */
const farPoint = new Vector3();

/** The pick ray, in world space. */
const rayOrigin = new Vector3();
const rayDirection = new Vector3();

/** The pick ray, in the candidate's local space. */
const localOrigin = new Vector3();
const localDirection = new Vector3();

/** Reuses local callback rays and suspended world rays at each active query depth. */
const callbackRays: Vector3[][] = [];
let callbackDepth = 0;

/** Precomputed local-space watertight ray scratch for raw triangle picking. */
const preparedLocalRay = createPreparedRay();

/**
 * Per-node inverse-world cache (M4). Keyed by the node, validated by
 * `transform.worldVersion` — the public counter `resolveWorldTransform`
 * bumps on every recompute — so a static pickable inverts exactly once.
 * Weak: a dropped node takes its entry with it.
 */
interface InverseEntry {
  version: number;
  singular: boolean;
  readonly inverse: Matrix4;
}
const inverseCache = new WeakMap<Node, InverseEntry>();

/** Fast exact slab test identical to `rayBoxParameter(..., false)` without axis string lookups. */
function fastRayBox(
  origin: Vector3,
  direction: Vector3,
  min: Vector3,
  max: Vector3,
): number {
  let entry = 0;
  let exit = Infinity;

  const minX = min.x,
    maxX = max.x;
  if (!(minX <= maxX)) return MISS;
  const dx = direction.x,
    ox = origin.x;
  if (dx === 0) {
    if (!(ox >= minX && ox <= maxX)) return MISS;
  } else {
    const a = (minX - ox) / dx;
    const b = (maxX - ox) / dx;
    entry = Math.max(entry, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
  }

  const minY = min.y,
    maxY = max.y;
  if (!(minY <= maxY)) return MISS;
  const dy = direction.y,
    oy = origin.y;
  if (dy === 0) {
    if (!(oy >= minY && oy <= maxY)) return MISS;
  } else {
    const a = (minY - oy) / dy;
    const b = (maxY - oy) / dy;
    entry = Math.max(entry, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
  }

  const minZ = min.z,
    maxZ = max.z;
  if (!(minZ <= maxZ)) return MISS;
  const dz = direction.z,
    oz = origin.z;
  if (dz === 0) {
    if (!(oz >= minZ && oz <= maxZ)) return MISS;
  } else {
    const a = (minZ - oz) / dz;
    const b = (maxZ - oz) / dz;
    entry = Math.max(entry, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
  }

  if (!(entry <= exit && exit >= 0)) return MISS;
  const t = entry >= 0 ? entry : exit;
  return Number.isFinite(t) ? t : MISS;
}

/**
 * World-space broad phase: does the infinite line through the ray come within
 * the bounding sphere of the world-transformed box? Returns `false` only when
 * the box provably cannot be hit.
 *
 * Uses a sqrt-free Cauchy-Schwarz pre-check `(h0|a0| + h1|a1| + h2|a2|)^2 <=
 * 3 * (h0^2|a0|^2 + h1^2|a1|^2 + h2^2|a2|^2)` to reject ~95% of misses without
 * calling `Math.sqrt`, falling back to the exact tight sphere bound when close.
 */
function passesBroadPhase(
  world: Matrix4,
  min: Vector3,
  max: Vector3,
  padding = 0,
): boolean {
  const e = world.elements;
  if (e[3] !== 0 || e[7] !== 0 || e[11] !== 0 || e[15] !== 1) return true;
  const cx = (min.x + max.x) * 0.5;
  const cy = (min.y + max.y) * 0.5;
  const cz = (min.z + max.z) * 0.5;
  const dx = e[0] * cx + e[4] * cy + e[8] * cz + e[12] - rayOrigin.x;
  const dy = e[1] * cx + e[5] * cy + e[9] * cz + e[13] - rayOrigin.y;
  const dz = e[2] * cx + e[6] * cy + e[10] * cz + e[14] - rayOrigin.z;
  const rdx = rayDirection.x;
  const rdy = rayDirection.y;
  const rdz = rayDirection.z;
  const crossX = dy * rdz - dz * rdy;
  const crossY = dz * rdx - dx * rdz;
  const crossZ = dx * rdy - dy * rdx;
  const distSq = crossX * crossX + crossY * crossY + crossZ * crossZ;

  const hx = (max.x - min.x) * 0.5;
  const hy = (max.y - min.y) * 0.5;
  const hz = (max.z - min.z) * 0.5;
  const sxSq = e[0] * e[0] + e[1] * e[1] + e[2] * e[2];
  const sySq = e[4] * e[4] + e[5] * e[5] + e[6] * e[6];
  const szSq = e[8] * e[8] + e[9] * e[9] + e[10] * e[10];
  if (padding === 0) {
    const looseRadiusSq =
      3 * (hx * hx * sxSq + hy * hy * sySq + hz * hz * szSq);
    if (distSq > looseRadiusSq * (1 + 1e-9) + 1e-300) return false;
  }
  const radius =
    padding +
    hx * Math.sqrt(sxSq) +
    hy * Math.sqrt(sySq) +
    hz * Math.sqrt(szSq);
  return !(distSq > radius * radius * (1 + 1e-9) + 1e-300);
}

/**
 * Writes the world-space picking ray through the normalized device coordinate
 * `(ndcX, ndcY)` into `outOrigin` and `outDirection` (§71).
 *
 * NDC runs `[-1, 1]` on both axes with **+Y up** (§7a), so `(-1, -1)` is the
 * bottom-left of the viewport and `(0, 0)` its centre; converting a pointer
 * position in CSS pixels into NDC is the pointer source's job (§72), not this
 * function's. The ray starts on the **near plane** and points into the scene,
 * `outDirection` normalized, and it is correct for both projections: a
 * perspective camera's rays fan out from the eye, an orthographic camera's are
 * all parallel and start at different places on the near plane.
 *
 * ```ts
 * const origin = new Vector3();
 * const direction = new Vector3();
 * createPickRay(camera, ndcX, ndcY, origin, direction);
 * ```
 *
 * The camera's **world matrix is resolved on demand**
 * (`resolveWorldTransform`), so a camera that has just moved — or that hangs
 * off a spring arm which has just moved — produces a correct ray without the
 * caller sequencing a resolve pass first. That walk is O(depth) and
 * version-cached, so on the normal path (the frame already resolved the scene)
 * it costs one comparison per ancestor.
 *
 * The camera's **projection is taken as-is**. `inverseProjectionMatrix` is
 * written by `Camera.updateProjectionMatrix`, which §47/WP-3.1 make explicit:
 * after changing a field like `aspect` on a resize, call it. Picking cannot do
 * that itself without guessing the `depthRange` the renderer used.
 *
 * The default depth convention follows the camera's last projection update.
 * An explicit `depthRange` overrides that value for custom projections. It
 * determines both the near-plane origin and, for reversed depth, the direction.
 *
 * Allocates nothing. A degenerate projection (a zero-sized view volume,
 * `near === far`) leaves `outDirection` zero-length rather than `NaN`; see
 * {@link pick}, which treats such a ray as hitting nothing.
 */
export function createPickRay(
  camera: Camera,
  ndcX: number,
  ndcY: number,
  outOrigin: Vector3,
  outDirection: Vector3,
  depthRange: DepthRange = camera.projectionDepthRange,
): void {
  // clip -> camera -> world, in one matrix: unprojecting is then a single
  // transform plus a perspective divide per point.
  camera
    .getViewWorldMatrix(unprojection)
    .multiply(camera.inverseProjectionMatrix);

  const nearZ =
    depthRange === "reversed-zero-to-one"
      ? 1
      : depthRange === "zero-to-one"
        ? 0
        : -1;
  outOrigin.set(ndcX, ndcY, nearZ).applyProjection(unprojection);
  // An infinite perspective far plane has no finite world-space endpoint.
  farPoint
    .set(
      ndcX,
      ndcY,
      camera.far === Infinity
        ? 0.5
        : depthRange === "reversed-zero-to-one"
          ? 0
          : 1,
    )
    .applyProjection(unprojection);

  outDirection.copy(farPoint).sub(outOrigin).normalize();
}

/**
 * A picking result provider this package does not implement (§71's `"gpu"` /
 * `"pixel"` id-buffer tier; RFC 0005, 2026-08-28) — the structural seam that
 * lets §72's event propagation dispatch on a pixel-picked target without
 * `@fourjs/input` gaining a render dependency.
 *
 * The whole contract: two normalized device coordinates in (the same
 * `[-1, 1]`, +Y-up pair {@link pick} takes), a `Node.id` out — or
 * `undefined` for "nothing there" — **asynchronously**, because every honest
 * GPU read-back is (RFC 0005 §4; a §9-tier explanation lives on
 * `@fourjs/render`'s `PickingService`, which is one implementation of this
 * seam via `@fourjs/four`'s `createPickProvider`). It names no render type, no
 * target, no texture, no scene — the fourth instance of the `FetchLike` /
 * `SurfaceSizedCamera` move — so a test satisfies it with a `Map` lookup and
 * no GPU at all:
 *
 * ```ts
 * const provider: PickProvider = {
 *   pick: (x, y) => Promise.resolve(x > 0 ? "node-3" : undefined),
 * };
 * ```
 *
 * The synchronous {@link pick} below is not changed and not deprecated: the
 * bounds tier stays the cheap default, and a provider is what a pointer
 * handler consults when bounds are not precise enough.
 */
export interface PickProvider {
  /** Resolves the front-most node id under `(ndcX, ndcY)`, or `undefined`. */
  pick(ndcX: number, ndcY: number): Promise<string | undefined>;
}

/**
 * §71's `"geometry"` strategy (A-11's analytic tier, 2026-08-29): the
 * tessellated triangles a candidate's true shape is made of, in the node's
 * **local space**, so a box hit can be confirmed — or rejected — by exact
 * ray/triangle intersection. The box stays the broad phase; the triangles are
 * what say a concave silhouette's notch, a circle's corner gap, or a mesh's
 * empty margin was *not* hit.
 *
 * The record is **structural** for the module header's reason: `@fourjs/input`
 * may not import `@fourjs/geometry` (plan §3.1), so the layout is
 * `BufferGeometry`'s own (`positions`/`indices`) without naming it, and the
 * layer that sees geometry builds the record in one line:
 *
 * ```ts
 * // in the application, which may import @fourjs/geometry:
 * pickable.triangles = { positions: geometry.positions, indices: geometry.indices };
 * ```
 *
 * ## The test
 *
 * watertight ray intersection per triangle, in the candidate's local space with the
 * deliberately unnormalized local ray — so, exactly as the box test's, the
 * reported parameter *is* the world-space distance under any affine
 * transform. Triangles are tested in index order and the smallest `t >= 0`
 * wins. Authored material sides select front or back faces; standalone triangles
 * are double-sided by default. A
 * triangle the ray runs exactly parallel to is skipped, as is any triangle
 * whose arithmetic degenerates to `NaN` — the same fail-toward-miss
 * discipline used by {@link rayBoxParameter}.
 *
 * ## Validation (§85), once per record
 *
 * A record is checked the first time it is consulted — lengths in threes, and
 * every index inside `positions` ("invalid geometry indices", §85) — then
 * remembered, because re-scanning an index array per pick would put an O(n)
 * pass on a hot path (`BufferGeometry` validates on assignment for the same
 * reason). In-place edits after that first consult are therefore **not**
 * re-validated — `markDirty`'s own rule — and an index left dangling by one
 * reads as `NaN` arithmetic, which misses rather than crashes.
 */
export type { PickableTriangles, TrianglePickSide } from "./triangle-data.js";

/**
 * A picking candidate: a node plus the box, **in that node's local space**,
 * that stands in for its shape (§71's bounding-volume strategy).
 *
 * Local rather than world bounds is what makes the candidate list cheap to keep
 * — see the module header — and what makes the hit test exact under rotation.
 * `BufferGeometry.computeBounds()` returns exactly this pair; a candidate whose
 * box is empty or inverted (`min > max` on any axis, the empty-geometry
 * convention) is never hit.
 */
export interface Pickable {
  /** The node the box belongs to, and the node a hit reports. */
  node: Node;
  /** Lower corner of the box, in `node`'s local space. */
  boundsMin: Vector3;
  /** Upper corner of the box, in `node`'s local space. */
  boundsMax: Vector3;
  /** Optional local-space oriented box enclosed by boundsMin/boundsMax. Refines the broad-phase bounds hit. */
  orientedBounds?: OBB;
  /**
   * §71's `"pixel"` refinement (RFC 0005 alternative D): confirm a box hit
   * against these texels' alpha before reporting it. Absent — every candidate
   * before this field existed — means the box alone decides, which keeps the
   * bounds tier byte-for-byte what it was.
   */
  alphaMask?: PickableAlphaMask;
  /**
   * §71's `"geometry"` refinement (A-11's analytic tier): confirm a box hit
   * by exact ray/triangle intersection against these local-space triangles,
   * refining the hit's distance and point to the actual surface. Absent —
   * every candidate before this field existed — means the box (and any
   * {@link Pickable.alphaMask}) decides as before. Consulted under
   * `hitTestMode` `null` and `"geometry"`; see {@link PickableTriangles}.
   */
  triangles?: PickableTriangles;
  /** Overrides the node material for exact triangle tests. Standalone triangle data accepts both faces. */
  side?: TrianglePickSide;
  /** Optional exact point or line shape. Reports each threshold hit when the node uses default or geometry picking. */
  primitives?: PrimitivePickGeometry;
  /** Custom narrow phase. Return a nonnegative world-distance parameter or null for a miss.
   * The two vectors are borrowed local-space snapshots valid until the callback returns. Direction preserves the scale of the world ray.
   * A callback may perform another pick using its own result array.
   */
  customRaycast?(
    origin: Vector3,
    direction: Vector3,
    boundsDistance: number,
  ): number | null;
  /** Prebuilt local-space triangle hierarchy for static meshes. Takes precedence over the live arrays. */
  triangleIndex?: StaticTriangleIndex;
  /** Submitted geometry query supplied by createMeshPickable. */
  triangleQuery?: Pick<StaticTriangleIndex, "intersectRay">;
}

/** Per-result-array storage for bounds, triangle and custom hits. */
const pools = new WeakMap<PickHit[], PickHit[]>();

/** Nearest first (§71). Ties keep candidate-list order, since `sort` is stable. */
function compareHits(a: PickHit, b: PickHit): number {
  return a.distance - b.distance;
}

/**
 * Records already validated by {@link assertTriangles}, so the O(n) index scan
 * runs once per record rather than once per pick — see the §85 section on
 * {@link PickableTriangles} for why (and for the in-place-edit caveat that
 * cache buys). A `WeakSet`, so a discarded record takes its entry with it.
 */
const validatedTriangles = new WeakSet<PickableTriangles>();

/**
 * Refuses a malformed {@link PickableTriangles} (§85) — a `positions` or
 * `indices` length that is not whole triangles, or an index outside
 * `positions` (§85's "invalid geometry indices"; the typed index arrays
 * cannot hold a negative or fractional one, so the upper bound is the whole
 * check). Refused rather than skipped, for {@link assertAlphaMask}'s reason:
 * a candidate that *asked* for exact testing and silently fell back to the
 * box would pick where the author's real shape is not. Validated where the
 * triangles are first consulted, then cached — see {@link validatedTriangles}.
 *
 * @throws FourError `INVALID_APPLICATION_STATE`.
 */
function assertTriangles(triangles: PickableTriangles, node: Node): void {
  if (validatedTriangles.has(triangles)) {
    return;
  }
  const { positions, indices } = triangles;
  const vertexCount = positions.length / 3;
  if (
    positions.length % 3 !== 0 ||
    (indices === undefined ? vertexCount % 3 !== 0 : indices.length % 3 !== 0)
  ) {
    throw new FourError(
      "INVALID_APPLICATION_STATE",
      `§71: malformed triangles on "${node.id}" — not whole triangles (§85).`,
      {
        context: {
          node: node.id,
          positionsLength: positions.length,
          indicesLength: indices?.length ?? null,
        },
      },
    );
  }
  if (indices !== undefined) {
    for (let i = 0; i < indices.length; i += 1) {
      if (indices[i] >= vertexCount) {
        throw new FourError(
          "INVALID_APPLICATION_STATE",
          `§71: triangle index outside positions on "${node.id}" (§85).`,
          { context: { node: node.id, index: indices[i], vertexCount } },
        );
      }
    }
  }
  validatedTriangles.add(triangles);
}

/**
 * Smallest `t >= 0` at which the module's local ray meets a triangle of
 * `triangles`, or {@link MISS} — §71's ray/triangle strategy, watertight ray intersection
 * per triangle (see {@link PickableTriangles} for the contract: unnormalized
 * local direction so `t` is world distance, index-order iteration so the
 * result is §33-deterministic, with optional material-side culling).
 *
 * Reads the module's local-ray scratch, so it must run while that still
 * describes this candidate — immediately after {@link rayBoxParameter}, exactly
 * as {@link samplePickAlpha} must.
 */
function intersectTriangles(
  triangles: PickableTriangles,
  surface: TrianglePickSurface | undefined,
  side: TrianglePickSide,
): number {
  const range = triangles.drawRange;
  if (range) validateTriangleDrawRange(range);
  const { positions, indices } = triangles;
  const start = Math.max(0, range?.start ?? 0);
  const end = Math.min(
    indices !== undefined ? indices.length : positions.length / 3,
    range ? range.start + range.count : Infinity,
  );
  if (!prepareRay(localOrigin, localDirection, preparedLocalRay)) return MISS;
  const sideCode = encodeTriangleSide(side);
  let best = Infinity;
  for (let corner = start; corner + 2 < end; corner += 3) {
    const t = intersectTrianglePrepared(
      preparedLocalRay,
      positions,
      indices,
      corner,
      surface,
      best,
      sideCode,
    );
    if (t >= 0 && t < best) best = t;
  }
  return best === Infinity ? MISS : best;
}

/**
 * Refuses a candidate whose node demanded a strategy its `Pickable` carries
 * no data for (§85) — `"geometry"` without {@link Pickable.triangles},
 * `"pixel"` without {@link Pickable.alphaMask}. Refused rather than fallen
 * back, because an explicit `hitTestMode` is precisely the author saying the
 * box is *not* an acceptable answer; and refused from here — after the box
 * gate, where the data would first be consulted — matching where a malformed
 * mask or triangle record is caught.
 *
 * @throws FourError `INVALID_APPLICATION_STATE`.
 */
function refuseMissingModeData(node: Node, mode: string, field: string): never {
  throw new FourError(
    "INVALID_APPLICATION_STATE",
    `§71: hitTestMode "${mode}" on "${node.id}" but its candidate carries no ${field} (§85).`,
    { context: { node: node.id, mode, field } },
  );
}

/**
 * Tests the picking ray through `(ndcX, ndcY)` against every candidate and
 * returns the hits, **nearest first** (§71).
 *
 * ```ts
 * const hits: PickHit[] = [];                 // reused
 * pick(camera, ndcX, ndcY, pickables, hits);
 * if (hits.length > 0) select(hits[0].node);  // hits[0] is the front-most
 * ```
 *
 * Each candidate is tested in **its own local space** — the ray is transformed
 * by the inverse of the node's world matrix, so a rotated or non-uniformly
 * scaled box is tested exactly rather than as an inflated world-space AABB (see
 * the module header). World matrices are resolved on demand per candidate, so
 * the result is correct mid-frame without a preceding resolve pass.
 *
 * Every hit reports the **entry** point: the first intersection at or after the
 * ray origin. A ray that starts inside a box hits it at distance 0; a box
 * entirely behind the near plane is not hit at all. `out` is truncated to the
 * number of hits, so an empty array means nothing was picked.
 *
 * Skipped rather than reported, in both cases because no meaningful answer
 * exists: a candidate with an **empty or inverted** box (the `min = +Infinity`
 * convention of an empty geometry), and one whose world matrix is **singular**
 * (a zero scale somewhere up its chain), which cannot be inverted and describes
 * a node collapsed to nothing. A degenerate camera whose ray has no direction
 * yields no hits at all.
 *
 * `node.hitTestMode` selects each candidate's strategy — the module header
 * has the full table. In brief: `null` (the default) refines the box hit by
 * whatever the candidate carries; `"bounds"`, `"geometry"` and `"pixel"`
 * force one strategy, the latter two **throwing** `FourError`
 * (`INVALID_APPLICATION_STATE`, §85) when their box is hit but the candidate
 * carries no {@link Pickable.triangles} / {@link Pickable.alphaMask}; and a
 * `"gpu"` candidate is never tested here at all. A geometry-refined hit
 * reports the distance and point of the triangle actually under the pointer,
 * not the box entry.
 *
 * Allocation follows plan D7: pass `out` and the steady state allocates
 * nothing — the hits are pooled per array and rewritten in place, which is why
 * a hit (and its `point`) read after the next `pick` into the same array
 * describes a different intersection. Omitting `out` allocates a fresh array
 * for authoring convenience.
 *
 * `depthRange` is forwarded to {@link createPickRay}; see there.
 */
export function pick(
  camera: Camera,
  ndcX: number,
  ndcY: number,
  pickables: readonly Pickable[],
  out: PickHit[] = [],
  depthRange: DepthRange = camera.projectionDepthRange,
  surfaces?: TrianglePickPool,
): PickHit[] {
  createPickRay(camera, ndcX, ndcY, rayOrigin, rayDirection, depthRange);
  return intersectCandidates(camera, pickables, out, surfaces);
}

/** Intersects a node's world-space forward (local −Z) ray using native hit-test modes.
 * Distances are in world units from the resolved node origin. */
export function pickFromNode(
  node: Node,
  pickables: readonly Pickable[],
  out: PickHit[] = [],
  surfaces?: TrianglePickPool,
): PickHit[] {
  const world = resolveWorldTransform(node);
  rayOrigin.setFromMatrixPosition(world);
  rayDirection.set(0, 0, -1).transformDirection(world).normalize();
  return intersectCandidates(node, pickables, out, surfaces);
}

function intersectCandidates(
  viewer: Node,
  pickables: readonly Pickable[],
  out: PickHit[],
  surfaces?: TrianglePickPool,
): PickHit[] {
  let pool = pools.get(out);
  if (!pool) {
    pool = [];
    pools.set(out, pool);
  }

  let count = 0;
  // A zero-length (or non-finite) direction means the camera could not produce
  // a ray; `> 0` is false for NaN too, which is the point.
  if (rayDirection.lengthSq() > 0) {
    for (let i = 0; i < pickables.length; i += 1) {
      const pickable = pickables[i];
      const node = pickable.node;
      const mode = node.hitTestMode;
      const exact = mode === null || mode === "geometry";
      // §71's "gpu" strategy is the id-buffer pass's to answer (RFC 0005),
      // reached through a PickProvider — the ray tier stands aside before the
      // box is even tested, so one pointer event cannot resolve the node
      // twice.
      if (mode === "gpu" || !isLODVisible(node, viewer)) {
        continue;
      }
      const min = pickable.boundsMin;
      const max = pickable.boundsMax;
      if (!(min.x <= max.x && min.y <= max.y && min.z <= max.z)) {
        continue;
      }

      const model = resolveWorldTransform(node);
      const viewNode = node as Node & {
        worldMatrixForView?(viewer: Node, world: Matrix4): Matrix4;
      };
      const world = viewNode.worldMatrixForView?.(viewer, model) ?? model;
      const primitives = exact ? pickable.primitives : undefined;
      if (!passesBroadPhase(world, min, max, primitives?.broadPhasePadding))
        continue;
      if (primitives) {
        count = primitives.intersect(
          pickable,
          world,
          rayOrigin,
          rayDirection,
          out,
          count,
          viewer,
        );
        continue;
      }
      const version = node.transform.worldVersion;
      let entry = inverseCache.get(node);
      if (entry === undefined) {
        entry = { version: -1, singular: false, inverse: new Matrix4() };
        inverseCache.set(node, entry);
      }
      if (world !== model || entry.version !== version) {
        const singular = world.determinant() === 0;
        entry.singular = singular;
        if (!singular) {
          entry.inverse.copy(world).invert();
        }
        // A per-view inverse cannot stand in for the model on the next pick.
        entry.version = world === model ? version : -1;
      }
      if (entry.singular) continue;
      const inverseWorld = entry.inverse;

      localOrigin.copy(rayOrigin).applyMatrix4(inverseWorld);
      localDirection.copy(rayDirection).transformDirection(inverseWorld);

      // `t` is a world-space distance despite being solved in local space —
      // the local direction is deliberately left unnormalized.
      let t = fastRayBox(localOrigin, localDirection, min, max);
      if (t !== MISS && pickable.orientedBounds) {
        t = pickable.orientedBounds.rayParameter(localOrigin, localDirection);
      }
      if (t === MISS) {
        continue;
      }

      // §71's refinements, dispatched on `node.hitTestMode` (module header):
      // the default `null` applies whatever the candidate carries — triangles
      // first, the mask sampled at the refined distance — which is exactly
      // the pre-field behaviour for every candidate that carries neither; an
      // explicit mode selects one strategy and requires its data (§85);
      // "bounds" runs neither block. Validated here — the first moment each
      // record is actually consulted.
      let surface: TrianglePickSurface | undefined;
      if (exact) {
        const side =
          pickable.side ??
          (node as Node & { material?: { side?: TrianglePickSide } }).material
            ?.side ??
          "double";
        const query = pickable.triangleQuery ?? pickable.triangleIndex;
        if (query || pickable.triangles) surface = surfaces?.at(count);
        if (query !== undefined) {
          t = query.intersectRay(localOrigin, localDirection, surface, side);
        } else if (pickable.triangles !== undefined) {
          assertTriangles(pickable.triangles, node);
          t = intersectTriangles(pickable.triangles, surface, side);
        } else if (mode === "geometry") {
          refuseMissingModeData(node, mode, "triangles");
        }
        if (t === MISS) continue;
      }
      if (mode === "custom") {
        if (!pickable.customRaycast)
          refuseMissingModeData(node, mode, "customRaycast");
        const frame = (callbackRays[callbackDepth++] ??= Array.from(
          { length: 4 },
          () => new Vector3(),
        ));
        frame[0].copy(rayOrigin);
        frame[1].copy(rayDirection);
        let distance: number | null;
        try {
          distance = pickable.customRaycast(
            frame[2].copy(localOrigin),
            frame[3].copy(localDirection),
            t,
          );
        } finally {
          rayOrigin.copy(frame[0]);
          rayDirection.copy(frame[1]);
          callbackDepth--;
        }
        if (distance === null) continue;
        if (!(Number.isFinite(distance) && distance >= 0))
          throw new RangeError("Invalid custom raycast distance.");
        t = distance;
      }
      const mask =
        mode === null || mode === "pixel" ? pickable.alphaMask : undefined;
      if (mask === undefined) {
        if (mode === "pixel") {
          refuseMissingModeData(node, mode, "alphaMask");
        }
      } else {
        // §71's `"pixel"` refinement (RFC 0005 alternative D): a candidate
        // that carries texels is hit only where they are present.
        assertAlphaMask(mask, node);
        if (
          !samplePickAlpha(
            mask,
            min,
            max,
            localOrigin.x + t * localDirection.x,
            localOrigin.y + t * localDirection.y,
          )
        ) {
          continue;
        }
      }

      const hit = (pool[count] ??= { node, distance: 0, point: new Vector3() });
      hit.surface = surface;
      hit.node = node;
      hit.distance = t;
      hit.point.copy(rayDirection).scale(t).add(rayOrigin);
      out[count] = hit;
      count += 1;
    }
  }

  out.length = count;
  out.sort(compareHits);
  return out;
}
