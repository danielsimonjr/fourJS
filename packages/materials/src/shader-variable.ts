import type {
  ShaderExpression,
  ShaderGraphBuilder,
} from "./node-material-builder.js";
import {
  isShaderIntegerType,
  SHADER_VALUE_COMPONENTS,
} from "./shader-graph.js";

/** A numeric local whose updates preserve earlier expression handles as snapshots. */
export class ShaderVariable {
  readonly #builder: ShaderGraphBuilder;
  readonly #one: ShaderExpression;
  #value: ShaderExpression;

  /** Initialize a graph local with the supplied scalar or vector expression. */
  constructor(builder: ShaderGraphBuilder, value: ShaderExpression) {
    this.#builder = builder;
    const type = builder.typeOf(value);
    if (type.startsWith("mat"))
      throw new RangeError("A shader variable requires a scalar or vector.");
    const lanes = SHADER_VALUE_COMPONENTS[type];
    this.#one = isShaderIntegerType(type)
      ? builder.integer(type, Array(lanes).fill(1))
      : builder.constant(1);
    this.#value = value;
  }

  /** Read the value produced by all preceding updates. */
  get value(): ShaderExpression {
    return this.#value;
  }

  /** Add one to every lane and return the updated value. */
  incrementBefore(): ShaderExpression {
    this.#value = this.#value.add(this.#one);
    return this.#value;
  }

  /** Subtract one from every lane and return the updated value. */
  decrementBefore(): ShaderExpression {
    this.#value = this.#value.subtract(this.#one);
    return this.#value;
  }

  /** Capture the previous first lane as a signed integer, then increment every lane. */
  increment(): ShaderExpression {
    const previous = this.#previousInteger();
    this.incrementBefore();
    return previous;
  }

  /** Capture the previous first lane as a signed integer, then decrement every lane. */
  decrement(): ShaderExpression {
    const previous = this.#previousInteger();
    this.decrementBefore();
    return previous;
  }

  #previousInteger(): ShaderExpression {
    const type = this.#builder.typeOf(this.#value);
    const scalar =
      SHADER_VALUE_COMPONENTS[type] === 1
        ? this.#value
        : this.#value.swizzle("x");
    if (type.startsWith("i")) return scalar;
    if (type.startsWith("u")) return this.#builder.bitcast(scalar, "int");
    return this.#builder.packed("toInt", scalar);
  }
}
