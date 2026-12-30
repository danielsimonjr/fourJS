import {
  MAX_SHADER_GRAPH_NODES,
  shaderStack,
  type ShaderExpression,
} from "@fourjs/materials";
import {
  fromExpression,
  node,
  snapshot,
  type TslInput,
  type TslNode,
} from "./tsl-core.js";
import { branch, current } from "./tsl-scope.js";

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
