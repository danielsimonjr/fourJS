import {
  SHADER_VALUE_COMPONENTS,
  isShaderIntegerType,
  analyzeShaderGraph,
  freezeShaderGraph,
  forEachShaderNodeReference,
  type ShaderGraph,
  type ShaderNodeId,
  type ShaderValueType,
} from "./shader-graph.js";
import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";

/** One ordered value argument accepted by a reusable shader function. */
export interface ShaderFunctionInput {
  readonly name: string;
  readonly type: ShaderValueType;
}

/** Serializable named subgraph: parameters refer to uniforms or typed integer slots. */
export interface ShaderFunctionDefinition {
  readonly name: string;
  readonly graph: ShaderGraph;
  readonly parameters: readonly string[];
  /** Integer parameter names mapped to constant node IDs replaced at each call. */
  readonly integerParameters?: Readonly<Record<string, ShaderNodeId>>;
  /** Defaults to graph.color; may select a scalar/vector/matrix intermediate. */
  readonly result?: ShaderNodeId;
}

/**
 * A reusable, data-declared operator lowered to the existing closed IR. No
 * source strings, dynamic code evaluation, or backend-specific operators.
 * Parameters substitute uniform nodes; all uniforms must be parameters so
 * separate calls cannot accidentally share mutable values. Samplers remain
 * explicit named resources and preserve render-graph feedback validation.
 */
export class ShaderFunction {
  readonly definition: ShaderFunctionDefinition;
  readonly resultType: ShaderValueType;
  /** Declared argument names and exact shader types in call order. */
  readonly inputs: readonly ShaderFunctionInput[];
  readonly #integerSlots = new Map<ShaderNodeId, string>();
  readonly #reachable: readonly boolean[];
  readonly #calls = new WeakMap<
    ShaderGraphBuilder,
    Map<string, ShaderExpression>
  >();

  constructor(definition: ShaderFunctionDefinition) {
    if (
      !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(definition.name) ||
      definition.name.includes("__")
    ) {
      throw new RangeError("ShaderFunction: invalid name (§60, §96).");
    }
    const graph = structuredClone(definition.graph);
    const analysis = analyzeShaderGraph(graph);
    const result = definition.result ?? graph.color;
    if (
      !Number.isInteger(result) ||
      result < 0 ||
      result >= graph.nodes.length
    ) {
      throw new RangeError(
        "ShaderFunction: result must reference a graph node.",
      );
    }
    const reachable = graph.nodes.map(() => false);
    reachable[result] = true;
    for (let index = result; index >= 0; index -= 1) {
      if (reachable[index])
        forEachShaderNodeReference(graph.nodes[index], (id) => {
          reachable[id] = true;
        });
    }
    this.#reachable = reachable;
    const parameterTypes = new Map<string, ShaderValueType>();
    for (const node of graph.nodes) {
      if (node.kind === "uniform") parameterTypes.set(node.name, node.type);
    }
    const slots = Object.entries(definition.integerParameters ?? {});
    for (const [name, id] of slots) {
      const node = graph.nodes[id];
      if (
        !Number.isInteger(id) ||
        node?.kind !== "constant" ||
        !isShaderIntegerType(node.type) ||
        this.#integerSlots.has(id) ||
        parameterTypes.has(name) ||
        !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(name) ||
        name.includes("__")
      )
        throw new RangeError(
          "ShaderFunction: integer parameters require distinct named integer constants.",
        );
      this.#integerSlots.set(id, name);
      parameterTypes.set(name, node.type);
    }
    const parameters = [...definition.parameters];
    if (
      new Set(parameters).size !== parameters.length ||
      parameters.length !== parameterTypes.size ||
      parameters.some((name) => !parameterTypes.has(name))
    ) {
      throw new RangeError(
        "ShaderFunction: parameters must name every uniform and integer slot exactly once.",
      );
    }
    this.inputs = Object.freeze(
      parameters.map((name) =>
        Object.freeze({ name, type: parameterTypes.get(name)! }),
      ),
    );
    this.resultType = analysis.nodeTypes[result];
    this.definition = Object.freeze({
      name: definition.name,
      graph: freezeShaderGraph(graph),
      parameters: Object.freeze(parameters),
      ...(slots.length
        ? { integerParameters: Object.freeze(Object.fromEntries(slots)) }
        : {}),
      result,
    });
  }

  /**
   * Groups functions by argument count and type. Among compatible signatures,
   * the most exact argument matches win; declaration order breaks ties.
   * Float vectors can widen or narrow, and matrix parameters require an exact type.
   */
  static overload(...functions: readonly ShaderFunction[]) {
    if (!functions.length)
      throw new RangeError("ShaderFunction: empty overload set.");
    return (
      builder: ShaderGraphBuilder,
      ...operands: readonly ShaderOperand[]
    ): ShaderExpression => {
      const args = operands.map((value) => builder.expression(value));
      const types = args.map((arg) => builder.typeOf(arg));
      let best: ShaderFunction | undefined;
      let bestScore = -1;
      for (const fn of functions) {
        if (
          fn.definition.graph.domain !== builder.domain ||
          fn.inputs.length !== args.length
        )
          continue;
        let score = 0;
        for (const [index, { type: expected }] of fn.inputs.entries()) {
          const actual = types[index];
          if (actual === expected) ++score;
          else if (
            isShaderIntegerType(expected) ||
            expected.startsWith("mat") ||
            actual.startsWith("mat")
          ) {
            score = -1;
            break;
          }
        }
        if (score > bestScore) {
          best = fn;
          bestScore = score;
        }
      }
      if (!best)
        throw new RangeError(
          "ShaderFunction: no compatible overload for (" +
            types.join(", ") +
            ").",
        );
      const selected = best;
      return selected.call(
        builder,
        ...args.map((arg, i) =>
          types[i] === selected.inputs[i].type
            ? arg
            : formatShaderFloat(
                builder,
                arg,
                types[i],
                SHADER_VALUE_COMPONENTS[selected.inputs[i].type],
              ),
        ),
      );
    };
  }

  /**
   * Inline one call in the receiving builder's scope. Repeating a call with
   * the same argument node IDs returns the same expression (call-site cache).
   * Node IDs are remapped at every new call, including intermediate results.
   */
  call(
    builder: ShaderGraphBuilder,
    named: Readonly<Record<string, ShaderOperand>>,
  ): ShaderExpression;
  call(
    builder: ShaderGraphBuilder,
    ...operands: readonly ShaderOperand[]
  ): ShaderExpression;
  call(
    builder: ShaderGraphBuilder,
    ...arguments_: readonly (
      ShaderOperand | Readonly<Record<string, ShaderOperand>>
    )[]
  ): ShaderExpression {
    const { graph, parameters, result } = this.definition;
    const first = arguments_[0];
    let operands: readonly ShaderOperand[];
    if (isNamedShaderArgument(first)) {
      if (
        arguments_.length !== 1 ||
        Object.keys(first).length !== parameters.length ||
        parameters.some((name) => !Object.hasOwn(first, name))
      )
        throw new RangeError(
          "ShaderFunction: named arguments must match the declared parameters.",
        );
      operands = parameters.map((name) => first[name]);
    } else {
      if (arguments_.some(isNamedShaderArgument))
        throw new RangeError(
          "ShaderFunction: use either named or positional arguments.",
        );
      operands = arguments_ as readonly ShaderOperand[];
    }
    if (graph.domain !== builder.domain) {
      throw new RangeError(
        "ShaderFunction: function and caller domains must match.",
      );
    }
    if (operands.length !== parameters.length) {
      throw new RangeError(
        "ShaderFunction: argument count must match parameters.",
      );
    }
    const args = operands.map((operand, i) =>
      this.inputs[i].type === "mat2" && Array.isArray(operand)
        ? builder.mat2(operand as readonly number[])
        : builder.expression(operand),
    );
    for (let index = 0; index < args.length; index += 1) {
      if (builder.typeOf(args[index]) !== this.inputs[index].type) {
        throw new RangeError(
          `ShaderFunction ${this.definition.name}: argument ${String(index)} must be ${this.inputs[index].type}.`,
        );
      }
    }
    const key = args.map((arg) => arg.nodeId).join(",");
    let calls = this.#calls.get(builder);
    if (calls === undefined) {
      calls = new Map();
      this.#calls.set(builder, calls);
    }
    const cached = calls.get(key);
    if (cached !== undefined) return cached;
    const bindings = new Map(
      parameters.map((name, index) => [name, args[index]]),
    );
    const values: ShaderExpression[] = [];
    for (let index = 0; index < graph.nodes.length; index += 1) {
      if (!this.#reachable[index]) continue;
      const node = graph.nodes[index];
      const parameter =
        node.kind === "uniform" ? node.name : this.#integerSlots.get(index);
      values[index] =
        parameter === undefined
          ? builder.inlineFunctionNode(node, values)
          : bindings.get(parameter)!;
    }
    const expression = values[result!];
    calls.set(key, expression);
    return expression;
  }
}

/** Maps ordinary records to named arguments; vectors, expressions and numeric arrays remain positional. */
function isNamedShaderArgument(
  value: unknown,
): value is Readonly<Record<string, ShaderOperand>> {
  return (
    typeof value === "object" &&
    value !== null &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  );
}

/** r187 NodeBuilder.format for a numeric scalar or vector going to a floating-point width. @internal */
export function formatShaderFloat(
  builder: ShaderGraphBuilder,
  arg: ShaderExpression,
  actual: ShaderValueType,
  to: number,
): ShaderExpression {
  const value = isShaderIntegerType(actual)
    ? builder.packed(`${actual}ToFloat`, arg)
    : arg;
  const from = SHADER_VALUE_COMPONENTS[actual];
  if (from === to) return value;
  if (from > to) return value.swizzle("xyz".slice(0, to));
  if (from === 1) {
    const parts = Array<ShaderExpression>(to).fill(value);
    return to === 2
      ? builder.vec2(...parts)
      : to === 3
        ? builder.vec3(...parts)
        : builder.vec4(...parts);
  }
  if (to === 3) return builder.vec3(value, 0);
  return from === 2 ? builder.vec4(value, 0, 1) : builder.vec4(value, 1);
}
