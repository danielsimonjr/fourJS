import { Euler, type EulerOrder } from "@fourjs/math";

/** Decodes the three finite radians and optional intrinsic axis order in Three Object JSON. */
export function parseThreeEuler(value: unknown): Euler {
  if (!Array.isArray(value) || (value.length !== 3 && value.length !== 4))
    throw new RangeError("Invalid Three Euler rotation width.");
  const [x, y, z, rawOrder] = value as unknown[];
  const order = rawOrder ?? "XYZ";
  if (typeof order !== "string" || !/^(XYZ|XZY|YXZ|YZX|ZXY|ZYX)$/.test(order))
    throw new RangeError("Invalid Three Euler rotation order.");
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof z !== "number" ||
    ![x, y, z].every(Number.isFinite)
  )
    throw new RangeError("Invalid Three Euler rotation angles.");
  return new Euler(x, y, z, order as EulerOrder);
}
