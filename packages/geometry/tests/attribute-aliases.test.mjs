import { expect, it } from "vitest";
import { BufferAttribute, Float16BufferAttribute } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

for (const ArrayType of [
  Int8Array,
  Int16Array,
  Int32Array,
  Uint8Array,
  Uint16Array,
  Uint32Array,
  Float32Array,
]) {
  it(
    "reads and writes packed " + ArrayType.name + " components like r187",
    () => {
      for (const normalized of [false, true]) {
        const source = ArrayType.of(0, 1, -1, 127);
        const actual = new BufferAttribute(source, 2, normalized);
        const r187 = reference(`${ArrayType.name} normalized=${normalized}`);
        expect(actual.count).toBe(r187.count);
        expect(actual.getX(1)).toBe(r187.before[0]);
        expect(actual.getY(1)).toBe(r187.before[1]);
        const x = normalized ? 0.375 : 21;
        actual.setComponent(0, 0, x).setComponent(0, 1, 1);
        expect(actual.array).toEqual(r187.array);
        expect(actual.getX(0)).toBe(r187.x);
      }
    },
  );
}
it("preserves binary16 signs, subnormals and finite extrema", () => {
  const actual = new Float16BufferAttribute([0, 0, 0, 0], 4);
  actual.setXYZW(0, -0, 2 ** -24, 0.5, -65504);
  // three r187 Float16BufferAttribute
  expect(actual.array).toEqual(Uint16Array.of(0x8000, 1, 0x3800, 0xfbff));
  expect(actual.getX(0)).toBe(-0);
  expect(actual.getY(0)).toBe(2 ** -24);
  expect(actual.getW(0)).toBe(-65504);
});
it("requires explicit clamping before upload", () => {
  const clamped = Uint8ClampedArray.of(-1, 1.5, 300);
  expect(() => new BufferAttribute(clamped, 3)).toThrow(TypeError);
  const actual = new BufferAttribute(Uint8Array.from(clamped), 3);
  // three r187 Uint8ClampedBufferAttribute
  expect([actual.getX(0), actual.getY(0), actual.getZ(0)]).toEqual([0, 2, 255]);
});
