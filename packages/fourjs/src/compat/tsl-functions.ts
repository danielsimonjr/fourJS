import {
  MAX_SHADER_GRAPH_NODES,
  isShaderIntegerType,
  normalizeShaderTslFnLayout,
  shaderConvertNode,
  shaderTslFn,
  type ShaderExpression,
  type ShaderGraphBuilder,
  type ShaderTslFn,
  type ShaderTslFnArgument,
  type ShaderTslFnInput,
  type ShaderTslFnLayout,
  type ShaderTslFnParameters,
  type ShaderValueType,
} from "@fourjs/materials";
import { author } from "./tsl-scope.js";
import {
  node,
  snapshot,
  isTslNode,
  fromExpression,
  type TslNode,
  type TslInput,
} from "./tsl-core.js";

/** TSL values available to a function body by name or in call order. */
export type TslFnParameters = Readonly<Record<string, TslNode>> &
  Iterable<TslNode> & { readonly length: number };
/** A return type, abbreviated signature or ordered list of named inputs. */
export type TslFnLayout =
  | ShaderTslFnLayout
  | {
      readonly name?: string;
      readonly type: ShaderValueType;
      readonly inputs: readonly ShaderTslFnInput[];
    };
type Named = Readonly<Record<string, TslInput>>;
type Arguments = readonly TslInput[] | readonly [Named, ...TslInput[]];
type Layout = ShaderTslFn["layout"];

/** Callable expression factory. Each invocation is materialized independently in each graph. */
export interface TslFn {
  (...args: Arguments): TslNode;
  readonly isFn: true;
  readonly layout: Layout;
  setLayout(layout: TslFnLayout): TslFn;
  generateNodeType(): ShaderValueType | null;
  generate(): never;
}

function named(value: TslInput | Named): value is Named {
  if (typeof value !== "object" || value === null || isTslNode(value))
    return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== null && prototype !== Object.prototype)
    throw new TypeError("Fn expects a plain parameter record or TSL operands.");
  return true;
}
function size(count: number) {
  if (count > MAX_SHADER_GRAPH_NODES)
    throw new RangeError("Too many TSL function parameters.");
}
function signature(layout: TslFnLayout): Layout {
  if (layout === null) return null;
  let description: ShaderTslFnLayout = layout;
  if (
    typeof layout === "object" &&
    "inputs" in layout &&
    Array.isArray(layout.inputs)
  ) {
    size(layout.inputs.length);
    for (const input of layout.inputs as readonly unknown[]) {
      if (
        input &&
        typeof input === "object" &&
        "qualifier" in input &&
        input.qualifier !== "in"
      )
        throw new RangeError("Fn accepts only input parameters.");
    }
    if ("type" in layout) {
      if ("return" in layout && layout.return !== layout.type)
        throw new TypeError("Conflicting Fn return types.");
      description = { inputs: layout.inputs, return: layout.type };
    }
  }
  const result = normalizeShaderTslFnLayout(description)!;
  size(result.inputs.length);
  const keys = new Set<string>();
  for (const input of result.inputs) {
    if (
      !input ||
      !input.name ||
      input.name === "length" ||
      keys.has(input.name)
    )
      throw new RangeError(
        "Expected unique, nonempty Fn parameter names other than length.",
      );
    keys.add(input.name);
    Object.freeze(input);
  }
  Object.freeze(result.inputs);
  return Object.freeze(result);
}

function capture(args: Arguments) {
  size(args.length);
  const first = args[0];
  if (first !== undefined && named(first)) {
    // A leading record supplies every lookup. Keep the original call arity
    // for the parameter proxy without building unused trailing expressions.
    const names = Object.keys(first);
    size(names.length);
    const reads = names.map((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(first, key);
      if (!descriptor || !("value" in descriptor))
        throw new TypeError("Expected plain data for Fn arguments.");
      return { key, read: snapshot(first[key]) };
    });
    return (b: ShaderGraphBuilder, layout: Layout): ShaderTslFnArgument[] => {
      const allowed = layout?.inputs.length
        ? new Set(layout.inputs.map((i) => i.name))
        : undefined;
      const values: Record<string, ShaderExpression> = Object.create(
        null,
      ) as Record<string, ShaderExpression>;
      for (const { key, read } of reads)
        if (!allowed || allowed.has(key)) values[key] = read(b);
      return [values];
    };
  }
  const reads = (args as readonly TslInput[]).map(snapshot);
  return (b: ShaderGraphBuilder, layout: Layout): ShaderTslFnArgument[] =>
    reads
      .slice(0, layout?.inputs.length || reads.length)
      .map((read) => read(b));
}

function parameters(
  source: ShaderTslFnParameters,
  length: number,
  layout: Layout,
): TslFnParameters {
  const nodes = new Map<ShaderExpression, TslNode>();
  function wrap(value: ShaderExpression) {
    let result = nodes.get(value);
    if (!result) {
      result = fromExpression(value);
      nodes.set(value, result);
    }
    return result;
  }
  // Keep the native lazy parameter cursor intact, including missing defaults,
  // record lookups, the original argument count and destructuring by iterator.
  return new Proxy(source, {
    get(values, key) {
      if (key === "length") return length;
      if (key === Symbol.iterator)
        return function* () {
          if (layout?.inputs.length) {
            // A named call may omit earlier slots. Keep interior defaults in
            // place for array destructuring without extending a trailing rest.
            let missing = 0;
            for (const { name } of layout.inputs) {
              const value = values[name];
              if (value === undefined) {
                missing++;
                continue;
              }
              for (let i = 0; i < missing; i++) yield undefined;
              missing = 0;
              yield wrap(value);
            }
          } else {
            for (const value of values) yield wrap(value);
          }
        };
      if (typeof key !== "string") return undefined;
      const value = values[key];
      return value === undefined ? undefined : wrap(value);
    },
  }) as unknown as TslFnParameters;
}
const declared = /* @__PURE__ */ new WeakSet<TslFn>();

/** Inline a trusted authoring callback as a typed expression. No code or callbacks enter the emitted graph. */
export function Fn(
  body: (parameters: TslFnParameters) => TslInput,
  layout: TslFnLayout = null,
): TslFn {
  if (typeof body !== "function")
    throw new TypeError("Expected a function body for Fn.");
  let current = signature(layout);
  const factory = ((...args: Arguments) => {
    const read = capture(args);
    return node((b) => {
      const layout = current;
      const call = shaderTslFn(
        b,
        (values) =>
          author(b, () =>
            snapshot(body(parameters(values, args.length, layout)))(b),
          ),
        layout && {
          inputs: layout.inputs,
          return: layout.returnType ?? undefined,
        },
      );
      return b.expression(call(...read(b, layout)));
    });
  }) as TslFn;
  Object.defineProperties(factory, {
    isFn: { value: true, enumerable: true },
    layout: { get: () => current, enumerable: true },
    setLayout: {
      value: (next: TslFnLayout) => {
        current = signature(next);
        return factory;
      },
    },
    generateNodeType: { value: () => current?.returnType ?? null },
    generate: {
      value: () => {
        throw new RangeError("Fn was declared but never invoked.");
      },
    },
  });
  declared.add(factory);
  return factory;
}

/** Dispatch by arity and graph types. Prefer exact matches, breaking ties by declaration order. */
export function overloadingFn(functions: readonly TslFn[]) {
  if (!Array.isArray(functions) || !functions.length)
    throw new RangeError("Expected at least one TSL function.");
  size(functions.length);
  const candidates = Array.from<TslFn>(functions);
  for (const fn of candidates)
    if (!declared.has(fn) || !fn.layout)
      throw new TypeError("Overloads require Fn declarations with layouts.");
  return (...args: readonly TslInput[]): TslNode => {
    size(args.length);
    const reads = args.map(snapshot);
    return node((b) => {
      const values = reads.map((read) => read(b)),
        types = values.map((value) => b.typeOf(value));
      let selected: TslFn | undefined,
        best = -1;
      for (const fn of candidates) {
        const inputs = fn.layout?.inputs;
        if (inputs?.length !== values.length) continue;
        let score = 0;
        for (const [i, { type }] of inputs.entries()) {
          const actual = types[i];
          if (actual === type) score++;
          else if (
            isShaderIntegerType(type) ||
            type.startsWith("mat") ||
            actual.startsWith("mat")
          ) {
            score = -1;
            break;
          }
        }
        if (score > best) {
          selected = fn;
          best = score;
        }
      }
      if (!selected)
        throw new RangeError(
          "No compatible Fn overload for (" + types.join(", ") + ").",
        );
      const inputs = selected.layout!.inputs;
      const params = values.map((value, i) =>
        fromExpression(shaderConvertNode(b, value, inputs[i].type)),
      );
      return selected(...params).build(b);
    });
  };
}
