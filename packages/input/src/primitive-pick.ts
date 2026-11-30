import { Ray, Vector3, type Matrix4 } from "@fourjs/math";
import { assertAlphaMask, samplePickAlpha } from "./pick-alpha.js";
import type { Node } from "@fourjs/scene";
import type { PickableAlphaMask } from "./pick-alpha.js";
import type {
  PickHit,
  PickPrimitiveKind,
  PrimitivePickSurface,
} from "./pick-data.js";
export type { PickPrimitiveKind, PrimitivePickSurface } from "./pick-data.js";

/** World-transform owner, local bounds and optional alpha mask of a primitive candidate. */
export interface CandidateBounds {
  node: Node;
  boundsMin: Vector3;
  boundsMax: Vector3;
  alphaMask?: PickableAlphaMask;
}

/** Source arrays compatible with native BufferGeometry. Positions are local XYZ triples. */
export interface PickPrimitiveData {
  readonly positions: Float32Array;
  readonly indices?: Uint16Array | Uint32Array;
  /** Live geometry draw range, in index or vertex entries, intersected with the pick options. */
  readonly drawRange?: Readonly<{ start: number; count: number }>;
}
/** World-space hit radius and ray distance range, with a source draw range in vertices or index entries. */
export interface PrimitivePickOptions {
  threshold?: number;
  near?: number;
  far?: number;
  start?: number;
  count?: number;
}
type PrimitiveHit = PickHit & { primitive: PrimitivePickSurface };
const pools = new WeakMap<PickHit[], PrimitiveHit[]>();

/** An opt-in CPU narrow phase for point and line candidates. Distances and thresholds stay in world units under nonuniform transforms. */
export class PrimitivePickGeometry {
  readonly threshold: number;
  readonly near: number;
  readonly far: number;
  readonly start: number;
  readonly count: number;
  readonly #ray = new Ray();
  readonly #a = new Vector3();
  readonly #b = new Vector3();
  readonly #onRay = new Vector3();
  readonly #onShape = new Vector3();
  constructor(
    readonly kind: PickPrimitiveKind,
    readonly geometry: PickPrimitiveData,
    options: PrimitivePickOptions = {},
  ) {
    this.threshold = options.threshold ?? 1;
    this.near = options.near ?? 0;
    this.far = options.far ?? Infinity;
    this.start = options.start ?? 0;
    this.count = options.count ?? Infinity;
    if (
      !Number.isFinite(this.threshold) ||
      this.threshold < 0 ||
      !Number.isFinite(this.near) ||
      this.near < 0 ||
      !(this.far >= this.near)
    )
      throw new RangeError(
        "Invalid primitive picking distance range or threshold.",
      );
    if (
      !Number.isSafeInteger(this.start) ||
      this.start < 0 ||
      !(
        this.count === Infinity ||
        (Number.isSafeInteger(this.count) && this.count >= 0)
      )
    )
      throw new RangeError("Invalid primitive picking draw range.");
  }
  /** Conservative world-unit padding for the picker's initial bounds test. */
  get broadPhasePadding(): number {
    return this.threshold;
  }

  /** Checks whether a world-space closest pair lies within this segment's stroke. */
  protected acceptsSegment(
    gapSquared: number,
    radiusSquared: number,
    _a: Vector3,
    _b: Vector3,
  ): boolean {
    return gapSquared <= radiusSquared;
  }
  /** Appends visible intersections into the picker's pooled output. */
  intersect(
    candidate: CandidateBounds,
    world: Matrix4,
    origin: Vector3,
    direction: Vector3,
    out: PickHit[],
    next: number,
    _viewer?: Node,
  ): number {
    const { positions, indices, drawRange } = this.geometry;
    const geometryStart = drawRange?.start ?? 0;
    const geometryCount = drawRange?.count ?? Infinity;
    if (
      !Number.isSafeInteger(geometryStart) ||
      !(geometryCount === Infinity || Number.isSafeInteger(geometryCount))
    ) {
      throw new RangeError(
        "Invalid geometry draw interval for primitive picking.",
      );
    }
    const start = Math.max(this.start, geometryStart);
    const end = Math.min(
      indices?.length ?? positions.length / 3,
      this.start + this.count,
      geometryStart + geometryCount,
    );
    const points = this.kind === "points",
      loop = this.kind === "line-loop";
    const mask =
      candidate.node.hitTestMode === null ? candidate.alphaMask : undefined;
    if (mask) assertAlphaMask(mask, candidate.node);
    let pool = pools.get(out);
    if (!pool) {
      pool = [];
      pools.set(out, pool);
    }
    const ray = this.#ray.set(origin, direction);
    const thresholdSq = this.threshold * this.threshold;
    const last = points || (loop && end - start > 1) ? end : end - 1;
    for (let i = start; i < last; i += this.kind === "line-segments" ? 2 : 1) {
      const a = indices?.[i] ?? i;
      const j = points ? i : i + 1 === end ? start : i + 1;
      const b = indices?.[j] ?? j;
      this.#a.fromArray(positions, a * 3).applyMatrix4(world);
      let gap: number;
      if (points) {
        this.#onShape.copy(this.#a);
        ray.closestPointToPoint(this.#a, this.#onRay);
        gap = this.#onShape.distanceToSquared(this.#onRay);
        if (!(gap < thresholdSq)) continue;
      } else {
        this.#b.fromArray(positions, b * 3).applyMatrix4(world);
        gap = ray.distanceSqToSegment(
          this.#a,
          this.#b,
          this.#onRay,
          this.#onShape,
        );
        if (!this.acceptsSegment(gap, thresholdSq, this.#a, this.#b)) continue;
      }
      const distance = origin.distanceTo(this.#onRay);
      if (distance < this.near || distance > this.far) continue;
      if (mask) {
        const length = points ? 0 : this.#a.distanceTo(this.#b);
        const u = length ? this.#a.distanceTo(this.#onShape) / length : 0;
        const x = positions[a * 3] + (positions[b * 3] - positions[a * 3]) * u;
        const y =
          positions[a * 3 + 1] +
          (positions[b * 3 + 1] - positions[a * 3 + 1]) * u;
        if (
          !samplePickAlpha(mask, candidate.boundsMin, candidate.boundsMax, x, y)
        )
          continue;
      }
      let hit = pool[next];
      if (!hit) {
        hit = {
          node: candidate.node,
          distance: 0,
          point: new Vector3(),
          primitive: {
            kind: this.kind,
            index: 0,
            vertexA: 0,
            vertexB: 0,
            distanceToRay: 0,
            pointOnRay: new Vector3(),
            pointOnPrimitive: new Vector3(),
          },
        };
        pool[next] = hit;
      }
      hit.node = candidate.node;
      hit.distance = distance;
      hit.point.copy(points ? this.#onRay : this.#onShape);
      const surface = hit.primitive;
      surface.kind = this.kind;
      surface.index = points ? a : i;
      surface.vertexA = a;
      surface.vertexB = b;
      surface.distanceToRay = Math.sqrt(gap);
      surface.pointOnRay.copy(this.#onRay);
      surface.pointOnPrimitive.copy(this.#onShape);
      out[next++] = hit;
    }
    return next;
  }
}

/** Builds a picking candidate from native point or line geometry. Override kind for a strip or loop represented by its original vertex stream. */
export function createPrimitivePickable(
  node: Node & {
    readonly geometry: PickPrimitiveData & {
      readonly mode: string;
      computeBounds(): { min: Vector3; max: Vector3 };
    };
  },
  options: PrimitivePickOptions & { kind?: PickPrimitiveKind } = {},
): CandidateBounds & { primitives: PrimitivePickGeometry } {
  const geometry = node.geometry;
  const kind =
    options.kind ??
    (geometry.mode === "points"
      ? "points"
      : geometry.mode === "lines"
        ? "line-segments"
        : undefined);
  if (!kind)
    throw new RangeError(
      "Point or line geometry is required for primitive picking.",
    );
  const bounds = geometry.computeBounds();
  return {
    node,
    boundsMin: bounds.min,
    boundsMax: bounds.max,
    primitives: new PrimitivePickGeometry(kind, geometry, options),
  };
}
