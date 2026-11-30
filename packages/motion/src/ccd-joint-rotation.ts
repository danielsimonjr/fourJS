import { Euler, Quaternion, Vector3 } from "@fourjs/math";

/** Constraints on a CCD joint's local rotation, expressed in XYZ Euler radians. */
export interface CCDRotationBounds {
  readonly min?: Readonly<Pick<Vector3, "x" | "y" | "z">>;
  readonly max?: Readonly<Pick<Vector3, "x" | "y" | "z">>;
}

/** Clamps a solved local joint quaternion to its Euler stops. A pair of stops may span ±π. */
export function constrainCCDRotation(
  rotation: Quaternion,
  bounds: CCDRotationBounds,
  out = new Quaternion(),
): Quaternion {
  if (!bounds.min && !bounds.max) return out.copy(rotation);
  const angles = new Euler().setFromQuaternion(rotation);
  for (const axis of ["x", "y", "z"] as const) {
    const lo = bounds.min?.[axis],
      hi = bounds.max?.[axis];
    if (
      (lo !== undefined && !Number.isFinite(lo)) ||
      (hi !== undefined && !Number.isFinite(hi)) ||
      (lo !== undefined && hi !== undefined && lo > hi)
    )
      throw new RangeError(
        "CCD rotation stops must be finite, ordered angles.",
      );
    let value = angles[axis];
    if (lo !== undefined && hi !== undefined) {
      const center = lo / 2 + hi / 2,
        turn = 2 * Math.PI;
      value =
        center +
        ((((value - center + Math.PI) % turn) + turn) % turn) -
        Math.PI;
    }
    angles[axis] = Math.min(hi ?? Infinity, Math.max(lo ?? -Infinity, value));
  }
  return out.setFromEuler(angles);
}
