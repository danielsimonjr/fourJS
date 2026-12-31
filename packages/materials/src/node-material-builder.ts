/**
 * The fluent authoring surface over `shader-graph.ts`'s IR (§60; RFC 0001).
 *
 * §60's own example must compile against this API — Part X's
 * example-compilation discipline (A-22/PH-18) applies to §60's snippet as
 * much as to §114's — and it does, one revision-1.11 spelling aside
 * (`NodeMaterialBuilder` is the authoring object; `NodeMaterial` is
 * {@link NodeMaterialBuilder.build}'s output):
 *
 * ```ts
 * const material = new NodeMaterialBuilder();
 * const albedo = material.texture(albedoTexture);
 * const pulse = material.sin(material.time().multiply(2));
 * material.output.color = albedo.multiply(pulse.add(1));
 * const built = material.build(); // NodeMaterial
 * ```
 *
 * The builder is sugar and nothing else: its output is a plain
 * {@link ShaderGraph} — nodes in creation order (§33), references always
 * backwards — and every rule is `analyzeShaderGraph`'s, applied when the
 * graph is built. Numbers passed where an expression is expected become
 * `float` constants; arrays become vector constants.
 */

import type {
  Matrix2,
  Matrix3,
  Matrix4,
  Vector2,
  Vector3,
  Vector4,
} from "@fourjs/math";
import { ShaderGraphError, ShaderStackTrace } from "./shader-diagnostics.js";
import {
  MAX_SHADER_GRAPH_NODES,
  isShaderIntegerType,
  SHADER_VALUE_COMPONENTS,
  ShaderNodeTypeCache,
  analyzeAndFreezeShaderGraph,
  analyzeShaderGraph,
  forEachShaderNodeReference,
  type ShaderAttributeName,
  type ShaderCustomAttribute,
  type ShaderBinaryOp,
  type ShaderPackedOp,
  type ShaderIntegerType,
  type ShaderInputType,
  type ShaderPrecision,
  type ShaderFloatType,
  type ShaderComparisonOp,
  type ShaderTernaryOp,
  type ShaderDomain,
  type ShaderGraph,
  type ShaderInterpolation,
  type ShaderLightMember,
  type ShaderNode,
  type ShaderNodeId,
  type ShaderStorageElementType,
  type ShaderTextureOffset,
  type ShaderUnaryOp,
  type ShaderValueType,
} from "./shader-graph.js";
import { NodeMaterial, type NodeMaterialOptions } from "./node-material.js";
import {
  isShaderTslFnCallResult,
  type ShaderTslFnCallResult,
} from "./shader-tsl-fn-call.js";
import { integerSampleType, type MaterialTexture } from "./texture.js";

/**
 * What builder methods accept wherever a value flows: an expression from the
 * same builder, a number (a `float` constant), or an array of 2–4 numbers (a
 * vector constant).
 */
export type ShaderOperand =
  | ShaderExpression
  | ShaderTslFnCallResult
  | boolean
  | number
  | readonly number[];

/** Literal values copied into a data-only shader graph. */
export type ShaderInputValue =
  | boolean
  | number
  | readonly number[]
  | Vector2
  | Vector3
  | Vector4
  | Matrix2
  | Matrix3
  | Matrix4;

/** A per-iteration predicate authored from the current accumulator and zero-based index. */
type FoldPredicate = (value: ShaderExpression, index: number) => ShaderOperand;

/** Optional conditions tested before applying a bounded fold's update. */
export interface ShaderFoldControl {
  /** End accumulation for this fragment on the first nonzero result. */
  readonly breakBefore?: FoldPredicate;
  /** Skip this iteration's update on a nonzero result, then test the next iteration. */
  readonly continueBefore?: FoldPredicate;
}

/**
 * A handle to one node of one builder's graph-in-progress. Obtained from the
 * builder's source methods; combined with the fluent methods below. Handles
 * are builder-bound — mixing two builders' expressions is refused (§85).
 */
export class ShaderExpression {
  /** The node this handle names — its index in the built graph (§33). */
  readonly nodeId: ShaderNodeId;

  readonly #builder: ShaderGraphBuilder;

  /**
   * Creates the handle for node `nodeId` of `builder`. Only {@link
   * ShaderGraphBuilder} calls this constructor.
   * @internal
   */
  constructor(builder: ShaderGraphBuilder, nodeId: ShaderNodeId) {
    this.#builder = builder;
    this.nodeId = nodeId;
  }

  /** Whether this expression belongs to `builder` — the §85 mixing check. */
  ownedBy(builder: ShaderGraphBuilder): boolean {
    return this.#builder === builder;
  }

  /** Samples this texture at an explicit mip level in either shader stage. */
  level(value: ShaderOperand): ShaderExpression {
    return this.#builder.textureLod(this, "level", value);
  }

  /** Adds a bias to this texture's derivative-selected fragment mip level. */
  bias(value: ShaderOperand): ShaderExpression {
    return this.#builder.textureLod(this, "bias", value);
  }

  /** Samples this texture using explicit spatial gradients in the fragment stage. */
  grad(dx: ShaderOperand, dy: ShaderOperand): ShaderExpression {
    return this.#builder.textureLod(this, "grad", dx, dy);
  }

  /** Offsets a surface color sample by constant texels at the selected mip.
   * Use two integers for 2D and array textures, three for volumes. Each
   * component must fit the portable range [-8, 7]. A later offset replaces this one.
   */
  offset(value: ShaderTextureOffset): ShaderExpression {
    return this.#builder.textureOffset(this, value);
  }

  /** Transposes a square matrix. */
  transpose(): ShaderExpression {
    return this.#unary("transpose");
  }
  /** Inverts a nonsingular square matrix. */
  inverse(): ShaderExpression {
    return this.#unary("inverse");
  }
  /** Computes the determinant of a square matrix. */
  determinant(): ShaderExpression {
    return this.#unary("determinant");
  }

  /** `this + other`. */
  add(other: ShaderOperand = 0): ShaderExpression {
    return this.#builder.binary("add", this, other);
  }

  /** `this - other`. */
  subtract(other: ShaderOperand = 0): ShaderExpression {
    return this.#builder.binary("subtract", this, other);
  }

  /** `this * other` (componentwise; matrices compose/transform). */
  multiply(other: ShaderOperand = 1): ShaderExpression {
    return this.#builder.binary("multiply", this, other);
  }

  /** `this / other`. */
  divide(other: ShaderOperand = 1): ShaderExpression {
    return this.#builder.binary("divide", this, other);
  }

  /** Complement all bits of each signed or unsigned integer lane. */
  bitNot(): ShaderExpression {
    return this.#unary("bitNot");
  }

  /** Keeps the bits set in both operands. */
  bitAnd(other: ShaderExpression): ShaderExpression {
    return this.#builder.binary("bitAnd", this, other);
  }

  /** Keeps the bits set in either operand. */
  bitOr(other: ShaderExpression): ShaderExpression {
    return this.#builder.binary("bitOr", this, other);
  }

  /** Keeps the bits set in exactly one operand. */
  bitXor(other: ShaderExpression): ShaderExpression {
    return this.#builder.binary("bitXor", this, other);
  }

  /** Shifts each lane left by an unsigned count in [0, 31]. */
  shiftLeft(other: ShaderExpression): ShaderExpression {
    return this.#builder.binary("shiftLeft", this, other);
  }

  /** Shifts each lane right by an unsigned count in [0, 31], preserving the sign of signed lanes. */
  shiftRight(other: ShaderExpression): ShaderExpression {
    return this.#builder.binary("shiftRight", this, other);
  }

  /** Maps an unsigned 32-bit seed to the unit interval with the PCG hash used by r187. */
  hash(): ShaderExpression {
    if (this.#builder.typeOf(this) !== "uint")
      throw new RangeError("hash requires a uint seed.");
    const word = (n: number) => this.#builder.integer("uint", n);
    const state = this.multiply(word(747796405)).add(word(2891336453));
    const shift = state.shiftRight(word(28)).add(word(4));
    const mixed = state
      .shiftRight(shift)
      .bitXor(state)
      .multiply(word(277803737));
    return this.#builder
      .packed("uintToFloat", mixed.shiftRight(word(22)).bitXor(mixed))
      .multiply(2 ** -32);
  }

  /** Count set bits in each 32-bit integer lane. */
  countOneBits(): ShaderExpression {
    return this.#builder.unary("countOneBits", this);
  }
  /** Count zero bits before the highest set bit (32 for zero). */
  countLeadingZeros(): ShaderExpression {
    return this.#builder.unary("countLeadingZeros", this);
  }
  /** Count zero bits after the lowest set bit (32 for zero). */
  countTrailingZeros(): ShaderExpression {
    return this.#builder.unary("countTrailingZeros", this);
  }

  /** Componentwise power, with this expression as the base. */
  pow(exponent: ShaderOperand = 1): ShaderExpression {
    return this.#builder.binary("pow", this, exponent);
  }

  /** Squares each component of a scalar or vector. */
  square(): ShaderExpression {
    return this.multiply(this);
  }

  /** Cubes each component, preserving the sign of negative values. */
  cube(): ShaderExpression {
    return this.square().multiply(this);
  }

  /** Raises each component to the fourth power. */
  fourthPower(): ShaderExpression {
    return this.square().square();
  }

  /** Computes a real cube root for each signed component. */
  cbrt(): ShaderExpression {
    return this.#unary("sign").multiply(this.abs().pow(1 / 3));
  }

  /** Divides one by each component. */
  reciprocal(): ShaderExpression {
    return this.#builder.constant(1).divide(this);
  }

  /** Computes the reciprocal square root of each component. */
  inverseSqrt(): ShaderExpression {
    return this.#unary("sqrt").reciprocal();
  }

  /** Subtracts each component from one. */
  oneMinus(): ShaderExpression {
    return this.#builder.constant(1).subtract(this);
  }

  /** Returns the componentwise absolute distance between two values. */
  difference(other: ShaderOperand): ShaderExpression {
    return this.subtract(other).abs();
  }

  /** Computes the squared magnitude of a scalar or vector. */
  lengthSq(): ShaderExpression {
    return this.#builder.typeOf(this) === "float"
      ? this.square()
      : this.dot(this);
  }

  /** Floor-based modulo, with the sign of a nonzero divisor. */
  mod(divisor: ShaderOperand = 1): ShaderExpression {
    return this.#builder.binary("mod", this, divisor);
  }

  /** Componentwise quadrant-aware angle in radians, treating this expression as y. */
  atan2(x: ShaderOperand): ShaderExpression {
    return this.#builder.binary("atan2", this, x);
  }

  /** Componentwise minimum. */
  min(other: ShaderOperand): ShaderExpression {
    return this.#builder.binary("min", this, other);
  }

  /** Componentwise maximum. */
  max(other: ShaderOperand): ShaderExpression {
    return this.#builder.binary("max", this, other);
  }

  /** Clamps each component between its lower and upper bounds. */
  clamp(low: ShaderOperand = 0, high: ShaderOperand = 1): ShaderExpression {
    return this.#builder.ternary("clamp", this, low, high);
  }

  /** Cubic interpolation from zero to one between increasing edges. */
  smoothstep(low: ShaderOperand, high: ShaderOperand): ShaderExpression {
    return this.#builder.ternary("smoothstep", low, high, this);
  }

  /** Refracts an incident unit vector through a unit normal with the given index ratio. */
  refract(normal: ShaderOperand, ratio: ShaderOperand): ShaderExpression {
    return this.#builder.ternary("refract", this, normal, ratio);
  }

  /** Orients this normal using an incident vector and reference normal. */
  faceForward(
    incident: ShaderOperand,
    reference: ShaderOperand,
  ): ShaderExpression {
    return this.#builder.ternary("faceForward", this, incident, reference);
  }

  /** Euclidean distance to a point of the same dimension. */
  distance(other: ShaderOperand): ShaderExpression {
    return this.#builder.binary("distance", this, other);
  }

  /** Right-handed cross product of two three-component vectors. */
  cross(other: ShaderOperand): ShaderExpression {
    return this.#builder.binary("cross", this, other);
  }

  /** Reflects this incident vector about a unit normal of matching dimension. */
  reflect(normal: ShaderOperand): ShaderExpression {
    return this.#builder.binary("reflect", this, normal);
  }

  /** Dot product of two same-size vectors — a `float`. */
  dot(other: ShaderOperand): ShaderExpression {
    return this.#builder.binary("dot", this, other);
  }

  /** GLSL `step(this, x)`: 0 where `x < this`, 1 elsewhere (`this` is the edge). */
  step(x: ShaderOperand): ShaderExpression {
    return this.#builder.binary("step", this, x);
  }

  /** Compares two scalars, producing 1 for true and 0 for false. */
  compare(op: ShaderComparisonOp, other: ShaderOperand): ShaderExpression {
    return this.#builder.binary(op, this, other);
  }

  /** Compares each vector lane with its counterpart or a broadcast scalar, yielding zero/one lanes. */
  compareComponents(
    op: ShaderComparisonOp,
    other: ShaderOperand,
  ): ShaderExpression {
    const type = this.#builder.typeOf(this);
    const operand = this.#builder.expression(other);
    const operandType = this.#builder.typeOf(operand);
    if (
      (type !== "vec2" && type !== "vec3" && type !== "vec4") ||
      (operandType !== "float" && operandType !== type)
    )
      throw new RangeError(
        "Component comparison requires a vector and a scalar or matching vector.",
      );
    const lanes = type === "vec2" ? "xy" : type === "vec3" ? "xyz" : "xyzw";
    return this.#builder[type](
      ...Array.from(lanes, (lane) =>
        this.swizzle(lane).compare(
          op,
          operandType === "float" ? operand : operand.swizzle(lane),
        ),
      ),
    );
  }

  /** Logical conjunction of two scalar predicates, treating nonzero as true. */
  and(other: ShaderOperand): ShaderExpression {
    return this.choose(this.#builder.expression(other).compare("!=", 0), 0);
  }

  /** Logical disjunction of two scalar predicates, returning zero or one. */
  or(other: ShaderOperand): ShaderExpression {
    return this.choose(1, this.#builder.expression(other).compare("!=", 0));
  }

  /** Exclusive disjunction, true when exactly one scalar operand is nonzero. */
  xor(other: ShaderOperand): ShaderExpression {
    return this.compare("!=", 0).compare(
      "!=",
      this.#builder.expression(other).compare("!=", 0),
    );
  }

  /** Logical negation, returning one for zero and zero otherwise. */
  not(): ShaderExpression {
    return this.compare("==", 0);
  }

  /** Returns one if any component of a numeric vector is nonzero. */
  any(): ShaderExpression {
    return this.#reducePredicate("or");
  }

  /** Returns one if every component of a numeric vector is nonzero. */
  all(): ShaderExpression {
    return this.#reducePredicate("and");
  }

  #reducePredicate(operation: "or" | "and"): ShaderExpression {
    const type = this.#builder.typeOf(this);
    if (type !== "vec2" && type !== "vec3" && type !== "vec4")
      throw new RangeError("Shader predicate reduction requires a vector.");
    const components = type === "vec2" ? "y" : type === "vec3" ? "yz" : "yzw";
    let result = this.swizzle("x");
    for (const component of components)
      result = result[operation](this.swizzle(component));
    return result;
  }

  /** Selects a value at runtime. A nonzero scalar chooses the first alternative. */
  choose(whenTrue: ShaderOperand, whenFalse: ShaderOperand): ShaderExpression {
    return this.#builder.ternary("choose", this, whenTrue, whenFalse);
  }

  /** Maps scalar or vector values between ranges, extrapolating outside the input interval by default. */
  remap(
    inLow: ShaderOperand,
    inHigh: ShaderOperand,
    outLow: ShaderOperand = 0,
    outHigh: ShaderOperand = 1,
    clamp = false,
  ): ShaderExpression {
    const span = this.#builder.expression(inHigh).subtract(inLow);
    const t = this.subtract(inLow).divide(span);
    const outSpan = this.#builder.expression(outHigh).subtract(outLow);
    return (clamp ? t.saturate() : t).multiply(outSpan).add(outLow);
  }

  /** Encodes a signed three-component normal as linear RGB without renormalization. */
  packNormalToRGB(): ShaderExpression {
    if (this.#builder.typeOf(this) !== "vec3")
      throw new RangeError("Packing a normal requires vec3.");
    return this.multiply(0.5).add(0.5);
  }

  /** Decodes linear RGB into a signed three-component direction. */
  unpackRGBToNormal(): ShaderExpression {
    if (this.#builder.typeOf(this) !== "vec3")
      throw new RangeError("Unpacking RGB requires vec3.");
    return this.multiply(2).subtract(1);
  }

  /** Reconstructs the nonnegative tangent-space Z component from signed XY coordinates. */
  unpackNormal(): ShaderExpression {
    if (this.#builder.typeOf(this) !== "vec2")
      throw new RangeError("Reconstructing a normal requires vec2.");
    const z = this.#builder
      .constant(1)
      .subtract(this.dot(this))
      .saturate()
      .pow(0.5);
    return this.#builder.vec3(this, z);
  }

  /** Linear blend to `b` by `t` — GLSL `mix(this, b, t)`. */
  mix(b: ShaderOperand, t: ShaderOperand): ShaderExpression {
    return this.#builder.mix(this, b, t);
  }

  /**
   * Returns a new floating-point vector whose selected components come from
   * the replacement in written order. Reads always see the original value.
   */
  withComponents(
    pattern: string,
    replacement: ShaderOperand,
  ): ShaderExpression {
    const type = this.#builder.typeOf(this);
    if (type !== "vec2" && type !== "vec3" && type !== "vec4")
      throw new RangeError(
        "Component replacement requires a floating-point vector.",
      );
    const components = "xyzw".slice(0, SHADER_VALUE_COMPONENTS[type]);
    if (
      typeof pattern !== "string" ||
      !pattern.length ||
      new Set(pattern).size !== pattern.length ||
      Array.from(pattern).some((lane) => !components.includes(lane))
    )
      throw new RangeError("invalid swizzle assignment: " + pattern);
    const value = this.#builder.expression(replacement);
    if (
      this.#builder.typeOf(value) !==
      (pattern.length === 1 ? "float" : "vec" + String(pattern.length))
    )
      throw new RangeError("swizzle assignment dimensions differ");
    return this.#builder[type](
      ...Array.from(components, (lane) => {
        const index = pattern.indexOf(lane);
        if (index < 0) return this.swizzle(lane);
        return pattern.length === 1 ? value : value.swizzle(components[index]);
      }),
    );
  }

  /** Component selection — `"x"`, `"xy"`, `"zyx"`, … over `xyzw`. */
  swizzle(pattern: string): ShaderExpression {
    return this.#builder.swizzle(this, pattern);
  }

  /** `sin(this)`, componentwise. */
  sin(): ShaderExpression {
    return this.#unary("sin");
  }

  /** `cos(this)`, componentwise. */
  cos(): ShaderExpression {
    return this.#unary("cos");
  }

  /** `abs(this)`, componentwise. */
  abs(): ShaderExpression {
    return this.#unary("abs");
  }

  /** `floor(this)`, componentwise. */
  floor(): ShaderExpression {
    return this.#unary("floor");
  }

  /** `fract(this)`, componentwise. */
  fract(): ShaderExpression {
    return this.#unary("fract");
  }

  /** Applies the linear part of a mat3 or mat4 and normalizes the direction. */
  transformDirection(matrix: ShaderOperand): ShaderExpression {
    const transform = this.#builder.expression(matrix);
    if (this.#builder.typeOf(this) !== "vec3")
      throw new RangeError("Direction transforms require a vec3.");
    switch (this.#builder.typeOf(transform)) {
      case "mat3":
        return transform.multiply(this).normalize();
      case "mat4":
        return transform
          .multiply(this.#builder.vec4(this, 0))
          .swizzle("xyz")
          .normalize();
      default:
        throw new RangeError("Direction transforms require a mat3 or mat4.");
    }
  }

  /** Moves a view-space normal to world space using the orthonormal axes of the view matrix. */
  transformNormalByInverseViewMatrix(
    viewMatrix: ShaderOperand,
  ): ShaderExpression {
    const matrix = this.#builder.expression(viewMatrix);
    return this.transformDirection(this.#builder.unary("transpose", matrix));
  }

  /** The unit vector along `this` (vectors only). */
  normalize(): ShaderExpression {
    return this.#unary("normalize");
  }

  /** `-this`, componentwise. */
  negate(): ShaderExpression {
    return this.#unary("negate");
  }

  /** `clamp(this, 0, 1)`, componentwise. */
  saturate(): ShaderExpression {
    return this.#unary("saturate");
  }

  /** The Euclidean length of `this` (vectors only) — a `float`. */
  length(): ShaderExpression {
    return this.#unary("length");
  }

  /**
   * Polar angle of a `vec2`, in radians: `atan2(this.y, this.x)` (§7a,
   * RFC 0001's angle operator). Other types are refused at build (§85).
   */
  angle(): ShaderExpression {
    return this.#unary("angle");
  }

  /** Horizontal fragment derivative, component by component. */
  dFdx(): ShaderExpression {
    return this.#unary("dFdx");
  }

  /** Vertical fragment derivative in bottom-up screen coordinates. */
  dFdy(): ShaderExpression {
    return this.#unary("dFdy");
  }

  /** Sum of the absolute horizontal and vertical fragment derivatives. */
  fwidth(): ShaderExpression {
    return this.#unary("fwidth");
  }

  #unary(op: ShaderUnaryOp): ShaderExpression {
    return this.#builder.unary(op, this);
  }
}

/** A numeric local whose updates preserve earlier expression handles as snapshots. */
export class ShaderVariable {
  readonly #builder: ShaderGraphBuilder;
  readonly #one: ShaderExpression;
  #value: ShaderExpression;

  /** Initialize a graph local with the supplied scalar or vector expression. */
  constructor(builder: ShaderGraphBuilder, value: ShaderExpression) {
    this.#builder = builder;
    const type = builder.typeOf(value);
    if (type.startsWith("mat"))
      throw new RangeError("A shader variable requires a scalar or vector.");
    const lanes = SHADER_VALUE_COMPONENTS[type];
    this.#one = isShaderIntegerType(type)
      ? builder.integer(type, Array(lanes).fill(1))
      : builder.constant(1);
    this.#value = value;
  }

  /** Read the value produced by all preceding updates. */
  get value(): ShaderExpression {
    return this.#value;
  }

  /** Replace the local value while preserving previously captured reads. */
  assign(value: ShaderOperand): ShaderExpression {
    const expression = this.#builder.expression(value);
    if (this.#builder.typeOf(expression) !== this.#builder.typeOf(this.#value))
      throw new RangeError(
        "Shader variable assignment must preserve its type.",
      );
    this.#value = expression;
    return expression;
  }

  /** Add one to every lane and return the updated value. */
  incrementBefore(): ShaderExpression {
    this.#value = this.#value.add(this.#one);
    return this.#value;
  }

  /** Subtract one from every lane and return the updated value. */
  decrementBefore(): ShaderExpression {
    this.#value = this.#value.subtract(this.#one);
    return this.#value;
  }

  /** Capture the previous first lane as a signed integer, then increment every lane. */
  increment(): ShaderExpression {
    const previous = this.#previousInteger();
    this.incrementBefore();
    return previous;
  }

  /** Capture the previous first lane as a signed integer, then decrement every lane. */
  decrement(): ShaderExpression {
    const previous = this.#previousInteger();
    this.decrementBefore();
    return previous;
  }

  #previousInteger(): ShaderExpression {
    const type = this.#builder.typeOf(this.#value);
    const scalar =
      SHADER_VALUE_COMPONENTS[type] === 1
        ? this.#value
        : this.#value.swizzle("x");
    if (type.startsWith("i")) return scalar;
    if (type.startsWith("u")) return this.#builder.bitcast(scalar, "int");
    return this.#builder.packed("toInt", scalar);
  }
}

/**
 * The two output slots of a graph under construction — assigned, RFC 0001's
 * spelling, as properties: `builder.output.color = expr`.
 */
export class ShaderGraphOutput {
  readonly #builder: ShaderGraphBuilder;

  #color: ShaderExpression | null = null;
  #coverage: ShaderExpression | null = null;
  #attachments?: Readonly<Record<string, ShaderExpression>>;

  /** Set up to three additional named fragment outputs for a screen pass. */
  set attachments(
    values: Readonly<Record<string, ShaderExpression>> | undefined,
  ) {
    this.#attachments =
      values &&
      Object.freeze(
        Object.fromEntries(
          Object.entries(values).map(([name, value]) => [
            name,
            this.#builder.own(value),
          ]),
        ),
      );
  }
  get attachments(): Readonly<Record<string, ShaderExpression>> | undefined {
    return this.#attachments;
  }
  /** Optional scalar fragment coverage. Nonpositive values discard the fragment. */
  get coverage(): ShaderExpression | null {
    return this.#coverage;
  }
  set coverage(value: ShaderExpression | null) {
    this.#coverage = value === null ? null : this.#builder.own(value);
  }

  #clipDistances: readonly ShaderExpression[] = [];
  /** Signed vertex clip distances. Inputs on the positive side of every plane remain visible. */
  get clipDistances(): readonly ShaderExpression[] {
    return this.#clipDistances;
  }
  set clipDistances(values: readonly ShaderExpression[]) {
    this.#clipDistances = values.map((value) => this.#builder.own(value));
  }

  #clipPosition: ShaderExpression | null = null;
  /** Optional final homogeneous clip-space vertex position for surface graphs. */
  get clipPosition(): ShaderExpression | null {
    return this.#clipPosition;
  }
  set clipPosition(value: ShaderExpression | null) {
    this.#clipPosition = value === null ? null : this.#builder.own(value);
  }
  #positionOffset: ShaderExpression | null = null;

  /**
   * Creates the output record of `builder`. Only {@link ShaderGraphBuilder}
   * calls this constructor.
   * @internal
   */
  constructor(builder: ShaderGraphBuilder) {
    this.#builder = builder;
  }

  /** The fragment result — `vec4`, required before the graph can build. */
  get color(): ShaderExpression | null {
    return this.#color;
  }

  set color(value: ShaderExpression | null) {
    this.#color = value === null ? null : this.#builder.own(value);
  }

  /**
   * Object-space `vec3` displacement added to `position` — surface graphs
   * only, optional. Not a transform: §42's authority model is untouched and
   * the physics world is not told (RFC 0001 Q4, decided).
   */
  get positionOffset(): ShaderExpression | null {
    return this.#positionOffset;
  }

  set positionOffset(value: ShaderExpression | null) {
    this.#positionOffset = value === null ? null : this.#builder.own(value);
  }
}

/**
 * Builds a {@link ShaderGraph} node by node — the domain-agnostic base.
 * `"surface"` authors normally use {@link NodeMaterialBuilder}, which adds
 * texture-value collection and {@link NodeMaterialBuilder.build}; `"screen"`
 * authors build a §70 `GraphEffect`'s graph here:
 *
 * ```ts
 * const screen = new ShaderGraphBuilder("screen");
 * const texel = screen.sampler("source");
 * screen.output.color = texel.multiply([0.5, 0.5, 0.5, 1]);
 * const effect = { kind: "graph", graph: screen.graph() } as const;
 * ```
 */
export class ShaderGraphBuilder {
  /** Which stage inputs this graph may name — fixed at construction. */
  readonly domain: ShaderDomain;

  /** The output slots — `builder.output.color = …` (RFC 0001's spelling). */
  readonly output: ShaderGraphOutput = new ShaderGraphOutput(this);

  readonly #nodes: ShaderNode[] = [];
  #typeCache: ShaderNodeTypeCache | null = null;
  #tslFnMaterializeDepth = 0;
  /** Capture source locations for nodes authored while enabled. Traces stay outside the serialized graph. */
  captureStackTrace = false;
  #traces?: Map<ShaderNodeId, ShaderStackTrace>;
  #uniformBlock = false;
  /** Fragment coverage rules copied into each graph snapshot. */
  alphaDiscard?: ShaderGraph["alphaDiscard"];

  readonly #defines: Record<string, boolean> = {};

  /** Auto-named textures created so far — `texture0`, `texture1`, …. */
  #textureCount = 0;

  /** Texture values collected by {@link ShaderGraphBuilder.texture}. */
  protected readonly collectedTextures: Record<string, MaterialTexture> = {};

  /** The cached default-uv attribute node, created on first need. */
  #uvNode: ShaderExpression | null = null;
  #defaultTextureUv?: ShaderOperand | ((name: string) => ShaderOperand);

  constructor(domain: ShaderDomain = "surface") {
    this.domain = domain;
  }

  /** Opt into one padded std140 uniform upload per material draw on WebGL 2. */
  useUniformBlock(): this {
    this.#uniformBlock = true;
    return this;
  }

  /** How many nodes the graph holds so far. */
  get nodeCount(): number {
    return this.#nodes.length;
  }

  /**
   * Refuses operands that are not compile-time constants — the same contract
   * r187's `RangeNode.getConstNode` enforces (only `constant` and `swizzle`
   * chains over constants qualify).
   */
  requireConstantBound(operand: ShaderOperand): void {
    if (!(operand instanceof ShaderExpression)) return;
    let node = this.#nodes[this.own(operand).nodeId];
    while (node.kind === "swizzle") node = this.#nodes[node.source];
    if (node.kind !== "constant") {
      throw new RangeError(
        'THREE.TSL: No constant bound — no "ConstNode" found in node graph.',
      );
    }
  }

  /**
   * Snapshots the built graph — nodes in creation order, outputs resolved —
   * and validates it (`analyzeShaderGraph`, §85: a broken graph is refused
   * here, where the code that built it is on the stack).
   *
   * @throws RangeError when no colour output was assigned, or when the graph
   * breaks any §60 IR rule.
   */
  graph(): ShaderGraph {
    const graph = this.#snapshotGraph();
    try {
      analyzeShaderGraph(graph);
    } catch (error) {
      this.#rethrowWithSource(error);
    }
    return graph;
  }

  /**
   * Snapshots, validates, and deeply freezes the graph in a single pass for
   * `NodeMaterialBuilder.build()`.
   * @internal
   */
  protected frozenGraph(): ShaderGraph {
    const graph = this.#snapshotGraph();
    try {
      return analyzeAndFreezeShaderGraph(graph).graph;
    } catch (error) {
      this.#rethrowWithSource(error);
    }
  }

  #snapshotGraph(): ShaderGraph {
    const color = this.output.color;
    if (color === null) {
      throw new RangeError(
        "ShaderGraphBuilder: assign output.color before building (§60, §85).",
      );
    }
    const offset = this.output.positionOffset;
    return {
      domain: this.domain,
      ...(this.alphaDiscard && { alphaDiscard: { ...this.alphaDiscard } }),
      ...(this.#uniformBlock ? { uniformTransport: "std140" as const } : {}),
      nodes: [...this.#nodes],
      ...(Object.keys(this.#defines).length === 0
        ? {}
        : { defines: this.#sortedDefines() }),
      color: color.nodeId,
      ...(this.output.attachments && {
        attachments: Object.fromEntries(
          Object.entries(this.output.attachments).map(([name, expr]) => [
            name,
            expr.nodeId,
          ]),
        ),
      }),
      ...(this.output.coverage && { coverage: this.output.coverage.nodeId }),
      ...(offset === null ? {} : { positionOffset: offset.nodeId }),
      ...(this.output.clipDistances.length && {
        clipDistances: this.output.clipDistances.map((value) => value.nodeId),
      }),
      ...(this.output.clipPosition && {
        clipPosition: this.output.clipPosition.nodeId,
      }),
    };
  }

  /** Snapshot a scalar, vector or column-major matrix, optionally specifying its input type and precision. */
  constant(
    value: ShaderInputValue,
    options: {
      readonly type?: ShaderInputType;
      readonly precision?: ShaderPrecision;
    } = {},
  ): ShaderExpression {
    const { precision } = options;
    let type = options.type;
    let components: readonly number[];
    if (typeof value === "boolean") {
      if (type !== undefined && type !== "bool")
        throw new RangeError("A boolean shader input requires type bool.");
      type = "bool";
      components = [Number(value)];
    } else {
      if (type === "bool")
        throw new RangeError("A bool shader input requires true or false.");
      if (typeof value === "number") {
        type ??= "float";
        components = [value];
      } else if ("elements" in value) {
        type ??=
          "isMatrix2" in value
            ? "mat2"
            : "isMatrix3" in value
              ? "mat3"
              : "mat4";
        components = Array.from(value.elements);
      } else {
        components = "toArray" in value ? value.toArray() : [...value];
        type ??= shaderTypeForWidth(components.length);
      }
    }
    if (type === undefined)
      throw new RangeError(
        `ShaderGraphBuilder.constant: no shader type has ${String(components.length)} components (§60, §85).`,
      );
    return this.push({
      kind: "constant",
      type,
      value: components,
      ...(precision !== undefined && { precision }),
    });
  }

  /** A column-major 2×2 matrix. Supply four scalars, two vec2 columns, a four-element array, or one diagonal scalar. */
  mat2(...parts: readonly ShaderOperand[]): ShaderExpression {
    if (!parts.length) return this.mat2(1);
    if (parts.length === 1) {
      const value = parts[0];
      if (typeof value === "number")
        return this.push({
          kind: "constant",
          type: "mat2",
          value: [value, 0, 0, value],
        });
      if (isShaderTslFnCallResult(value))
        return this.mat2(this.expression(value));
      if (!(value instanceof ShaderExpression))
        return this.constant(value, { type: "mat2" });
      const type = this.typeOf(value);
      if (type === "mat2") return value;
      if (type === "float") return this.#compose("mat2", [value, 0, 0, value]);
      if (type === "vec4")
        return this.#compose("mat2", [
          value.swizzle("xy"),
          value.swizzle("zw"),
        ]);
    }
    return this.#compose("mat2", parts);
  }

  /** Construct a square matrix from two, three or four shader columns. */
  matrixFromColumns(...columns: readonly ShaderOperand[]): ShaderExpression {
    const width = columns.length;
    if (width !== 2 && width !== 3 && width !== 4)
      throw new RangeError("A square matrix needs two, three or four columns.");
    return this.#compose(`mat${width}`, columns);
  }

  /** `vec2(...)` — parts' components must total 2. */
  vec2(...parts: readonly ShaderOperand[]): ShaderExpression {
    return this.#compose("vec2", parts);
  }

  /** `vec3(...)` — parts' components must total 3. */
  vec3(...parts: readonly ShaderOperand[]): ShaderExpression {
    return this.#compose("vec3", parts);
  }

  /** `vec4(...)` — parts' components must total 4. */
  vec4(...parts: readonly ShaderOperand[]): ShaderExpression {
    return this.#compose("vec4", parts);
  }

  /**
   * A named uniform of `type` (§60 "uniforms"). One name has one type; the
   * value lives on each `NodeMaterial` (`setUniform`) or, for a screen graph,
   * on the §70 pass (`GraphEffect.uniforms`).
   */
  uniform(
    name: string,
    type: ShaderFloatType,
    precision?: ShaderPrecision,
  ): ShaderExpression {
    return this.push({
      kind: "uniform",
      type,
      name,
      ...(precision !== undefined && { precision }),
    });
  }

  /** Reads a fixed table of like-typed shader values at a runtime index, truncated and clamped to its bounds. */
  arrayElement(
    elements: readonly ShaderExpression[],
    index: ShaderOperand,
  ): ShaderExpression {
    const at = this.expression(index);
    const type = this.typeOf(at);
    const scalar =
      type === "int" || type === "uint"
        ? this.packed(type === "int" ? "intToFloat" : "uintToFloat", at)
        : at;
    return this.push({
      kind: "arrayElement",
      elements: elements.map((value) => this.own(value).nodeId),
      index: scalar.nodeId,
    });
  }

  /**
   * A vertex attribute (§60 "vertex attributes") — R-19's four fixed streams
   * in a `"surface"` graph; in a `"screen"` graph only `"uv"`, the pass's own
   * normalized coordinate (see `ShaderAttributeName`).
   */
  attribute(name: ShaderAttributeName): ShaderExpression {
    return this.push({ kind: "attribute", name });
  }

  /** Mesh vertex color set. The primary stream and missing color sets default to opaque white. */
  vertexColor(index = 0): ShaderExpression {
    if (!Number.isSafeInteger(index) || index < 0)
      throw new RangeError(
        "A vertex color index must be a nonnegative safe integer.",
      );
    return this.push({
      kind: "customAttribute",
      name: "color" + index,
      type: "vec4",
      rate: "vertex",
      vertexColor: true,
    });
  }

  /** Reads a geometry input as the declared scalar or vector on each vertex or instance. */
  customAttribute(
    name: string,
    type: ShaderCustomAttribute["type"],
    rate: ShaderCustomAttribute["rate"] = "vertex",
  ): ShaderExpression {
    return this.push({ kind: "customAttribute", name, type, rate });
  }

  /** Use perspective-correct float or flat integer interpolation by default.
   * Centroid requires floating-point input. Flat makes no cross-backend vertex selection guarantee.
   */
  interpolate(
    value: ShaderOperand,
    mode?: ShaderInterpolation,
  ): ShaderExpression {
    return this.push({
      kind: "interpolate",
      ...(mode === undefined ? {} : { mode }),
      source: this.expression(value).nodeId,
    });
  }
  /** Active screen-pass rectangle as physical x, y, width and height. */
  viewport(): ShaderExpression {
    return this.push({ kind: "viewport" });
  }
  /** Read the unsigned source vertex or instance index. Fragment reads use the primitive’s flat index. */
  meshIndex(scope: "vertex" | "instance"): ShaderExpression {
    return this.push({ kind: "meshIndex", scope });
  }

  /** Read a surface builtin. Coordinates use lower-left physical pixels and frontFacing is zero or one. */
  builtin(
    name: "fragmentCoordinate" | "fragmentDepth" | "frontFacing",
  ): ShaderExpression {
    switch (name) {
      case "fragmentCoordinate":
        return this.fragmentPixel();
      case "fragmentDepth":
        return this.fragmentDepth();
      case "frontFacing":
        return this.faceDirection().compare(">", 0);
      default:
        throw new RangeError("Unknown shader builtin: " + String(name));
    }
  }

  /** Physical destination pixel center measured from the top-left corner, including viewport offsets. */
  screenCoordinate(): ShaderExpression {
    return this.push({ kind: "screenCoordinate" });
  }
  /** Full screen pass destination size in physical pixels, independent of its source and viewport. */
  screenSize(): ShaderExpression {
    return this.push({ kind: "screenSize" });
  }
  /** Renderer pixel ratio for the active screen pass (r187 `screenDPR`). */
  screenDPR(): ShaderExpression {
    return this.push({ kind: "screenDPR" });
  }
  /** Normalized screen coordinates in `[0, 1]`, top-left origin (r187 `screenUV`). */
  screenUV(): ShaderExpression {
    return this.screenCoordinate().divide(this.screenSize());
  }
  /** Active viewport width and height in physical pixels (r187 `viewportSize`). */
  viewportSize(): ShaderExpression {
    return this.viewport().swizzle("zw");
  }
  /** Fragment position inside the active viewport, top-left origin (r187 `viewportCoordinate`). */
  viewportCoordinate(): ShaderExpression {
    return this.screenCoordinate().subtract(this.viewport().swizzle("xy"));
  }
  /** Normalized position inside the active viewport (r187 `viewportUV`). */
  viewportUV(): ShaderExpression {
    return this.viewportCoordinate().divide(this.viewportSize());
  }
  /** Lower-left coordinates within a rasterized point. Use the sprite variant for PointCloud camera-facing quads. */
  pointUV(source: "primitive" | "sprite" = "primitive"): ShaderExpression {
    return source === "sprite"
      ? this.attribute("uv")
      : this.push({ kind: "pointUV" });
  }
  /** Rasterized window depth in [0,1], including the active projection and reversed depth convention. */
  fragmentDepth(): ShaderExpression {
    return this.push({ kind: "fragmentDepth" });
  }
  /** Lower-left framebuffer pixel coordinates at the fragment center, including viewport offsets. */
  fragmentPixel(): ShaderExpression {
    return this.push({ kind: "fragmentPixel" });
  }

  /** Evaluates a fixed MaterialX noise field. Use the materialX noise helpers for named parameters. */
  materialXNoiseKernel(
    field: Extract<ShaderNode, { kind: "materialXNoise" }>["field"],
    channels: 1 | 2 | 3 | 4,
    position: ShaderExpression,
    parameters: readonly ShaderOperand[],
  ): ShaderExpression {
    return this.push({
      kind: "materialXNoise",
      field,
      channels,
      position: this.own(position).nodeId,
      parameters: parameters.map((p) => this.expression(p).nodeId),
    });
  }

  /** RGB spot cone, projector cookie or photometric profile at a world-space position. Point and directional lights return white. */
  lightProfile(slot: ShaderOperand, position: ShaderOperand): ShaderExpression {
    return this.push({
      kind: "lightProfile",
      slot: this.expression(slot).nodeId,
      position: this.expression(position).nodeId,
    });
  }

  /** Samples the actual shadow map for a bound light at a world-space surface. */
  lightShadow(
    slot: ShaderOperand,
    position: ShaderOperand,
    normal: ShaderOperand,
  ): ShaderExpression {
    return this.push({
      kind: "lightShadow",
      slot: this.expression(slot).nodeId,
      position: this.expression(position).nodeId,
      normal: this.expression(normal).nodeId,
    });
  }

  /** Visibility of directional light 0–3 in collection order, at a world-space position and unit normal. */
  directionalShadow(
    position: ShaderOperand,
    normal: ShaderOperand,
    lightIndex = 0,
  ): ShaderExpression {
    return this.push({
      kind: "directionalShadow",
      ...(lightIndex !== 0 && { lightIndex }),
      position: this.expression(position).nodeId,
      normal: this.expression(normal).nodeId,
    });
  }

  /** Capture-sphere coordinates from object position and a camera eye. The normal is object-space unless worldNormal is true. */
  matcapUv(
    position = this.attribute("position"),
    normal = this.attribute("normal"),
    eye = this.light("cameraPosition"),
    worldNormal = false,
  ): ShaderExpression {
    return this.push({
      kind: "matcapUv",
      ...(worldNormal && { worldNormal: true as const }),
      position: this.own(position).nodeId,
      normal: this.own(normal).nodeId,
      eye: this.own(eye).nodeId,
    });
  }

  /** Shorthand for `attribute("uv")`, cached — the texture default. */
  uv(): ShaderExpression {
    this.#uvNode ??= this.attribute("uv");
    return this.#uvNode;
  }

  /** Builds a subgraph with a coordinate override for texture samples that omit their UVs. */
  withDefaultTextureUv<T>(
    uv: ShaderOperand | ((samplerName: string) => ShaderOperand),
    build: () => T,
  ): T {
    const previous = this.#defaultTextureUv;
    this.#defaultTextureUv = uv;
    try {
      return build();
    } finally {
      this.#defaultTextureUv = previous;
    }
  }

  /** Evaluates a reusable coordinate-dependent expression at explicit UVs or the geometry UV. */
  sample(
    evaluate: (uv: ShaderExpression) => ShaderExpression,
    uv: ShaderOperand = this.uv(),
  ): ShaderExpression {
    return this.own(evaluate(this.expression(uv)));
  }

  /**
   * Samples `texture` (§60's example spelling): registers the value under an
   * auto-generated sampler name (`texture0`, `texture1`, …) that
   * {@link NodeMaterialBuilder.build} binds on the material, and samples it
   * at `uv` — the mesh's uv stream by default. A `RenderTarget.colorTexture`
   * works here with no adapter (R-4's seam).
   */
  texture(texture: MaterialTexture, uv?: ShaderOperand): ShaderExpression {
    const name = `texture${String(this.#textureCount)}`;
    this.#textureCount += 1;
    this.collectedTextures[name] = texture;
    return this.sampler(name, uv, texture.dimension);
  }

  /** Loads a signed or unsigned integer texel using 2D pixel coordinates.
   * Coordinates truncate toward zero and clamp to the texture. Values enter the float graph unnormalized.
   */
  integerTexel(
    texture: MaterialTexture,
    pixel: ShaderOperand,
  ): ShaderExpression {
    const integer = integerSampleType(texture.format);
    if (!integer)
      throw new RangeError(
        "integerTexel requires a supported signed or unsigned integer texture format.",
      );
    const name = "texture" + String(this.#textureCount++);
    this.collectedTextures[name] = texture;
    return this.push({
      kind: "texture",
      name,
      integer,
      uv: this.expression(pixel).nodeId,
    });
  }

  /**
   * Samples the named sampler at `uv` (the default uv stream when omitted)
   * without binding a value: a surface material binds one later with
   * `setTexture(name, …)`; a `"screen"` graph's names resolve against the §70
   * pass's declared inputs (`"source"` plus `GraphEffect.textures`).
   */
  sampler(
    name: string,
    uv?: ShaderOperand,
    dimension: MaterialTexture["dimension"] = "2d",
  ): ShaderExpression {
    const fallback = this.#defaultTextureUv;
    const coordinate = this.expression(
      uv ??
        (typeof fallback === "function" ? fallback(name) : fallback) ??
        (dimension === "cube"
          ? this.cubeDirection()
          : dimension === "3d"
            ? [0.5, 0.5, 0.5]
            : this.uv()),
    );
    return this.push({
      kind: "texture",
      name,
      uv: coordinate.nodeId,
      ...(dimension !== "2d" && { dimension }),
    });
  }

  /** Cube lookup direction from the camera ray and geometry normal in world or view space.
   * Omit the index ratio for reflection, or pass the incident/transmitted index ratio for refraction.
   * Supply a displaced local position or a shading normal in view space to follow an authored material.
   */
  cubeDirection(
    refractionRatio?: ShaderOperand,
    space: "world" | "view" = "world",
    inputs: { position?: ShaderOperand; normalView?: ShaderOperand } = {},
  ): ShaderExpression {
    const model = this.modelMatrix();
    const position = model
      .multiply(this.vec4(inputs.position ?? this.attribute("position"), 1))
      .swizzle("xyz");
    const { right, up, w2 } = graphCameraBasis(this);
    const forward = right.cross(up);
    let normal: ShaderExpression;
    if (inputs.normalView === undefined) {
      normal = this.interpolate(
        model
          .inverse()
          .transpose()
          .multiply(this.vec4(this.attribute("normal"), 0))
          .swizzle("xyz"),
      ).normalize();
    } else {
      const n = this.expression(inputs.normalView);
      normal = right
        .multiply(n.swizzle("x"))
        .add(up.multiply(n.swizzle("y")))
        .add(forward.multiply(n.swizzle("z")))
        .normalize();
    }
    const toEye = forward
      .mix(
        this.light("cameraPosition").subtract(position),
        this.constant(1e-12).step(w2),
      )
      .normalize();
    const incident = toEye.negate();
    const ray =
      refractionRatio === undefined
        ? incident.reflect(normal)
        : incident.refract(
            inputs.normalView === undefined
              ? normal.multiply(this.faceDirection())
              : normal,
            refractionRatio,
          );
    return space === "view"
      ? this.vec3(ray.dot(right), ray.dot(up), ray.dot(forward))
      : ray;
  }

  /** Blends three planar texture projections by the absolute local surface normal.
   * Each omitted sampler uses the X-axis texture. Position, normal, and scale may be shader expressions.
   */
  triplanarTexture(
    xSampler: string,
    options: {
      ySampler?: string;
      zSampler?: string;
      position?: ShaderOperand;
      normal?: ShaderOperand;
      scale?: ShaderOperand;
    } = {},
  ): ShaderExpression {
    const position = this.expression(
      options.position ?? this.attribute("position"),
    );
    const normal = this.expression(options.normal ?? this.attribute("normal"));
    const scale = this.expression(options.scale ?? 1);
    if (
      this.typeOf(position) !== "vec3" ||
      this.typeOf(normal) !== "vec3" ||
      this.typeOf(scale) !== "float"
    )
      throw new RangeError(
        "Triplanar sampling requires a vec3 position, vec3 normal, and scalar scale.",
      );
    const axis = normal.abs().normalize();
    const weights = axis.divide(axis.dot([1, 1, 1]));
    const projected = position.multiply(scale);
    const x = this.sampler(xSampler, projected.swizzle("yz"));
    const y = this.sampler(
      options.ySampler ?? xSampler,
      projected.swizzle("zx"),
    );
    const z = this.sampler(
      options.zSampler ?? xSampler,
      projected.swizzle("xy"),
    );
    return x
      .multiply(weights.swizzle("x"))
      .add(y.multiply(weights.swizzle("y")))
      .add(z.multiply(weights.swizzle("z")));
  }

  /** Gathers one channel from the four neighboring base-level texels of a 2D surface texture. */
  gatherTexture(
    name: string,
    coordinate: ShaderOperand,
    channel: 0 | 1 | 2 | 3 = 0,
  ): ShaderExpression {
    return this.push({
      kind: "texture",
      name,
      uv: this.expression(coordinate).nodeId,
      gather: channel,
    });
  }

  /** Queries a texture mip's width and height from the GPU binding without sampling a texel. */
  textureSize(
    name: string,
    level: ShaderOperand = 0,
    dimension: MaterialTexture["dimension"] = "2d",
  ): ShaderExpression {
    return this.push({
      kind: "textureSize",
      name,
      level: this.expression(level).nodeId,
      ...(dimension !== "2d" && { dimension }),
    });
  }

  /** Returns log2 of the largest base-level face dimension, retaining fractional levels. */
  maxMipLevel(
    name: string,
    dimension: MaterialTexture["dimension"] = "2d",
  ): ShaderExpression {
    const size = this.textureSize(name, 0, dimension);
    return this.unary("log2", size.swizzle("x").max(size.swizzle("y")));
  }

  /** Reads one unfiltered color texel. For array and volume textures, z selects the layer or depth slice. */
  loadTexel(
    name: string,
    coordinate: ShaderOperand,
    level: ShaderOperand = 0,
    dimension: MaterialTexture["dimension"] = "2d",
  ): ShaderExpression {
    return this.push({
      kind: "texture",
      name,
      ...(dimension !== "2d" && { dimension }),
      load: true,
      uv: this.expression(coordinate).nodeId,
      level: this.expression(level).nodeId,
    });
  }

  /** Model-to-clip transform for the current view and draw. */
  modelViewProjection(): ShaderExpression {
    return this.push({ kind: "modelViewProjection" });
  }
  /** Object to world space for the current draw. */
  modelMatrix(): ShaderExpression {
    return this.push({ kind: "modelMatrix" });
  }
  /** Fragment face orientation: +1 for a front face and −1 for a back face. */
  faceDirection(): ShaderExpression {
    return this.push({ kind: "faceDirection" });
  }
  /** World to clip space for the current viewport. */
  viewProjection(): ShaderExpression {
    return this.push({ kind: "viewProjection" });
  }

  /**
   * Copy a texture sample with a constant offset for each spatial axis.
   * @internal
   */
  textureOffset(
    sample: ShaderExpression,
    offset: ShaderTextureOffset,
  ): ShaderExpression {
    const node = this.#nodes[this.expression(sample).nodeId];
    if (node.kind !== "texture")
      throw new RangeError(
        "Texture offsets require a texture sample and an integer tuple.",
      );
    return this.push({ ...node, offset: [...offset] });
  }

  /**
   * Returns a new sample, preserving the original expression.
   * @internal
   */
  textureLod(
    sample: ShaderExpression,
    ...[mode, value, dy]:
      | [mode: "level" | "bias", value: ShaderOperand]
      | [mode: "grad", value: ShaderOperand, dy: ShaderOperand]
  ): ShaderExpression {
    const node = this.#nodes[this.expression(sample).nodeId];
    if (node.kind !== "texture")
      throw new RangeError("Mip selectors require a texture sample");
    return this.push({
      kind: "texture",
      name: node.name,
      uv: node.uv,
      ...(node.dimension && { dimension: node.dimension }),
      ...(node.integer && { integer: node.integer }),
      ...(node.load && { load: true }),
      ...(node.gather !== undefined && { gather: node.gather }),
      ...(node.offset && { offset: node.offset }),
      ...(mode === "grad"
        ? {
            grad: [
              this.expression(value).nodeId,
              this.expression(dy).nodeId,
            ] as const,
          }
        : { [mode]: this.expression(value).nodeId }),
    });
  }

  /**
   * §9 **render** time, in seconds — never simulation time (§42/§43: nothing
   * downstream of a shader may become simulation input). The application
   * feeds it to the backend (`WebglRenderer.renderTime`).
   */
  time(): ShaderExpression {
    return this.push({ kind: "time" });
  }

  /** Generates a unit-period, zero-to-one waveform from render time or an explicit scalar phase. */
  oscillator(
    wave: "sine" | "square" | "triangle" | "sawtooth",
    phase: ShaderOperand = this.time(),
  ): ShaderExpression {
    const t = this.expression(phase);
    if (this.typeOf(t) !== "float")
      throw new RangeError("Oscillator phase must be scalar.");
    switch (wave) {
      case "sine":
        return t
          .add(0.75)
          .multiply(2 * Math.PI)
          .sin()
          .multiply(0.5)
          .add(0.5);
      case "square":
        return this.unary("round", t.fract());
      case "triangle":
        return t.add(0.5).fract().multiply(2).subtract(1).abs();
      case "sawtooth":
        return t.fract();
    }
  }

  /**
   * Sets the named compile-time boolean that {@link select} nodes read
   * (RFC 0001 addendum). Undeclared defines read as `false`.
   */
  define(name: string, value = true): this {
    this.#defines[name] = value;
    return this;
  }

  /**
   * A compile-time conditional: `then` when define `name` is true, else
   * `otherwise`. The dead branch is not emitted and binds nothing.
   */
  select(
    name: string,
    then: ShaderOperand,
    otherwise: ShaderOperand,
  ): ShaderExpression {
    const a = this.expression(then);
    const b = this.expression(otherwise);
    return this.push({
      kind: "select",
      define: name,
      then: a.nodeId,
      otherwise: b.nodeId,
    });
  }

  /**
   * Selects the first case whose scalar label equals the selector, or the default.
   * Each case groups one or more labels. Labels may be live shader expressions.
   */
  switchValue(
    selector: ShaderOperand,
    cases: readonly {
      readonly labels: readonly ShaderOperand[];
      readonly value: ShaderOperand;
    }[],
    otherwise: ShaderOperand,
  ): ShaderExpression {
    const key = this.expression(selector);
    if (this.typeOf(key) !== "float")
      throw new RangeError("Shader switch selector must be scalar.");
    let result = this.expression(otherwise);
    for (let i = cases.length - 1; i >= 0; i--) {
      const { labels, value } = cases[i];
      if (labels.length === 0)
        throw new RangeError("Shader switch case needs at least one label.");
      let match = key.compare("==", labels[0]);
      for (let j = 1; j < labels.length; j++) {
        match = match.max(key.compare("==", labels[j]));
      }
      result = match.choose(value, result);
    }
    return result;
  }

  /**
   * Fold a scalar/vector value over indices [0, floor(count)), up to maximum.
   * The trusted callback builds one pure expression per possible iteration;
   * the graph carries only typed nodes. The count may vary per fragment.
   * An optional breakBefore predicate tests the current value and index before
   * each update. Its first nonzero result freezes the accumulator for this fragment.
   */
  fold(
    count: ShaderOperand,
    maximum: number,
    initial: ShaderOperand,
    update: (value: ShaderExpression, index: number) => ShaderOperand,
    control?: FoldPredicate | ShaderFoldControl,
  ): ShaderExpression {
    if (
      !Number.isSafeInteger(maximum) ||
      maximum < 0 ||
      maximum > Math.floor((MAX_SHADER_GRAPH_NODES - this.nodeCount) / 3)
    )
      throw new RangeError(
        "Shader fold maximum must fit the remaining graph node budget.",
      );
    const limit = this.expression(count);
    if (this.typeOf(limit) !== "float")
      throw new RangeError("Shader fold count must be scalar.");
    let value = this.expression(initial);
    const breakBefore =
      typeof control === "function" ? control : control?.breakBefore;
    const continueBefore =
      typeof control === "object" ? control.continueBefore : undefined;
    let running: ShaderExpression | undefined;
    for (let i = 0; i < maximum; i++) {
      let active = this.constant(i + 1).step(limit);
      if (breakBefore) {
        const stop = this.expression(breakBefore(value, i));
        running = stop.choose(0, running ?? 1);
        active = active.multiply(running);
      }
      if (continueBefore)
        active = this.expression(continueBefore(value, i)).choose(0, active);
      value = active.choose(update(value, i), value);
      if (this.nodeCount > MAX_SHADER_GRAPH_NODES)
        throw new RangeError("Shader fold exceeds the graph node budget.");
    }
    return value;
  }

  /** Returns the first matching index in the bounded prefix, or -1 when no element equals the value. */
  findStorage(
    name: string,
    type: ShaderStorageElementType,
    count: number,
    value: ShaderOperand,
    length: ShaderOperand = count,
  ): ShaderExpression {
    return this.push({
      kind: "storage",
      name,
      type,
      count,
      index: this.expression(length).nodeId,
      find: this.expression(value).nodeId,
    });
  }

  /** Sums the first floor(length) scalar or vector elements with a bounded runtime GPU loop. */
  sumStorage(
    name: string,
    type: ShaderStorageElementType,
    count: number,
    length: ShaderOperand,
  ): ShaderExpression {
    return this.push({
      kind: "storage",
      name,
      type,
      count,
      index: this.expression(length).nodeId,
      reduction: "sum",
    });
  }

  /** Reads element `index` (a float) of a read-only storage buffer (§82). */
  storage(
    name: string,
    type: ShaderStorageElementType,
    count: number,
    index: ShaderOperand,
  ): ShaderExpression {
    return this.push({
      kind: "storage",
      name,
      type,
      count,
      index: this.expression(index).nodeId,
    });
  }

  /**
   * A member of the renderer's light block (§68). Array members
   * (`punctualPosition`, `punctualColor`, `punctualDirection`,
   * `punctualParams`) take an `index`.
   */
  light(member: ShaderLightMember, index?: ShaderOperand): ShaderExpression {
    return this.push(
      index === undefined
        ? { kind: "light", member }
        : { kind: "light", member, index: this.expression(index).nodeId },
    );
  }

  /** `sin(x)` — the builder-level spelling §60's example uses. */
  sin(x: ShaderOperand): ShaderExpression {
    return this.expression(x).sin();
  }

  /** `cos(x)`. */
  cos(x: ShaderOperand): ShaderExpression {
    return this.expression(x).cos();
  }

  /** Polar angle of a `vec2`, in radians — see {@link ShaderExpression.angle}. */
  angle(x: ShaderOperand): ShaderExpression {
    return this.expression(x).angle();
  }

  /** Blends `a` toward `b` by `t` — GLSL `mix`. */
  mix(a: ShaderOperand, b: ShaderOperand, t: ShaderOperand): ShaderExpression {
    const blendA = this.expression(a);
    const blendB = this.expression(b);
    const blendT = this.expression(t);
    return this.push({
      kind: "mix",
      a: blendA.nodeId,
      b: blendB.nodeId,
      t: blendT.nodeId,
    });
  }

  /** Creates a typed three-input builtin in native shader argument order. */
  ternary(
    op: ShaderTernaryOp,
    a: ShaderOperand,
    b: ShaderOperand,
    c: ShaderOperand,
  ): ShaderExpression {
    return this.push({
      kind: "ternary",
      op,
      inputs: [
        this.expression(a).nodeId,
        this.expression(b).nodeId,
        this.expression(c).nodeId,
      ],
    });
  }

  /**
   * Adds a binary operation on `left` and `right` and returns its handle. The
   * expression methods call this factory. A plain `right` operand becomes a
   * constant node.
   * @internal
   */
  binary(
    op: ShaderBinaryOp,
    left: ShaderExpression,
    right: ShaderOperand,
  ): ShaderExpression {
    const l = this.own(left);
    const r = this.expression(right);
    return this.push({ kind: "binary", op, left: l.nodeId, right: r.nodeId });
  }

  /**
   * Adds a unary operation on `source` and returns its handle. The expression
   * methods call this factory.
   * @internal
   */
  unary(op: ShaderUnaryOp, source: ShaderExpression): ShaderExpression {
    return this.push({ kind: "unary", op, source: this.own(source).nodeId });
  }

  /** Creates an exact signed or unsigned 32-bit scalar or vector constant. */
  integer(
    type: ShaderIntegerType,
    value: number | readonly number[],
  ): ShaderExpression {
    return this.push({
      kind: "constant",
      type,
      value: typeof value === "number" ? [value] : [...value],
    });
  }

  /** Reinterprets the bits of each 32-bit scalar or vector lane without numeric conversion. */
  bitcast(source: ShaderOperand, type: ShaderValueType): ShaderExpression {
    return this.push({
      kind: "bitcast",
      type,
      source: this.expression(source).nodeId,
    });
  }

  /** Create a graph local with prefix and postfix updates and persistent snapshots. */
  variable(initial: ShaderOperand): ShaderVariable {
    return new ShaderVariable(this, this.expression(initial));
  }

  /** Packs, unpacks or combines exact integer words and explicitly converts shader lanes. */
  packed(
    op: ShaderPackedOp,
    ...operands: readonly ShaderOperand[]
  ): ShaderExpression {
    const binary = op === "dot4I8Packed" || op === "dot4U8Packed";
    if (operands.length !== (binary ? 2 : 1))
      throw new RangeError(op + ": incorrect operand count");
    const first = this.expression(operands[0]);
    return binary ? this.binary(op, first, operands[1]) : this.unary(op, first);
  }

  /**
   * Adds a swizzle of `source` by `pattern` and returns its handle.
   * `ShaderExpression.swizzle` calls this factory.
   * @internal
   */
  swizzle(source: ShaderExpression, pattern: string): ShaderExpression {
    return this.push({
      kind: "swizzle",
      source: this.own(source).nodeId,
      pattern,
    });
  }

  /** Value type of an expression, validated with the graph's normal rules. */
  typeOf(
    expression: ShaderExpression | ShaderTslFnCallResult,
  ): ShaderValueType {
    const id = this.own(expression).nodeId;
    try {
      const cache = (this.#typeCache ??= new ShaderNodeTypeCache(this.domain));
      return cache.typeOf(this.#nodes, id);
    } catch (error) {
      this.#rethrowWithSource(error);
    }
  }

  /**
   * Returns `operand` as an expression of this graph. A number or vector
   * operand becomes a constant node. An expression from another builder throws
   * (§85).
   * @internal
   */
  expression(operand: ShaderOperand): ShaderExpression {
    if (isShaderTslFnCallResult(operand)) {
      const resolved = operand.materialize();
      if (!(resolved instanceof ShaderExpression)) {
        throw new RangeError(
          "shaderTslFn: Fn body did not produce a graph expression.",
        );
      }
      return this.own(resolved);
    }
    if (operand instanceof ShaderExpression) {
      return this.own(operand);
    }
    return this.constant(operand);
  }

  /**
   * Returns `expression` when this builder made it. Throws `RangeError` when
   * another builder made it (§85).
   * @internal
   */
  own(expression: ShaderExpression | ShaderTslFnCallResult): ShaderExpression {
    if (isShaderTslFnCallResult(expression)) {
      const resolved = expression.materialize();
      if (!(resolved instanceof ShaderExpression)) {
        throw new RangeError(
          "shaderTslFn: Fn body did not produce a graph expression.",
        );
      }
      return this.own(resolved);
    }
    if (!expression.ownedBy(this)) {
      throw new RangeError(
        "ShaderGraphBuilder: this expression belongs to a different builder; " +
          "a graph references only its own nodes (§60, §85).",
      );
    }
    return expression;
  }

  /**
   * Copy a validated function node, substituting each dependency with its caller expression.
   * @internal
   */
  inlineFunctionNode(
    node: ShaderNode,
    values: readonly ShaderExpression[],
  ): ShaderExpression {
    const copy = cloneShaderNode(node);
    forEachShaderNodeReference(node, (id, field, element) => {
      const mapped = this.own(values[id]).nodeId;
      if (element === undefined) Reflect.set(copy, field, mapped);
      else (Reflect.get(copy, field) as ShaderNodeId[])[element] = mapped;
    });
    return this.push(copy);
  }

  /**
   * Appends `node` to the graph and returns its handle.
   * @internal
   */
  protected push(node: ShaderNode): ShaderExpression {
    if (this.captureStackTrace) {
      (this.#traces ??= new Map()).set(
        this.#nodes.length,
        new ShaderStackTrace(),
      );
    }
    this.#nodes.push(node);
    return new ShaderExpression(this, this.#nodes.length - 1);
  }

  #rethrowWithSource(error: unknown): never {
    if (error instanceof ShaderGraphError && error.nodeId !== null) {
      const trace = this.#traces?.get(error.nodeId);
      if (trace)
        throw new ShaderGraphError(error.message, error.nodeId, trace, {
          cause: error,
        });
    }
    throw error;
  }

  #sortedDefines(): Record<string, boolean> {
    const sorted: Record<string, boolean> = {};
    for (const name of Object.keys(this.#defines).sort()) {
      sorted[name] = this.#defines[name];
    }
    return sorted;
  }

  /** Returns nested `shaderTslFn` materialization depth. @internal */
  tslFnMaterializeDepth(): number {
    return this.#tslFnMaterializeDepth;
  }

  /** Enters a nested `shaderTslFn` materialization scope. @internal */
  enterTslFnMaterialize(): void {
    if (this.#tslFnMaterializeDepth >= 64) {
      throw new RangeError(
        "shaderTslFn: recursive Fn invocation while building the graph.",
      );
    }
    this.#tslFnMaterializeDepth += 1;
  }

  /** Leaves a nested `shaderTslFn` materialization scope. @internal */
  leaveTslFnMaterialize(): void {
    this.#tslFnMaterializeDepth -= 1;
  }

  #compose(
    type: ShaderValueType,
    parts: readonly ShaderOperand[],
  ): ShaderExpression {
    const ids = parts.map((part) => this.expression(part).nodeId);
    return this.push({ kind: "compose", type, parts: ids });
  }
}

/** Shallow-clones a shader node and any mutable array field faster than structuredClone. */
function cloneShaderNode(node: ShaderNode): ShaderNode {
  switch (node.kind) {
    case "constant":
      return { ...node, value: [...node.value] };
    case "materialXNoise":
      return { ...node, parameters: [...node.parameters] };
    case "arrayElement":
      return { ...node, elements: [...node.elements] };
    case "compose":
      return { ...node, parts: [...node.parts] };
    case "ternary":
      return {
        ...node,
        inputs: [node.inputs[0], node.inputs[1], node.inputs[2]],
      };
    case "texture":
      return {
        ...node,
        ...(node.grad && { grad: [node.grad[0], node.grad[1]] as const }),
        ...(node.offset && { offset: [...node.offset] as ShaderTextureOffset }),
      };
    default:
      return { ...node };
  }
}

/** Component count → constant type, for {@link ShaderGraphBuilder.constant}. */
const CONSTANT_TYPES: ReadonlyMap<number, ShaderValueType> =
  /* @__PURE__ */ new Map([
    [1, "float"],
    [2, "vec2"],
    [3, "vec3"],
    [4, "vec4"],
    [9, "mat3"],
    [16, "mat4"],
  ]);

/** Infers the unqualified float, vector or matrix type from a literal's component count. */
export function shaderTypeForWidth(width: number): ShaderValueType | undefined {
  return CONSTANT_TYPES.get(width);
}

/**
 * The `"surface"` builder whose output is a ready {@link NodeMaterial} —
 * §60's authoring surface (see the module header for the example).
 */
export class NodeMaterialBuilder extends ShaderGraphBuilder {
  constructor() {
    super("surface");
  }

  /**
   * Builds the graph ({@link ShaderGraphBuilder.graph} — validated, §85) and
   * wraps it in a {@link NodeMaterial}, binding every texture collected by
   * {@link ShaderGraphBuilder.texture}. `options` may add §57 render state,
   * initial uniform values, and bindings for named
   * {@link ShaderGraphBuilder.sampler} slots; an explicit
   * `options.textures` entry wins over a collected one of the same name.
   */
  build(options: NodeMaterialOptions = {}): NodeMaterial {
    return new NodeMaterial(this.frozenGraph(), {
      ...options,
      textures: { ...this.collectedTextures, ...options.textures },
    });
  }
}

/** Derives camera right/up axes from an orthographic or asymmetric perspective projection. */
export function graphCameraBasis(b: ShaderGraphBuilder) {
  const rows = b.viewProjection().transpose();
  const w = rows.multiply([0, 0, 0, 1]).swizzle("xyz");
  const w2 = w.dot(w);
  function axis(vector: readonly number[]) {
    const row = rows.multiply(vector).swizzle("xyz");
    return row
      .subtract(w.multiply(row.dot(w).divide(w2.max(1e-12))))
      .normalize();
  }
  const right = axis([1, 0, 0, 0]),
    up = axis([0, 1, 0, 0]);
  return { right, up, w2 };
}
