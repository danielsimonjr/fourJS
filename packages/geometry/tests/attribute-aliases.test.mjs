import * as T from "three";
import { expect, it } from "vitest";
import { BufferAttribute, Float16BufferAttribute } from "../src/index.js";

for (const [ArrayType, Reference] of [
  [Int8Array, T.Int8BufferAttribute],
  [Int16Array, T.Int16BufferAttribute],
  [Int32Array, T.Int32BufferAttribute],
  [Uint8Array, T.Uint8BufferAttribute],
  [Uint16Array, T.Uint16BufferAttribute],
  [Uint32Array, T.Uint32BufferAttribute],
  [Float32Array, T.Float32BufferAttribute],
]) {
  it(
    "reads and writes packed " + ArrayType.name + " components like r187",
    () => {
      for (const normalized of [false, true]) {
        const source = ArrayType.of(0, 1, -1, 127);
        const actual = new BufferAttribute(source.slice(), 2, normalized);
        const reference = new Reference(source, 2, normalized);
        expect(actual.count).toBe(reference.count);
        expect(actual.getX(1)).toBe(reference.getX(1));
        expect(actual.getY(1)).toBe(reference.getY(1));
        const x = normalized ? 0.375 : 21;
        actual.setComponent(0, 0, x).setComponent(0, 1, 1);
        reference.setXY(0, x, 1);
        expect(actual.array).toEqual(reference.array);
        expect(actual.getX(0)).toBe(reference.getX(0));
      }
    },
  );
}
it("preserves binary16 signs, subnormals and finite extrema", () => {
  const actual = new Float16BufferAttribute([0, 0, 0, 0], 4);
  const reference = new T.Float16BufferAttribute([0, 0, 0, 0], 4);
  for (const a of [actual, reference]) a.setXYZW(0, -0, 2 ** -24, 0.5, -65504);
  expect(actual.array).toEqual(reference.array);
  expect(actual.getX(0)).toBe(reference.getX(0));
  expect(actual.getY(0)).toBe(reference.getY(0));
  expect(actual.getW(0)).toBe(reference.getW(0));
});
it("requires explicit clamping before upload", () => {
  const reference = new T.Uint8ClampedBufferAttribute([-1, 1.5, 300], 3);
  expect(() => new BufferAttribute(reference.array, 3)).toThrow(TypeError);
  const actual = new BufferAttribute(Uint8Array.from(reference.array), 3);
  expect([actual.getX(0), actual.getY(0), actual.getZ(0)]).toEqual([
    reference.getX(0),
    reference.getY(0),
    reference.getZ(0),
  ]);
});
