import type { UsdPrim } from "@fourjs/assets";
import {
  DirectionalLight,
  RectAreaLight,
  OrthographicCamera,
  PerspectiveCamera,
  PointLight,
  SpotLight,
} from "@fourjs/scene";
import { usdNumbers } from "./usd-geometry.js";

// Linear RGB blackbody chromaticities sampled from OpenUSD 26.11 at 500 K intervals.
const blackbody = [
  [4.305504, 0.118358, 0.0],
  [3.128523, 0.468227, 0.0],
  [2.520566, 0.646888, 0.020404],
  [2.068048, 0.769382, 0.13949],
  [1.771028, 0.844294, 0.272032],
  [1.564341, 0.892263, 0.405471],
  [1.414028, 0.924039, 0.533308],
  [1.300933, 0.94562, 0.652556],
  [1.213509, 0.960544, 0.762144],
  [1.144423, 0.970999, 0.862011],
  [1.088811, 0.978385, 0.952606],
  [1.043333, 0.983624, 1.034613],
  [1.005628, 0.987343, 1.108806],
  [0.973987, 0.989969, 1.175962],
  [0.947148, 0.991803, 1.236823],
  [0.924161, 0.993059, 1.292072],
  [0.904302, 0.993889, 1.342326],
  [0.887009, 0.994405, 1.388138],
  [0.871841, 0.994688, 1.429996],
];
/** Creates a native camera or punctual emitter for a USD optical prim. */
export function usdOptics(p: UsdPrim, units: number) {
  const value = (key: string) => p.properties.get(key)?.value;
  function number(key: string, fallback: number) {
    const n = value(key) ?? fallback;
    if (typeof n !== "number" || !Number.isFinite(n))
      throw new Error("Invalid USD optical parameter " + key);
    return n;
  }
  if (p.typeName === "Camera") {
    const width = number("horizontalAperture", 20.955),
      height = number("verticalAperture", 15.2908),
      focal = number("focalLength", 50);
    const x = number("horizontalApertureOffset", 0),
      y = number("verticalApertureOffset", 0);
    const [near, far] = usdNumbers(value("clippingRange") ?? [1, 1000000], 2);
    if (width <= 0 || height <= 0 || far <= near)
      throw new Error("Invalid USD camera volume.");
    let camera;
    if (value("projection") === "orthographic")
      camera = new OrthographicCamera({
        left: (x - width / 2) / 10,
        right: (x + width / 2) / 10,
        bottom: (y - height / 2) / 10,
        top: (y + height / 2) / 10,
        near,
        far,
      });
    else {
      if (focal <= 0 || near <= 0)
        throw new Error("Invalid USD perspective lens.");
      camera = new PerspectiveCamera({
        fieldOfView: 2 * Math.atan(height / (2 * focal)),
        aspect: width / height,
        autoAspect: false,
        filmGauge: Math.max(width, height) * units * 100,
        near,
        far,
      });
      if (x !== 0 || y !== 0)
        camera.setViewOffset(width, height, x, -y, width, height);
    }
    camera.metadata.focusDistance = number("focusDistance", 0) * units;
    camera.metadata.fStop = number("fStop", 0);
    return camera;
  }
  const area = p.typeName === "RectLight" || p.typeName === "DiskLight";
  if (p.typeName !== "DistantLight" && p.typeName !== "SphereLight" && !area)
    return;
  const color = usdNumbers(value("inputs:color") ?? [1, 1, 1], 3).slice() as [
    number,
    number,
    number,
  ];
  if (value("inputs:enableColorTemperature") === true) {
    const t =
      (Math.min(
        10000,
        Math.max(1000, number("inputs:colorTemperature", 6500)),
      ) -
        1000) /
      500;
    const i = Math.floor(t),
      a = blackbody[i],
      b = blackbody[Math.ceil(t)];
    for (let k = 0; k < 3; k++) color[k] *= a[k] + (b[k] - a[k]) * (t - i);
  }
  const intensity =
    number("inputs:intensity", 1) * 2 ** number("inputs:exposure", 0);
  const options = { color, intensity };
  if (area) {
    const disk = p.typeName === "DiskLight",
      radius = number("inputs:radius", 0.5);
    const width = disk
        ? Math.sqrt(Math.PI) * radius
        : number("inputs:width", 1),
      height = disk ? width : number("inputs:height", 1);
    if (width <= 0 || height <= 0)
      throw new Error("USD area emitter dimensions must be positive.");
    const normalized = value("inputs:normalize") === true;
    const light = new RectAreaLight({
      ...options,
      width,
      height,
      intensity: normalized ? intensity / (width * height) : intensity,
    });
    if (disk) light.metadata.usdDiskRadius = radius;
    return light;
  }
  if (p.typeName === "DistantLight") return new DirectionalLight(options);
  const shaping =
    value("inputs:shaping:cone:angle") !== undefined
      ? "inputs:shaping:cone:"
      : "shaping:cone:";
  const angle = (number(shaping + "angle", 180) * Math.PI) / 180;
  if (angle <= Math.PI / 2) {
    const softness = number(shaping + "softness", 0);
    return new SpotLight({
      ...options,
      outerConeAngle: angle,
      innerConeAngle: angle * (1 - softness),
    });
  }
  return new PointLight(options);
}
