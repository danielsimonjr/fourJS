import type { UsdPrim } from "@fourjs/assets";
import {
  boxGeometry,
  sphereGeometry,
  coneGeometry,
  cylinderGeometry,
  capsuleGeometry,
  transformGeometry,
} from "@fourjs/geometry";
import { Matrix4 } from "@fourjs/math";

/** Tessellates a USD analytic shape using the schema's dimensions, axis and display primvars. */
export function usdPrimitive(prim: UsdPrim) {
  function dimension(key: string, fallback: number) {
    const value = prim.properties.get(key)?.value ?? fallback;
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0)
      throw new Error("Invalid USD shape dimension.");
    return value;
  }
  function geometry() {
    if (prim.typeName === "Cube") {
      const size = dimension("size", 2);
      return boxGeometry({ width: size, height: size, depth: size });
    }
    if (prim.typeName === "Sphere")
      return sphereGeometry({ radius: dimension("radius", 1) });
    if (!["Cylinder", "Cone", "Capsule"].includes(prim.typeName)) return;
    const capsule = prim.typeName === "Capsule",
      radius = dimension("radius", capsule ? 0.5 : 1),
      height = dimension("height", capsule ? 1 : 2),
      axis = prim.properties.get("axis")?.value ?? "Z";
    if (axis !== "X" && axis !== "Y" && axis !== "Z")
      throw new Error("Invalid USD shape axis.");
    const base = capsule
      ? capsuleGeometry({ radius, height, capSegments: 16 })
      : prim.typeName === "Cylinder"
        ? cylinderGeometry({ radius, height })
        : coneGeometry({ radius, height });
    if (axis === "Y") return base;
    try {
      return transformGeometry(
        base,
        axis === "X"
          ? new Matrix4().makeRotationZ(-Math.PI / 2)
          : new Matrix4().makeRotationX(Math.PI / 2),
      );
    } finally {
      base.dispose();
    }
  }
  const result = geometry();
  if (!result) return;
  try {
    const color = prim.properties.get("primvars:displayColor")?.value,
      opacity = prim.properties.get("primvars:displayOpacity")?.value;
    if (color !== undefined || opacity !== undefined) {
      const rgb =
        color === undefined
          ? [1, 1, 1]
          : Array.isArray(color)
            ? color[0]
            : undefined;
      const a =
        opacity === undefined
          ? 1
          : Array.isArray(opacity)
            ? opacity[0]
            : undefined;
      if (
        !Array.isArray(rgb) ||
        rgb.length !== 3 ||
        !rgb.every(
          (v): v is number => typeof v === "number" && Number.isFinite(v),
        ) ||
        typeof a !== "number" ||
        !Number.isFinite(a)
      )
        throw new Error("Invalid USD shape display color.");
      const colors = new Float32Array(result.vertexCount * 4);
      for (let i = 0; i < colors.length; i += 4)
        colors.set([rgb[0], rgb[1], rgb[2], a], i);
      result.colors = colors;
    }
    return result;
  } catch (error) {
    result.dispose();
    throw error;
  }
}
