/**
 * Per-view render lists (§64 stages 2–3, §66 sort key 4; R-8) — the frame's one
 * list in, one view's draws out.
 *
 * ```ts
 * buildRenderList(scene, frameList);                 // once per frame
 * for (const view of views) {
 *   frustum.setFromViewProjection(viewProjection(view));
 *   buildViewRenderList(frameList, view, viewList, { frustum });
 *   draw(viewList);
 * }
 * ```
 *
 * §64 separates traversal, visibility and layer filtering, culling, item
 * generation, sorting, batching, encoding, and submission. `render-list.ts` is
 * stages 1, 2 and 4 plus the view-independent half of 5; this module is what
 * §64 leaves once a *view* exists — the layer filter resolved against a
 * viewport (stage 2), the frustum cull (stage 3), and the one sort key that
 * cannot be computed without a camera (§66 key 4).
 *
 * ## The frame builds one list; a view derives from it
 *
 * The alternative was a full `buildRenderList(root, list, mask)` per view, and
 * it was rejected on three independent grounds:
 *
 * - **Cost.** `benchmarks/render-batching.mjs` measures list construction at
 *   ~34 ms of a 78 ms 100 000-sprite frame — about 40% — because construction
 *   walks the scene, rebuilds derived geometry, and (for
 *   `buildInterpolatedRenderList`) composes a world matrix per item at
 *   `O(depth)`. A derivation is a linear scan over items that already exist.
 *   Split-screen would otherwise cost 2× the most expensive stage of the frame
 *   to answer a question that differs between the two views by a bitmask and
 *   six planes.
 * - **Side effects.** Traversal is not pure: it calls a particle system's
 *   `updateParticleInstances()` and reads a `Sprite`'s lazily-rebuilt geometry.
 *   Running it per view would repack every particle system once per view, so
 *   the *work a frame does* would depend on how many viewports were configured
 *   — which is the kind of coupling §33 asks the engine not to have even where
 *   the numbers happen to come out the same.
 * - **Frame state that is not a view's.** §69's shadow map is built from the
 *   frame's list before the view loop, deliberately (R-18): it is one map for
 *   one light, shared by every view, and filtering it by a view's mask would
 *   make the shadows in view A depend on the layer mask of view B. A base list
 *   that no view has touched is what makes that pass expressible at all.
 *
 * So: **the frame's list is the model, a view's list is a query over it.** The
 * derived list holds *the same pooled item objects* — nothing is copied, no
 * item is allocated, and `out` is the caller's array reused across views
 * exactly as the frame list is reused across frames. The two consequences are
 * the frame list's own, one level down: a derived list is only valid until the
 * next build into **either** array, and two lists that must be live at once
 * need two arrays.
 *
 * ## Determinism (§33)
 *
 * Selection preserves relative order. Perspective views with more than
 * one origin depth then use the five §66 keys. Flat and orthographic lists
 * preserve painter order for strokes and overlays. Depth measurements are
 * `same-runtime` at best where they touch culling — `Frustum` needs `sqrt` —
 * and neither feeds a number back into the simulation.
 */

import type { BufferGeometry } from "@fourjs/geometry";
import { Frustum, type Matrix4, Vector3 } from "@fourjs/math";
import { resolveWorldTransform, type Viewport } from "@fourjs/scene";

import { computeWorldBoundingSphere, type BoundingSphere } from "./bounds.js";
import {
  comparePass,
  compareRenderItems,
  viewLayerMask,
  type RenderItem,
} from "./render-list.js";

/** A stable in-pass comparator. Pooled items are valid only until the next list build. */
export type RenderItemSort = (
  a: Readonly<RenderItem>,
  b: Readonly<RenderItem>,
) => number;

/**
 * Per-view custom ordering for the WebGL and WebGPU color passes. Callbacks
 * receive positive forward distances in viewDepth, including orthographic views.
 * Ties retain normal draw order. Set a comparator to null to restore defaults.
 * Masks, layer and group boundaries, and forced depth draws retain their places.
 */
export class RenderListSorting {
  constructor(
    public opaqueSort: RenderItemSort | null = null,
    public transparentSort: RenderItemSort | null = null,
  ) {}
  /** Apply the selected comparators after culling and the default depth sort. */
  apply(items: RenderItem[], view: Viewport): void {
    if (items.length < 2 || (!this.opaqueSort && !this.transparentSort)) return;
    if (view.camera.projectionMatrix.elements[15] !== 0)
      measureDepth(items, view.camera.viewMatrix);
    sortViewPasses(items, this);
  }
}

/** Optional sorting policy for one viewport. */
export interface RenderListViewport extends Viewport {
  sorting?: RenderListSorting;
}

/**
 * Optional arguments of {@link buildViewRenderList}.
 *
 * An options object rather than positional parameters because the culling half
 * is the one a caller may legitimately not want — an editor overlay, a picking
 * pass, a diagnostic that has to see every item — and `{ frustum }` says which
 * half is being switched off at the call site.
 */
export interface ViewRenderListOptions {
  /**
   * Cull against this frustum (§87, §64 stage 3). Omit it, or pass `null`, and
   * the derivation is a layer filter only.
   *
   * The caller owns the frustum and the matrix it came from, because the
   * renderer already computes `projection · view` for its uniforms and this
   * module must not compute it a second time. See {@link Frustum} for the
   * clip-space convention.
   */
  frustum?: Frustum | null;
  /** Physical viewport dimensions and optional native point support, used when deriving view-specific geometry. */
  pixels?: { width: number; height: number; nativePoints?: boolean };
}

/**
 * Scratch for the cull, module-level and reused: one sphere for the whole
 * module, so culling a hundred thousand items allocates nothing (§7b, plan D7).
 *
 * Not re-entrant, which is fine on a single-threaded render path that calls no
 * user code — the same argument `render-list.ts` makes for its own scratch.
 */
const scratchSphere: BoundingSphere = { center: new Vector3(), radius: 0 };

/**
 * Derives the render list for one view from the frame's list, into `out`, and
 * returns `out` (§64 stages 2–3; R-8).
 *
 * Two filters, in this order and for a reason:
 *
 * 1. **§46's layer mask** — `view.layerMask` when the viewport sets one, the
 *    camera's own `layers` otherwise, which is §48's fallback rule resolved by
 *    {@link viewLayerMask} so that every caller spells it the same way. Both
 *    default to every layer, so a view that never mentions layers keeps every
 *    item.
 * 2. **§87's frustum test**, when `options.frustum` is given and the item says
 *    it may be culled. It runs second because it is the expensive one: a
 *    masked-out item never has its bounds computed.
 *
 * After truncation, perspective views spanning multiple depths apply §66
 * ordering. Flat lists and orthographic views retain the frame order.
 *
 * ## What is never culled
 *
 * - An item whose node set `frustumCulled = false` (§49). That is the flag's
 *   entire job: geometry a vertex shader displaces, a skybox, a node whose
 *   bounds lie about where it draws.
 * - A **particle system** (§36) that has not published live bounds. Its
 *   item carries the shared unit quad as `geometry`, so the quad's box is a
 *   square at the emitter and says nothing about the particles. The builders
 *   write `frustumCulled = false` in that case. When the emitter publishes
 *   a local AABB (`computeBounds`), they copy a world sphere onto
 *   `item.worldBounds` and set `frustumCulled` so this scan can hide it
 *   (R-8 follow-up b) — still no `kind` check here.
 * - An item whose geometry cannot be bounded — see
 *   {@link computeWorldBoundingSphere} for the three cases and why each one
 *   fails towards drawing.
 *
 * Explicit depth overrides and materials that bypass depth tests preserve
 * their place in the list. The perspective sorter handles the intervening
 * depth-tested runs independently.
 *
 * @param source the frame's list, from `buildRenderList` or
 * `buildInterpolatedRenderList`. Read only; the derived list shares its pooled
 * items, so building the frame list again invalidates both.
 * @param view the viewport being drawn (§48).
 * @param out rewritten and truncated in place, then returned. One array per
 * *concurrently live* list; views drawn one after another can share one.
 * @throws FourError `INVALID_SCENE_GRAPH` **in a development build** when the
 * resolved layer mask is not an integer in `[0, 0xffffffff]` (§85) — see
 * {@link viewLayerMask}.
 */
export function buildViewRenderList(
  source: readonly RenderItem[],
  view: RenderListViewport,
  out: RenderItem[],
  options: ViewRenderListOptions = {},
): RenderItem[] {
  selectViewItems(
    source,
    view,
    out,
    options.pixels,
    view.cullingFrustum ?? options.frustum,
    isOutsideFrustum,
  );
  if (out.length > 1 && view.camera.projectionMatrix.elements[15] === 0) {
    measureDepth(out, view.camera.viewMatrix);
    // A disabled-depth draw depends on its exact place among its neighbours.
    // Split instead of using a pairwise exception, which would make the
    // comparator non-transitive. Leave the common single run allocation-free.
    const p = view.camera.projectionMatrix.elements;
    let start = 0;
    let first = 0;
    let varied = false;
    for (let i = 0; i <= out.length; i++) {
      const item = out[i];
      if (item && !item.depthMode && item.material?.depthTest !== false) {
        // Two distinct origins can collapse onto one window depth. Treat
        // that as a painter tie even if a reversed backend can separate them.
        const depth = Math.fround(0.5 * (1 - p[10] + p[14] / item.viewDepth));
        if (i === start) first = depth;
        else if (depth !== first) varied = true;
        continue;
      }
      if (varied) {
        if (start === 0 && i === out.length) out.sort(compareRenderItems);
        else {
          const run = out.slice(start, i).sort(compareRenderItems);
          for (let j = start; j < i; j++) out[j] = run[j - start];
        }
      }
      start = i + 1;
      varied = false;
    }
  }
  view.sorting?.apply(out, view);
  return out;
}

function sortViewPasses(items: RenderItem[], sorting: RenderListSorting): void {
  const { opaqueSort, transparentSort } = sorting;
  for (let start = 0; start < items.length;) {
    const first = items[start];
    const compare = first.transparent ? transparentSort : opaqueSort;
    let end = start + 1;
    if (
      compare &&
      !first.clip?.maskPass &&
      !first.depthMode &&
      first.material?.depthTest !== false
    ) {
      while (
        end < items.length &&
        items[end].material?.depthTest !== false &&
        comparePass(first, items[end]) === 0
      )
        end++;
      if (end - start > 1) {
        if (start === 0 && end === items.length) items.sort(compare);
        else {
          const run = items.slice(start, end).sort(compare);
          for (let i = start; i < end; i++) items[i] = run[i - start];
        }
      }
    }
    start = end;
  }
}

/** Selects layers, LOD and view-dependent geometry without computing world bounds. */
export function buildUnculledViewRenderList(
  source: readonly RenderItem[],
  view: Viewport,
  out: RenderItem[],
  pixels?: ViewRenderListOptions["pixels"],
): RenderItem[] {
  return selectViewItems(source, view, out, pixels);
}

function selectViewItems(
  source: readonly RenderItem[],
  view: Viewport,
  out: RenderItem[],
  pixels?: ViewRenderListOptions["pixels"],
  frustum?: Pick<Frustum, "intersectsSphere"> | null,
  outside?: typeof isOutsideFrustum,
): RenderItem[] {
  const mask = viewLayerMask(view);
  const len = source.length;
  let cameraWorld: Matrix4 | undefined;
  let count = 0;

  if (frustum == null) {
    items: for (let index = 0; index < len; index += 1) {
      const item = source[index];
      if ((item.layers & mask) === 0) {
        continue;
      }
      if (item.lod != null) {
        cameraWorld ??= resolveWorldTransform(view.camera);
        const eye = cameraWorld.elements;
        for (
          let range: typeof item.lod | null = item.lod;
          range !== null;
          range = range.parent
        ) {
          const distance = Math.hypot(
            eye[12] - range.x,
            eye[13] - range.y,
            eye[14] - range.z,
          );
          if (range.group.selectForView(view.camera, distance) !== range.node)
            continue items;
        }
      }
      const geom = item.geometry as BufferGeometry & {
        itemForView?(
          item: RenderItem,
          view: Viewport,
          pixels?: ViewRenderListOptions["pixels"],
        ): RenderItem;
      };
      out[count] =
        geom.itemForView !== undefined
          ? geom.itemForView(item, view, pixels)
          : item;
      count += 1;
    }
    out.length = count;
    return out;
  }

  const planes =
    frustum instanceof Frustum &&
    frustum.intersectsSphere === Frustum.prototype.intersectsSphere &&
    (outside === undefined || outside === isOutsideFrustum)
      ? frustum.planes
      : null;
  if (planes !== null) {
    const p0 = planes[0],
      p1 = planes[1],
      p2 = planes[2],
      p3 = planes[3];
    const p4 = planes[4],
      p5 = planes[5],
      p6 = planes[6],
      p7 = planes[7];
    const p8 = planes[8],
      p9 = planes[9],
      p10 = planes[10],
      p11 = planes[11];
    const p12 = planes[12],
      p13 = planes[13],
      p14 = planes[14],
      p15 = planes[15];
    const p16 = planes[16],
      p17 = planes[17],
      p18 = planes[18],
      p19 = planes[19];
    const p20 = planes[20],
      p21 = planes[21],
      p22 = planes[22],
      p23 = planes[23];

    items: for (let index = 0; index < len; index += 1) {
      const item = source[index];
      if ((item.layers & mask) === 0) {
        continue;
      }
      if (item.lod != null) {
        cameraWorld ??= resolveWorldTransform(view.camera);
        const eye = cameraWorld.elements;
        for (
          let range: typeof item.lod | null = item.lod;
          range !== null;
          range = range.parent
        ) {
          const distance = Math.hypot(
            eye[12] - range.x,
            eye[13] - range.y,
            eye[14] - range.z,
          );
          if (range.group.selectForView(view.camera, distance) !== range.node)
            continue items;
        }
      }
      const geom = item.geometry as BufferGeometry & {
        itemForView?(
          item: RenderItem,
          view: Viewport,
          pixels?: ViewRenderListOptions["pixels"],
        ): RenderItem;
      };
      if (item.frustumCulled) {
        const published = item.worldBounds;
        if (published == null) {
          if (
            typeof (geom as Partial<BufferGeometry>).computeBounds ===
            "function"
          ) {
            const bounds = geom.computeBounds();
            const e = item.worldMatrix.elements;
            const e0 = e[0],
              e1 = e[1],
              e2 = e[2];
            const e4 = e[4],
              e5 = e[5],
              e6 = e[6];
            const e8 = e[8],
              e9 = e[9],
              e10 = e[10];
            let cx: number, cy: number, cz: number, rSq: number;
            if (
              e1 === 0 &&
              e2 === 0 &&
              e4 === 0 &&
              e6 === 0 &&
              e8 === 0 &&
              e9 === 0
            ) {
              const bc = (
                bounds as { center?: { x: number; y: number; z: number } }
              ).center;
              if (e0 === 1 && e5 === 1 && e10 === 1 && bc !== undefined) {
                cx = bc.x + e[12];
                cy = bc.y + e[13];
                cz = bc.z + e[14];
                const r = bounds.radius;
                rSq = r * r;
              } else {
                const min = bounds.min;
                const max = bounds.max;
                const halfX = (max.x - min.x) * 0.5;
                const halfY = (max.y - min.y) * 0.5;
                const halfZ = (max.z - min.z) * 0.5;
                cx = e0 * (min.x + halfX) + e[12];
                cy = e5 * (min.y + halfY) + e[13];
                cz = e10 * (min.z + halfZ) + e[14];
                const wx = (e0 < 0 ? -e0 : e0) * halfX;
                const wy = (e5 < 0 ? -e5 : e5) * halfY;
                const wz = (e10 < 0 ? -e10 : e10) * halfZ;
                rSq = wx * wx + wy * wy + wz * wz;
              }
            } else {
              const min = bounds.min;
              const max = bounds.max;
              const halfX = (max.x - min.x) * 0.5;
              const halfY = (max.y - min.y) * 0.5;
              const halfZ = (max.z - min.z) * 0.5;
              const localX = min.x + halfX;
              const localY = min.y + halfY;
              const localZ = min.z + halfZ;
              cx = e0 * localX + e4 * localY + e8 * localZ + e[12];
              cy = e1 * localX + e5 * localY + e9 * localZ + e[13];
              cz = e2 * localX + e6 * localY + e10 * localZ + e[14];
              const wx =
                (e0 < 0 ? -e0 : e0) * halfX +
                (e4 < 0 ? -e4 : e4) * halfY +
                (e8 < 0 ? -e8 : e8) * halfZ;
              const wy =
                (e1 < 0 ? -e1 : e1) * halfX +
                (e5 < 0 ? -e5 : e5) * halfY +
                (e9 < 0 ? -e9 : e9) * halfZ;
              const wz =
                (e2 < 0 ? -e2 : e2) * halfX +
                (e6 < 0 ? -e6 : e6) * halfY +
                (e10 < 0 ? -e10 : e10) * halfZ;
              rSq = wx * wx + wy * wy + wz * wz;
            }
            if (
              cx - cx === 0 &&
              cy - cy === 0 &&
              cz - cz === 0 &&
              rSq - rSq === 0
            ) {
              let d = p0 * cx + p1 * cy + p2 * cz + p3;
              if (d < 0 && d * d > rSq) continue;
              d = p4 * cx + p5 * cy + p6 * cz + p7;
              if (d < 0 && d * d > rSq) continue;
              d = p8 * cx + p9 * cy + p10 * cz + p11;
              if (d < 0 && d * d > rSq) continue;
              d = p12 * cx + p13 * cy + p14 * cz + p15;
              if (d < 0 && d * d > rSq) continue;
              d = p16 * cx + p17 * cy + p18 * cz + p19;
              if (d < 0 && d * d > rSq) continue;
              d = p20 * cx + p21 * cy + p22 * cz + p23;
              if (d < 0 && d * d > rSq) continue;
            }
          }
        } else {
          const pc = published.center;
          const cx = pc.x,
            cy = pc.y,
            cz = pc.z;
          const r = published.radius;
          const rSq = r * r;
          let d = p0 * cx + p1 * cy + p2 * cz + p3;
          if (d < 0 && d * d > rSq) continue;
          d = p4 * cx + p5 * cy + p6 * cz + p7;
          if (d < 0 && d * d > rSq) continue;
          d = p8 * cx + p9 * cy + p10 * cz + p11;
          if (d < 0 && d * d > rSq) continue;
          d = p12 * cx + p13 * cy + p14 * cz + p15;
          if (d < 0 && d * d > rSq) continue;
          d = p16 * cx + p17 * cy + p18 * cz + p19;
          if (d < 0 && d * d > rSq) continue;
          d = p20 * cx + p21 * cy + p22 * cz + p23;
          if (d < 0 && d * d > rSq) continue;
        }
      }
      out[count] =
        geom.itemForView !== undefined
          ? geom.itemForView(item, view, pixels)
          : item;
      count += 1;
    }
    out.length = count;
    return out;
  }

  items: for (let index = 0; index < len; index += 1) {
    const item = source[index];
    if ((item.layers & mask) === 0) {
      continue;
    }
    if (item.lod != null) {
      cameraWorld ??= resolveWorldTransform(view.camera);
      const eye = cameraWorld.elements;
      for (
        let range: typeof item.lod | null = item.lod;
        range !== null;
        range = range.parent
      ) {
        const distance = Math.hypot(
          eye[12] - range.x,
          eye[13] - range.y,
          eye[14] - range.z,
        );
        if (range.group.selectForView(view.camera, distance) !== range.node)
          continue items;
      }
    }
    if (item.frustumCulled && outside!(item, frustum)) {
      continue;
    }
    const geom = item.geometry as BufferGeometry & {
      itemForView?(
        item: RenderItem,
        view: Viewport,
        pixels?: ViewRenderListOptions["pixels"],
      ): RenderItem;
    };
    out[count] =
      geom.itemForView !== undefined
        ? geom.itemForView(item, view, pixels)
        : item;
    count += 1;
  }
  out.length = count;
  return out;
}

/**
 * Whether `item` lies wholly outside `frustum`.
 *
 * Prefers {@link RenderItem.worldBounds} when the builders published one
 * (today: a particle system with live AABB). Otherwise derives the sphere
 * from the item's geometry, which is the ordinary mesh / sprite path.
 */
function isOutsideFrustum(
  item: RenderItem,
  frustum: Pick<Frustum, "intersectsSphere">,
): boolean {
  const published = item.worldBounds;
  if (published !== undefined && published !== null) {
    return !frustum.intersectsSphere(published.center, published.radius);
  }
  return (
    computeWorldBoundingSphere(
      item.geometry,
      item.worldMatrix,
      scratchSphere,
    ) && !frustum.intersectsSphere(scratchSphere.center, scratchSphere.radius)
  );
}

/**
 * Measures every item's distance along `viewMatrix`'s forward axis, sorts the
 * list with §66's **sort key 4** in place, and returns it (R-10 key 4, 2026-08-09).
 *
 * ```ts
 * buildViewRenderList(frameList, view, viewList, { frustum });
 * sortRenderListByDepth(viewList, view.camera.viewMatrix);
 * ```
 *
 * Orthographic views and flat perspective scenes preserve paint order
 * because under LEQUAL a later coplanar draw wins. Explicitly invoking this
 * function requests all five keys even for these views.
 *
 * ## Why it is per-view, and why it could not be written before R-8
 *
 * Depth is measured along *a* camera. One list served every view until this
 * packet, so a depth key computed for one camera would have ordered every other
 * view of the same list by the wrong number: a key written then would have been
 * **wrong**, not merely disruptive (recorded 2026-08-09). Sorting a derived
 * list is what makes the measurement belong to the view that uses it — and it
 * is why this verb takes a view matrix rather than reading one off a camera the
 * list does not know about.
 *
 * ## Key 3 outranks key 4 (R-8 follow-up a)
 *
 * §66's order is layer → opaque/transparent → pipeline/material → depth →
 * explicit order. After writing `viewDepth`, this verb applies
 * {@link compareRenderItems} — the one comparator that carries every key.
 * Transparent items still sort back-to-front, but only *within* the same
 * pipeline and material.
 *
 * ## What is measured
 *
 * The item's **world-space origin** — the translation column of its
 * `worldMatrix` — transformed into view space, negated so that larger means
 * farther from the camera. Not the centroid of its bounds, and the difference
 * is worth stating because §66 asks for transparent sorting's limitations to be
 * documented: a long floor plane whose origin is at one corner sorts by that
 * corner, and two interpenetrating transparent surfaces cannot be ordered by
 * any single number at all. Per-triangle ordering, weighted-blended
 * transparency, and OIT are §66's own named extension points and none of them
 * is this function.
 *
 * A non-finite measurement — a `NaN` in a world matrix — is written as `0`
 * rather than propagated: a comparator that returns `NaN` makes
 * `Array.prototype.sort` produce an implementation-defined order, which would
 * turn one bad matrix into a scene-wide reordering.
 *
 * @param list a list to sort in place; normally the output of
 * {@link buildViewRenderList}, so that culled items cost no measurement.
 * @param viewMatrix the camera's view matrix (§47) — world space to camera
 * space, looking down `−Z` (§7a).
 */
export function sortRenderListByDepth(
  list: RenderItem[],
  viewMatrix: Matrix4,
): RenderItem[] {
  measureDepth(list, viewMatrix);
  return list.sort(compareRenderItems);
}

function measureDepth(list: RenderItem[], viewMatrix: Matrix4): void {
  const e = viewMatrix.elements;
  for (let index = 0; index < list.length; index += 1) {
    const item = list[index];
    const m = item.worldMatrix.elements;
    // Only the third row of the view matrix is needed: view-space `z` of the
    // world point `(m[12], m[13], m[14])`. Negated, because §7a's cameras look
    // down `−Z`, so a more negative `z` is farther away.
    const depth = -(e[2] * m[12] + e[6] * m[13] + e[10] * m[14] + e[14]);
    item.viewDepth = Number.isFinite(depth) ? depth : 0;
  }
}
