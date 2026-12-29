/**
 * r187 `nodes/tsl` control-flow and node-authoring helpers (three@0.187.0).
 * Mirrors {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/tsl/TSLCore.js}
 * `If`, `Switch`, `Stack`, `ShaderNode`, stack accessors and `node*` factories.
 */
import {
  ShaderExpression,
  type ShaderGraphBuilder,
  type ShaderOperand,
} from "./node-material-builder.js";
import type { ShaderValueType } from "./shader-graph.js";

/** Active authoring stack while a `shaderFn()` body runs (r187 `currentStack`). */
let currentAuthoringStack: ShaderTslStack | null = null;

/** r187 `getCurrentStack()`. */
export function shaderGetCurrentStack(): ShaderTslStack | null {
  return currentAuthoringStack;
}

/** r187 `setCurrentStack(stack)`. */
export function shaderSetCurrentStack(stack: ShaderTslStack | null): void {
  if (currentAuthoringStack === stack) return;
  currentAuthoringStack = stack;
}

/** r187 `getConstNodeType(value)`. */
export function shaderGetConstNodeType(
  value: unknown,
  builder?: ShaderGraphBuilder,
): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "string") return value;
  if (value instanceof ShaderExpression) {
    if (!builder)
      throw new TypeError(
        "shaderGetConstNodeType requires a builder for shader expressions.",
      );
    return builder.typeOf(value);
  }
  if (typeof value === "object") {
    const node = value as { nodeType?: string; convertTo?: string };
    return node.nodeType ?? node.convertTo ?? null;
  }
  return null;
}

/** r187 `nodeObject(val, altType)`. */
export function shaderNodeObject(
  builder: ShaderGraphBuilder,
  value: ShaderOperand,
  altType: string | null = null,
): ShaderExpression {
  if (value instanceof ShaderExpression) return value;
  if (
    (altType === null && typeof value === "number") ||
    typeof value === "boolean"
  )
    return builder.constant(Number(value));
  if (Array.isArray(value)) return builder.constant(value as readonly number[]);
  return builder.expression(value);
}

/** r187 `nodeObjectAssignable(val, altType)` — assignable locals use the same graph. */
export function shaderNodeObjectAssignable(
  builder: ShaderGraphBuilder,
  value: ShaderOperand,
  altType: string | null = null,
): ShaderExpression {
  return shaderNodeObject(builder, value, altType);
}

/** r187 `nodeArray(array, altType)` — mutates the array in place. */
export function shaderNodeArray(
  builder: ShaderGraphBuilder,
  values: ShaderOperand[],
  altType: string | null = null,
): ShaderOperand[] {
  for (let index = 0; index < values.length; index += 1)
    values[index] = shaderNodeObject(builder, values[index], altType);
  return values;
}

/** r187 `nodeObjects(record, altType)` — mutates record values in place. */
export function shaderNodeObjects(
  builder: ShaderGraphBuilder,
  record: Record<string, ShaderOperand>,
  altType: string | null = null,
): Record<string, ShaderOperand> {
  for (const key of Object.keys(record))
    record[key] = shaderNodeObject(builder, record[key], altType);
  return record;
}

/** r187 `nodeImmutable(NodeClass, ...params)` for graph factories. */
export function shaderNodeImmutable(
  builder: ShaderGraphBuilder,
  create: (
    b: ShaderGraphBuilder,
    ...params: ShaderOperand[]
  ) => ShaderExpression,
  ...params: ShaderOperand[]
): ShaderExpression {
  return create(builder, ...shaderNodeArray(builder, [...params]));
}

/** Optional arity and assignable flags for {@link shaderNodeProxy}. */
export interface ShaderNodeProxySettings {
  readonly assignable?: boolean;
  readonly minParams?: number;
  readonly maxParams?: number;
}

function clipProxyParams(
  params: ShaderOperand[],
  settings?: ShaderNodeProxySettings,
): ShaderOperand[] {
  const min = settings?.minParams;
  const max = settings?.maxParams;
  if (min !== undefined && params.length < min) {
    const padding: ShaderOperand[] = Array.from(
      { length: min - params.length },
      () => 0,
    );
    return [...params, ...padding];
  }
  if (max !== undefined && params.length > max) return params.slice(0, max);
  return params;
}

/** Callable factory returned by {@link shaderNodeProxy} and {@link shaderNodeProxyAssignable}. */
export type ShaderNodeProxyFactory = {
  (...params: ShaderOperand[]): ShaderExpression;
  /** Mirrors r187 `nodeProxyAssignable`, which sets `assignable: true` on the node. */
  assignable: boolean;
  setParameterLength: (min: number, max?: number) => ShaderNodeProxyFactory;
  setName: (name: string) => ShaderNodeProxyFactory;
};

/** r187 `nodeProxy(NodeClass, scope, factor, settings)`. */
export function shaderNodeProxy(
  builder: ShaderGraphBuilder,
  create: (
    b: ShaderGraphBuilder,
    ...params: ShaderOperand[]
  ) => ShaderExpression,
  settings: ShaderNodeProxySettings | null = null,
): ShaderNodeProxyFactory {
  let minParams: number | undefined;
  let maxParams: number | undefined;
  const factory = ((...params: ShaderOperand[]) => {
    const clipped = clipProxyParams(params, {
      ...settings,
      minParams: minParams ?? settings?.minParams,
      maxParams: maxParams ?? settings?.maxParams,
    });
    return create(builder, ...shaderNodeArray(builder, clipped));
  }) as ShaderNodeProxyFactory;
  factory.assignable = settings?.assignable === true;
  factory.setParameterLength = (min: number, max?: number) => {
    minParams = min;
    maxParams = max ?? min;
    return factory;
  };
  factory.setName = () => factory;
  return factory;
}

/** r187 `nodeProxyAssignable(...)`. */
export function shaderNodeProxyAssignable(
  builder: ShaderGraphBuilder,
  create: (
    b: ShaderGraphBuilder,
    ...params: ShaderOperand[]
  ) => ShaderExpression,
  settings: ShaderNodeProxySettings = {},
): ShaderNodeProxyFactory {
  return shaderNodeProxy(builder, create, { ...settings, assignable: true });
}

/** r187 `nodeProxyConstructor(constructorFunction, nodeInstance)`. */
export function shaderNodeProxyConstructor<T extends object>(
  constructorFunction: T,
  nodeInstance: T,
): T {
  return new Proxy(constructorFunction, {
    get(_target, prop, receiver) {
      return Reflect.get(nodeInstance, prop, receiver);
    },
    set(_target, prop, value) {
      Reflect.set(nodeInstance, prop, value);
      return true;
    },
  });
}

const methodChainRegistry = /* @__PURE__ */ new Map<
  string,
  (node: ShaderExpression, ...params: ShaderOperand[]) => ShaderExpression
>();

/** r187 `addMethodChaining(name, nodeElement)`. */
export function shaderAddMethodChaining(
  name: string,
  nodeElement: (
    node: ShaderExpression,
    ...params: ShaderOperand[]
  ) => ShaderExpression,
): void {
  if (methodChainRegistry.has(name)) return;
  if (typeof nodeElement !== "function")
    throw new TypeError(
      "shaderAddMethodChaining: nodeElement must be a function.",
    );
  methodChainRegistry.set(name, nodeElement);
  Object.defineProperty(ShaderExpression.prototype, name, {
    configurable: true,
    writable: true,
    value(this: ShaderExpression, ...params: ShaderOperand[]) {
      return nodeElement(this, ...params);
    },
  });
}

/** Recorded names passed to {@link shaderAddNodeElement} for tests. */
export const shaderAddNodeElementLog: string[] = [];

/** r187 `addNodeElement(name)` — deprecated in r187; records the name. */
export function shaderAddNodeElement(name: string): void {
  shaderAddNodeElementLog.push(name);
}

/** Serialized description matching r187 `ShaderNode(jsFunc, nodeType)`. */
export interface ShaderTslAuthoringNode {
  readonly jsFunc: (builder: ShaderGraphBuilder) => ShaderOperand;
  readonly nodeType?: ShaderValueType;
}

/** r187 `ShaderNode(jsFunc, nodeType)`. */
export function shaderShaderNode(
  jsFunc: (builder: ShaderGraphBuilder) => ShaderOperand,
  nodeType?: ShaderValueType,
): ShaderTslAuthoringNode {
  return { jsFunc, nodeType };
}

/**
 * Runs a TSL stack body (r187 `Fn()` scope). Sets {@link shaderGetCurrentStack}
 * for the duration of `body`.
 */
export function shaderFn(
  builder: ShaderGraphBuilder,
  body: (stack: ShaderTslStack) => ShaderOperand,
): ShaderExpression {
  const previous = shaderGetCurrentStack();
  const stack = new ShaderTslStack(builder);
  shaderSetCurrentStack(stack);
  try {
    return builder.expression(body(stack));
  } finally {
    shaderSetCurrentStack(previous);
  }
}

/** r187 `If(...)` — requires an active stack from {@link shaderFn}. */
export function shaderIf(
  condition: ShaderOperand,
  callback: () => void | ShaderOperand,
): ShaderIfBuilder {
  const stack = shaderGetCurrentStack();
  if (!stack)
    throw new Error(
      "TSL: No stack defined for If. Wrap authoring in shaderFn().",
    );
  return stack.ifBranch(condition, callback);
}

/** r187 `Switch(...)` — requires an active stack from {@link shaderFn}. */
export function shaderSwitch(selector: ShaderOperand): ShaderTslSwitchBuilder {
  const stack = shaderGetCurrentStack();
  if (!stack)
    throw new Error(
      "TSL: No stack defined for Switch. Wrap authoring in shaderFn().",
    );
  return stack.switchBranch(selector);
}

/** r187 `Stack(node)` — appends to the active stack when one is set. */
export function shaderStack(operand: ShaderOperand): ShaderExpression {
  const stack = shaderGetCurrentStack();
  if (!stack)
    throw new Error(
      "TSL: No stack defined for Stack. Wrap authoring in shaderFn().",
    );
  stack.addToStack(operand);
  return stack.builder.expression(operand);
}

/** Fluent if/else authoring (r187 `If().Else()`). */
export class ShaderIfBuilder {
  readonly #condition: ShaderExpression;
  readonly #builder: ShaderGraphBuilder;
  readonly #then: void | ShaderOperand;
  readonly #alternatives: {
    condition: ShaderExpression;
    value: ShaderOperand;
  }[] = [];

  constructor(
    stack: ShaderTslStack,
    condition: ShaderOperand,
    thenCallback: () => void | ShaderOperand,
  ) {
    this.#builder = stack.builder;
    this.#condition = stack.builder.expression(condition);
    this.#then = thenCallback();
  }

  recordThen(callback: () => void): void {
    callback();
  }

  /** Append a value alternative. Like the initial branch, it is authored once. */
  elseIf(condition: ShaderOperand, callback: () => ShaderOperand): this {
    this.#alternatives.push({
      condition: this.#builder.expression(condition),
      value: callback(),
    });
    return this;
  }

  /** Records the taken branch as a choose between prior callbacks. */
  elseBranch(callback: () => void): void {
    callback();
  }

  /**
   * Lowers `If(condition, then).Else(otherwise)` to a choose. The fragment
   * color is this expression, matching r187's assignment inside `If`/`Else`.
   */
  elseValue(callback: () => ShaderOperand): ShaderExpression {
    if (this.#then === undefined)
      throw new TypeError("shaderIf elseValue requires a then-branch value.");
    let fallback = this.#builder.expression(callback());
    for (let i = this.#alternatives.length - 1; i >= 0; i--) {
      const { condition, value } = this.#alternatives[i];
      fallback = condition.compare("!=", 0).choose(value, fallback);
    }
    return this.mergeChoose(this.#then, fallback);
  }

  /** Returns a merged expression for a simple if/else pair on one variable. */
  mergeChoose(
    whenTrue: ShaderOperand,
    whenFalse: ShaderOperand,
  ): ShaderExpression {
    return this.#condition.compare("!=", 0).choose(whenTrue, whenFalse);
  }
}

/** r187 `Switch().Case().Default()` fluent builder lowered to `switchValue`. */
export class ShaderTslSwitchBuilder {
  readonly #builder: ShaderGraphBuilder;
  readonly #selector: ShaderExpression;
  readonly #cases: {
    readonly labels: readonly ShaderOperand[];
    readonly value: ShaderOperand;
  }[] = [];
  #otherwise: ShaderOperand = 0;

  constructor(builder: ShaderGraphBuilder, selector: ShaderOperand) {
    this.#builder = builder;
    this.#selector = builder.expression(selector);
  }

  case(...labelsAndFn: (ShaderOperand | (() => ShaderOperand))[]): this {
    const callback = labelsAndFn.pop() as () => ShaderOperand;
    const labels = labelsAndFn as ShaderOperand[];
    this.#cases.push({ labels, value: callback() });
    return this;
  }

  defaultValue(callback: () => ShaderOperand): ShaderExpression {
    this.#otherwise = callback();
    return this.#builder.switchValue(
      this.#selector,
      this.#cases,
      this.#otherwise,
    );
  }
}

/** Authoring stack state for {@link shaderFn}. */
export class ShaderTslStack {
  readonly builder: ShaderGraphBuilder;

  constructor(builder: ShaderGraphBuilder) {
    this.builder = builder;
  }

  addToStack(operand: ShaderOperand): ShaderExpression {
    return this.builder.expression(operand);
  }

  ifBranch(
    condition: ShaderOperand,
    callback: () => void | ShaderOperand,
  ): ShaderIfBuilder {
    return new ShaderIfBuilder(this, condition, callback);
  }

  switchBranch(selector: ShaderOperand): ShaderTslSwitchBuilder {
    return new ShaderTslSwitchBuilder(this.builder, selector);
  }
}

/** Scalar if/else color selection (GPU parity for imperative `If` + `Else`). */
export function shaderIfElseColor(
  builder: ShaderGraphBuilder,
  condition: ShaderOperand,
  whenTrue: ShaderOperand,
  whenFalse: ShaderOperand,
): ShaderExpression {
  return builder
    .expression(condition)
    .compare("!=", 0)
    .choose(whenTrue, whenFalse);
}
