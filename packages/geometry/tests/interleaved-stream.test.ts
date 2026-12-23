import { expect, it } from "vitest";
import { InterleavedStream } from "../src/index.js";
it("shares normalized and overlapping views, partial updates and independent clones like r187", () => {
  const a = new Int16Array([1, 2, 3, 4, 5, 6, 7, 8]),
    stream = new InterleavedStream(a, 4);
  const field = stream.field(1, 2, true),
    alias = stream.field(2, 1, true);
  field.setComponent(1, 1, 0.6);
  // three r187 InterleavedBufferAttribute
  expect(alias.getX(1)).toBe(0.5999938962981048);
  expect(a).toEqual(Int16Array.of(1, 2, 3, 4, 5, 6, 19660, 8));
  a[2] = -12000;
  stream.markDirty(0, 1);
  expect(field.getY(0)).toBeCloseTo(-12000 / 32767);
  const cloned = stream.clone();
  cloned.copyRecord(1, stream, 0);
  expect(cloned.array.subarray(4, 8)).toEqual(a.subarray(0, 4));
  expect(cloned.array).not.toEqual(a);
  expect(field.clone().array).not.toBe(field.array);
  const v = stream.version;
  stream.markDirty(0, 0);
  expect(stream.version).toBe(v);
});
it("expands instanced interleaved groups and publishes writes through a repeated instance", () => {
  const a = new Uint8Array([32, 8, 240, 150]),
    s = new InterleavedStream(a, 2, "instance", 3),
    f = s.field(0, 1, true);
  // three r187 InstancedInterleavedBuffer values, each drawn for three instances
  const [first, second] = [0.12549019607843137, 0.9411764705882353];
  expect(f.toFloat32()).toEqual(
    Float32Array.of(first, first, first, second, second, second),
  );
  f.setComponent(1, 0, 1);
  expect(a[0]).toBe(255);
  expect(Array.from(f.array)).toEqual([255, 255, 255, 240, 240, 240]);
  f.array[4] = 50;
  f.needsUpdate = true;
  expect(a[2]).toBe(50);
  expect(Array.from(f.array)).toEqual([255, 255, 255, 50, 50, 50]);
  expect(() => f.setComponent(100, 0, 1)).toThrow();
});
it("validates layouts and update ranges", () => {
  const a = new Uint8Array(4),
    s = new InterleavedStream(a, 2);
  for (const f of [
    () => new InterleavedStream(a, 0),
    () => new InterleavedStream(a, 1.5),
    () => new InterleavedStream(a, 3),
    () => new InterleavedStream(a, 2, "bad" as "vertex"),
    () => new InterleavedStream(a, 2, "vertex", 2),
    () => new InterleavedStream(a, 2, "instance", 0),
    () => new InterleavedStream(a, 2, "instance", 1.5),
    () => s.field(-1, 1),
    () => s.field(0.5, 1),
    () => s.field(0, 0 as 1),
    () => s.field(0, 1.5 as 1),
    () => s.field(0, 5 as 1),
    () => s.field(1, 2),
    () => s.markDirty(-1),
    () => s.markDirty(0, -1),
    () => s.markDirty(0, 3),
    () => s.markDirty(0.5),
    () => s.markDirty(0, 0.5),
    () => s.copyRecord(0, new InterleavedStream(a, 1), 0),
    () => s.copyRecord(-1, s, 0),
    () => s.copyRecord(2, s, 0),
    () => s.copyRecord(0.5, s, 0),
    () => s.copyRecord(0, s, -1),
    () => s.copyRecord(0, s, 2),
    () => s.copyRecord(0, s, 0.5),
  ])
    expect(f).toThrow(RangeError);
});
