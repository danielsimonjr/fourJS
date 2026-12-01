import type {
  ShaderExpression,
  ShaderGraphBuilder,
} from "./node-material-builder.js";

/** Builds named variants of shader expressions within one material graph. */
export class ShaderSubBuilds {
  readonly #layers: string[] = [];

  constructor(readonly builder: ShaderGraphBuilder) {}

  /** Activate a named layer for one synchronous authoring operation. */
  withLayer<T>(name: string, build: () => T): T {
    if (!name) throw new RangeError("A shader sub-build needs a layer name.");
    this.#layers.push(name);
    try {
      return build();
    } finally {
      this.#layers.pop();
    }
  }

  /**
   * Construct an expression once for each participating layer and once for
   * the default. When layers overlap, the last declared match takes priority.
   */
  fragment(
    layers: readonly string[],
    build: (layer: string | undefined) => ShaderExpression,
  ): () => ShaderExpression {
    const priority = [...layers].reverse();
    const variants = new Map<string | undefined, ShaderExpression | null>();
    return () => {
      const layer = priority.find((name) => this.#layers.includes(name));
      const cached = variants.get(layer);
      if (cached === null)
        throw new RangeError("Recursive construction of a shader sub-build.");
      if (cached !== undefined) return cached;

      variants.set(layer, null);
      try {
        const expression = this.builder.own(build(layer));
        variants.set(layer, expression);
        return expression;
      } catch (error) {
        variants.delete(layer);
        throw error;
      }
    };
  }
}
