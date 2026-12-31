import { convexGeometry, type Point3D } from "@fourjs/geometry";
import { GeneratedGeometry } from "./generated.js";

/** A flat-shaded, non-indexed hull. Input positions are sampled once. */
export class ConvexGeometry extends GeneratedGeometry<{
  points: readonly Point3D[];
}> {
  constructor(points: readonly Point3D[] = []) {
    if (points.length > 16384)
      throw new RangeError("Convex geometry exceeds 16,384 points.");
    super(
      points.length ? convexGeometry(points) : undefined,
      "ConvexGeometry",
      { points },
    );
  }
}
