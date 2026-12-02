import {
  referenceIntegerOverload,
  nativeIntegerOverload,
  referenceOverloadColor,
  nativeOverloadColor,
} from "./shader-overload-reference.mjs";
import {
  interleavedGradientNoise as nativeGradientNoise,
  vogelDiskSample as nativeDiskSample,
  inspectShaderNode,
  shaderGrayscale,
  shaderSaturation,
  shaderVibrance,
  shaderHue,
  shaderCoordinateRandom,
  shaderTriangleNoise3d,
  shaderPosterize,
  shaderCdl,
  rotateShaderUv,
  rotateShaderPosition,
  spherizeShaderUv,
  spriteSheetShaderUv,
  equirectShaderUv,
  equirectShaderDirection,
  shaderParabola,
  shaderGain,
  shaderScreenPositionFromClip,
  shaderScreenPosition,
  shaderViewPosition,
  shaderPowerCurve,
  shaderSinc,
  blendShaderColors,
  type ShaderBlendMode,
  NodeMaterialBuilder,
  type ShaderCdlOptions,
} from "@fourjs/materials";
import { planeGeometry } from "@fourjs/geometry";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  emitShaderGraphGlsl,
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  emitShaderGraphWgsl,
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as THREE from "three/webgpu";
import {
  debug,
  abs,
  sign,
  negate,
  round,
  clamp,
  saturate,
  min,
  max,
  add,
  sub,
  mul,
  div,
  pow,
  exp,
  mod,
  step,
  stepElement,
  smoothstep,
  smoothstepElement,
  dot,
  cross,
  distance,
  length,
  normalize,
  reflect,
  refract,
  faceForward,
  faceforward,
  colorToDirection,
  directionToColor,
  dFdx,
  dFdy,
  fwidth,
  rand,
  blendBurn,
  blendDodge,
  blendScreen,
  blendOverlay,
  blendColor,
  getScreenPositionFromClip,
  getScreenPosition,
  getViewPosition,
  mat4,
  packNormalToRGB,
  unpackRGBToNormal,
  unpackNormal,
  rotate,
  interleavedGradientNoise,
  vogelDiskSample,
  oscSine,
  oscSquare,
  oscTriangle,
  oscSawtooth,
  transformDirection,
  transformNormalByViewMatrix,
  transformNormalByInverseViewMatrix,
  mat3 as threeMat3,
  mat4 as threeMat4,
  triNoise3D,
  grayscale,
  saturation,
  vibrance,
  hue,
  posterize,
  cdl,
  rotateUV,
  spherizeUV,
  spritesheetUV,
  equirectUV,
  equirectDirection,
  pow2,
  pow3,
  pow4,
  cbrt,
  reciprocal,
  inverseSqrt,
  inversesqrt,
  oneMinus,
  difference,
  lengthSq,
  sin,
  cos,
  tan,
  atan,
  asin,
  acos,
  radians,
  degrees,
  floor,
  ceil,
  trunc,
  fract,
  sqrt,
  log,
  log2,
  exp2,
  mix,
  mixElement,
  sinh,
  cosh,
  tanh,
  asinh,
  acosh,
  atanh,
  parabola,
  gain,
  pcurve,
  sinc,
  mat2,
  inverse,
  vec3,
  vec2,
  vec4,
  uniform,
  transpose,
  determinant,
  Fn,
  Loop,
  If,
  Break,
  Continue,
  int,
  select,
  uv,
  float,
} from "three/tsl";

// Column-major invertible projective transform with nonconstant W.
const probeProjection = new THREE.Matrix4().set(
  1.2,
  0,
  0,
  0.15,
  0,
  0.8,
  0,
  -0.12,
  0,
  0,
  1.1,
  0.1,
  0,
  0,
  0.25,
  1,
);
const inverseProbeProjection = probeProjection.clone().invert();

function isRotationOrder(value: unknown): value is THREE.EulerOrder {
  return ["XYZ", "XZY", "YXZ", "YZX", "ZXY", "ZYX"].includes(String(value));
}

const directionMatrix4 = new THREE.Matrix4().makeRotationFromEuler(
  new THREE.Euler(0.75, -0.5, 0.25),
);
directionMatrix4.setPosition(2, -3, 4);
const directionMatrix3 = new THREE.Matrix3().setFromMatrix4(directionMatrix4);
type ColorAdjustMode =
  "grayscale" | "saturation" | "vibrance" | "hue" | "posterize" | "cdl";

const colorAdjustWeights = [0.2, 0.3, 0.5] as const;
const colorAdjustCdl: ShaderCdlOptions = {
  slope: [1.5, 0.75, 1],
  offset: [-0.25, 0.125, 0],
  power: [1.5, 2, 0.5],
};

function isBlendMode(value: unknown): value is ShaderBlendMode {
  return (
    value === "burn" ||
    value === "dodge" ||
    value === "screen" ||
    value === "overlay" ||
    value === "source-over"
  );
}

function isColorAdjustMode(value: unknown): value is ColorAdjustMode {
  return (
    value === "grayscale" ||
    value === "saturation" ||
    value === "vibrance" ||
    value === "hue" ||
    value === "posterize" ||
    value === "cdl"
  );
}

async function probe(
  gpu: boolean,
  runtimeSelect:
    | boolean
    | "project"
    | "unproject"
    | "disk-sampling"
    | "integer-overloads"
    | "overloads"
    | "overload-conversions"
    | "logical"
    | "reduction"
    | "relational"
    | "direction3"
    | "direction4"
    | "signed-values"
    | "bounds"
    | "arithmetic"
    | "powers-and-modulo"
    | "derivatives"
    | "direction-aliases"
    | "thresholds"
    | "vector-geometry"
    | "normal-directions"
    | "triangle-noise"
    | "range"
    | "packing"
    | "plane-rotation"
    | THREE.EulerOrder
    | "waves"
    | "powers"
    | "reciprocals"
    | "magnitudes"
    | "trigonometry"
    | "inverse-trig"
    | "rounding"
    | "magnitudes-and-logs"
    | "mix-endpoints"
    | "inverse-2"
    | "inverse-3"
    | "inverse-4"
    | "hyperbolic"
    | "inverse-hyperbolic"
    | "curves"
    | "distort"
    | "debug-expression"
    | "atlas"
    | "equirect"
    | ColorAdjustMode
    | ShaderBlendMode = false,
  runtimeFold = false,
  earlyExit = false,
  skipIteration = false,
) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const referenceUsesWebGPU =
    gpu && (skipIteration || typeof runtimeSelect === "string");
  const ref = new THREE.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !referenceUsesWebGPU,
  });
  await ref.init();
  // r187's uniform uploader omits Matrix2Uniform. Assemble the TSL matrix
  // from two supported vec2 uniforms while native receives one mat2.
  const column0 = uniform(new THREE.Vector2()),
    column1 = uniform(new THREE.Vector2()),
    source = mat2(column0, column1),
    tail = uniform(new THREE.Vector2(0.02, 0.03));
  const cols = mat2(vec2(0.6, 0.1), vec2(0.2, 0.7)),
    product = source.mul(cols);
  const v = product.mul(vec2(0.4, 0.7)).add(tail),
    row = vec2(0.3, 0.2).mul(transpose(source));
  const mat = new THREE.MeshBasicNodeMaterial();
  mat.fragmentNode = vec4(v, row.x, determinant(source));
  const gate = uniform(0);
  if (runtimeSelect) {
    const left = uv().x.lessThan(0.5);
    const a = select(left, vec2(0.2, 0.4), vec2(0.6, 0.8));
    const pick = select(gate.notEqual(0), a, vec2(1, 0));
    const x = uv().x;
    const blue = select(
      x.equal(0.375),
      float(1),
      select(x.greaterThanEqual(0.625), float(0.5), float(0)),
    );
    const alpha = select(
      x.lessThanEqual(0.375),
      float(1),
      select(x.greaterThan(0.625), float(0.75), float(0.25)),
    );
    mat.fragmentNode = vec4(pick, blue, alpha);
  }
  if (runtimeSelect === "project" || runtimeSelect === "unproject") {
    const x = uv().x,
      y = gate.mul(0.125).add(0.5);
    const point = vec3(x.sub(0.5), y.sub(0.5), x.mul(0.6));
    if (runtimeSelect === "project") {
      const projection = mat4(probeProjection);
      mat.fragmentNode = vec4(
        getScreenPosition(point, projection),
        getScreenPositionFromClip(projection.mul(vec4(point, 1))),
      );
    } else {
      const view = getViewPosition(vec2(x, y), x, mat4(inverseProbeProjection));
      mat.fragmentNode = vec4(view.mul(0.25).add(0.5), 1);
    }
  }
  if (runtimeSelect === "overloads" || runtimeSelect === "overload-conversions")
    mat.fragmentNode = referenceOverloadColor(
      gate,
      runtimeSelect === "overload-conversions",
    );
  if (runtimeSelect === "integer-overloads")
    mat.fragmentNode = referenceIntegerOverload(gate);
  if (runtimeSelect === "logical") {
    const a = uv().x.lessThan(0.5),
      b = gate.notEqual(0);
    mat.fragmentNode = vec4(
      float(a.and(b)),
      float(a.or(b)),
      float(a.xor(b)),
      float(b.not()),
    );
  }
  if (runtimeSelect === "direction3" || runtimeSelect === "direction4") {
    const dir = vec3(uv().x.sub(0.5), gate.add(0.375), -0.7);
    const matrix =
      runtimeSelect === "direction3"
        ? threeMat3(directionMatrix3)
        : threeMat4(directionMatrix4);
    mat.fragmentNode = vec4(
      transformDirection(dir, matrix).x,
      transformNormalByViewMatrix(dir, matrix).y,
      transformNormalByInverseViewMatrix(dir, matrix).xy,
    )
      .mul(0.5)
      .add(0.5);
  }
  if (runtimeSelect === "reduction") {
    const a = uv().x.lessThan(0.5),
      b = gate.notEqual(0);
    const pair = vec2(float(a), float(b));
    const triple = vec4(pair, 0, 1);
    mat.fragmentNode = vec4(
      float(pair.notEqual(vec2(0)).any()),
      float(pair.notEqual(vec2(0)).all()),
      float(triple.xyz.notEqual(vec4(0).xyz).all()),
      float(triple.notEqual(vec4(0)).any()),
    );
  }
  if (runtimeSelect === "relational") {
    const a = vec3(uv().x, gate, -1),
      b = vec3(0.375, 0, -1);
    const weights = vec3(1, 2, 4);
    const lt = vec3(a.lessThan(b)).dot(weights),
      le = vec3(a.lessThanEqual(b)).dot(weights);
    const gt = vec3(a.greaterThan(b)).dot(weights),
      ge = vec3(a.greaterThanEqual(b)).dot(weights);
    const eq = vec3(a.equal(b)).dot(weights),
      ne = vec3(a.notEqual(b)).dot(weights);
    mat.fragmentNode = vec4(
      lt.add(le.mul(8)).div(64),
      gt.add(ge.mul(8)).div(64),
      eq.add(ne.mul(8)).div(64),
      vec3(a.lessThan(0)).dot(weights).div(8),
    );
  }
  if (runtimeSelect === "signed-values") {
    const x = uv().x.mul(1.5).sub(0.75).add(gate.mul(0.18));
    mat.fragmentNode = vec4(
      abs(x),
      sign(x).mul(0.25).add(0.5),
      negate(x).mul(0.25).add(0.5),
      round(x.mul(2.25)).mul(0.2).add(0.5),
    );
  }
  if (runtimeSelect === "bounds") {
    const x = uv().x.mul(1.5).sub(0.75).add(gate.mul(0.18));
    mat.fragmentNode = vec4(
      clamp(x, 0.125, 0.75),
      saturate(x),
      min(x, 0.375).add(0.5),
      max(x, -0.25).mul(0.5).add(0.5),
    );
  }
  if (runtimeSelect === "arithmetic") {
    const x = uv().x.mul(1.5).sub(0.75).add(gate.mul(0.18));
    mat.fragmentNode = vec4(
      add(x, 0.75),
      sub(0.625, x),
      mul(x, x),
      div(0.25, x.add(1.5)),
    );
  }
  if (runtimeSelect === "powers-and-modulo") {
    const x = uv().x.mul(1.5).sub(0.75).add(gate.mul(0.18));
    mat.fragmentNode = vec4(
      pow(x.add(1), 2.5).mul(0.25),
      exp(x).mul(0.4),
      mod(x, 0.375).add(0.4),
      mod(x, -0.625).add(0.75),
    );
  }
  if (runtimeSelect === "derivatives") {
    const v = uv()
      .x.mul(uv().y)
      .add(uv().x.mul(gate.mul(0.25)));
    mat.fragmentNode = vec4(
      dFdx(v).add(0.5),
      dFdy(v).add(0.5),
      fwidth(v),
      rand(vec2(uv().x.sub(0.5), gate)),
    );
  }
  if (runtimeSelect === "direction-aliases") {
    const v = vec3(uv().x, gate.mul(0.25).add(0.5), 0.25);
    mat.fragmentNode = vec4(
      directionToColor(v).xy,
      colorToDirection(v).x.mul(0.25).add(0.5),
      faceforward(v, v, vec3(-1, 0, 0)).x,
    );
  }
  if (runtimeSelect === "thresholds") {
    const x = uv().x.mul(1.5).sub(0.75).add(gate.mul(0.18));
    mat.fragmentNode = vec4(
      step(0.25, x),
      stepElement(x, -0.25),
      smoothstep(-0.5, 0.625, x),
      smoothstepElement(x, -0.625, 0.875),
    );
  }
  if (runtimeSelect === "vector-geometry") {
    const x = uv().x.mul(1.5).sub(0.75).add(gate.mul(0.18));
    const v = vec3(x, 0.3, -0.7),
      w = vec3(0.5, x, 0.25);
    mat.fragmentNode = vec4(
      dot(v, w).mul(0.25).add(0.5),
      cross(v, w).x.mul(0.25).add(0.5),
      distance(v, w).mul(0.4),
      length(v).mul(0.5),
    );
  }
  if (runtimeSelect === "normal-directions") {
    const x = uv().x.mul(1.5).sub(0.75).add(gate.mul(0.18));
    const v = vec3(x, 0.3, -0.7),
      w = vec3(0.5, x, 0.25);
    const n = w.normalize();
    mat.fragmentNode = vec4(
      normalize(v).x.mul(0.5).add(0.5),
      reflect(v, n).z.mul(0.4).add(0.5),
      refract(normalize(v), n, 0.67).y.mul(0.5).add(0.5),
      faceForward(n, v, w).x.mul(0.5).add(0.5),
    );
  }
  if (runtimeSelect === "triangle-noise") {
    const x = uv().x.mul(2).sub(1),
      p = vec3(x, x.mul(0.7), gate.sub(0.375));
    const value = triNoise3D(p, x.mul(3), gate.add(2));
    mat.fragmentNode = vec4(vec3(value), 1);
  }
  if (runtimeSelect === "range") {
    const x = uv().x.add(gate.mul(0.125));
    const mapped = vec2(x, x).remap(
      vec2(0.25, 0.75),
      vec2(0.75, 0.25),
      vec2(0.25, 0.75),
      vec2(0.75, 0.25),
    );
    mat.fragmentNode = vec4(
      mapped.x,
      mapped.y,
      x.remapClamp(0.75, 0.25),
      x.remapClamp(0.25, 0.75, 0.75, 0.25),
    );
  }
  if (runtimeSelect === "packing") {
    const xy = vec2(uv().x.mul(2).sub(1), gate);
    const hemisphere = unpackNormal(xy);
    const packed = packNormalToRGB(hemisphere);
    const signed = unpackRGBToNormal(vec3(uv().x, 0.25, 0.75));
    mat.fragmentNode = vec4(
      packed.xy,
      hemisphere.z,
      signed.x.mul(0.25).add(0.5),
    );
  }
  if (runtimeSelect === "plane-rotation" || isRotationOrder(runtimeSelect)) {
    const x = uv().x.sub(0.5),
      angle = gate.add(0.375);
    const point = vec3(x, 0.3, -0.45);
    const rotated =
      runtimeSelect === "plane-rotation"
        ? vec3(rotate(point.xy, angle), point.z)
        : rotate(point, vec3(angle, x, -0.75), runtimeSelect);
    mat.fragmentNode = vec4(rotated.mul(0.5).add(0.5), 1);
  }
  if (runtimeSelect === "disk-sampling") {
    const coord = uv().mul(24).sub(12);
    const noise = interleavedGradientNoise(coord);
    const index = uv().x.mul(7).add(0.75);
    const offset = vogelDiskSample(
      int(index),
      int(gate.add(9)),
      noise.mul(6.28),
    );
    mat.fragmentNode = vec4(offset.mul(0.5).add(0.5), noise, 1);
  }
  if (runtimeSelect === "waves") {
    const t = uv().x.sub(0.125).add(gate.mul(0.875));
    mat.fragmentNode = vec4(
      oscSine(t),
      oscSquare(t),
      oscTriangle(t),
      oscSawtooth(t),
    );
  }
  if (isColorAdjustMode(runtimeSelect)) {
    const x = uv().x,
      rgb = (r: number, g: number, b: number) => vec3(r, g, b),
      weights = vec3(...colorAdjustWeights),
      amount = gate.add(1);
    const samples = [
      rgb(x, 0.25, 0.75),
      rgb(0.75, x, 0.25),
      rgb(0.25, 0.75, x),
      rgb(gate, x, 0.5),
    ];
    if (runtimeSelect === "grayscale")
      mat.fragmentNode = vec4(
        grayscale(samples[0], weights),
        grayscale(samples[1], weights),
        grayscale(samples[2], weights),
        grayscale(samples[3], weights),
      );
    if (runtimeSelect === "saturation")
      mat.fragmentNode = vec4(
        saturation(samples[0], amount, weights).x,
        saturation(samples[1], amount, weights).y,
        saturation(samples[2], amount, weights).z,
        saturation(samples[3], amount, weights).x,
      );
    if (runtimeSelect === "vibrance")
      mat.fragmentNode = vec4(
        vibrance(samples[0], gate).x,
        vibrance(samples[1], gate).y,
        vibrance(samples[2], gate).z,
        vibrance(samples[3], gate).x,
      );
    if (runtimeSelect === "hue")
      mat.fragmentNode = vec4(
        hue(samples[0], gate).x,
        hue(samples[1], gate).y,
        hue(samples[2], gate).z,
        hue(samples[3], gate).x,
      );
    if (runtimeSelect === "posterize")
      mat.fragmentNode = vec4(
        posterize(x, 3),
        posterize(gate.add(0.25), 5),
        posterize(x.mul(0.75).add(0.125), 4),
        posterize(gate, 6),
      );
    if (runtimeSelect === "cdl")
      mat.fragmentNode = cdl(
        vec4(samples[0], x),
        vec3(1.5, 0.75, 1),
        vec3(-0.25, 0.125, 0),
        vec3(1.5, 2, 0.5),
        amount,
        weights,
      );
  }
  if (
    runtimeSelect === "distort" ||
    runtimeSelect === "atlas" ||
    runtimeSelect === "equirect"
  ) {
    const coord = vec2(uv().x, gate.mul(0.25).add(0.5));
    if (runtimeSelect === "distort")
      mat.fragmentNode = vec4(
        rotateUV(coord, gate, vec2(0.375, 0.5)),
        spherizeUV(coord, gate.mul(8)),
      );
    if (runtimeSelect === "atlas") {
      // r187's declaration leaves the SpriteSheetUV return type unparameterized.
      const sheet = (
        grid: Parameters<typeof spritesheetUV>[0],
        frame: Parameters<typeof spritesheetUV>[2],
      ) => spritesheetUV(grid, coord, frame) as THREE.Node<"vec2">;
      mat.fragmentNode = vec4(
        sheet(vec2(3, 2), gate.mul(6).add(uv().x.mul(5)).sub(1.25)),
        sheet(vec2(2, 3), gate.mul(3)),
      );
    }
    if (runtimeSelect === "equirect") {
      const dir = equirectDirection(coord);
      mat.fragmentNode = vec4(equirectUV(dir), dir.xy.mul(0.5).add(0.5));
    }
  }
  if (
    runtimeSelect === "hyperbolic" ||
    runtimeSelect === "inverse-hyperbolic"
  ) {
    const x = uv().x.sub(0.5).add(gate.mul(0.125));
    const values =
      runtimeSelect === "hyperbolic"
        ? vec3(sinh(x), cosh(x).sub(1), tanh(x))
        : vec3(asinh(x), acosh(x.add(2)), atanh(x));
    mat.fragmentNode = vec4(values.mul(0.25).add(0.5), 1);
  }
  if (
    runtimeSelect === "powers" ||
    runtimeSelect === "reciprocals" ||
    runtimeSelect === "magnitudes"
  ) {
    const x = uv().x.sub(0.5).add(gate.mul(0.125));
    const pair = vec2(x, x.add(0.25));
    if (runtimeSelect === "powers")
      mat.fragmentNode = vec4(
        pow2(x),
        pow3(x).add(0.5),
        pow4(x),
        cbrt(x).mul(0.5).add(0.5),
      );
    if (runtimeSelect === "reciprocals") {
      const positive = pair.add(2);
      mat.fragmentNode = vec4(
        reciprocal(positive),
        inverseSqrt(positive.x),
        inversesqrt(positive.y),
      );
    }
    if (runtimeSelect === "magnitudes")
      mat.fragmentNode = vec4(
        lengthSq(pair),
        oneMinus(uv().x),
        difference(pair, vec2(0.125, -0.25)),
      );
  }
  if (runtimeSelect === "trigonometry") {
    const x = uv().x.sub(0.5).add(gate.mul(0.125));
    mat.fragmentNode = vec4(
      sin(x).div(4).add(0.5),
      cos(x).div(4).add(0.5),
      tan(x).div(4).add(0.5),
      atan(x).div(4).add(0.5),
    );
  }
  if (runtimeSelect === "inverse-trig") {
    const x = uv().x.sub(0.5).add(gate.mul(0.125));
    mat.fragmentNode = vec4(
      asin(x).div(4).add(0.5),
      acos(x).div(4).add(0.5),
      radians(x).div(0.03125).add(0.5),
      degrees(x).div(64).add(0.5),
    );
  }
  if (runtimeSelect === "rounding") {
    const x = uv().x.sub(0.5).add(gate.mul(0.125)).mul(5.5);
    mat.fragmentNode = vec4(
      floor(x).div(8).add(0.5),
      ceil(x).div(8).add(0.5),
      trunc(x).div(8).add(0.5),
      fract(x).div(4).add(0.5),
    );
  }
  if (runtimeSelect === "magnitudes-and-logs") {
    const x = uv().x.sub(0.5).add(gate.mul(0.125)).add(1);
    mat.fragmentNode = vec4(
      sqrt(x).div(4).add(0.5),
      log(x).div(4).add(0.5),
      log2(x).div(4).add(0.5),
      exp2(x).div(4).add(0.5),
    );
  }
  if (runtimeSelect === "mix-endpoints") {
    const x = uv().x,
      t = vec2(x, gate.mul(0.25).add(0.25));
    // r187 accepts vector weights. Its mixElement declaration only lists scalar weights.
    const vectorMixElement = mixElement as unknown as (
      weight: typeof t,
      a: number,
      b: number,
    ) => THREE.Node<"vec2">;
    mat.fragmentNode = vec4(
      mix(0.125, vec2(0.875, 0.625), t),
      vectorMixElement(t, 0.75, 0.25),
    );
  }
  const inverse3 = uniform(new THREE.Matrix3()),
    inverse4 = uniform(new THREE.Matrix4());
  if (
    runtimeSelect === "inverse-2" ||
    runtimeSelect === "inverse-3" ||
    runtimeSelect === "inverse-4"
  ) {
    const x = uv().x;
    const basis = vec4(
      float(x.equal(0.125)),
      float(x.equal(0.375)),
      float(x.equal(0.625)),
      float(x.equal(0.875)),
    );
    const result =
      runtimeSelect === "inverse-2"
        ? vec4(inverse(source).mul(basis.xy), 0, 1)
        : runtimeSelect === "inverse-3"
          ? vec4(inverse(inverse3).mul(basis.xyz), 1)
          : inverse(inverse4).mul(basis);
    mat.fragmentNode = result.mul(0.125).add(0.5);
  }
  if (runtimeSelect === "curves") {
    const x = uv().x.sub(0.125),
      k = gate.add(2);
    mat.fragmentNode = vec4(
      parabola(x, k),
      gain(x, k),
      pcurve(x, k, float(2)),
      sinc(x, k).mul(0.5).add(0.5),
    );
  }
  let referenceInspected = false;
  if (runtimeSelect === "debug-expression") {
    const color = vec4(uv().x, gate.mul(0.25).add(0.5), 0.375, 1);
    mat.fragmentNode = debug(color, (builder, snippet) => {
      if (
        "shaderStage" in builder &&
        builder.shaderStage === "fragment" &&
        snippet.length > 0
      )
        referenceInspected = true;
    });
  }
  if (isBlendMode(runtimeSelect)) {
    const base = vec3(uv().x, 0.5, gate.mul(0.25).add(0.5)),
      top = vec3(0.25, 0.75, uv().x);
    const rgbBlend = {
      burn: blendBurn,
      dodge: blendDodge,
      screen: blendScreen,
      overlay: blendOverlay,
    };
    mat.fragmentNode =
      runtimeSelect === "source-over"
        ? blendColor(vec4(base, 0.625), vec4(top, gate.mul(0.5).add(0.5)))
        : vec4(rgbBlend[runtimeSelect](base, top), 1);
  }
  if (runtimeFold) {
    mat.fragmentNode = Fn(() => {
      const sum = vec2(0.0625, 0.125).toVar();
      const limit =
        earlyExit || skipIteration
          ? int(4)
          : int(gate.add(uv().x.mul(4)).clamp(0, 4));
      Loop(limit, ({ i }) => {
        if (earlyExit) {
          const stopAt = gate.add(uv().x.mul(4).floor());
          If(float(i).equal(stopAt).or(sum.x.greaterThanEqual(0.3)), () => {
            Break();
          });
        }
        if (skipIteration) {
          If(sum.x.greaterThanEqual(0.3), () => {
            Break();
          });
          const skipAt = gate.add(uv().x.mul(4).floor());
          If(
            float(i)
              .equal(skipAt)
              .or(sum.x.lessThan(0.04).and(float(i).equal(1))),
            () => {
              Continue();
            },
          );
        }
        sum.assign(sum.mul(0.5).add(vec2(float(i).mul(0.125), 0.25)));
      });
      return vec4(sum, 0, 1);
    })();
  }
  const rs = new THREE.Scene(),
    rc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  rc.position.z = 2;
  const rg = new THREE.PlaneGeometry(2, 2);
  rs.add(new THREE.Mesh(rg, mat));
  const rt = new THREE.RenderTarget(4, 4);
  rt.texture.colorSpace = THREE.NoColorSpace;
  const c = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  c.position.set(0, 0, 2);
  const geometry = planeGeometry({ width: 2, height: 2 }),
    target = new RenderTarget({ width: 4, height: 4 }),
    view = createFullscreenViewport(c);
  const results: { expected: number[]; actual: number[] }[] = [];
  try {
    for (const block of [false, true]) {
      const b = new NodeMaterialBuilder();
      if (block) b.useUniformBlock();
      const m = b.uniform("basis", "mat2"),
        offset = b.uniform("tail", "vec2");
      const p = m
        .multiply(b.mat2([0.6, 0.1], [0.2, 0.7]))
        .multiply([0.4, 0.7])
        .add(offset);
      const r = b.vec2(0.3, 0.2).multiply(m.transpose());
      b.output.color = b.vec4(p, r.swizzle("x"), m.determinant());
      if (runtimeSelect) {
        const left = b.uv().swizzle("x").compare("<", 0.5);
        const a = left.choose([0.2, 0.4], [0.6, 0.8]);
        const pick = b
          .uniform("gate", "float")
          .compare("!=", 0)
          .choose(a, [1, 0]);
        const x = b.uv().swizzle("x");
        const blue = x
          .compare("==", 0.375)
          .choose(1, x.compare(">=", 0.625).choose(0.5, 0));
        const alpha = x
          .compare("<=", 0.375)
          .choose(1, x.compare(">", 0.625).choose(0.75, 0.25));
        b.output.color = b.vec4(pick, blue, alpha);
      }
      if (runtimeSelect === "project" || runtimeSelect === "unproject") {
        const x = b.uv().swizzle("x"),
          y = b.uniform("gate", "float").multiply(0.125).add(0.5);
        const point = b.vec3(x.subtract(0.5), y.subtract(0.5), x.multiply(0.6));
        if (runtimeSelect === "project") {
          const projection = b.constant(probeProjection.elements);
          b.output.color = b.vec4(
            shaderScreenPosition(b, point, projection),
            shaderScreenPositionFromClip(
              b,
              projection.multiply(b.vec4(point, 1)),
            ),
          );
        } else {
          const view = shaderViewPosition(
            b,
            b.vec2(x, y),
            x,
            inverseProbeProjection.elements,
            gpu ? "zero-to-one" : "negative-one-to-one",
          );
          b.output.color = b.vec4(view.multiply(0.25).add(0.5), 1);
        }
      }
      if (
        runtimeSelect === "overloads" ||
        runtimeSelect === "overload-conversions"
      )
        b.output.color = nativeOverloadColor(
          b,
          runtimeSelect === "overload-conversions",
        );
      if (runtimeSelect === "integer-overloads")
        b.output.color = nativeIntegerOverload(b);
      if (runtimeSelect === "logical") {
        const a = b.uv().swizzle("x").compare("<", 0.5);
        const flag = b.uniform("gate", "float");
        b.output.color = b.vec4(
          a.and(flag),
          a.or(flag),
          a.xor(flag),
          flag.not(),
        );
      }
      if (runtimeSelect === "direction3" || runtimeSelect === "direction4") {
        const dir = b.vec3(
          b.uv().swizzle("x").subtract(0.5),
          b.uniform("gate", "float").add(0.375),
          -0.7,
        );
        const matrix = b.constant(
          runtimeSelect === "direction3"
            ? directionMatrix3.elements
            : directionMatrix4.elements,
        );
        b.output.color = b
          .vec4(
            dir.transformDirection(matrix).swizzle("xy"),
            dir.transformNormalByInverseViewMatrix(matrix).swizzle("xy"),
          )
          .multiply(0.5)
          .add(0.5);
      }
      if (runtimeSelect === "reduction") {
        const a = b.uv().swizzle("x").compare("<", 0.5);
        const pair = b.vec2(a, b.uniform("gate", "float"));
        const quad = b.vec4(pair, 0, -2);
        b.output.color = b.vec4(
          pair.any(),
          pair.all(),
          quad.swizzle("xyz").all(),
          quad.any(),
        );
      }
      if (runtimeSelect === "relational") {
        const a = b.vec3(b.uv().swizzle("x"), b.uniform("gate", "float"), -1);
        const rhs = [0.375, 0, -1];
        const bits = (op: "<" | "<=" | ">" | ">=" | "==" | "!=") =>
          a.compareComponents(op, rhs).dot([1, 2, 4]);
        b.output.color = b.vec4(
          bits("<").add(bits("<=").multiply(8)).divide(64),
          bits(">").add(bits(">=").multiply(8)).divide(64),
          bits("==").add(bits("!=").multiply(8)).divide(64),
          a.compareComponents("<", 0).dot([1, 2, 4]).divide(8),
        );
      }
      if (runtimeSelect === "signed-values") {
        const x = b
          .uv()
          .swizzle("x")
          .multiply(1.5)
          .subtract(0.75)
          .add(b.uniform("gate", "float").multiply(0.18));
        b.output.color = b.vec4(
          x.abs(),
          b.unary("sign", x).multiply(0.25).add(0.5),
          x.negate().multiply(0.25).add(0.5),
          b.unary("round", x.multiply(2.25)).multiply(0.2).add(0.5),
        );
      }
      if (runtimeSelect === "bounds") {
        const x = b
          .uv()
          .swizzle("x")
          .multiply(1.5)
          .subtract(0.75)
          .add(b.uniform("gate", "float").multiply(0.18));
        b.output.color = b.vec4(
          x.clamp(0.125, 0.75),
          x.saturate(),
          x.min(0.375).add(0.5),
          x.max(-0.25).multiply(0.5).add(0.5),
        );
      }
      if (runtimeSelect === "arithmetic") {
        const x = b
          .uv()
          .swizzle("x")
          .multiply(1.5)
          .subtract(0.75)
          .add(b.uniform("gate", "float").multiply(0.18));
        b.output.color = b.vec4(
          x.add(0.75),
          b.constant(0.625).subtract(x),
          x.multiply(x),
          b.constant(0.25).divide(x.add(1.5)),
        );
      }
      if (runtimeSelect === "powers-and-modulo") {
        const x = b
          .uv()
          .swizzle("x")
          .multiply(1.5)
          .subtract(0.75)
          .add(b.uniform("gate", "float").multiply(0.18));
        b.output.color = b.vec4(
          x.add(1).pow(2.5).multiply(0.25),
          b.unary("exp", x).multiply(0.4),
          x.mod(0.375).add(0.4),
          x.mod(-0.625).add(0.75),
        );
      }
      if (runtimeSelect === "derivatives") {
        const uv = b.uv(),
          x = uv.swizzle("x"),
          v = x
            .multiply(uv.swizzle("y"))
            .add(x.multiply(b.uniform("gate", "float").multiply(0.25)));
        b.output.color = b.vec4(
          v.dFdx().add(0.5),
          v.dFdy().add(0.5),
          v.fwidth(),
          shaderCoordinateRandom(
            b.vec2(x.subtract(0.5), b.uniform("gate", "float")),
          ),
        );
      }
      if (runtimeSelect === "direction-aliases") {
        const v = b.vec3(
          b.uv().swizzle("x"),
          b.uniform("gate", "float").multiply(0.25).add(0.5),
          0.25,
        );
        b.output.color = b.vec4(
          v.packNormalToRGB().swizzle("xy"),
          v.unpackRGBToNormal().swizzle("x").multiply(0.25).add(0.5),
          v.faceForward(v, [-1, 0, 0]).swizzle("x"),
        );
      }
      if (runtimeSelect === "thresholds") {
        const x = b
          .uv()
          .swizzle("x")
          .multiply(1.5)
          .subtract(0.75)
          .add(b.uniform("gate", "float").multiply(0.18));
        b.output.color = b.vec4(
          b.constant(0.25).step(x),
          b.constant(-0.25).step(x),
          x.smoothstep(-0.5, 0.625),
          x.smoothstep(-0.625, 0.875),
        );
      }
      if (runtimeSelect === "vector-geometry") {
        const x = b
          .uv()
          .swizzle("x")
          .multiply(1.5)
          .subtract(0.75)
          .add(b.uniform("gate", "float").multiply(0.18));
        const v = b.vec3(x, 0.3, -0.7),
          w = b.vec3(0.5, x, 0.25);
        b.output.color = b.vec4(
          v.dot(w).multiply(0.25).add(0.5),
          v.cross(w).swizzle("x").multiply(0.25).add(0.5),
          v.distance(w).multiply(0.4),
          v.length().multiply(0.5),
        );
      }
      if (runtimeSelect === "normal-directions") {
        const x = b
          .uv()
          .swizzle("x")
          .multiply(1.5)
          .subtract(0.75)
          .add(b.uniform("gate", "float").multiply(0.18));
        const v = b.vec3(x, 0.3, -0.7),
          w = b.vec3(0.5, x, 0.25);
        const n = w.normalize();
        b.output.color = b.vec4(
          v.normalize().swizzle("x").multiply(0.5).add(0.5),
          v.reflect(n).swizzle("z").multiply(0.4).add(0.5),
          v.normalize().refract(n, 0.67).swizzle("y").multiply(0.5).add(0.5),
          n.faceForward(v, w).swizzle("x").multiply(0.5).add(0.5),
        );
      }
      if (runtimeSelect === "triangle-noise") {
        const x = b.uv().swizzle("x").multiply(2).subtract(1),
          g = b.uniform("gate", "float");
        const p = b.vec3(x, x.multiply(0.7), g.subtract(0.375));
        const value = shaderTriangleNoise3d(b, p, x.multiply(3), g.add(2));
        b.output.color = b.vec4(value, value, value, 1);
      }
      if (runtimeSelect === "range") {
        const x = b
          .uv()
          .swizzle("x")
          .add(b.uniform("gate", "float").multiply(0.125));
        const mapped = b
          .vec2(x, x)
          .remap([0.25, 0.75], [0.75, 0.25], [0.25, 0.75], [0.75, 0.25]);
        b.output.color = b.vec4(
          mapped,
          x.remap(0.75, 0.25, 0, 1, true),
          x.remap(0.25, 0.75, 0.75, 0.25, true),
        );
      }
      if (runtimeSelect === "packing") {
        const x = b.uv().swizzle("x");
        const xy = b.vec2(
          x.multiply(2).subtract(1),
          b.uniform("gate", "float"),
        );
        const hemisphere = xy.unpackNormal();
        const signed = b.vec3(x, 0.25, 0.75).unpackRGBToNormal();
        b.output.color = b.vec4(
          hemisphere.packNormalToRGB().swizzle("xy"),
          hemisphere.swizzle("z"),
          signed.swizzle("x").multiply(0.25).add(0.5),
        );
      }
      if (
        runtimeSelect === "plane-rotation" ||
        isRotationOrder(runtimeSelect)
      ) {
        const x = b.uv().swizzle("x").subtract(0.5),
          angle = b.uniform("gate", "float").add(0.375);
        const point = b.vec3(x, 0.3, -0.45);
        const rotated =
          runtimeSelect === "plane-rotation"
            ? b.vec3(
                rotateShaderPosition(b, point.swizzle("xy"), angle),
                point.swizzle("z"),
              )
            : rotateShaderPosition(
                b,
                point,
                b.vec3(angle, x, -0.75),
                runtimeSelect,
              );
        b.output.color = b.vec4(rotated.multiply(0.5).add(0.5), 1);
      }
      if (runtimeSelect === "disk-sampling") {
        const coord = b.uv().multiply(24).subtract(12);
        const noise = nativeGradientNoise(coord);
        const index = b.uv().swizzle("x").multiply(7).add(0.75);
        const offset = nativeDiskSample(
          b,
          index,
          b.uniform("gate", "float").add(9),
          noise.multiply(6.28),
        );
        b.output.color = b.vec4(offset.multiply(0.5).add(0.5), noise, 1);
      }
      if (runtimeSelect === "waves") {
        const t = b
          .uv()
          .swizzle("x")
          .subtract(0.125)
          .add(b.uniform("gate", "float").multiply(0.875));
        b.output.color = b.vec4(
          b.oscillator("sine", t),
          b.oscillator("square", t),
          b.oscillator("triangle", t),
          b.oscillator("sawtooth", t),
        );
      }
      if (isColorAdjustMode(runtimeSelect)) {
        const x = b.uv().swizzle("x"),
          g = b.uniform("gate", "float"),
          amount = g.add(1),
          weights = colorAdjustWeights;
        const samples = [
          b.vec3(x, 0.25, 0.75),
          b.vec3(0.75, x, 0.25),
          b.vec3(0.25, 0.75, x),
          b.vec3(g, x, 0.5),
        ];
        if (runtimeSelect === "grayscale")
          b.output.color = b.vec4(
            shaderGrayscale(samples[0], weights),
            shaderGrayscale(samples[1], weights),
            shaderGrayscale(samples[2], weights),
            shaderGrayscale(samples[3], weights),
          );
        if (runtimeSelect === "saturation")
          b.output.color = b.vec4(
            shaderSaturation(samples[0], amount, weights).swizzle("x"),
            shaderSaturation(samples[1], amount, weights).swizzle("y"),
            shaderSaturation(samples[2], amount, weights).swizzle("z"),
            shaderSaturation(samples[3], amount, weights).swizzle("x"),
          );
        if (runtimeSelect === "vibrance")
          b.output.color = b.vec4(
            shaderVibrance(samples[0], g).swizzle("x"),
            shaderVibrance(samples[1], g).swizzle("y"),
            shaderVibrance(samples[2], g).swizzle("z"),
            shaderVibrance(samples[3], g).swizzle("x"),
          );
        if (runtimeSelect === "hue")
          b.output.color = b.vec4(
            shaderHue(b, samples[0], g).swizzle("x"),
            shaderHue(b, samples[1], g).swizzle("y"),
            shaderHue(b, samples[2], g).swizzle("z"),
            shaderHue(b, samples[3], g).swizzle("x"),
          );
        if (runtimeSelect === "posterize")
          b.output.color = b.vec4(
            shaderPosterize(x, 3),
            shaderPosterize(g.add(0.25), 5),
            shaderPosterize(x.multiply(0.75).add(0.125), 4),
            shaderPosterize(g, 6),
          );
        if (runtimeSelect === "cdl")
          b.output.color = shaderCdl(b, b.vec4(samples[0], x), {
            ...colorAdjustCdl,
            saturation: amount,
            coefficients: weights,
          });
      }
      if (
        runtimeSelect === "distort" ||
        runtimeSelect === "atlas" ||
        runtimeSelect === "equirect"
      ) {
        const x = b.uv().swizzle("x"),
          g = b.uniform("gate", "float"),
          coord = b.vec2(x, g.multiply(0.25).add(0.5));
        if (runtimeSelect === "distort")
          b.output.color = b.vec4(
            rotateShaderUv(b, coord, g, [0.375, 0.5]),
            spherizeShaderUv(coord, g.multiply(8)),
          );
        if (runtimeSelect === "atlas")
          b.output.color = b.vec4(
            spriteSheetShaderUv(
              b,
              [3, 2],
              coord,
              g.multiply(6).add(x.multiply(5)).subtract(1.25),
            ),
            spriteSheetShaderUv(b, [2, 3], coord, g.multiply(3)),
          );
        if (runtimeSelect === "equirect") {
          const dir = equirectShaderDirection(b, coord);
          b.output.color = b.vec4(
            equirectShaderUv(b, dir),
            dir.swizzle("xy").multiply(0.5).add(0.5),
          );
        }
      }
      if (
        runtimeSelect === "hyperbolic" ||
        runtimeSelect === "inverse-hyperbolic"
      ) {
        const x = b
          .uv()
          .swizzle("x")
          .subtract(0.5)
          .add(b.uniform("gate", "float").multiply(0.125));
        const values =
          runtimeSelect === "hyperbolic"
            ? b.vec3(
                b.unary("sinh", x),
                b.unary("cosh", x).subtract(1),
                b.unary("tanh", x),
              )
            : b.vec3(
                b.unary("asinh", x),
                b.unary("acosh", x.add(2)),
                b.unary("atanh", x),
              );
        b.output.color = b.vec4(values.multiply(0.25).add(0.5), 1);
      }
      if (
        runtimeSelect === "powers" ||
        runtimeSelect === "reciprocals" ||
        runtimeSelect === "magnitudes"
      ) {
        const u = b.uv().swizzle("x"),
          x = u.subtract(0.5).add(b.uniform("gate", "float").multiply(0.125));
        const pair = b.vec2(x, x.add(0.25));
        if (runtimeSelect === "powers")
          b.output.color = b.vec4(
            x.square(),
            x.cube().add(0.5),
            x.fourthPower(),
            x.cbrt().multiply(0.5).add(0.5),
          );
        if (runtimeSelect === "reciprocals") {
          const positive = pair.add(2);
          b.output.color = b.vec4(
            positive.reciprocal(),
            positive.swizzle("x").inverseSqrt(),
            positive.swizzle("y").inverseSqrt(),
          );
        }
        if (runtimeSelect === "magnitudes")
          b.output.color = b.vec4(
            pair.lengthSq(),
            u.oneMinus(),
            pair.difference([0.125, -0.25]),
          );
      }
      if (runtimeSelect === "trigonometry") {
        const x = b
          .uv()
          .swizzle("x")
          .subtract(0.5)
          .add(b.uniform("gate", "float").multiply(0.125));
        b.output.color = b.vec4(
          b.unary("sin", x).divide(4).add(0.5),
          b.unary("cos", x).divide(4).add(0.5),
          b.unary("tan", x).divide(4).add(0.5),
          b.unary("atan", x).divide(4).add(0.5),
        );
      }
      if (runtimeSelect === "inverse-trig") {
        const x = b
          .uv()
          .swizzle("x")
          .subtract(0.5)
          .add(b.uniform("gate", "float").multiply(0.125));
        b.output.color = b.vec4(
          b.unary("asin", x).divide(4).add(0.5),
          b.unary("acos", x).divide(4).add(0.5),
          b.unary("radians", x).divide(0.03125).add(0.5),
          b.unary("degrees", x).divide(64).add(0.5),
        );
      }
      if (runtimeSelect === "rounding") {
        const x = b
          .uv()
          .swizzle("x")
          .subtract(0.5)
          .add(b.uniform("gate", "float").multiply(0.125))
          .multiply(5.5);
        b.output.color = b.vec4(
          b.unary("floor", x).divide(8).add(0.5),
          b.unary("ceil", x).divide(8).add(0.5),
          b.unary("trunc", x).divide(8).add(0.5),
          b.unary("fract", x).divide(4).add(0.5),
        );
      }
      if (runtimeSelect === "magnitudes-and-logs") {
        const x = b
          .uv()
          .swizzle("x")
          .subtract(0.5)
          .add(b.uniform("gate", "float").multiply(0.125))
          .add(1);
        b.output.color = b.vec4(
          b.unary("sqrt", x).divide(4).add(0.5),
          b.unary("log", x).divide(4).add(0.5),
          b.unary("log2", x).divide(4).add(0.5),
          b.unary("exp2", x).divide(4).add(0.5),
        );
      }
      if (runtimeSelect === "mix-endpoints") {
        const x = b.uv().swizzle("x"),
          t = b.vec2(x, b.uniform("gate", "float").multiply(0.25).add(0.25));
        b.output.color = b.vec4(
          b.mix(0.125, b.vec2(0.875, 0.625), t),
          b.mix(0.75, 0.25, t),
        );
      }
      if (
        runtimeSelect === "inverse-2" ||
        runtimeSelect === "inverse-3" ||
        runtimeSelect === "inverse-4"
      ) {
        const x = b.uv().swizzle("x");
        const basis = b.vec4(
          x.compare("==", 0.125),
          x.compare("==", 0.375),
          x.compare("==", 0.625),
          x.compare("==", 0.875),
        );
        const result =
          runtimeSelect === "inverse-2"
            ? b.vec4(m.inverse().multiply(basis.swizzle("xy")), 0, 1)
            : runtimeSelect === "inverse-3"
              ? b.vec4(
                  b
                    .uniform("inverseInput", "mat3")
                    .inverse()
                    .multiply(basis.swizzle("xyz")),
                  1,
                )
              : b.uniform("inverseInput", "mat4").inverse().multiply(basis);
        b.output.color = result.multiply(0.125).add(0.5);
      }
      if (runtimeSelect === "curves") {
        const x = b.uv().swizzle("x").subtract(0.125),
          k = b.uniform("gate", "float").add(2);
        b.output.color = b.vec4(
          shaderParabola(x, k),
          shaderGain(x, k),
          shaderPowerCurve(x, k, 2),
          shaderSinc(x, k).multiply(0.5).add(0.5),
        );
      }
      if (runtimeSelect === "debug-expression") {
        const color = b.vec4(
          b.uv().swizzle("x"),
          b.uniform("gate", "float").multiply(0.25).add(0.5),
          0.375,
          1,
        );
        b.output.color = color;
        const program = gpu
          ? emitShaderGraphWgsl(b.graph())
          : emitShaderGraphGlsl(b.graph());
        const [snippet] = inspectShaderNode(program, color.nodeId);
        if (
          snippet?.stage !== "fragment" ||
          !snippet.declaration.includes("n" + color.nodeId) ||
          !snippet.source.includes(snippet.declaration)
        )
          throw new Error(
            "Missing generated fragment declaration for the inspected color",
          );
      }
      if (isBlendMode(runtimeSelect)) {
        const x = b.uv().swizzle("x"),
          g = b.uniform("gate", "float");
        const base = b.vec3(x, 0.5, g.multiply(0.25).add(0.5)),
          top = b.vec3(0.25, 0.75, x);
        b.output.color =
          runtimeSelect === "source-over"
            ? blendShaderColors(
                b,
                runtimeSelect,
                b.vec4(base, 0.625),
                b.vec4(top, g.multiply(0.5).add(0.5)),
              )
            : b.vec4(blendShaderColors(b, runtimeSelect, base, top), 1);
      }
      if (runtimeFold) {
        const count = b
          .uniform("gate", "float")
          .add(b.uv().swizzle("x").multiply(4));
        const sum = b.fold(
          earlyExit || skipIteration ? 4 : count,
          4,
          [0.0625, 0.125],
          (value, i) => value.multiply(0.5).add([i * 0.125, 0.25]),
          earlyExit
            ? (value, i) => {
                const stopAt = b
                  .uniform("gate", "float")
                  .add(b.uv().swizzle("x").multiply(4).floor());
                return stopAt
                  .compare("==", i)
                  .choose(1, value.swizzle("x").compare(">=", 0.3));
              }
            : skipIteration
              ? {
                  breakBefore: (value) => value.swizzle("x").compare(">=", 0.3),
                  continueBefore: (value, i) => {
                    const skipAt = b
                      .uniform("gate", "float")
                      .add(b.uv().swizzle("x").multiply(4).floor());
                    return skipAt
                      .compare("==", i)
                      .choose(
                        1,
                        i === 1 ? value.swizzle("x").compare("<", 0.04) : 0,
                      );
                  },
                }
              : undefined,
        );
        b.output.color = b.vec4(sum, 0, 1);
      }
      const material = b.build();
      if (!runtimeSelect && !runtimeFold)
        material.setUniform("tail", [0.02, 0.03]);
      const scene = new Scene();
      scene.add(new Mesh(geometry, material));
      resolveWorldTransforms(scene);
      for (const values of [
        [0.6, 0.2, 0.1, 0.8],
        [0.2, 0.1, 0.7, 0.9],
      ]) {
        if (runtimeSelect === "inverse-2") {
          material.setUniform("basis", values);
        } else if (runtimeSelect === "inverse-3") {
          const data = [
            1 + values[0],
            0.1,
            -0.2,
            0.4,
            1.1,
            0.3,
            -0.3,
            0.6,
            1.4,
          ];
          inverse3.value.fromArray(data);
          material.setUniform("inverseInput", data);
        } else if (runtimeSelect === "inverse-4") {
          const data = [
            1 + values[0],
            -0.4,
            0.2,
            0.5,
            0.2,
            -1.3,
            0.3,
            -0.6,
            -0.4,
            0.1,
            1.2,
            0.7,
            -0.2,
            0.3,
            -0.5,
            1.4,
          ];
          inverse4.value.fromArray(data);
          material.setUniform("inverseInput", data);
        } else if (runtimeSelect || runtimeFold) {
          gate.value = block ? -1 : values[0] === 0.6 ? 0 : 1;
          material.setUniform("gate", gate.value);
        } else material.setUniform("basis", values);
        column0.value.set(values[0], values[1]);
        column1.value.set(values[2], values[3]);
        ref.setRenderTarget(rt);
        ref.render(rs, rc);
        // Native readPixels normalizes to bottom-up rows. Three reads WebGPU rows from the top.
        const oracle = await ref.readRenderTargetPixelsAsync(
          rt,
          0,
          referenceUsesWebGPU ? rt.height - 2 : 1,
          4,
          1,
        );
        native.render(scene, [view], undefined, target);
        const pixel = new Uint8Array(await native.readPixels(target));
        results.push({
          expected:
            runtimeSelect || runtimeFold
              ? Array.from(oracle).slice(0, 16)
              : Array.from(oracle).slice(4, 8),
          actual:
            runtimeSelect || runtimeFold
              ? Array.from(pixel.slice(16, 32))
              : Array.from(pixel.slice(20, 24)),
        });
      }
      material.dispose();
    }
    if (runtimeSelect === "debug-expression" && !referenceInspected)
      throw new Error(
        "The r187 debug callback did not receive a fragment expression",
      );
    return results;
  } finally {
    await ref.dispose();
    rt.dispose();
    rg.dispose();
    mat.dispose();
    native.dispose();
    target.dispose();
    geometry.dispose();
  }
}
declare global {
  interface Window {
    shaderMat2Probe: typeof probe;
  }
}
window.shaderMat2Probe = probe;
document.body.dataset.shaderMat2 = "ready";
