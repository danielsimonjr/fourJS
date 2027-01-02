// Deferred TSL authoring over the closed fourJS graph. No shader text,
// dynamically resolved calls, or changes to expression prototypes.
import { checkUniformWrite, Local } from "./tsl-scope.js";
import {
  isShaderIntegerType,
  MAX_SHADER_GRAPH_NODES,
  ShaderStructType,
  shaderConvertColorSpace,
  shaderCoordinateRandom,
  shaderDebugNode,
  shaderStack,
  shaderTransformNormal,
  SHADER_VALUE_COMPONENTS,
  shaderConvertNode,
  shaderSplitNode,
  shaderSwizzleMethod,
  type ShaderComparisonOp,
  type ShaderExpression,
  type ShaderGraphBuilder,
  type ShaderSwizzleSuffix,
  type ShaderUnaryOp,
  type ShaderValueType,
} from "@fourjs/materials";
import { srgbToLinear } from "@fourjs/math";
import {
  shaderRenderOutput,
  shaderToneMapping,
  type ShaderToneMappingOperator,
} from "@fourjs/render";

type Build = (builder: ShaderGraphBuilder) => ShaderExpression;
type Operation = (
  b: ShaderGraphBuilder,
  x: ShaderExpression,
  ...args: ShaderExpression[]
) => ShaderExpression;

/** A numeric literal or an expression from this compatibility entry point. */
export type TslInput = number | boolean | TslNode;

const unary = [
  "radians",
  "degrees",
  "exp",
  "exp2",
  "log",
  "log2",
  "sqrt",
  "floor",
  "ceil",
  "normalize",
  "fract",
  "sin",
  "sinh",
  "cos",
  "cosh",
  "tan",
  "tanh",
  "asin",
  "asinh",
  "acos",
  "acosh",
  "atanh",
  "abs",
  "sign",
  "length",
  "negate",
  "dFdx",
  "dFdy",
  "round",
  "trunc",
  "fwidth",
  "saturate",
  "bitNot",
  "transpose",
  "inverse",
  "determinant",
] as const satisfies readonly ShaderUnaryOp[];

const comparisons = {
  equal: "==",
  notEqual: "!=",
  lessThan: "<",
  greaterThan: ">",
  lessThanEqual: "<=",
  greaterThanEqual: ">=",
} as const satisfies Record<string, ShaderComparisonOp>;

const conversions = {
  toFloat: "float",
  toVec2: "vec2",
  toVec3: "vec3",
  toVec4: "vec4",
  toMat2: "mat2",
  toMat3: "mat3",
  toMat4: "mat4",
  toColor: "color",
  toInt: "int",
  toUint: "uint",
  toIVec2: "ivec2",
  toIVec3: "ivec3",
  toIVec4: "ivec4",
  toUVec2: "uvec2",
  toUVec3: "uvec3",
  toUVec4: "uvec4",
  toBVec2: "bvec2",
  toBVec3: "bvec3",
  toBVec4: "bvec4",
} as const;

// Chained step, mix and smoothstep use the value or weight as receiver. The
// corresponding free functions below retain GLSL argument order.
const operations = {
  add: (_, x, y, ...rest) => rest.reduce((a, b) => a.add(b), x.add(y)),
  sub: (_, x, y, ...rest) =>
    rest.reduce((a, b) => a.subtract(b), x.subtract(y)),
  mul: (_, x, y, ...rest) =>
    rest.reduce((a, b) => a.multiply(b), x.multiply(y)),
  div: (_, x, y, ...rest) => rest.reduce((a, b) => a.divide(b), x.divide(y)),
  mod: (_, x, y) => x.mod(y),
  and: (_, x, y) => x.and(y),
  or: (_, x, y) => x.or(y),
  xor: (_, x, y) => x.xor(y),
  not: (_, x) => x.not(),
  all: (_, x) => x.all(),
  any: (_, x) => x.any(),
  bitAnd: (_, x, y) => x.bitAnd(y),
  bitOr: (_, x, y) => x.bitOr(y),
  bitXor: (_, x, y) => x.bitXor(y),
  shiftLeft: (_, x, y) => x.shiftLeft(y),
  shiftRight: (_, x, y) => x.shiftRight(y),
  atan: (b, x, y?) => (y ? x.atan2(y) : b.unary("atan", x)),
  inverseSqrt: (_, x) => x.inverseSqrt(),
  lengthSq: (_, x) => x.lengthSq(),
  oneMinus: (_, x) => x.oneMinus(),
  reciprocal: (_, x) => x.reciprocal(),
  min: (_, x, y, ...rest) => rest.reduce((a, b) => a.min(b), x.min(y)),
  max: (_, x, y, ...rest) => rest.reduce((a, b) => a.max(b), x.max(y)),
  step: (_, x, edge) => edge.step(x),
  reflect: (_, x, y) => x.reflect(y),
  distance: (_, x, y) => x.distance(y),
  dot: (_, x, y) => x.dot(y),
  cross: (_, x, y) => x.cross(y),
  pow: (_, x, y) => x.pow(y),
  pow2: (_, x) => x.square(),
  pow3: (_, x) => x.cube(),
  pow4: (_, x) => x.cube().multiply(x),
  mix: (_, t, x, y) => x.mix(y, t),
  clamp: (_, x, low?, high?) => x.clamp(low, high),
  refract: (_, x, y, z) => x.refract(y, z),
  smoothstep: (_, x, low, high) => x.smoothstep(low, high),
  faceForward: (_, x, y, z) => x.faceForward(y, z),
  difference: (_, x, y) => x.difference(y),
  cbrt: (_, x) => x.cbrt(),
  select: (_, x, y, z) => x.choose(y, z),
  transformDirection: (_, x, mat) => x.transformDirection(mat),
  transformNormalByViewMatrix: (_, x, mat) => x.transformDirection(mat),
  transformNormalByInverseViewMatrix: (_, x, mat) =>
    x.transformNormalByInverseViewMatrix(mat),
  remap: (_, x, a, b, c?, d?) => x.remap(a, b, c, d),
  remapClamp: (_, x, a, b, c?, d?) => x.remap(a, b, c, d, true),
  rand: (b, x) => shaderCoordinateRandom(shaderConvertNode(b, x, "vec2")),
  transformNormal: (b, x, m?) => shaderTransformNormal(b, x, m),
  toVertexStage: (b, x) => b.interpolate(x),
  toVarying: (b, x) => b.interpolate(x),
  element: (b, x, i) => {
    const type = b.typeOf(x);
    if (!/^[iu]?vec[234]$/.test(type))
      throw new RangeError("Vector element access requires a vector.");
    return b.arrayElement(
      Array.from("xyzw".slice(0, SHADER_VALUE_COMPONENTS[type]), (lane) =>
        x.swizzle(lane),
      ),
      i,
    );
  },
  toBool: (b, x) => {
    const type = b.typeOf(x);
    const numeric = isShaderIntegerType(type)
      ? shaderConvertNode(b, x, type.endsWith("int") ? "float" : type.slice(1))
      : x;
    return b.typeOf(numeric).startsWith("vec")
      ? numeric.all()
      : numeric.compare("!=", 0);
  },
} satisfies Record<string, Operation>;

type DisplaySpace = "srgb" | "srgb-linear" | "";
type ToneMapping = 0 | 1 | 2 | 3 | 4 | 6 | 7;
const mappings = {
  0: "none",
  1: "linear",
  2: "reinhard",
  3: "cineon",
  4: "aces-filmic",
  6: "agx",
  7: "neutral",
} as const satisfies Readonly<Record<ToneMapping, ShaderToneMappingOperator>>;

function mapping(mode: ToneMapping) {
  if (!Number.isInteger(mode) || !Object.hasOwn(mappings, mode))
    throw new RangeError("Unsupported TSL tone mapping.");
  return mappings[mode];
}

function displaySpace(space: DisplaySpace) {
  if (space === "srgb") return space;
  if (space === "srgb-linear" || space === "") return "linear";
  throw new RangeError("Unsupported TSL color space.");
}

type Overrides = Iterable<readonly [TslNode, TslInput]>;
type SpecialMethods = {
  /** Apply typed replacements only inside this expression. */
  overrideNode(target: TslNode, value: TslInput): TslNode;
  overrideNodes(replacements: Overrides): TslNode;
  context(options: { readonly overrideNodes: Overrides }): TslNode;
  /** Build inside an isolated expression cache with read access to the parent. */
  isolate(): TslNode;
  cache(inherit?: boolean): TslNode;
  /** Build the other graph expression first, preserving this value. */
  bypass(other: TslNode): TslNode;
  /** Record this expression in an active shaderFn stack. */
  toStack(): TslNode;

  workingToColorSpace(space: DisplaySpace): TslNode;
  colorSpaceToWorking(space: DisplaySpace): TslNode;
  /** Exposure defaults to one in the absence of a renderer. */
  toneMapping(mode: ToneMapping, exposure?: TslInput): TslNode;
  /** Apply the requested explicit output transform with premultiplied alpha. */
  renderOutput(mode?: ToneMapping, space?: DisplaySpace): TslNode;
  debug(
    callback: (builder: ShaderGraphBuilder, snippet: string) => void,
  ): TslNode;
};
type Update = "increment" | "incrementBefore" | "decrement" | "decrementBefore";
type Target = ShaderValueType | "color";
type Conversion = Target | `${Target}|${string}`;
type Method =
  | keyof typeof operations
  | (typeof unary)[number]
  | keyof typeof comparisons
  | keyof typeof conversions;
type Inputs<T extends unknown[]> = { [K in keyof T]: TslInput };
type Args<M extends Method> = M extends keyof typeof operations
  ? (typeof operations)[M] extends (
      b: ShaderGraphBuilder,
      x: ShaderExpression,
      ...params: infer A
    ) => ShaderExpression
    ? Inputs<A>
    : never
  : M extends keyof typeof comparisons
    ? [other: TslInput]
    : [];

/** A deferred numeric TSL expression. Build it once per native graph, for example
 * `builder.output.color = vec4(uv(), 0, 1).build(builder)`. Only values created
 * with `toVar()` support assignment. Expressions capture reads when authored.
 */
export type TslNode = {
  readonly build: Build;
  toVar(): TslNode;
  toArray(count: number): TslArray;
  toConst(): TslNode;
  toConstAssign(): TslNode;
  toVarAssign(): TslNode;
  assign(value: TslInput): TslNode;
  convert(target: Conversion): TslNode;
  convertAssign(target: Conversion): TslNode;
} & SpecialMethods & {
    readonly [K in keyof SpecialMethods as `${K}Assign`]: SpecialMethods[K];
  } & { readonly [K in Update | `${Update}Assign`]: () => TslNode } & {
    readonly [K in Lowercase<ShaderSwizzleSuffix>]: TslNode;
  } & {
    readonly [K in `set${ShaderSwizzleSuffix}`]: (value: TslInput) => TslNode;
  } & { readonly [K in `flip${ShaderSwizzleSuffix}`]: () => TslNode } & {
    readonly [K in Method]: (...args: Args<K>) => TslNode;
  } & { readonly [K in Method as `${K}Assign`]: (...args: Args<K>) => TslNode };

function convert(b: ShaderGraphBuilder, x: ShaderExpression, type: string) {
  const actual = b.typeOf(x);
  if (actual === type) return x;
  if (type.startsWith("bvec"))
    return shaderConvertNode(b, x, type.slice(1)).compareComponents("!=", 0);
  if (
    isShaderIntegerType(actual) &&
    isShaderIntegerType(type) &&
    (actual.slice(1) === type.slice(1) ||
      (actual.endsWith("int") && type.endsWith("int")))
  )
    return b.bitcast(x, type);
  if (isShaderIntegerType(type)) {
    const asFloat = type.endsWith("int") ? "float" : type.slice(1);
    x = shaderConvertNode(b, x, asFloat);
  }
  return shaderConvertNode(b, x, type);
}

function operation(name: string): Operation | undefined {
  if ((unary as readonly string[]).includes(name))
    return (b, x) => b.unary(name as ShaderUnaryOp, x);
  if (Object.hasOwn(operations, name))
    return operations[name as keyof typeof operations];
  if (Object.hasOwn(conversions, name))
    return (b, x) =>
      convert(b, x, conversions[name as keyof typeof conversions]);
  if (Object.hasOwn(comparisons, name)) {
    const op = comparisons[name as keyof typeof comparisons];
    return (b, x, y) =>
      b.typeOf(x).startsWith("vec")
        ? x.compareComponents(op, y)
        : x.compare(op, y);
  }
  return undefined;
}

const authored = /* @__PURE__ */ new WeakSet<TslNode>();

/** Distinguish authored nodes from plain named function arguments without invoking user code. */
export function isTslNode(value: unknown): value is TslNode {
  return authored.has(value as TslNode);
}

function snapshot(input: TslInput): Build {
  if (typeof input === "number" || typeof input === "boolean")
    return (b) => b.constant(input);
  if (!isTslNode(input)) throw new TypeError("Expected a numeric TSL operand.");
  return input.build;
}

// Scope changes are synchronous and local to this builder. An isolated cache
// can read its parent's already built recipes. Replacements require a fresh
// cache for the entire subgraph so earlier builds cannot hide a changed input.
class Scope {
  constructor(
    readonly parent: Scope | ShaderGraphBuilder | undefined,
    readonly replacements: ReadonlyMap<Build, ShaderExpression>,
  ) {}
}
const activeScopes = /* @__PURE__ */ new WeakMap<ShaderGraphBuilder, Scope>();

function scoped(source: Build, inherit: boolean, overrides?: Overrides): Build {
  const changes = Array.from(
    overrides ?? [],
    ([target, value]) => [snapshot(target), snapshot(value)] as const,
  );
  return (b) => {
    const previous = activeScopes.get(b);
    const replacements = new Map(previous?.replacements);
    for (const [target, value] of changes) {
      const replacement = value(b);
      if (b.typeOf(target(b)) !== b.typeOf(replacement))
        throw new RangeError("TSL override must preserve the input type.");
      replacements.set(target, replacement);
    }
    activeScopes.set(
      b,
      new Scope(inherit ? (previous ?? b) : undefined, replacements),
    );
    try {
      return source(b);
    } finally {
      if (previous) activeScopes.set(b, previous);
      else activeScopes.delete(b);
    }
  };
}

function cached<T extends object>(
  build: (builder: ShaderGraphBuilder) => T,
): (builder: ShaderGraphBuilder) => T {
  const cache = new WeakMap<object, T>();
  return (builder) => {
    const key = activeScopes.get(builder) ?? builder;
    let result = cache.get(key);
    let scope = key;
    while (!result && scope instanceof Scope && scope.parent) {
      scope = scope.parent;
      result = cache.get(scope);
    }
    if (!result) {
      result = build(builder);
      cache.set(key, result);
    }
    return result;
  };
}

function recipe(build: Build): Build {
  const get = cached(build);
  const read: Build = (b) =>
    activeScopes.get(b)?.replacements.get(read) ?? get(b);
  return read;
}

function node(
  build: Build,
  variable = false,
  uniform?: { value: unknown },
  accessors?: Readonly<Record<string, unknown>>,
): TslNode {
  let current = recipe(build);
  const local = variable
    ? new Local((read) => {
        current = read;
      })
    : undefined;
  function write(next: Build): TslNode {
    if (!local) throw new TypeError("TSL assignment requires toVar().");
    const previous = current;
    local.write(
      previous,
      recipe((b) => convert(b, next(b), b.typeOf(previous(b)))),
    );
    return proxy;
  }
  const proxy: TslNode = new Proxy({} as TslNode, {
    set(_, key, value: unknown) {
      if (accessors && Object.getOwnPropertyDescriptor(accessors, key)?.set)
        return Reflect.set(accessors, key, value);
      if (!uniform || key !== "value") return false;
      checkUniformWrite();
      uniform.value = value;
      return true;
    },
    get(_, key) {
      if (typeof key !== "string") return undefined;
      if (accessors && Object.hasOwn(accessors, key)) return accessors[key];
      if (uniform && key === "value") return uniform.value;
      if (uniform && key === "isUniformNode") return true;
      if (key === "build") return current;
      if (key === "toVar" || key === "toConst")
        return () => node(current, key === "toVar");
      if (key === "toArray")
        return (count: number) => {
          checkSize(count);
          return table(Array<Build>(count).fill(current));
        };
      if (key === "assign") return (other: TslInput) => write(snapshot(other));
      if (/^(?:[xyzw]{1,4}|[rgba]{1,4}|[stpq]{1,4})$/.test(key)) {
        const source = current;
        const lanes = Array.from(
          key,
          (lane) => "xyzw"["xyzwrgbastpq".indexOf(lane) % 4],
        ).join("");
        return node((b) => shaderSplitNode(b, source(b), lanes));
      }
      if (/^(flip|set)(?:[XYZW]{1,4}|[RGBA]{1,4}|[STPQ]{1,4})$/.test(key)) {
        return (value?: TslInput) => {
          const source = current;
          const target = value === undefined ? undefined : snapshot(value);
          return node((b) =>
            target
              ? shaderSwizzleMethod(
                  b,
                  source(b),
                  key as `set${ShaderSwizzleSuffix}`,
                  target(b),
                )
              : shaderSwizzleMethod(
                  b,
                  source(b),
                  key as `flip${ShaderSwizzleSuffix}`,
                ),
          );
        };
      }
      const assign = key.endsWith("Assign");
      const method = assign ? key.slice(0, -6) : key;
      const finish = (next: Build) => (assign ? write(next) : node(next));
      if (method === "isolate" || method === "cache")
        return (inherit = true) => finish(scoped(current, inherit));
      if (method === "overrideNode")
        return (target: TslNode, value: TslInput) =>
          finish(scoped(current, false, [[target, value]]));
      if (method === "overrideNodes")
        return (overrides: Overrides) =>
          finish(scoped(current, false, overrides));
      if (method === "context")
        return ({ overrideNodes }: { overrideNodes: Overrides }) =>
          finish(scoped(current, false, overrideNodes));
      if (method === "bypass")
        return (other: TslNode) => {
          const first = snapshot(other),
            source = current;
          return finish((b) => {
            first(b);
            return source(b);
          });
        };
      if (method === "toStack")
        return () => {
          const source = current;
          return finish((b) => shaderStack(source(b)));
        };
      if (method === "toConst" || method === "toVar")
        return () => write(current);
      if (method === "debug")
        return (
          callback: (builder: ShaderGraphBuilder, snippet: string) => void,
        ) => {
          const source = current;
          const next: Build = (b) =>
            shaderDebugNode(b, source(b), (report) =>
              callback(b, report.snippet),
            );
          return finish(next);
        };
      if (method === "workingToColorSpace" || method === "colorSpaceToWorking")
        return (space: DisplaySpace) => {
          const source = current;
          const option =
            method === "workingToColorSpace"
              ? { target: displaySpace(space) }
              : { source: displaySpace(space) };
          const next: Build = (b) =>
            shaderConvertColorSpace(b, convert(b, source(b), "vec4"), option);
          return finish(next);
        };
      if (method === "toneMapping")
        return (mode: ToneMapping, exposure: TslInput = 1) => {
          const source = current,
            curve = mapping(mode),
            gain = snapshot(exposure);
          const next: Build = (b) =>
            shaderToneMapping(b, convert(b, source(b), "vec4"), curve, gain(b));
          return finish(next);
        };
      if (method === "renderOutput")
        return (mode: ToneMapping = 0, space: DisplaySpace = "") => {
          const source = current,
            toneMapping = mapping(mode),
            outputColorSpace = displaySpace(space);
          const next: Build = (b) =>
            shaderRenderOutput(b, convert(b, source(b), "vec4"), {
              toneMapping,
              outputColorSpace,
            });
          return finish(next);
        };
      if (method === "convert")
        return (target: Conversion) => {
          const source = current;
          const next: Build = (b) => convert(b, source(b), target);
          return finish(next);
        };
      if (
        method === "increment" ||
        method === "incrementBefore" ||
        method === "decrement" ||
        method === "decrementBefore"
      )
        return () => {
          const source = current;
          // r187 postfix updates return the old first lane cast to int.
          // Its *Assign variants assign that returned value back to the local.
          const update = cached((b) => {
            const local = b.variable(source(b));
            const result = local[method]();
            return { value: local.value, result };
          });
          const result: Build = (b) => update(b).result;
          if (assign) return write(result);
          write((b) => update(b).value);
          return node(result);
        };
      const op = operation(method);
      if (!op) return undefined;
      return (...params: TslInput[]) => {
        const source = current;
        const args = params.map(snapshot);
        const next: Build = (b) =>
          op(b, source(b), ...args.map((arg) => arg(b)));
        return finish(next);
      };
    },
  });
  authored.add(proxy);
  return proxy;
}

/** A fixed-size read-only TSL table whose elements are homogeneous graph values. */
export interface TslArray {
  element(index: TslInput): TslNode;
  getArrayCount(): number;
}

function checkSize(size: number) {
  if (!Number.isSafeInteger(size) || size < 1 || size > MAX_SHADER_GRAPH_NODES)
    throw new RangeError("A TSL array needs a positive bounded length.");
}

function table(elements: readonly Build[]): TslArray {
  const values = cached((b) => elements.map((build) => build(b)));
  return Object.freeze({
    getArrayCount: () => elements.length,
    element(index: TslInput) {
      const at = snapshot(index);
      return node((b) => b.arrayElement(values(b), at(b)));
    },
  });
}

/** Capture the supplied values for indexed reads, including reads at a shader-computed index. */
export function array(elements: readonly TslInput[]): TslArray {
  checkSize(elements.length);
  return table(Array.from(elements, snapshot));
}

/** A read-only structure whose members are selected by name. */
export interface TslStruct<F extends string> {
  get(field: F): TslNode;
}

/** Declare a structure and return a constructor taking a named initializer. */
export function struct<F extends string>(
  fields: Readonly<Record<F, ShaderValueType>>,
): (values: Readonly<Record<F, TslInput>>) => TslStruct<F> {
  const layout = new ShaderStructType(fields);
  return (values) => {
    if (Object.keys(values).length !== layout.members.length)
      throw new RangeError("Wrong number of TSL structure fields.");
    const members = layout.members.map(({ name }) => {
      if (!Object.hasOwn(values, name))
        throw new RangeError("Missing TSL structure field " + name);
      return snapshot(values[name]);
    });
    const record = cached((b) =>
      layout.create(
        b,
        members.map((build) => build(b)),
      ),
    );
    return Object.freeze({
      get: (name: F) => node((b) => record(b).get(name)),
    });
  };
}

/** Wrap a native expression in this fluent surface. It retains its graph owner. */
export function fromExpression(value: ShaderExpression): TslNode {
  return node((b) => b.expression(value));
}

const uv0Node = /* @__PURE__ */ node((b) => b.attribute("uv"));
const uv1Node = /* @__PURE__ */ node((b) => b.attribute("uv1"));

/** Select a mesh UV channel or the screen UV on channel zero. */
export function uv(index = 0): TslNode {
  if (index === 0) return uv0Node;
  if (index === 1) return uv1Node;
  throw new RangeError("Only uv(0) and uv(1) are supported.");
}

/** A floating-point scalar, truncating a supplied vector to its first lane. */
export function float(value: TslInput = 0): TslNode {
  const source = snapshot(value);
  return node((b) => convert(b, source(b), "float"));
}

/** A signed 32-bit integer. */
export function int(value: TslInput = 0): TslNode {
  if (typeof value === "number")
    return node((b) => b.integer("int", Math.trunc(value)));
  return node(snapshot(value)).toInt();
}

/** An unsigned 32-bit integer. */
export function uint(value: TslInput = 0): TslNode {
  if (typeof value === "number")
    return node((b) => b.integer("uint", value >>> 0));
  return node(snapshot(value)).toUint();
}

function vector(width: 2 | 3 | 4, parts: TslInput[]): TslNode {
  if (parts.every((value) => typeof value === "number")) {
    const literals = Array.from({ length: width }, (_, i) =>
      parts.length === 1 ? parts[0] : (parts[i] ?? (i === 3 ? 1 : 0)),
    );
    return node((b) => b.constant(literals));
  }
  const args = parts.map(snapshot);
  const type = `vec${width}` as const;
  return node((b) =>
    args.length === 1
      ? convert(b, args[0](b), type)
      : b[type](
          ...args.map((arg) => {
            const input = arg(b),
              from = b.typeOf(input);
            return isShaderIntegerType(from)
              ? b.packed(`${from}ToFloat`, input)
              : input;
          }),
        ),
  );
}

/** Construct a two-lane numeric expression. */
export function vec2(...parts: TslInput[]): TslNode {
  return vector(2, parts);
}
/** Construct a three-lane numeric expression. */
export function vec3(...parts: TslInput[]): TslNode {
  return vector(3, parts);
}
/** Construct a four-lane numeric expression. Empty literals default to (0,0,0,1). */
export function vec4(...parts: TslInput[]): TslNode {
  return vector(4, parts);
}

function matrix(width: 2 | 3 | 4, parts: TslInput[]): TslNode {
  const type = `mat${width}` as const;
  if (
    !parts.length ||
    (parts.length === width * width &&
      parts.every((x) => typeof x === "number"))
  ) {
    // Three's literal MatrixN constructor accepts rows and stores columns.
    const columns = Array.from({ length: width * width }, (_, i) => {
      const row = i % width,
        column = Math.floor(i / width);
      return parts.length
        ? (parts[row * width + column] as number)
        : Number(row === column);
    });
    return node((b) => b.constant(columns, { type }));
  }
  if (parts.length !== width)
    throw new RangeError(
      `${type} requires a complete literal matrix or ${width} columns.`,
    );
  const sources = parts.map(snapshot);
  return node((b) => {
    const columns = sources.map((source) => source(b));
    if (!columns.every((x) => b.typeOf(x) === `vec${width}`))
      throw new RangeError(`${type} requires vec${width} columns.`);
    return b.matrixFromColumns(...columns);
  });
}

/** Two-by-two identity, four row-major numbers or two vec2 columns. */
export function mat2(...parts: TslInput[]): TslNode {
  return matrix(2, parts);
}
/** Three-by-three identity, nine row-major numbers or three vec3 columns. */
export function mat3(...parts: TslInput[]): TslNode {
  return matrix(3, parts);
}
/** Four-by-four identity, sixteen row-major numbers or four vec4 columns. */
export function mat4(...parts: TslInput[]): TslNode {
  return matrix(4, parts);
}

/** Three linear RGB channels or one packed sRGB hexadecimal number. */
export function color(...parts: TslInput[]): TslNode {
  if (!parts.length) return vec3(1);
  const [hex] = parts;
  if (parts.length === 1 && typeof hex === "number")
    return vec3(
      ...[16, 8, 0].map((shift) => srgbToLinear(((hex >>> shift) & 255) / 255)),
    );
  return vec3(...parts);
}

/** Add two numeric expressions. */
export function add(a: TslInput, b: TslInput, ...rest: TslInput[]): TslNode {
  return node(snapshot(a)).add(b, ...rest);
}
/** Subtract numeric expressions. */
export function sub(a: TslInput, b: TslInput, ...rest: TslInput[]): TslNode {
  return node(snapshot(a)).sub(b, ...rest);
}
/** Multiply numeric expressions. */
export function mul(a: TslInput, b: TslInput, ...rest: TslInput[]): TslNode {
  return node(snapshot(a)).mul(b, ...rest);
}
/** Divide numeric expressions. */
export function div(a: TslInput, b: TslInput, ...rest: TslInput[]): TslNode {
  return node(snapshot(a)).div(b, ...rest);
}
/** Linear interpolation with GLSL argument order. */
export function mix(a: TslInput, b: TslInput, t: TslInput): TslNode {
  return node(snapshot(t)).mix(a, b);
}
/** Compare a value to an edge with GLSL argument order. */
export function step(edge: TslInput, x: TslInput): TslNode {
  return node(snapshot(x)).step(edge);
}
/** Smooth interpolation with GLSL argument order. */
export function smoothstep(
  low: TslInput,
  high: TslInput,
  x: TslInput,
): TslNode {
  return node(snapshot(x)).smoothstep(low, high);
}

// Keep named imports and fluent expressions on the same deferred path.
// Capture each operand now, including mutable locals, and evaluate it only
// when the expression is built for a specific graph.
function namedOperation<M extends Method>(name: M) {
  return (value: TslInput, ...args: Args<M>): TslNode => {
    const receiver: { [K in Method]: (...params: Args<K>) => TslNode } = node(
      snapshot(value),
    );
    return receiver[name](...args);
  };
}

export const radians = /* @__PURE__ */ namedOperation("radians");
export const degrees = /* @__PURE__ */ namedOperation("degrees");
export const exp = /* @__PURE__ */ namedOperation("exp");
export const exp2 = /* @__PURE__ */ namedOperation("exp2");
export const log = /* @__PURE__ */ namedOperation("log");
export const log2 = /* @__PURE__ */ namedOperation("log2");
export const sqrt = /* @__PURE__ */ namedOperation("sqrt");
export const inverseSqrt = /* @__PURE__ */ namedOperation("inverseSqrt");
export const floor = /* @__PURE__ */ namedOperation("floor");
export const ceil = /* @__PURE__ */ namedOperation("ceil");
export const fract = /* @__PURE__ */ namedOperation("fract");
export const round = /* @__PURE__ */ namedOperation("round");
export const trunc = /* @__PURE__ */ namedOperation("trunc");
export const saturate = /* @__PURE__ */ namedOperation("saturate");
export const abs = /* @__PURE__ */ namedOperation("abs");
export const sign = /* @__PURE__ */ namedOperation("sign");
export const negate = /* @__PURE__ */ namedOperation("negate");
export const oneMinus = /* @__PURE__ */ namedOperation("oneMinus");
export const reciprocal = /* @__PURE__ */ namedOperation("reciprocal");
export const cbrt = /* @__PURE__ */ namedOperation("cbrt");
export const pow2 = /* @__PURE__ */ namedOperation("pow2");
export const pow3 = /* @__PURE__ */ namedOperation("pow3");
export const pow4 = /* @__PURE__ */ namedOperation("pow4");

export const sin = /* @__PURE__ */ namedOperation("sin");
export const sinh = /* @__PURE__ */ namedOperation("sinh");
export const cos = /* @__PURE__ */ namedOperation("cos");
export const cosh = /* @__PURE__ */ namedOperation("cosh");
export const tan = /* @__PURE__ */ namedOperation("tan");
export const tanh = /* @__PURE__ */ namedOperation("tanh");
export const asin = /* @__PURE__ */ namedOperation("asin");
export const asinh = /* @__PURE__ */ namedOperation("asinh");
export const acos = /* @__PURE__ */ namedOperation("acos");
export const acosh = /* @__PURE__ */ namedOperation("acosh");
export const atanh = /* @__PURE__ */ namedOperation("atanh");

export const normalize = /* @__PURE__ */ namedOperation("normalize");
export const length = /* @__PURE__ */ namedOperation("length");
export const lengthSq = /* @__PURE__ */ namedOperation("lengthSq");
export const dFdx = /* @__PURE__ */ namedOperation("dFdx");
export const dFdy = /* @__PURE__ */ namedOperation("dFdy");
export const fwidth = /* @__PURE__ */ namedOperation("fwidth");
export const transpose = /* @__PURE__ */ namedOperation("transpose");
export const inverse = /* @__PURE__ */ namedOperation("inverse");
export const determinant = /* @__PURE__ */ namedOperation("determinant");

export const mod = /* @__PURE__ */ namedOperation("mod");
export const min = /* @__PURE__ */ namedOperation("min");
export const max = /* @__PURE__ */ namedOperation("max");
export const reflect = /* @__PURE__ */ namedOperation("reflect");
export const distance = /* @__PURE__ */ namedOperation("distance");
export const dot = /* @__PURE__ */ namedOperation("dot");
export const cross = /* @__PURE__ */ namedOperation("cross");
export const pow = /* @__PURE__ */ namedOperation("pow");
export const refract = /* @__PURE__ */ namedOperation("refract");
export const faceForward = /* @__PURE__ */ namedOperation("faceForward");
export const difference = /* @__PURE__ */ namedOperation("difference");
export const transformNormalByViewMatrix = /* @__PURE__ */ namedOperation(
  "transformNormalByViewMatrix",
);
export const transformNormalByInverseViewMatrix =
  /* @__PURE__ */ namedOperation("transformNormalByInverseViewMatrix");

export const equal = /* @__PURE__ */ namedOperation("equal");
export const notEqual = /* @__PURE__ */ namedOperation("notEqual");
export const lessThan = /* @__PURE__ */ namedOperation("lessThan");
export const greaterThan = /* @__PURE__ */ namedOperation("greaterThan");
export const lessThanEqual = /* @__PURE__ */ namedOperation("lessThanEqual");
export const greaterThanEqual =
  /* @__PURE__ */ namedOperation("greaterThanEqual");
export const not = /* @__PURE__ */ namedOperation("not");
export const xor = /* @__PURE__ */ namedOperation("xor");
export const all = /* @__PURE__ */ namedOperation("all");
export const any = /* @__PURE__ */ namedOperation("any");
export const select = /* @__PURE__ */ namedOperation("select");

export const bitNot = /* @__PURE__ */ namedOperation("bitNot");
export const bitAnd = /* @__PURE__ */ namedOperation("bitAnd");
export const bitOr = /* @__PURE__ */ namedOperation("bitOr");
export const bitXor = /* @__PURE__ */ namedOperation("bitXor");
export const shiftLeft = /* @__PURE__ */ namedOperation("shiftLeft");
export const shiftRight = /* @__PURE__ */ namedOperation("shiftRight");

/** With two arguments r187 uses atan(y, x), equivalent to atan2(y, x). */
export function atan(y: TslInput, x?: TslInput): TslNode {
  const value = node(snapshot(y));
  return x === undefined ? value.atan() : value.atan(x);
}

/** Constrain the input to the given interval, defaulting to zero through one. */
export function clamp(
  value: TslInput,
  low: TslInput = 0,
  high: TslInput = 1,
): TslNode {
  return node(snapshot(value)).clamp(low, high);
}

/** The optional clamping flag is resolved when authoring the graph. */
export function remap(
  value: TslInput,
  inLow: TslInput,
  inHigh: TslInput,
  outLow: TslInput = 0,
  outHigh: TslInput = 1,
  doClamp = false,
): TslNode {
  const x = node(snapshot(value));
  return doClamp
    ? x.remapClamp(inLow, inHigh, outLow, outHigh)
    : x.remap(inLow, inHigh, outLow, outHigh);
}

/** Map between two intervals and clamp the interpolation weight. */
export function remapClamp(
  value: TslInput,
  inLow: TslInput,
  inHigh: TslInput,
  outLow: TslInput = 0,
  outHigh: TslInput = 1,
): TslNode {
  return remap(value, inLow, inHigh, outLow, outHigh, true);
}

/** Build the conjunction of two or more predicates. */
export function and(a: TslInput, b: TslInput, ...others: TslInput[]): TslNode {
  return others.reduce<TslNode>((x, y) => x.and(y), node(snapshot(a)).and(b));
}

/** Build the disjunction of two or more predicates. */
export function or(a: TslInput, b: TslInput, ...others: TslInput[]): TslNode {
  return others.reduce<TslNode>((x, y) => x.or(y), node(snapshot(a)).or(b));
}

/** r187 accepts either (direction, matrix) or (matrix, direction). */
export function transformDirection(a: TslInput, b: TslInput): TslNode {
  const first = snapshot(a),
    second = snapshot(b);
  return node((builder) => {
    const x = first(builder),
      y = second(builder);
    return builder.typeOf(x).startsWith("mat")
      ? y.transformDirection(x)
      : x.transformDirection(y);
  });
}

// Internal bindings for compatibility adapters. Keep these out of the public module.
export { node, snapshot };
