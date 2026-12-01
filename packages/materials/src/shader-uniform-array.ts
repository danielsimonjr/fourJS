import {
  isShaderIntegerType,
  MAX_SHADER_GRAPH_NODES,
  SHADER_VALUE_COMPONENTS,
  type ShaderValueType,
  type ShaderFloatType,
} from "./shader-graph.js";
import type {
  ShaderGraphBuilder,
  ShaderOperand,
  ShaderExpression,
} from "./node-material-builder.js";
import type { NodeMaterial } from "./node-material.js";

const FLOAT_LANES = ["float", "vec2", "vec3", "vec4"] as const;
const UINT_CAST = ["toUint", "toUvec2", "toUvec3", "toUvec4"] as const;

/** Fixed-size indexed uniform data. Bind flat components in column-major order for matrices. */
export class ShaderUniformArray {
  readonly #width: number;
  readonly #lanes: ShaderFloatType;
  readonly #integer: boolean;
  readonly name: string;
  readonly type: ShaderValueType;
  readonly count: number;

  constructor(name: string, type: ShaderValueType, count: number) {
    if (
      !Number.isSafeInteger(count) ||
      count < 1 ||
      count > MAX_SHADER_GRAPH_NODES
    )
      throw new RangeError("Invalid shader uniform array length.");
    if (
      !/^[A-Za-z][A-Za-z0-9_]*$/.test(name) ||
      name.includes("__") ||
      name.endsWith("_") ||
      (name + "_hi" + (count - 1)).length > 64
    )
      throw new RangeError("Invalid shader uniform array name.");
    if (!Object.hasOwn(SHADER_VALUE_COMPONENTS, type))
      throw new RangeError("Invalid shader uniform array type.");
    this.name = name;
    this.type = type;
    this.count = count;
    this.#width = SHADER_VALUE_COMPONENTS[type];
    this.#integer = isShaderIntegerType(type);
    this.#lanes = isShaderIntegerType(type)
      ? FLOAT_LANES[this.#width - 1]
      : type;
  }

  /** Index by a scalar float, int or uint in either shader stage. */
  element(builder: ShaderGraphBuilder, index: ShaderOperand): ShaderExpression {
    let at = builder.expression(index);
    const type = builder.typeOf(at);
    if (type === "uint" || type === "int")
      at = builder.packed(type === "uint" ? "uintToFloat" : "intToFloat", at);
    if (builder.typeOf(at) !== "float")
      throw new RangeError("Uniform array index must be scalar.");
    const read = (suffix: string) =>
      builder.arrayElement(
        Array.from({ length: this.count }, (_, i) =>
          builder.uniform(this.name + suffix + i, this.#lanes),
        ),
        at,
      );
    const low = read("_");
    if (!this.#integer) return low;
    // Every 16-bit half is exactly representable in an ordinary float uniform.
    // Reconstruct the word in the integer shader domain, including NaN bit patterns.
    const convert = UINT_CAST[this.#width - 1];
    const word = builder
      .packed(convert, read("_hi"))
      .shiftLeft(builder.integer("uint", 16))
      .bitOr(builder.packed(convert, low));
    return this.type.startsWith("i") ? builder.bitcast(word, this.type) : word;
  }

  /** Creates a uniform record for a surface material or a screen pass from tightly packed elements. */
  bindings(data: ArrayLike<number>): Record<string, number[]> {
    if (data.length !== this.count * this.#width)
      throw new RangeError(
        "Uniform array data length does not match its declaration.",
      );
    const result: Record<string, number[]> = {};
    for (let i = 0; i < this.count; i++) {
      const components = Array.from(
        { length: this.#width },
        (_, j) => data[i * this.#width + j],
      );
      if (!components.every(Number.isFinite))
        throw new RangeError("Uniform array components must be finite.");
      if (this.#integer) {
        const signed = this.type.startsWith("i");
        if (
          !components.every(
            (n) =>
              Number.isInteger(n) &&
              n >= (signed ? -2147483648 : 0) &&
              n <= (signed ? 2147483647 : 4294967295),
          )
        )
          throw new RangeError(
            "Uniform array integer component is out of range.",
          );
        result[this.name + "_hi" + i] = components.map((n) => n >>> 16);
        result[this.name + "_" + i] = components.map((n) => n & 65535);
      } else result[this.name + "_" + i] = components;
    }
    return result;
  }

  /** Replaces the array on a built material without rebuilding its graph. */
  set(material: NodeMaterial, data: ArrayLike<number>): void {
    const bindings = this.bindings(data);
    const available = new Map(
      material.reflection.uniforms.map((u) => [u.name, u.type]),
    );
    if (
      Object.keys(bindings).some((name) => available.get(name) !== this.#lanes)
    )
      throw new RangeError("Material does not declare this uniform array.");
    for (const [name, value] of Object.entries(bindings))
      material.setUniform(name, value);
  }
}
