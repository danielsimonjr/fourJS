export {
  convertRgbaPixels,
  type RgbaPixelBuffer,
} from "./convert-rgba-pixels.js";
export {
  ColorManagement,
  type RgbSpaceDefinition,
} from "./color-management.js";
export { kelvinToLinearRGB } from "./temperature-color.js";
export const PACKAGE_NAME = "@fourjs/math";

export { constructionCount, resetConstructionCount } from "./alloc-counter.js";
export { Box2 } from "./box2.js";
export { Box3 } from "./box3.js";
export { boxIntersectsTriangle } from "./box-triangle.js";
export { Sphere } from "./sphere.js";
export { hsvToRGB, rgbToHSV, type ColorHSV } from "./hsv.js";
export type { ColorRGB, ColorRGBA, ColorSpace } from "./color.js";
export {
  type ColorHSL,
  CSS_COLOR_NAMES,
  hslToRGB,
  rgbToHSL,
  linearToSrgb,
  linearToSrgbRGB,
  linearToSrgbRGBA,
  parseColor,
  parseColorRGB,
  srgbToLinear,
  srgbToLinearRGB,
  srgbToLinearRGBA,
} from "./color.js";
export { Cylindrical } from "./cylindrical.js";
export { Frustum } from "./frustum.js";
export type { ComponentArray } from "./math-utils.js";
export { improvedNoise, SimplexNoise } from "./gradient-noise.js";
export { MathUtils } from "./math-utils.js";
export {
  quadraticBezier,
  cubicBezier,
  catmullRom,
} from "./curve-interpolations.js";
export {
  capsuleTriangleContact,
  CapsuleTriangleContact,
} from "./capsule-triangle.js";
export { Capsule } from "./capsule.js";
export { Line3 } from "./line3.js";
export { Matrix2 } from "./matrix2.js";
export { Matrix3, writeNormalMatrixOrIdentity } from "./matrix3.js";
export { Plane } from "./plane.js";
export { Triangle } from "./triangle.js";
export {
  Matrix4,
  WebGLCoordinateSystem,
  WebGPUCoordinateSystem,
} from "./matrix4.js";
export type { DepthRange } from "./matrix4.js";
export type { EulerOrder, QuaternionArray } from "./quaternion.js";
export { Quaternion } from "./quaternion.js";
export {
  setQuaternionFromProperEuler,
  type ProperEulerOrder,
} from "./proper-euler.js";
export { Euler } from "./euler.js";
export { OBB } from "./obb.js";
export { Ray } from "./ray.js";
export { rayBoxParameter } from "./ray-box.js";
export { Rectangle2 } from "./rectangle2.js";
export {
  ScalarColorMap,
  type ScalarColorPalette,
  type ScalarColorStop,
} from "./scalar-color-map.js";
export { Spherical } from "./spherical.js";
export { SphericalHarmonics3 } from "./spherical-harmonics3.js";
export { Vector2 } from "./vector2.js";
export { Vector3 } from "./vector3.js";
export { Vector4 } from "./vector4.js";
export {
  convertRgbColor,
  rgbLuminance,
  type RgbColorSpace,
} from "./rgb-spaces.js";
export {
  sampleRotation,
  sampleUnitDirection,
  sampleVectorComponents,
  type UniformRandomSource,
} from "./random-spatial.js";
export { createMulberry32, sampleUuid } from "./random-scalar.js";
export {
  unpackRgbHex,
  packRgbHex,
  formatRgbStyle,
  offsetRgbHSL,
  lerpRgbHSL,
} from "./color-interchange.js";
export { computePathFrames, type PathFrames } from "./path-frames.js";

export { rayTriangleParameter } from "./ray-triangle.js";
export { Halton2DSequence } from "./halton-2d-sequence.js";
export {
  Wgs84Ellipsoid,
  latLonFromDegrees,
  latLonToNormal,
  ecefFromLatLonAlt,
  latLonAltFromEcef,
  LocalTangentFrame,
  type LatLon,
  type LatLonAlt,
  type ReferenceEllipsoid,
} from "./geospatial.js";
