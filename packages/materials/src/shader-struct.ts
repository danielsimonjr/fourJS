import {
  ShaderExpression,
  type ShaderGraphBuilder,
  type ShaderOperand,
} from "./node-material-builder.js";
import { isShaderTslFnCallResult } from "./shader-tsl-fn-call.js";
import {
  isShaderIntegerType,
  SHADER_VALUE_COMPONENTS,
  type ShaderValueType,
} from "./shader-graph.js";

interface Member<F extends string> {
  readonly name: F;
  readonly type: ShaderValueType;
  readonly byteOffset: number;
}

/** A typed shader record. Member offsets and array strides follow WGSL storage layout. */
export class ShaderStructType<F extends string> {
  readonly members: readonly Member<F>[];
  readonly byteStride: number;

  constructor(fields: Readonly<Record<F, ShaderValueType>>) {
    let offset = 0,
      alignment = 1;
    const members = (Object.keys(fields) as F[]).map((name) => {
      const type = fields[name];
      if (!Object.hasOwn(SHADER_VALUE_COMPONENTS, type))
        throw new RangeError("Unknown shader struct field type: " + type);
      const width = SHADER_VALUE_COMPONENTS[type];
      const align = type === "mat2" ? 2 : Math.min(4, width === 3 ? 4 : width);
      alignment = Math.max(alignment, align);
      offset = Math.ceil(offset / align) * align;
      const member = Object.freeze({ name, type, byteOffset: 4 * offset });
      offset += type === "mat3" ? 12 : width;
      return member;
    });
    if (!members.length) throw new RangeError("A shader struct needs a field.");
    this.members = Object.freeze(members);
    this.byteStride = 4 * Math.ceil(offset / alignment) * alignment;
  }

  /** Initialize all fields by name or declaration order. */
  create(
    builder: ShaderGraphBuilder,
    values: Readonly<Record<F, ShaderOperand>> | readonly ShaderOperand[],
  ): ShaderStructValue<F> {
    const fields = new Map<F, ShaderExpression>();
    if (Object.keys(values).length !== this.members.length)
      throw new RangeError(
        "Shader struct initializer has the wrong field count.",
      );
    for (const [index, { name, type }] of this.members.entries()) {
      const key = Array.isArray(values) ? index : name;
      if (!Object.hasOwn(values, key))
        throw new RangeError("Missing shader struct field: " + name);
      const value = (values as Record<string, ShaderOperand>)[String(key)];
      fields.set(name, fieldExpression(builder, type, value));
    }
    return new ShaderStructValue(this, builder, fields);
  }

  /** Read a complete record from a fixed table using a runtime shader index. */
  element(
    builder: ShaderGraphBuilder,
    records: readonly ShaderStructValue<F>[],
    index: ShaderOperand,
  ): ShaderStructValue<F> {
    if (!records.length || records.some((record) => record.type !== this))
      throw new RangeError(
        "Shader struct array needs records of its declared type.",
      );
    const at = builder.expression(index);
    return this.create(
      builder,
      this.members.map(({ name }) =>
        builder.arrayElement(
          records.map((record) => record.get(name)),
          at,
        ),
      ),
    );
  }

  /** Pack numeric records into a storage-buffer upload, preserving integer bits and matrix column padding. */
  pack(
    records: readonly Readonly<Record<F, number | ArrayLike<number>>>[],
  ): ArrayBuffer {
    const buffer = new ArrayBuffer(records.length * this.byteStride);
    const floats = new Float32Array(buffer),
      ints = new Int32Array(buffer),
      uints = new Uint32Array(buffer);
    for (const [index, record] of records.entries()) {
      for (const { name, type, byteOffset } of this.members) {
        const raw: number | ArrayLike<number> = record[name];
        const data: ArrayLike<number> = typeof raw === "number" ? [raw] : raw;
        if (data?.length !== SHADER_VALUE_COMPONENTS[type])
          throw new RangeError("Shader struct field width mismatch: " + name);
        const dest = type.startsWith("i")
          ? ints
          : type.startsWith("u")
            ? uints
            : floats;
        const base = (index * this.byteStride + byteOffset) / 4;
        for (let i = 0; i < data.length; i++) {
          const value = data[i];
          if (
            !Number.isFinite(value) ||
            (dest !== floats &&
              (!Number.isInteger(value) ||
                value < (dest === ints ? -2147483648 : 0) ||
                value > (dest === ints ? 2147483647 : 4294967295)))
          )
            throw new RangeError(
              "Invalid numeric shader struct field: " + name,
            );
          dest[base + i + (type === "mat3" ? Math.floor(i / 3) : 0)] = value;
        }
      }
    }
    return buffer;
  }
}

function fieldExpression(
  builder: ShaderGraphBuilder,
  type: ShaderValueType,
  value: ShaderOperand,
): ShaderExpression {
  const expr =
    value instanceof ShaderExpression
      ? value
      : isShaderTslFnCallResult(value)
        ? builder.expression(value)
        : isShaderIntegerType(type)
          ? builder.constant(value, { type })
          : type === "mat2"
            ? builder.mat2(value)
            : builder.expression(value);
  if (builder.typeOf(expr) !== type)
    throw new RangeError("Shader struct field requires " + type);
  return expr;
}

/** Shader record with typed reads and sequential assignments. Earlier reads retain their original value. */
export class ShaderStructValue<F extends string> {
  readonly #builder: ShaderGraphBuilder;
  readonly #fields: Map<F, ShaderExpression>;
  readonly type: ShaderStructType<F>;

  /**
   * Initializes a record with validated field expressions.
   * @internal
   */
  constructor(
    type: ShaderStructType<F>,
    builder: ShaderGraphBuilder,
    fields: Map<F, ShaderExpression>,
  ) {
    this.type = type;
    this.#builder = builder;
    this.#fields = fields;
  }

  /** Read the current value of a field. */
  get(name: F): ShaderExpression {
    const value = this.#fields.get(name);
    if (!value) throw new RangeError("Unknown shader struct field: " + name);
    return value;
  }

  /** Replace a field. Returns the assigned shader expression. */
  assign(name: F, value: ShaderOperand): ShaderExpression {
    const type = this.#builder.typeOf(this.get(name));
    const expr = fieldExpression(this.#builder, type, value);
    this.#fields.set(name, expr);
    return expr;
  }
}
