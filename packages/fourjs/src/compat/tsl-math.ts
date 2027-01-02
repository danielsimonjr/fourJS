import {
  TSL_SHADER_EPSILON,
  TSL_SHADER_HALF_PI,
  TSL_SHADER_INFINITY,
  TSL_SHADER_PI,
  TSL_SHADER_PI2,
  TSL_SHADER_TWO_PI,
  shaderGain,
  shaderParabola,
  shaderPowerCurve,
  shaderSinc,
} from "@fourjs/materials";
import {
  float,
  node,
  snapshot,
  type TslInput,
  type TslNode,
} from "./tsl-core.js";
export {
  inverseSqrt as inversesqrt,
  faceForward as faceforward,
} from "./tsl-core.js";

/** Scalar tolerance for numeric comparisons. */
export const EPSILON = /* @__PURE__ */ float(TSL_SHADER_EPSILON);
/** Finite upper bound used by r187 shader functions. */
export const INFINITY = /* @__PURE__ */ float(TSL_SHADER_INFINITY);
/** Half a rotation in radians. */
export const PI = /* @__PURE__ */ float(TSL_SHADER_PI);
/** A quarter rotation in radians. */
export const HALF_PI = /* @__PURE__ */ float(TSL_SHADER_HALF_PI);
/** A full rotation in radians. */
export const TWO_PI = /* @__PURE__ */ float(TSL_SHADER_TWO_PI);
/** Legacy full-turn constant. */
export const PI2 = /* @__PURE__ */ float(TSL_SHADER_PI2);

/** Deterministic coordinate-based scalar noise. */
export function rand(input: TslInput): TslNode {
  return node(snapshot(input)).rand();
}
/** Shape a unit interval symmetrically about its midpoint. */
export function parabola(value: TslInput, power: TslInput): TslNode {
  const x = snapshot(value),
    p = snapshot(power);
  return node((b) => shaderParabola(x(b), p(b)));
}
/** Power response below and above a fixed midpoint. */
export function gain(value: TslInput, power: TslInput): TslNode {
  const x = snapshot(value),
    p = snapshot(power);
  return node((b) => shaderGain(x(b), p(b)));
}
/** Asymmetric power curve with independently authored shape parameters. */
export function pcurve(value: TslInput, a: TslInput, b: TslInput): TslNode {
  const x = snapshot(value),
    p = snapshot(a),
    q = snapshot(b);
  return node((builder) =>
    shaderPowerCurve(x(builder), p(builder), q(builder)),
  );
}
/** Phase-shifted sinc with a finite peak. */
export function sinc(value: TslInput, frequency: TslInput): TslNode {
  const x = snapshot(value),
    k = snapshot(frequency);
  return node((b) => shaderSinc(x(b), k(b)));
}

/** Keep existing fourJS expressions by identity and lift scalar literals into a graph. */
export function nodeObject(source: TslInput): TslNode {
  const captured = snapshot(source);
  return typeof source === "object" ? source : node(captured);
}
/** Start a mutable, graph-local value. */
export function Var(value: TslInput): TslNode {
  return nodeObject(value).toVar();
}
/** Capture the current value independently of subsequent local assignments. */
export function Const(value: TslInput): TslNode {
  return nodeObject(value).toConst();
}
/** Replace the value of a mutable local. */
export function assign(target: TslNode, source: TslInput): TslNode {
  return target.assign(source);
}
/** Increment a local, returning the previous value. */
export function increment(target: TslNode): TslNode {
  return target.increment();
}
/** Increment a local and return the new value. */
export function incrementBefore(target: TslNode): TslNode {
  return target.incrementBefore();
}
/** Decrement a local, returning the previous value. */
export function decrement(target: TslNode): TslNode {
  return target.decrement();
}
/** Decrement a local and return the new value. */
export function decrementBefore(target: TslNode): TslNode {
  return target.decrementBefore();
}
/** Convert numeric lanes to a compatible shader type. */
export function convert(
  source: TslInput,
  type: Parameters<TslNode["convert"]>[0],
): TslNode {
  return nodeObject(source).convert(type);
}
/** Select vector lanes in a single component naming convention. */
export function split(source: TslInput, components: string): TslNode {
  if (!/^(?:[xyzw]{1,4}|[rgba]{1,4}|[stpq]{1,4})$/.test(components))
    throw new TypeError("Expected one to four vector components.");
  return nodeObject(source)[components as "xyzw"];
}
/** Read a table or vector component with a graph-computed index. */
export function element(
  source: Pick<TslNode, "element">,
  index: TslInput,
): TslNode {
  return source.element(index);
}
/** Cache a value in an isolated scope, optionally inheriting prior reads. */
export function cache(source: TslNode, inherit = true): TslNode {
  return source.cache(inherit);
}
/** Isolate an expression's graph cache. */
export function isolate(source: TslNode): TslNode {
  return source.isolate();
}
/** Evaluate a dependency before returning the requested graph result. */
export function bypass(source: TslNode, other: TslNode): TslNode {
  return source.bypass(other);
}
/** Apply one substitution in the nested graph. */
export function overrideNode(
  source: TslNode,
  target: TslNode,
  replacement: TslInput,
): TslNode {
  return source.overrideNode(target, replacement);
}
/** Apply multiple substitutions in the nested graph. */
export function overrideNodes(
  source: TslNode,
  replacements: Parameters<TslNode["overrideNodes"]>[0],
): TslNode {
  return source.overrideNodes(replacements);
}
/** Build in a scope with explicit numeric expression overrides. */
export function context(
  source: TslNode,
  options: Parameters<TslNode["context"]>[0],
): TslNode {
  return source.context(options);
}
/** Observe a built node without replacing it. */
export function debug(
  source: TslNode,
  callback: Parameters<TslNode["debug"]>[0],
): TslNode {
  return source.debug(callback);
}
/** Interpolate a vertex expression across a triangle. */
export function varying(source: TslNode): TslNode {
  return source.toVarying();
}
/** Transform a direction into a surface normal. */
export function transformNormal(input: TslNode, matrix?: TslNode): TslNode {
  return matrix ? input.transformNormal(matrix) : input.transformNormal();
}
/** Apply an explicit surface display transform. */
export function renderOutput(
  input: TslNode,
  ...settings: Parameters<TslNode["renderOutput"]>
): TslNode {
  return input.renderOutput(...settings);
}
