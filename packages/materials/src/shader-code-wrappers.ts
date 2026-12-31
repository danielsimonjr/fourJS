/**
 * r187 `nodes/tsl` `Fn` and `nodes/utils/Timer.js` `time` (three@0.187.0).
 * Mirrors {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/tsl/TSLCore.js | Fn}
 * and {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/utils/Timer.js | time}.
 *
 * ## Why this is not the `nodes/code` wrapper family
 *
 * r187's `glsl`, `glslFn`, `wgsl` and `wgslFn` carry raw shader source into a
 * backend. §96 and RFC 0001 forbid a source-string material at every tier, so
 * fourJS has no runtime equivalent of those four names; they are recorded as
 * documented-unverifiable in `docs/R187-TSL-ENTRYPOINT.md` and stay out of the
 * parity score. `Fn` and `time` are different: `Fn` builds an ordinary
 * `ShaderGraph` from typed graph operations, and `time` is one scalar uniform,
 * so both are in credited scope.
 *
 * ## `Fn` body timing
 *
 * r187 defers a `Fn` body until a backend compiles the call site. A fourJS graph
 * is data (§60), so {@link shaderTslFn} records a call and runs the body when
 * that call's value is first materialized into the graph — for example when it
 * flows into `builder.expression` or {@link ShaderGraphBuilder.typeOf}. A
 * declared function that is never called therefore contributes no node, which is
 * why {@link ShaderTslFn.generate} refuses to produce a value, exactly as r187's
 * `FnNode.generate` does.
 */
import {
  ShaderExpression,
  type ShaderGraphBuilder,
  type ShaderOperand,
} from "./node-material-builder.js";
import {
  SHADER_VALUE_COMPONENTS,
  type ShaderValueType,
} from "./shader-graph.js";
import { ShaderTslFnCallResult } from "./shader-tsl-fn-call.js";

/**
 * A deferred `Fn` call: the runtime object plus the expression methods a body
 * may chain. The intersection lives here so `shader-tsl-fn-call.ts` does not
 * type-import this builder module.
 */
export type ShaderTslFnCall = ShaderTslFnCallResult & ShaderExpression;

/**
 * Uniform name a {@link shaderTime} graph reads: seconds accumulated by the
 * host, written once per animation frame beside `shaderDeltaTime` and
 * `shaderFrameId` (see `ShaderFrameClock` / `context.frameNumber`), so a
 * material may read both clocks without double-stepping when one frame issues
 * several draw calls. Distinct from `SHADER_DELTA_TIME_UNIFORM`.
 */
export const SHADER_TIME_UNIFORM = "shaderTime";

/**
 * r187 {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/utils/Timer.js | time}:
 * a uniform the render loop refreshes each frame with `frame.time`, the
 * accumulated seconds since the first frame. The graph half is the uniform;
 * `ShaderFrameClock.time` in `shader-time-rtt.ts` already accumulates that value
 * with r187 `NodeFrame.update` semantics, so a host writes
 * `material.setUniform(SHADER_TIME_UNIFORM, clock.time)` from a `"frame"` draw
 * hook keyed on `context.frameNumber` beside the delta-time and frame-id writes.
 */
export function shaderTime(b: ShaderGraphBuilder): ShaderExpression {
  return b.uniform(SHADER_TIME_UNIFORM, "float");
}

/** Type spellings a {@link ShaderTslFnLayout} may declare, mapped to graph types. */
const LAYOUT_TYPES: Readonly<Record<string, ShaderValueType>> = {
  float: "float",
  vec2: "vec2",
  vec3: "vec3",
  vec4: "vec4",
  int: "int",
  ivec2: "ivec2",
  ivec3: "ivec3",
  ivec4: "ivec4",
  uint: "uint",
  uvec2: "uvec2",
  uvec3: "uvec3",
  uvec4: "uvec4",
  mat2: "mat2",
  mat3: "mat3",
  mat4: "mat4",
};

/**
 * One argument to an `Fn` call: a graph operand, or — as r187's proxy accepts —
 * a single plain record mapping parameter names to operands.
 */
export type ShaderTslFnArgument =
  ShaderOperand | Readonly<Record<string, ShaderOperand>>;

/**
 * The parameter object an `Fn` body receives. r187 hands the body a proxy that
 * answers a name from the call's record argument, else its arguments in access
 * order, and iterates them in call order; this type states that surface so a
 * body can destructure, index or spread without an unsafe cast.
 */
export type ShaderTslFnParameters = Readonly<Record<string, ShaderExpression>> &
  Iterable<ShaderExpression> & {
    readonly length: number;
  };

/** One declared input of a full or abbreviated r187 `Fn` layout. */
export interface ShaderTslFnInput {
  readonly name: string;
  readonly type: ShaderValueType;
}

/**
 * The r187 `Fn` second argument. `null` (the default) declares nothing, a
 * string declares only the return type, and an object declares the inputs —
 * either the full `{ inputs: [...], return }` form or r187's abbreviated
 * `{ x: "float", return: "float" }` one.
 */
export type ShaderTslFnLayout =
  | null
  | ShaderValueType
  | {
      readonly inputs: readonly {
        readonly name: string;
        readonly type: ShaderValueType;
      }[];
      readonly return?: ShaderValueType;
    }
  | Readonly<Record<string, ShaderValueType>>;

/** Resolves one layout type spelling, refusing a name outside the graph types. */
function layoutType(spelling: string, field: string): ShaderValueType {
  const type = LAYOUT_TYPES[spelling];
  if (!Object.hasOwn(LAYOUT_TYPES, spelling))
    throw new RangeError(
      `shaderTslFn: ${field} declares ${JSON.stringify(spelling)}, which is not a graph type.`,
    );
  return type;
}

/** One normalized layout: declared inputs in order and the declared return type. */
interface NormalizedLayout {
  readonly inputs: readonly ShaderTslFnInput[];
  readonly returnType: ShaderValueType | null;
}

/** True for a plain record — the only object r187 reads as named arguments. */
function isPlainRecord(
  value: unknown,
): value is Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return false;
  if (value instanceof ShaderExpression) return false;
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === Object.prototype || prototype === null;
}

/**
 * Reads the r187 layout argument. A function in the second position is the
 * swapped-argument mistake r187 also cannot use, so it is named here instead of
 * failing later inside a body.
 */
export function normalizeShaderTslFnLayout(
  layout: ShaderTslFnLayout,
): NormalizedLayout | null {
  if (typeof layout === "function")
    throw new TypeError(
      "shaderTslFn: the first argument is the body and the second is the layout; " +
        "r187 calls this as Fn(jsFunc, layout).",
    );
  if (layout === null) return null;
  if (typeof layout === "string")
    return { inputs: [], returnType: layoutType(layout, "the layout") };
  if (Array.isArray(layout))
    throw new TypeError(
      "shaderTslFn: a layout is a type string or an object of declared inputs.",
    );
  const record = layout as Readonly<Record<string, unknown>>;
  const declared = record["inputs"];
  if (declared !== undefined) {
    if (!Array.isArray(declared))
      throw new TypeError("shaderTslFn: layout.inputs must be an array.");
    const inputs = declared.map((row, index): ShaderTslFnInput => {
      if (!isPlainRecord(row))
        throw new TypeError(
          `shaderTslFn: layout input ${String(index)} must be a { name, type } record.`,
        );
      const { name, type } = row as { name?: unknown; type?: unknown };
      if (typeof name !== "string" || typeof type !== "string")
        throw new TypeError(
          `shaderTslFn: layout input ${String(index)} needs a string name and type.`,
        );
      return { name, type: layoutType(type, name) };
    });
    const returnType = record["return"];
    if (returnType !== undefined && typeof returnType !== "string")
      throw new TypeError("shaderTslFn: layout.return must be a type string.");
    return {
      inputs,
      returnType:
        returnType === undefined
          ? null
          : layoutType(returnType, "the layout return type"),
    };
  }
  const inputs: ShaderTslFnInput[] = [];
  let returnType: ShaderValueType | null = null;
  for (const [name, spelling] of Object.entries(record)) {
    if (typeof spelling !== "string")
      throw new TypeError(
        `shaderTslFn: layout ${JSON.stringify(name)} must be a type string.`,
      );
    if (name === "return") {
      returnType = layoutType(spelling, "the layout return type");
      continue;
    }
    inputs.push({ name, type: layoutType(spelling, name) });
  }
  if (inputs.length === 0 && returnType === null)
    throw new RangeError(
      "shaderTslFn: a layout object must declare a return type or at least one input.",
    );
  return { inputs, returnType };
}

/**
 * The argument binding one call sees, mirroring r187's `getProxyParameters`:
 * a single plain-record argument answers by key. For positional calls, declared
 * names use their layout slots and other names consume values in access order. Reading
 * past the last argument yields `undefined`, as r187 does, which is what makes a
 * destructuring default in the body (`{ x = float(0.25) }`) take effect; a body
 * that builds from the missing value then fails the way r187's does.
 */
class FnArguments {
  readonly #named: ReadonlyMap<string, ShaderExpression>;
  readonly #ordered: readonly ShaderExpression[];
  readonly #callArity: number;
  readonly #recordArgument: boolean;
  readonly #omitted?: ReadonlySet<string>;
  #cursor = 0;

  constructor(
    params: readonly ShaderTslFnArgument[],
    layout: NormalizedLayout | null,
    builder: ShaderGraphBuilder,
  ) {
    this.#callArity = params.length;
    if (layout !== null && layout.inputs.length > 0) {
      this.#named = bindDeclared(params, layout, builder);
      this.#recordArgument = params.length >= 1 && isPlainRecord(params[0]);
      // A default for a missing declared parameter must not consume a previous
      // positional argument a second time through the fallback cursor.
      if (!this.#recordArgument && params.length < layout.inputs.length) {
        this.#omitted = new Set(
          layout.inputs.slice(params.length).map((input) => input.name),
        );
      }
      this.#ordered = layout.inputs.flatMap((input) => {
        const value = this.#named.get(input.name);
        return value === undefined ? [] : [value];
      });
      return;
    }
    const [first] = params;
    if (params.length >= 1 && isPlainRecord(first)) {
      this.#recordArgument = true;
      this.#named = new Map(
        Object.entries(first).map(([key, value]) => [
          key,
          builder.expression(value),
        ]),
      );
      this.#ordered = [...this.#named.values()];
      return;
    }
    this.#recordArgument = false;
    const ordered = params.map((param) =>
      builder.expression(param as ShaderOperand),
    );
    this.#named = new Map();
    this.#ordered = ordered;
  }

  /** Resolves one name the body destructured, or the next lane of the call. */
  read(property: string): ShaderExpression | undefined {
    if (this.#recordArgument || this.#omitted?.has(property)) {
      return this.#named.get(property);
    }
    const named = this.#named.get(property);
    if (named !== undefined) return named;
    const value = this.#ordered[this.#cursor];
    this.#cursor += 1;
    return value;
  }

  /** Every argument in call order, for a body that iterates or spreads. */
  values(): readonly ShaderExpression[] {
    return this.#ordered;
  }

  /** r187 `params.length` on the proxy — the call's arity, not the record size. */
  get length(): number {
    return this.#callArity;
  }
}

/** Casts a call operand to the declared layout type, as r187's call builder does. */
function coerceLayoutArgument(
  builder: ShaderGraphBuilder,
  value: ShaderExpression,
  target: ShaderValueType,
): ShaderExpression {
  const actual = builder.typeOf(value);
  if (actual === target) return value;
  const width = SHADER_VALUE_COMPONENTS[target];
  if (actual === "float" && width > 1) {
    const lanes = Array.from({ length: width }, () => value) as ShaderOperand[];
    switch (target) {
      case "vec2":
        return builder.vec2(...lanes);
      case "vec3":
        return builder.vec3(...lanes);
      case "vec4":
        return builder.vec4(...lanes);
      default:
        break;
    }
  }
  throw new RangeError(
    `shaderTslFn: argument is ${actual}, but the layout declares ${target}.`,
  );
}

/** Binds a call's arguments to a declared layout, checking names and types. */
function bindDeclared(
  params: readonly ShaderTslFnArgument[],
  layout: NormalizedLayout,
  builder: ShaderGraphBuilder,
): ReadonlyMap<string, ShaderExpression> {
  const values = new Map<string, ShaderExpression>();
  const [first] = params;
  if (params.length >= 1 && isPlainRecord(first)) {
    for (const input of layout.inputs) {
      if (!Object.hasOwn(first, input.name)) continue;
      const value = coerceLayoutArgument(
        builder,
        builder.expression(first[input.name]),
        input.type,
      );
      values.set(input.name, value);
    }
    return values;
  }
  for (const [index, input] of layout.inputs.entries()) {
    if (index >= params.length) continue;
    const value = coerceLayoutArgument(
      builder,
      builder.expression(params[index] as ShaderOperand),
      input.type,
    );
    values.set(input.name, value);
  }
  return values;
}

/** The parameter object r187 hands an `Fn` body: names first, then access order. */
function parameterRecord(arguments_: FnArguments): ShaderTslFnParameters {
  return new Proxy(
    {},
    {
      get(_target, property) {
        if (property === "length") return arguments_.length;
        // r187's proxy answers `Symbol.iterator` with a generator over the call's
        // parameters, which is what lets a body destructure them as an array.
        if (property === Symbol.iterator)
          return function* iterate(): Generator<ShaderExpression> {
            yield* arguments_.values();
          };
        if (typeof property !== "string") return undefined;
        return arguments_.read(property);
      },
      ownKeys() {
        return [...arguments_.values().keys()].map(String);
      },
      getOwnPropertyDescriptor() {
        return { configurable: true, enumerable: true };
      },
    },
  ) as ShaderTslFnParameters;
}

/**
 * r187 `Fn(jsFunc, layout = null)` as a callable factory. The body receives the
 * parameters it destructures and returns any graph expression; the call inlines
 * that expression at the call site, so the result moves only when the call is
 * actually written.
 */
export type ShaderTslFn = ((
  ...params: readonly ShaderTslFnArgument[]
) => ShaderTslFnCall) & {
  /** Mirrors the r187 `isFn` flag on the factory. */
  readonly isFn: true;
  /** Declared inputs and return type, or `null` when no layout was given. */
  readonly layout: NormalizedLayout | null;
  /** r187 `FnNode.setLayout`. */
  setLayout(layout: ShaderTslFnLayout): ShaderTslFn;
  /** r187 `FnNode.generateNodeType` — the declared return type, if any. */
  generateNodeType(): ShaderValueType | null;
  /**
   * r187 `FnNode.generate` refuses an uninvoked declaration, and an eager graph
   * has already inlined every real call, so this never returns a value.
   */
  generate(): never;
};

/** r187 `Fn(jsFunc, layout = null)`. */
export function shaderTslFn(
  builder: ShaderGraphBuilder,
  jsFunc: (parameters: ShaderTslFnParameters) => ShaderOperand,
  layout: ShaderTslFnLayout = null,
): ShaderTslFn {
  if (typeof jsFunc !== "function")
    throw new TypeError(
      "shaderTslFn: the first argument is the body function (r187 calls this as Fn(jsFunc, layout)).",
    );
  let current = normalizeShaderTslFnLayout(layout);
  const factory = ((...params: readonly ShaderTslFnArgument[]) => {
    const call = new ShaderTslFnCallResult(
      builder,
      () => {
        const arguments_ = new FnArguments(params, current, builder);
        const result = builder.expression(jsFunc(parameterRecord(arguments_)));
        if (current !== null && current.returnType !== null) {
          const actual = builder.typeOf(result);
          if (actual !== current.returnType)
            throw new RangeError(
              `shaderTslFn: the layout declares a ${current.returnType} return, but the body builds ${actual}.`,
            );
        }
        return result;
      },
      () => {
        const arguments_ = new FnArguments(params, current, builder);
        jsFunc(parameterRecord(arguments_));
      },
    );
    const chained = new Proxy(call, {
      get(target, property, receiver): unknown {
        if (property === "materialize") {
          return target.materialize.bind(target);
        }
        if (property === "runBodyForDiagnostics") {
          return target.runBodyForDiagnostics.bind(target);
        }
        if (property === "nodeId") {
          return target.nodeId;
        }
        if (property === "ownedBy") {
          return target.ownedBy.bind(target);
        }
        if (Object.hasOwn(target, property)) {
          return Reflect.get(target, property, receiver);
        }
        const expression = target.materialize();
        if (!(expression instanceof ShaderExpression)) return undefined;
        const value: unknown = expression[property as keyof ShaderExpression];
        return typeof value === "function"
          ? (value as (...arguments_: unknown[]) => unknown).bind(expression)
          : value;
      },
    });
    return chained as ShaderTslFnCall;
  }) as ShaderTslFn;
  Object.defineProperties(factory, {
    isFn: { value: true as const, enumerable: true },
    layout: { get: () => current, enumerable: true },
    setLayout: {
      value: (next: ShaderTslFnLayout) => {
        current = normalizeShaderTslFnLayout(next);
        return factory;
      },
    },
    generateNodeType: { value: () => current?.returnType ?? null },
    generate: {
      value: (): never => {
        throw new RangeError(
          'shaderTslFn: a declared function was never invoked; call it as fn(...params) (r187: "Fn()" was declared but not invoked).',
        );
      },
    },
  });
  return factory;
}
