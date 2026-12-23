import { expect, it } from "vitest";
import {
  ShaderStructType,
  NodeMaterialBuilder,
  SHADER_VALUE_COMPONENTS,
} from "../src/index.js";
import type { ShaderValueType } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches r187 struct layouts for every pair of numeric field types", () => {
  const shapes = Object.keys(SHADER_VALUE_COMPONENTS) as ShaderValueType[];
  // StructTypeNode.getLength() for { first, scalar: "float", last } in r187
  const lengths = reference("struct lengths in 32-bit words"),
    sizes = reference("alignment and memory length");
  for (const a of shapes)
    for (const b of shapes) {
      const fields = { first: a, scalar: "float" as const, last: b };
      const layout = new ShaderStructType(fields);
      expect(layout.byteStride).toBe(4 * lengths[a][b]);
      let byteOffset = 0;
      for (const member of layout.members) {
        const [alignment, length] = sizes[member.type].map(
          (words: number) => 4 * words,
        );
        byteOffset = Math.ceil(byteOffset / alignment) * alignment;
        expect(member.byteOffset).toBe(byteOffset);
        byteOffset += length;
      }
    }
});

it("packs signed, unsigned and column-major padded matrix fields across record boundaries", () => {
  const layout = new ShaderStructType({
    basis: "mat3",
    sign: "int",
    word: "uint",
    pair: "vec2",
  });
  const data = {
    basis: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    sign: -2147483648,
    word: 4294967295,
    pair: [0.5, -0.5],
  };
  const bytes = layout.pack([data, data]);
  expect(layout.byteStride).toBe(64);
  const words = new Uint32Array(bytes),
    floats = new Float32Array(bytes);
  for (const offset of [0, 16]) {
    expect([...floats.slice(offset, offset + 12)]).toEqual([
      1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9, 0,
    ]);
    expect([...words.slice(offset + 12, offset + 14)]).toEqual([
      0x80000000, 0xffffffff,
    ]);
    expect([...floats.slice(offset + 14, offset + 16)]).toEqual([0.5, -0.5]);
  }
  for (const invalid of [
    { sign: -2147483649 },
    { sign: 2147483648 },
    { word: -1 },
    { word: 4294967296 },
    { word: 1.25 },
    { pair: [0, NaN] },
    { basis: [0] },
  ])
    expect(() => layout.pack([{ ...data, ...invalid }])).toThrow();
});

it("checks record field names, assignment types, snapshots, graph ownership and array shape", () => {
  const b = new NodeMaterialBuilder(),
    other = new NodeMaterialBuilder();
  const fields = { matrix: "mat2", n: "uint", color: "vec3" } as const;
  const type = new ShaderStructType(fields);
  const form = { matrix: [1, 2, 3, 4], n: 7, color: [0.5, 0.25, 0.125] };
  const a = type.create(b, form),
    z = type.create(b, [[4, 3, 2, 1], 19, [0.75, 0.25, 0.5]]);
  const old = a.get("color");
  expect(a.assign("color", z.get("color"))).toBe(z.get("color"));
  expect(old).not.toBe(a.get("color"));
  for (const index of [1, b.integer("int", 1), b.integer("uint", 1)]) {
    const selected = type.element(b, [a, z], index);
    expect(b.typeOf(selected.get("matrix"))).toBe("mat2");
    expect(b.typeOf(selected.get("n"))).toBe("uint");
  }
  expect(() => type.element(other, [a], 0)).toThrow(/builder/);
  expect(() => type.element(b, [], 0)).toThrow(/array/);
  expect(() =>
    type.element(b, [new ShaderStructType(fields).create(b, form)], 0),
  ).toThrow(/type/);
  expect(() => type.create(b, [])).toThrow(/count/);
  expect(() =>
    type.create(b, { ...{ extra: 1, n: 1, color: [0, 0, 0] } } as never),
  ).toThrow(/Missing/);
  expect(() => a.assign("n", b.constant(0))).toThrow(/requires uint/);
  expect(() => a.get("missing" as "n")).toThrow(/Unknown/);
  expect(() => new ShaderStructType({})).toThrow(/field/);
  expect(() => new ShaderStructType({ x: "bad" as "float" })).toThrow(/type/);
});
