import type {
  ShaderExpression,
  ShaderGraphBuilder,
} from "./node-material-builder.js";

/** Synchronously constructs an expression in the current graph and fragment scope. */
export type ShaderFragmentFactory = (
  scope: ShaderFragmentScope,
) => ShaderExpression;

/** Reuses graph expressions by factory identity during shader authoring. */
export class ShaderFragmentScope {
  readonly #expressions = new WeakMap<
    ShaderFragmentFactory,
    ShaderExpression
  >();
  #active = new WeakSet<ShaderFragmentFactory>();
  #parent?: ShaderFragmentScope;

  constructor(readonly builder: ShaderGraphBuilder) {}

  /** Create an independent cache, optionally reading fragments already built by its ancestors. */
  isolate(inherit = true): ShaderFragmentScope {
    const child = new ShaderFragmentScope(this.builder);
    if (inherit) child.#parent = this;
    child.#active = this.#active;
    return child;
  }

  /** Construct the fragment on first use. A failed factory can be retried. */
  resolve(factory: ShaderFragmentFactory): ShaderExpression {
    let cached = this.#expressions.get(factory);
    for (
      let ancestor = this.#parent;
      cached === undefined && ancestor;
      ancestor = ancestor.#parent
    )
      cached = ancestor.#expressions.get(factory);
    if (cached !== undefined) return cached;
    if (this.#active.has(factory))
      throw new RangeError("Recursive shader fragment construction.");
    this.#active.add(factory);
    try {
      const expression = this.builder.own(factory(this));
      this.#expressions.set(factory, expression);
      return expression;
    } finally {
      this.#active.delete(factory);
    }
  }
}
