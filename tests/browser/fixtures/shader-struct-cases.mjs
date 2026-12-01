import {
  ArrayNode,
  AssignNode,
  ConstNode,
  StructNode,
  StructTypeNode,
  VarNode,
} from "three/webgpu";
import {
  array,
  assign,
  attributeArray,
  Const,
  float,
  Fn,
  int,
  mat3,
  struct,
  uint,
  uv,
  Var,
  vec3,
  vec4,
} from "three/tsl";
import { NodeMaterialBuilder, ShaderStructType } from "@fourjs/materials";

const fields = { tint: "vec3", weight: "float", id: "uint" };
const colors = [
  [0.125, 0.25, 0.375],
  [0.25, 0.375, 0.125],
  [0.375, 0.125, 0.25],
  [0.5, 0.25, 0.125],
];

export function structGraphs(explicit, phase) {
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
  const material = b.build();

  const reference = Fn(() => {
    const Shape = struct(fields, "SampleRecord");
    const directType = explicit
      ? new StructTypeNode(fields, "ExplicitRecord")
      : null;
    const rows = colors.map((rgb, i) => {
      const tint = vec3(...rgb),
        weight = float((i + 1) / 16),
        id = uint(3 + i);
      return explicit
        ? new StructNode(directType, { tint, weight, id })
        : i % 2
          ? Shape(tint, weight, id)
          : Shape({ tint, weight, id });
    });
    const table = explicit
      ? new ArrayNode(null, rows.length, rows)
      : array(rows);
    const index = uint(uv().x.mul(4).floor().add(phase).mod(4));
    const record = table.element(index);
    const original = Const(record.get("tint"), "originalTint");
    const copied = explicit
      ? new VarNode(original, "copiedTint").toStack()
      : Var(original, "copiedTint");
    // Materialize the indexed record before assigning a field of that local copy.
    const init = {
      tint: copied,
      weight: record.get("weight"),
      id: record.get("id"),
    };
    const local = explicit ? new StructNode(directType, init) : Shape(init);
    const target = local.get("tint");
    const updated = copied.add(local.get("weight"));
    const write = explicit
      ? new AssignNode(target, updated)
      : assign(target, updated);
    write.toStack();
    const divisor = explicit ? new ConstNode(8, "float") : float(8);
    return vec4(
      original.x,
      target.y,
      target.z,
      float(local.get("id")).div(divisor),
    );
  })();
  return { material, reference };
}

// Compare independently initialized device storage, including every mat3 padding word.
export async function compareStructPacking(reference) {
  const fields = {
    prefix: "int",
    basis: "mat3",
    axis: "vec3",
    scale: "float",
    key: "uint",
  };
  const layout = new ShaderStructType(fields);
  const type = struct(fields, "PackedRecord");
  const output = attributeArray(3, type);
  const records = [0, 1, 2].map((i) => ({
    prefix: -2147483648 + i,
    basis: Array.from({ length: 9 }, (_, k) => (k + 1 + i * 8) / 16),
    axis: [i + 0.25, i + 0.5, i + 0.75],
    scale: -i - 0.125,
    key: 4294967295 - i,
  }));
  const kernel = Fn(() => {
    for (const [i, r] of records.entries()) {
      const value = output.element(i);
      value.get("prefix").assign(int(r.prefix));
      value
        .get("basis")
        .assign(
          mat3(
            vec3(...r.basis.slice(0, 3)),
            vec3(...r.basis.slice(3, 6)),
            vec3(...r.basis.slice(6)),
          ),
        );
      value.get("axis").assign(vec3(...r.axis));
      value.get("scale").assign(float(r.scale));
      value.get("key").assign(uint(r.key));
    }
  })().compute(1, [1]);
  try {
    reference.compute(kernel);
    return {
      actual: [...new Uint32Array(layout.pack(records))],
      expected: [
        ...new Uint32Array(await reference.getArrayBufferAsync(output.value)),
      ],
      stride: layout.byteStride,
      referenceStride: type.getLength() * 4,
    };
  } finally {
    kernel.dispose();
  }
}
