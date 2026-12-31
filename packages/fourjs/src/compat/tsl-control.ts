import {
  MAX_SHADER_GRAPH_NODES,
  shaderStack,
  type ShaderExpression,
} from "@fourjs/materials";
import {
  float,
  fromExpression,
  int,
  node,
  snapshot,
  uint,
  type TslInput,
  type TslNode,
} from "./tsl-core.js";
import {
  activeCondition,
  branch,
  current,
  enterLoop,
  signalLoop,
} from "./tsl-scope.js";

type Result = TslInput | void;
type Complete<R extends Result> = [R] extends [TslInput] ? TslNode : void;
type Case<R extends Result> = [TslInput, ...TslInput[], () => R];

/** A conditional chain in a synchronous Fn body. A complete value chain yields a node. */
export interface TslIf<R extends Result> {
  ElseIf<T extends Result>(condition: TslInput, body: () => T): TslIf<R | T>;
  Else<T extends Result>(body: () => T): Complete<R | T>;
}

/** A first-match switch with one or more labels per case. */
export interface TslSwitch<R extends Result = never> {
  Case<T extends Result>(...args: Case<T>): TslSwitch<R | T>;
  Default<T extends Result>(body: () => T): Complete<R | T>;
}

function scalar(input: TslInput) {
  const b = current().builder,
    value = snapshot(input)(b);
  const type = b.typeOf(value);
  if (type !== "float" && type !== "int" && type !== "uint")
    throw new TypeError("TSL control flow expects a scalar.");
  return { value, type } as const;
}

function predicate(input: TslInput) {
  const { value, type } = scalar(input);
  return type === "float"
    ? value
    : current().builder.packed(`${type}ToFloat`, value);
}

function matches(key: ReturnType<typeof scalar>, labels: TslInput[]) {
  const b = current().builder;
  if (!labels.length || labels.length > MAX_SHADER_GRAPH_NODES)
    throw new RangeError("Expected a bounded, nonempty list of Case labels.");
  const { value, type } = key;
  if (type === "float")
    return b.switchValue(
      value,
      [{ labels: labels.map((label) => snapshot(label)(b)), value: 1 }],
      0,
    );
  // Converting the selector and label to floats independently loses equality
  // above 2^24. Test whether any bit differs before converting the result.
  const tests = labels.map((label) => {
    const word =
      typeof label === "number" ? b.integer(type, label) : snapshot(label)(b);
    if (b.typeOf(word) !== type)
      throw new TypeError("Expected a matching integer Case label.");
    return b.packed(`${type}ToFloat`, value.bitXor(word)).compare("==", 0);
  });
  return tests.reduce((a, b) => a.max(b));
}

class Choices {
  readonly #scope = current();
  #closed = false;
  #remaining?: ShaderExpression;
  readonly #arms: { test: ShaderExpression; value?: ShaderExpression }[] = [];
  #evaluate(test: ShaderExpression, body: () => Result) {
    if (current() !== this.#scope || this.#closed)
      throw new Error(
        "TSL control chain is closed or outside the declaring branch.",
      );
    // Validate each predicate, including all label types and the native graph
    // budget, before running its callback.
    this.#scope.builder.typeOf(test);
    if (typeof body !== "function")
      throw new TypeError("Expected a synchronous branch callback.");
    return branch(test, () => {
      const value = body();
      return value === undefined
        ? undefined
        : snapshot(value)(this.#scope.builder);
    });
  }
  add(condition: ShaderExpression, body: () => Result) {
    const test = this.#remaining?.and(condition) ?? condition;
    const value = this.#evaluate(test, body);
    this.#arms.push({ test, value });
    this.#remaining = this.#remaining?.and(condition.not()) ?? condition.not();
  }
  finish(body: () => Result) {
    const otherwise = this.#evaluate(
      this.#remaining ?? this.#scope.builder.constant(1),
      body,
    );
    this.#closed = true;
    const arms = this.#arms;
    if (!otherwise || arms.some(({ value }) => value === undefined)) return;
    // An assignment expression may also be the implicit return of an arrow
    // callback. Only join those results if the application reads the value.
    return node((b) => {
      let result = b.expression(otherwise);
      for (let i = arms.length - 1; i >= 0; --i) {
        const { test, value } = arms[i];
        result = test.choose(value!, result);
      }
      return result;
    });
  }
}

/** Author per-fragment conditional updates to Fn locals or select branch return expressions. */
export function If<R extends Result>(
  condition: TslInput,
  body: () => R,
): TslIf<R> {
  const choices = new Choices();
  choices.add(predicate(condition), body);
  const chain = {
    ElseIf(input: TslInput, callback: () => Result) {
      choices.add(predicate(input), callback);
      return chain;
    },
    Else(callback: () => Result) {
      return choices.finish(callback);
    },
  };
  return chain as TslIf<R>;
}

/** Capture the selector once, then test grouped scalar labels in declaration order. */
export function Switch(selector: TslInput): TslSwitch {
  const choices = new Choices(),
    key = scalar(selector);
  const chain = {
    Case(...args: Case<Result>) {
      const body = args.pop() as () => Result;
      choices.add(matches(key, args as TslInput[]), body);
      return chain;
    },
    Default(body: () => Result) {
      return choices.finish(body);
    },
  };
  return chain as TslSwitch;
}

/** Capture a read at the current point in an Fn body, before any later assignments. */
export function Stack(value: TslInput): TslNode {
  return fromExpression(shaderStack(snapshot(value)(current().builder)));
}

/** Configuration for a bounded TSL Loop dimension. */
export interface TslLoopParam {
  readonly start?: number;
  readonly end?: number;
  readonly type?: "int" | "uint" | "float";
  readonly condition?: "<" | "<=" | ">" | ">=" | "!=";
  readonly update?: "++" | "--" | number;
  readonly name?: string;
}

type LoopArg = number | TslLoopParam;
const DEFAULT_LOOP_NAMES = ["i", "j", "k", "l", "m", "n"] as const;
const MAX_UNROLLED_ITERATIONS = 256;

interface ResolvedLoopSpec {
  readonly name: string;
  readonly type: "int" | "uint" | "float";
  readonly values: readonly number[];
}

function resolveLoopSpec(arg: LoopArg, axis: number): ResolvedLoopSpec {
  const defaultName = DEFAULT_LOOP_NAMES[axis] ?? `i${axis}`;
  if (typeof arg === "number") {
    if (!Number.isSafeInteger(arg) || arg < 0 || arg > MAX_UNROLLED_ITERATIONS)
      throw new RangeError(
        `TSL Loop requires a bounded integer count between 0 and ${MAX_UNROLLED_ITERATIONS}.`,
      );
    const values = Array.from({ length: arg }, (_, k) => k);
    return { name: defaultName, type: "float", values };
  }
  if (!arg || typeof arg !== "object")
    throw new TypeError(
      "TSL Loop expects a bounded integer or parameter object.",
    );
  const start = arg.start ?? 0;
  const end = arg.end ?? 0;
  const type = arg.type ?? "int";
  const name = arg.name ?? defaultName;
  if (!Number.isFinite(start) || !Number.isFinite(end))
    throw new RangeError("TSL Loop bounds must be finite numbers.");
  const step =
    typeof arg.update === "number" ? arg.update : arg.update === "--" ? -1 : 1;
  if (!Number.isFinite(step) || step === 0)
    throw new RangeError(
      "TSL Loop update step must be a nonzero finite number.",
    );
  const cond = arg.condition ?? (step > 0 ? "<" : ">");
  const test = (v: number) => {
    switch (cond) {
      case "<":
        return v < end;
      case "<=":
        return v <= end;
      case ">":
        return v > end;
      case ">=":
        return v >= end;
      case "!=":
        return v !== end;
    }
  };
  const values: number[] = [];
  for (let v = start; test(v); v += step) {
    if (values.length >= MAX_UNROLLED_ITERATIONS)
      throw new RangeError(
        `TSL Loop exceeds the bounded iteration ceiling of ${MAX_UNROLLED_ITERATIONS}.`,
      );
    values.push(v);
  }
  return { name, type, values };
}

function loopIndexNode(type: "int" | "uint" | "float", value: number): TslNode {
  if (type === "int") return int(Math.trunc(value));
  if (type === "uint") return uint(Math.max(0, Math.trunc(value)));
  return float(value);
}

/** Run a bounded synchronous loop inside an Fn body, supporting Break and Continue. */
export function Loop(
  ...args: [...LoopArg[], (indices: Record<string, TslNode>) => void]
): void {
  current();
  const body = args.pop();
  if (typeof body !== "function")
    throw new TypeError("TSL Loop expects a synchronous callback.");
  if (!args.length)
    throw new RangeError("TSL Loop requires at least one loop bound.");
  const specs = (args as LoopArg[]).map((arg, index) =>
    resolveLoopSpec(arg, index),
  );
  let totalIterations = 1;
  for (const spec of specs) {
    totalIterations *= spec.values.length;
    if (totalIterations > MAX_UNROLLED_ITERATIONS)
      throw new RangeError(
        `TSL Loop total unrolled iterations exceed the bounded ceiling of ${MAX_UNROLLED_ITERATIONS}.`,
      );
  }
  const runAxis = (depth: number, indices: Record<string, TslNode>) => {
    const spec = specs[depth];
    enterLoop((nextIteration) => {
      for (const value of spec.values) {
        nextIteration();
        indices[spec.name] = loopIndexNode(spec.type, value);
        if (depth + 1 < specs.length) runAxis(depth + 1, indices);
        else body({ ...indices });
      }
    });
  };
  runAxis(0, Object.create(null) as Record<string, TslNode>);
}

/** Stop subsequent writes in the current and remaining iterations of the active Loop. */
export function Break(): void {
  signalLoop("break");
}

/** Skip subsequent writes in the remainder of the current Loop iteration. */
export function Continue(): void {
  signalLoop("continue");
}

/** Discard fragments unconditionally in the active branch, or whenever `conditional` is true. */
export function Discard(conditional?: TslInput): void {
  const scope = current();
  const branchCond = activeCondition();
  const cond =
    conditional === undefined
      ? (branchCond ?? scope.builder.constant(1))
      : branchCond
        ? branchCond.and(predicate(conditional))
        : predicate(conditional);
  const keep = cond.not();
  const existing = scope.builder.output.coverage;
  scope.builder.output.coverage = existing ? existing.multiply(keep) : keep;
}
