import { expect, it } from "vitest";
import { Matrix3, Matrix4 } from "@fourjs/math";
import {
  BufferAttribute,
  Float16BufferAttribute,
  InterleavedStream,
  transformAttribute,
  setAttributeElement,
  markAttributeRangesDirty,
  parseThreeBufferGeometry,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches r187 packed edits, copies and decoded UV transforms", () => {
  const data = Float32Array.of(1, 2, 3, 4, 5, 6, 7, 8);
  const a = new BufferAttribute(data.slice(), 4);
  a.setComponent(0, 0, -1);
  a.setComponent(0, 1, 0.4);
  a.setComponent(0, 2, 1.9);
  a.setComponent(0, 3, -4);
  expect(a.array).toEqual(reference("component edits"));
  setAttributeElement(a, 1, 4, 3);
  expect(a.array).toEqual(reference("pair edit"));
  setAttributeElement(a, 0, 0.4, 9, -0.8);
  expect(a.array).toEqual(reference("triple edit"));
  const clone = a.clone();
  a.array.set(data);
  a.array.set([8, 7], 2);
  expect(a.array).toEqual(reference("array copies"));
  expect(clone.array).toEqual(reference("copied attribute"));
  expect(clone.itemSize).toBe(4);
  const uv = new BufferAttribute(a.array, 2);
  const m = new Matrix3().setUvTransform(0.3, 0.1, 2, 1, -0.25, 0.1, 0.3);
  transformAttribute(uv, m);
  expect(uv.array).toEqual(reference("transformed UVs"));
});

it("encodes r187 binary16 writes at every width and preserves untouched components", () => {
  const a = new Float16BufferAttribute(new Uint16Array(12), 4);
  a.setX(0, 0.333);
  a.setY(0, -4.7);
  a.setZ(0, 0.00002);
  a.setW(0, 32768);
  expect(a.getZ(0)).toBe(reference("binary16 Z"));
  a.setXY(1, -0.25, 1.7);
  a.setXYZ(2, 2, 4, -8.1);
  expect(a.array).toEqual(reference("binary16 edits"));
  a.setXYZW(1, -0, 9, 0.125, 1024.67);
  expect(a.array).toEqual(reference("binary16 records"));
});

it("preserves interleaved padding, aliases, copies and matrix edit results", () => {
  const data = Float32Array.of(
    99,
    0,
    1,
    2,
    3,
    98,
    4,
    5,
    6,
    7,
    97,
    8,
    9,
    10,
    11,
  );
  const stream = new InterleavedStream(data.slice(), 5);
  const a = stream.field(1, 4);
  a.setComponent(0, 1, -2);
  a.setComponent(0, 0, 9);
  a.setComponent(0, 2, 3.75);
  a.setComponent(0, 3, -0.6);
  expect([a.getComponent(0, 0), a.getY(0), a.getZ(0), a.getW(0)]).toEqual(
    reference("interleaved components"),
  );
  setAttributeElement(a, 0, 8, 3);
  setAttributeElement(a, 1, 1, 4, 0.1);
  setAttributeElement(a, 2, 1, -1, 4, 3);
  expect(stream.array).toEqual(reference("interleaved edits"));
  const clone = stream.clone();
  stream.copyRecord(2, stream, 1);
  stream.array.set([88, 7], 0);
  stream.markDirty(0, 1);
  expect(stream.array).toEqual(reference("interleaved copies"));
  expect(clone.array).toEqual(reference("cloned stream"));
  expect(clone.field(1, 4).getX(0)).toBe(reference("cloned field"));
  const m = new Matrix4().makeScale(2, -3, 0.25).setPosition(-1, 0.5, 2);
  transformAttribute(a, m);
  expect(stream.array).toEqual(reference("transformed points"));
  transformAttribute(a, new Matrix3().getNormalMatrix(m), "normal");
  expect(stream.array).toEqual(reference("transformed normals"));
  transformAttribute(a, m, "direction");
  expect(stream.array).toEqual(reference("transformed directions"));
});

it("maps dirty interleaved records into packed scalar ranges at each divisor", () => {
  // Three r187 keeps the same scalar ranges on packed attributes. For a stream
  // it keeps {start: 5, count: 5}, which spans three-component values repeated
  // twice per record: 5 * (2 * 3) / 5 = 6.
  const attr = new BufferAttribute(new Float32Array(12), 4);
  markAttributeRangesDirty(attr, [
    { start: 2, count: 3 },
    { start: 8, count: 2 },
  ]);
  expect(attr.uploadRangesSince(0)).toEqual([
    { start: 2, count: 3 },
    { start: 8, count: 2 },
  ]);
  expect(attr.uploadRangesSince(attr.version) ?? []).toEqual([]);
  const stream = new InterleavedStream(new Float32Array(15), 5, "instance", 2);
  const field = stream.field(1, 3);
  const version = field.version;
  stream.array[6] = 5;
  stream.markDirty(1, 1);
  expect(field.uploadRangesSince(version)).toEqual([{ start: 6, count: 6 }]);
  expect(field.getX(2)).toBe(5);
  expect(field.getX(3)).toBe(5);
  expect(field.uploadRangesSince(field.version) ?? []).toEqual([]);
  stream.markDirty(2, 1);
  expect(field.uploadRangesSince(version)).toBeUndefined();
  stream.markDirty();
  expect(field.uploadRangesSince).toBeUndefined();
});

it("imports packed and strided r187 copies with instance repeats and independent storage", () => {
  const data = reference("packed and strided copies");
  const { geometry } = parseThreeBufferGeometry({ data });
  try {
    expect(geometry.getAttribute("size").array).toEqual(
      Float32Array.of(2, 2, 2, 4, 4, 4),
    );
    expect(geometry.getAttribute("offset").array).toEqual(
      Float32Array.of(3, 2, 3, 2, 9, 8, 9, 8),
    );
    expect(geometry.getAttribute("factor").array).toEqual(
      Float32Array.of(1, 2, 3),
    );
  } finally {
    geometry.dispose();
  }
});
