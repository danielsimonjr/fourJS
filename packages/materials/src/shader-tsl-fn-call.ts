import type { ShaderNodeId } from "./shader-graph.js";

/**
 * A deferred `shaderTslFn` call. At runtime a proxy chains expression methods
 * until the call is materialized; {@link ShaderTslFnCallResult} is the runtime
 * object, and the wrappers file intersects it with `ShaderExpression` for
 * TypeScript.
 *
 * This module must not import `node-material-builder.js`. That file runtime-
 * imports this one so `expression()` can materialize a pending call; a type
 * import back would be a type-only cycle.
 */

/** Host that tracks nested `shaderTslFn` materialization. */
export interface ShaderTslFnHost {
  enterTslFnMaterialize(): void;
  leaveTslFnMaterialize(): void;
}

/** Graph expression produced when a deferred `Fn` call is materialized. */
export interface ShaderTslFnResolved {
  readonly nodeId: ShaderNodeId;
}

/** Deferred {@link shaderTslFn} call — the body runs when the result is materialized. */
export class ShaderTslFnCallResult {
  #resolved?: ShaderTslFnResolved;
  #evaluating = false;

  constructor(
    private readonly builder: ShaderTslFnHost,
    private readonly evaluate: () => ShaderTslFnResolved,
    private readonly runSideEffects?: () => void,
  ) {}

  /** Node index after the call body is materialized. */
  get nodeId(): ShaderNodeId {
    return this.materialize().nodeId;
  }

  /** Whether this pending call belongs to `builder`. */
  ownedBy(builder: ShaderTslFnHost): boolean {
    return this.builder === builder;
  }

  /** Runs the `Fn` body for side effects without contributing a graph node. */
  runBodyForDiagnostics(): void {
    this.runSideEffects?.();
  }

  materialize(): ShaderTslFnResolved {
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
