import type { Vector3 } from "@fourjs/math";
import type { Node } from "@fourjs/scene";
import type { TrianglePickSurface } from "./triangle-data.js";
/** Point vertices, disconnected pairs, open strips and closed loops. */
export type PickPrimitiveKind =
  "points" | "line-segments" | "line-strip" | "line-loop";
/** Exact primitive provenance and closest pair in world coordinates. For points index is the vertex index, for segments it is the start offset in the draw stream. */
export interface PrimitivePickSurface {
  kind: PickPrimitiveKind;
  index: number;
  vertexA: number;
  vertexB: number;
  distanceToRay: number;
  pointOnRay: Vector3;
  pointOnPrimitive: Vector3;
}
/** One intersection between a pick ray and a {@link Pickable}. */
export interface PickHit {
  /** The candidate's node. */
  node: Node;
  /**
   * World-space distance from the ray origin (the near plane) along the ray. Zero when the ray starts inside the box.
   */
  distance: number;
  /**
   * World-space entry point. For line hits this is the nearest position on the segment. A **pooled** vector owned by the hit — read it or
   * copy it, never keep it across the next {@link pick} into the same array.
   */
  point: Vector3;
  /** Pooled source-face details for exact triangle hits. Bounds and pixel-only hits omit them. */
  surface?: TrianglePickSurface;
  /** Closest points and source indices for an exact point or line hit. */
  primitive?: PrimitivePickSurface;
}
