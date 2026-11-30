import type { Quaternion } from "./quaternion.js";

/** Intrinsic rotation sequences whose first and last axes coincide. */
export type ProperEulerOrder = "XYX" | "XZX" | "YXY" | "YZY" | "ZXZ" | "ZYZ";

/** Writes the rotation through three successive intrinsic angles in radians. */
export function setQuaternionFromProperEuler(
  out: Quaternion,
  first: number,
  middle: number,
  last: number,
  order: ProperEulerOrder,
): Quaternion {
  const halfSum = (first + last) / 2;
  const halfDifference = (first - last) / 2;
  const cosMiddle = Math.cos(middle / 2);
  const sinMiddle = Math.sin(middle / 2);
  const outerAxis = cosMiddle * Math.sin(halfSum);
  const middleAxis = sinMiddle * Math.cos(halfDifference);
  const crossAxis = sinMiddle * Math.sin(halfDifference);
  const w = cosMiddle * Math.cos(halfSum);
  switch (order) {
    case "XYX":
      return out.set(outerAxis, middleAxis, crossAxis, w);
    case "YZY":
      return out.set(crossAxis, outerAxis, middleAxis, w);
    case "ZXZ":
      return out.set(middleAxis, crossAxis, outerAxis, w);
    case "XZX":
      return out.set(outerAxis, -crossAxis, middleAxis, w);
    case "YXY":
      return out.set(middleAxis, outerAxis, -crossAxis, w);
    case "ZYZ":
      return out.set(-crossAxis, middleAxis, outerAxis, w);
  }
}
