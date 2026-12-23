import { NodeMaterialBuilder, ShaderStructType } from "@fourjs/materials";

const fields = { tint: "vec3", weight: "float", id: "uint" };
const colors = [
  [0.125, 0.25, 0.375],
  [0.25, 0.375, 0.125],
  [0.375, 0.125, 0.25],
  [0.5, 0.25, 0.125],
];

export function structGraph() {
  const b = new NodeMaterialBuilder();
  const type = new ShaderStructType(fields);
  const records = colors.map((tint, i) => {
    const weight = (i + 1) / 16,
      id = 3 + i;
    return type.create(b, i % 2 ? [tint, weight, id] : { tint, weight, id });
  });
  const index = b
    .uv()
    .swizzle("x")
    .multiply(4)
    .floor()
    .add(b.uniform("phase", "float"))
    .mod(4);
  const value = type.element(b, records, b.packed("toUint", index));
  const original = value.get("tint");
  value.assign("tint", original.add(value.get("weight")));
  const next = value.get("tint");
  b.output.color = b.vec4(
    original.swizzle("x"),
    next.swizzle("y"),
    next.swizzle("z"),
    b.packed("uintToFloat", value.get("id")).divide(8),
  );
  return b.build();
}

// Compare with recorded r187 device storage, including every mat3 padding word.
export async function compareStructPacking(recorded) {
  const r187 = recorded.inOrder("packed records");
  const fields = {
    prefix: "int",
    basis: "mat3",
    axis: "vec3",
    scale: "float",
    key: "uint",
  };
  const layout = new ShaderStructType(fields);
  const records = [0, 1, 2].map((i) => ({
    prefix: -2147483648 + i,
    basis: Array.from({ length: 9 }, (_, k) => (k + 1 + i * 8) / 16),
    axis: [i + 0.25, i + 0.5, i + 0.75],
    scale: -i - 0.125,
    key: 4294967295 - i,
  }));
  const expected = r187("storage");
  return {
    actual: [...new Uint32Array(layout.pack(records))],
    expected: expected.words,
    stride: layout.byteStride,
    referenceStride: expected.stride,
  };
}
