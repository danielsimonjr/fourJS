import { children, one, numbers, reject, type Element } from "./collada-xml.js";
import type { ModelBudget } from "./model-package.js";

/** COLLADA projection parameters. Fields of view are in degrees, magnitudes are half extents. */
export interface ColladaCamera {
  id: string;
  name?: string;
  projection: "perspective" | "orthographic";
  horizontal: number;
  vertical: number;
  aspect: number;
  near: number;
  far: number;
}
/** Photometric parameters in authored coordinates. Attenuation is constant, linear, quadratic. */
export interface ColladaLight {
  id: string;
  name?: string;
  type: "ambient" | "directional" | "point" | "spot";
  color: readonly number[];
  attenuation: readonly [number, number, number];
  falloffAngle: number;
  falloffExponent: number;
}
function scalar(
  el: Element,
  key: string,
  budget: ModelBudget,
): number | undefined {
  const entry = children(el, key);
  if (!entry.length) return undefined;
  const values = numbers(one(el, key), budget);
  if (values.length !== 1) reject("Invalid COLLADA " + key + ".");
  return values[0];
}
function camera(el: Element, budget: ModelBudget): ColladaCamera {
  const common = one(one(el, "optics"), "technique_common");
  const projections = common.children.filter(
    (c) => c.name === "perspective" || c.name === "orthographic",
  );
  if (projections.length !== 1) reject("Expected one COLLADA projection.");
  const p = projections[0],
    perspective = p.name === "perspective";
  let x = scalar(p, perspective ? "xfov" : "xmag", budget),
    y = scalar(p, perspective ? "yfov" : "ymag", budget);
  const aspect = scalar(p, "aspect_ratio", budget);
  const near = scalar(p, "znear", budget),
    far = scalar(p, "zfar", budget);
  if (
    (x === undefined && y === undefined) ||
    (x !== undefined && (x <= 0 || (perspective && x >= 180))) ||
    (y !== undefined && (y <= 0 || (perspective && y >= 180))) ||
    (aspect !== undefined && aspect <= 0) ||
    near === undefined ||
    far === undefined ||
    far <= near ||
    (perspective && near <= 0)
  )
    reject("Invalid COLLADA projection range.");
  const toExtent = (n: number) =>
    perspective ? Math.tan((n * Math.PI) / 360) : n;
  const fromExtent = (n: number) =>
    perspective ? (Math.atan(n) * 360) / Math.PI : n;
  if (x === undefined) x = fromExtent(toExtent(y!) * (aspect ?? 1));
  if (y === undefined) y = fromExtent(toExtent(x) / (aspect ?? 1));
  return {
    id: el.attrs.id,
    name: el.attrs.name,
    projection: perspective ? "perspective" : "orthographic",
    horizontal: x,
    vertical: y,
    aspect: toExtent(x) / toExtent(y),
    near,
    far,
  };
}
function light(el: Element, budget: ModelBudget): ColladaLight {
  const common = one(el, "technique_common"),
    sources = common.children.filter((c) =>
      ["ambient", "directional", "point", "spot"].includes(c.name),
    );
  if (sources.length !== 1) reject("Expected one COLLADA light source.");
  const s = sources[0],
    color = numbers(one(s, "color"), budget);
  if (color.length !== 3 || color.some((c) => c < 0))
    reject("Invalid COLLADA light color.");
  const attenuation: [number, number, number] = [
    scalar(s, "constant_attenuation", budget) ?? 1,
    scalar(s, "linear_attenuation", budget) ?? 0,
    scalar(s, "quadratic_attenuation", budget) ?? 0,
  ];
  const falloffAngle = scalar(s, "falloff_angle", budget) ?? 180,
    falloffExponent = scalar(s, "falloff_exponent", budget) ?? 0;
  if (
    attenuation.some((c) => c < 0) ||
    falloffAngle < 0 ||
    falloffAngle > 180 ||
    falloffExponent < 0
  )
    reject("Invalid COLLADA light parameters.");
  return {
    id: el.attrs.id,
    name: el.attrs.name,
    type: s.name as ColladaLight["type"],
    color,
    attenuation,
    falloffAngle,
    falloffExponent,
  };
}
/** Read shared camera projections and light parameters from document libraries. */
export function readColladaOptics(root: Element, budget: ModelBudget) {
  function library<T>(name: string, read: (e: Element, b: ModelBudget) => T) {
    const result = new Map<string, T>();
    for (const lib of children(root, "library_" + name + "s"))
      for (const e of children(lib, name)) {
        if (!e.attrs.id || result.has(e.attrs.id))
          reject("Missing or duplicate COLLADA " + name + " ID.");
        result.set(e.attrs.id, read(e, budget));
      }
    return result;
  }
  return {
    cameras: library("camera", camera),
    lights: library("light", light),
  };
}
