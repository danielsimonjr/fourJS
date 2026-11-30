import { Matrix4, Vector3, Vector4 } from "@fourjs/math";
import { Camera, type Node } from "@fourjs/scene";
import {
  PrimitivePickGeometry,
  type CandidateBounds,
  type PickPrimitiveData,
  type PrimitivePickOptions,
} from "./primitive-pick.js";
import type { PickHit, PickPrimitiveKind } from "./pick-data.js";

/** Stroke diameter and additional hit tolerance use the same units. Pixel widths use the live viewport dimensions. */
export type WideLinePickOptions = Omit<PrimitivePickOptions, "threshold"> & {
  readonly width: number;
  readonly threshold?: number;
  readonly kind?: Exclude<PickPrimitiveKind, "points">;
} & (
    | { readonly units: "world" }
    | {
        readonly units: "pixels";
        readonly viewport: { readonly width: number; readonly height: number };
      }
  );

class WideLinePickGeometry extends PrimitivePickGeometry {
  readonly #clip = new Matrix4();
  readonly #start = new Vector4();
  readonly #end = new Vector4();
  readonly #pointer = new Vector3();
  #nearZero = false;
  #reversed = false;
  constructor(
    geometry: PickPrimitiveData,
    private readonly stroke: WideLinePickOptions,
  ) {
    super(stroke.kind ?? "line-strip", geometry, {
      ...stroke,
      threshold: (stroke.width + (stroke.threshold ?? 0)) / 2,
    });
    if (
      !(stroke.width > 0) ||
      !(stroke.threshold === undefined || stroke.threshold >= 0)
    )
      throw new RangeError("Invalid wide-line diameter or tolerance.");
  }
  override get broadPhasePadding(): number {
    return this.stroke.units === "pixels" ? Infinity : this.threshold;
  }
  override intersect(
    candidate: CandidateBounds,
    world: Matrix4,
    origin: Vector3,
    direction: Vector3,
    out: PickHit[],
    next: number,
    viewer?: Node,
  ): number {
    if (this.stroke.units === "pixels") {
      if (!(viewer instanceof Camera))
        throw new TypeError("Pixel-width line picking requires a camera ray.");
      const { width, height } = this.stroke.viewport;
      if (!(
        Number.isFinite(width) &&
        width > 0 &&
        Number.isFinite(height) &&
        height > 0
      ))
        throw new RangeError(
          "Expected positive finite picking viewport dimensions.",
        );
      viewer
        .getViewWorldMatrix(this.#clip)
        .invert()
        .premultiply(viewer.projectionMatrix);
      this.#pointer.copy(origin).add(direction).applyProjection(this.#clip);
      this.#nearZero = viewer.projectionDepthRange !== "negative-one-to-one";
      this.#reversed = viewer.projectionDepthRange === "reversed-zero-to-one";
    }
    return super.intersect(candidate, world, origin, direction, out, next);
  }
  private nearDistance(p: Vector4): number {
    return this.#reversed ? p.w - p.z : this.#nearZero ? p.z : p.w + p.z;
  }
  protected override acceptsSegment(
    gap: number,
    radiusSq: number,
    a: Vector3,
    b: Vector3,
  ): boolean {
    if (this.stroke.units === "world") return gap < radiusSq;
    const u = this.#start.set(a.x, a.y, a.z, 1).applyMatrix4(this.#clip),
      v = this.#end.set(b.x, b.y, b.z, 1).applyMatrix4(this.#clip);
    // Clip the centerline at the camera near plane before the perspective divide.
    const da = this.nearDistance(u),
      db = this.nearDistance(v);
    if (da < 0 && db < 0) return false;
    if (da < 0) u.lerp(v, da / (da - db));
    else if (db < 0) v.lerp(u, db / (db - da));
    if (u.w <= 0 || v.w <= 0) return false;
    const { width, height } = this.stroke.viewport;
    const x = ((u.x / u.w - this.#pointer.x) * width) / 2,
      y = ((u.y / u.w - this.#pointer.y) * height) / 2;
    const dx = ((v.x / v.w - u.x / u.w) * width) / 2,
      dy = ((v.y / v.w - u.y / u.w) * height) / 2,
      len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, -(x * dx + y * dy) / len)) : 0;
    const z = ((1 - t) * u.z) / u.w + (t * v.z) / v.w;
    return (
      z >= (this.#nearZero ? 0 : -1) &&
      z <= 1 &&
      (x + t * dx) ** 2 + (y + t * dy) ** 2 < radiusSq
    );
  }
}

/** Picks a rendered wide line by its original centerline, reporting closest world-space points and source vertex indices. */
export function createWideLinePickable(
  node: Node,
  centerline: PickPrimitiveData & {
    computeBounds(): { min: Vector3; max: Vector3 };
  },
  options: WideLinePickOptions,
): CandidateBounds & { primitives: PrimitivePickGeometry } {
  const bounds = centerline.computeBounds();
  return {
    node,
    boundsMin: bounds.min,
    boundsMax: bounds.max,
    primitives: new WideLinePickGeometry(centerline, options),
  };
}
