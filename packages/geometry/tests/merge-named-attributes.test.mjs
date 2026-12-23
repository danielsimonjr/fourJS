import { expect, it } from "vitest";
import {
  BufferGeometry,
  BufferAttribute,
  Float16BufferAttribute,
  InterleavedStream,
  mergeGeometries,
} from "../src/index.js";

const mesh = () => new BufferGeometry({ positions: new Float32Array(9) });
it("merges packed and interleaved normalized integer fields like r187", () => {
  const packed = new Uint8Array([1, 2, 3, 4, 5, 6]);
  const records = new Uint8Array([99, 7, 8, 99, 9, 10, 99, 11, 12]);
  const fields = [
    new BufferAttribute(packed, 2, true),
    new InterleavedStream(records, 3).field(1, 2, true),
  ];
  const result = mergeGeometries(
    fields.map((a) => mesh().setAttribute("custom", a)),
  ).getAttribute("custom");
  // three r187 mergeGeometries
  expect(result.array).toEqual(
    Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12),
  );
  expect(result.normalized).toBe(true);
  packed.fill(0);
  expect(result.array[0]).toBe(1);
});

it("retains half-float encoding and shares identical instance values across the merged draws", () => {
  const make = () =>
    mesh()
      .setAttribute(
        "temperature",
        new Float16BufferAttribute([0x3c00, 0x4000, 0x4200], 1),
      )
      .setAttribute(
        "scale",
        new BufferAttribute(new Uint8Array([1, 5]), 1, false, "instance"),
      );
  const a = make(),
    b = make(),
    merged = mergeGeometries([a, b]);
  expect([...merged.getAttribute("temperature").toFloat32()]).toEqual([
    1, 2, 3, 1, 2, 3,
  ]);
  expect(merged.getAttribute("scale").array).toEqual(new Uint8Array([1, 5]));
  b.getAttribute("scale").setComponent(0, 0, 9);
  expect(() => mergeGeometries([a, b])).toThrow(/per-instance/);
  expect(merged.getAttribute("scale").getX(0)).toBe(1);
  b.deleteAttribute("scale");
  expect(() => mergeGeometries([a, b])).toThrow(/matching named/);
});
