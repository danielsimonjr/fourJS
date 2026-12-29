const equations = {
  add: 0x8006,
  subtract: 0x800a,
  "reverse-subtract": 0x800b,
  min: 0x8007,
  max: 0x8008,
} as const;
const factors = {
  zero: 0,
  one: 1,
  src: 0x300,
  "one-minus-src": 0x301,
  "src-alpha": 0x302,
  "one-minus-src-alpha": 0x303,
  "dst-alpha": 0x304,
  "one-minus-dst-alpha": 0x305,
  dst: 0x306,
  "one-minus-dst": 0x307,
  "src-alpha-saturated": 0x308,
  "constant-color": 0x8001,
  "one-minus-constant-color": 0x8002,
  "constant-alpha": 0x8003,
  "one-minus-constant-alpha": 0x8004,
} as const;
/** Fixed-function operation combining the weighted source and destination. */
export type BlendEquation = keyof typeof equations;
/** Multiplier of a source or destination blend term. */
export type BlendFactor = keyof typeof factors;
/** Custom blend factors, equations and RGBA constant. Alpha fields inherit their RGB counterparts when omitted. */
export interface CustomBlendOptions {
  equation?: BlendEquation;
  src?: BlendFactor;
  dst?: BlendFactor;
  equationAlpha?: BlendEquation;
  srcAlpha?: BlendFactor;
  dstAlpha?: BlendFactor;
  constant?: readonly [number, number, number, number];
}
let registered: WeakSet<object> | null = null;
/** Tests whether a blend descriptor was validated by customBlending. */
export function isCustomBlending(value: unknown): value is CustomBlendState {
  return (
    registered !== null &&
    typeof value === "object" &&
    value !== null &&
    registered.has(value)
  );
}
function component(
  operation: BlendEquation,
  source: BlendFactor,
  dest: BlendFactor,
  alpha: boolean,
) {
  if (
    !Object.hasOwn(equations, operation) ||
    !Object.hasOwn(factors, source) ||
    !Object.hasOwn(factors, dest)
  )
    throw new RangeError("Unknown custom blend equation or factor.");
  if (operation === "min" || operation === "max") source = dest = "one";
  if (alpha && dest === "src-alpha-saturated") dest = "one";
  if (alpha && source === "src-alpha-saturated") source = "one";
  return Object.freeze({ operation, source, dest });
}
function gpuFactor(factor: BlendFactor): string {
  if (factor.startsWith("one-minus-constant")) return "one-minus-constant";
  return factor.startsWith("constant") ? "constant" : factor;
}
/** Immutable, shareable blend mode constructed by customBlending. */
export type CustomBlendState = ReturnType<typeof customBlending>;
/** Creates a custom blend mode. Assign it to material.blendMode to switch a live material. */
export function customBlending(options: CustomBlendOptions = {}) {
  const {
    equation = "add",
    src = "src-alpha",
    dst = "one-minus-src-alpha",
    equationAlpha = equation,
    srcAlpha = src,
    dstAlpha = dst,
    constant = [0, 0, 0, 0],
  } = options;
  const rgb = component(equation, src, dst, false),
    alpha = component(equationAlpha, srcAlpha, dstAlpha, true);
  if (
    constant.length !== 4 ||
    !constant.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
  )
    throw new RangeError(
      "The RGBA blend constant must contain four finite values in [0,1].",
    );
  const usesAlpha = [rgb.source, rgb.dest].some((f) =>
    f.endsWith("constant-alpha"),
  );
  if (
    usesAlpha &&
    [rgb.source, rgb.dest].some((f) => f.endsWith("constant-color"))
  )
    throw new RangeError(
      "RGB factors cannot combine constant color with constant alpha in one draw.",
    );
  const rgba = Object.freeze([...constant] as [number, number, number, number]);
  const gpuComponent = (c: typeof rgb) =>
    Object.freeze({
      operation: c.operation,
      srcFactor: gpuFactor(c.source),
      dstFactor: gpuFactor(c.dest),
    });
  const state = Object.freeze({
    rgb,
    alpha,
    constant: rgba,
    /** @internal Native fixed-function enumerants, compiled once at authoring time. */
    glEquations: Object.freeze([
      equations[rgb.operation],
      equations[alpha.operation],
    ] as const),
    /** @internal Factors in blendFuncSeparate order. */
    glFactors: Object.freeze([
      factors[rgb.source],
      factors[rgb.dest],
      factors[alpha.source],
      factors[alpha.dest],
    ] as const),
    /** @internal Portable immutable pipeline state. */
    gpuBlend: Object.freeze({
      color: gpuComponent(rgb),
      alpha: gpuComponent(alpha),
    }),
    /** @internal A WebGPU constant factor uses its per-channel value for RGB. */
    gpuConstant: usesAlpha
      ? Object.freeze([rgba[3], rgba[3], rgba[3], rgba[3]] as const)
      : rgba,
    /** @internal Blend constants are dynamic and are excluded from pipeline identity. */
    pipelineKey: [
      "custom",
      rgb.operation,
      gpuFactor(rgb.source),
      gpuFactor(rgb.dest),
      alpha.operation,
      gpuFactor(alpha.source),
      gpuFactor(alpha.dest),
    ].join(":"),
  });
  (registered ??= new WeakSet<object>()).add(state);
  return state;
}
