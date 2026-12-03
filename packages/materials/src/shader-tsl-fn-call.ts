import type {
  ShaderExpression,
  ShaderGraphBuilder,
} from "./node-material-builder.js";

/**
 * A deferred `shaderTslFn` call. At runtime a proxy chains {@link ShaderExpression}
 * methods until the call is materialized; this intersection states that surface for
 * TypeScript.
 */
export type ShaderTslFnCall = ShaderTslFnCallResult & ShaderExpression;

/** Deferred {@link shaderTslFn} call — the body runs when the result is materialized. */
export class ShaderTslFnCallResult {
  #resolved?: ShaderExpression;
  #evaluating = false;

  constructor(
    private readonly builder: ShaderGraphBuilder,
    private readonly evaluate: () => ShaderExpression,
    private readonly runSideEffects?: () => void,
  ) {}

  /** Node index after the call body is materialized. */
  get nodeId(): ShaderExpression["nodeId"] {
    return this.materialize().nodeId;
  }

  /** Whether this pending call belongs to `builder`. */
  ownedBy(builder: ShaderGraphBuilder): boolean {
    return this.builder === builder;
  }

  /** Runs the `Fn` body for side effects without contributing a graph node. */
  runBodyForDiagnostics(): void {
    this.runSideEffects?.();
  }

  materialize(): ShaderExpression {
    if (this.#resolved) return this.#resolved;
    if (this.#evaluating) {
      throw new RangeError(
        "shaderTslFn: recursive Fn invocation while building the graph.",
      );
    }
    this.#evaluating = true;
    this.builder.enterTslFnMaterialize();
    try {
      this.#resolved = this.evaluate();
      return this.#resolved;
    } finally {
      this.builder.leaveTslFnMaterialize();
      this.#evaluating = false;
    }
  }
}

/** Whether `value` is a deferred `shaderTslFn` call. */
export function isShaderTslFnCallResult(
  value: unknown,
): value is ShaderTslFnCallResult {
  return value instanceof ShaderTslFnCallResult;
}
