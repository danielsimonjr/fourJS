import {
  BufferAttribute,
  BufferGeometry,
  InterleavedStream,
  type AttributeSize,
} from "@fourjs/geometry";
import type { ShaderExpression, ShaderGraphBuilder } from "@fourjs/materials";

const widths = {
  float: 1,
  vec2: 2,
  vec3: 3,
  vec4: 4,
  mat3: 9,
  mat4: 16,
} as const;
const vectors = ["float", "vec2", "vec3", "vec4"] as const;

/** Use a scalar, vector or matrix from a packed or interleaved geometry stream in a surface shader. */
export function bindShaderBufferAttribute(
  builder: ShaderGraphBuilder,
  geometry: BufferGeometry,
  name: string,
  source: BufferAttribute | InterleavedStream,
  type: keyof typeof widths = source instanceof BufferAttribute
    ? vectors[source.itemSize - 1]
    : source.stride === 9
      ? "mat3"
      : source.stride === 16
        ? "mat4"
        : vectors[source.stride - 1],
  offset = 0,
): ShaderExpression {
  if (builder.domain !== "surface")
    throw new RangeError("Buffer attribute shaders require a surface graph.");
  if (
    !BufferAttribute.acceptsName(name) ||
    !Object.hasOwn(widths, type) ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  )
    throw new RangeError("Invalid shader attribute name, type or offset.");
  if (
    geometry.disposed ||
    (source.rate === "vertex" && source.count !== geometry.vertexCount)
  )
    throw new RangeError(
      "A vertex stream requires a live geometry with a matching vertex count.",
    );
  if (source instanceof BufferAttribute) {
    if (source.itemSize !== widths[type] || offset !== 0)
      throw new RangeError(
        "Packed attribute size must match its declared shader type.",
      );
    geometry.setAttribute(name, source);
    return builder.customAttribute(
      name,
      vectors[source.itemSize - 1],
      source.rate,
    );
  }
  if (offset + widths[type] > source.stride)
    throw new RangeError("Shader attribute exceeds the interleaved record.");
  const columns = type === "mat3" ? 3 : type === "mat4" ? 4 : 1;
  const fieldNames = Array.from({ length: columns }, (_, i) =>
    columns === 1 ? name : name + "_c" + i,
  );
  if (!fieldNames.every((field) => BufferAttribute.acceptsName(field)))
    throw new RangeError(
      "Matrix attribute column names exceed the identifier limit.",
    );
  const width = (widths[type] / columns) as AttributeSize;
  const expressions = fieldNames.map((fieldName, i) => {
    const field = source.field(offset + i * width, width);
    geometry.setAttribute(fieldName, field);
    return builder.customAttribute(fieldName, vectors[width - 1], source.rate);
  });
  return columns === 1
    ? expressions[0]
    : builder.matrixFromColumns(...expressions);
}
