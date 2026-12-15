import { expect, it } from "vitest";
import * as T from "three";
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

it("matches r187 packed edits, copies and decoded UV transforms", () => {
  const data = Float32Array.of(1, 2, 3, 4, 5, 6, 7, 8);
  const a = new BufferAttribute(data.slice(), 4),
    b = new T.BufferAttribute(data.slice(), 4);
  a.setComponent(0, 0, -1);
  b.setX(0, -1);
  a.setComponent(0, 1, 0.4);
  b.setY(0, 0.4);
  a.setComponent(0, 2, 1.9);
  b.setZ(0, 1.9);
  a.setComponent(0, 3, -4);
  b.setW(0, -4);
  expect(a.array).toEqual(b.array);
  setAttributeElement(a, 1, 4, 3);
  b.setXY(1, 4, 3);
  expect(a.array).toEqual(b.array);
  setAttributeElement(a, 0, 0.4, 9, -0.8);
  b.setXYZ(0, 0.4, 9, -0.8);
  expect(a.array).toEqual(b.array);
  const clone = a.clone(),
    ref = new T.BufferAttribute(new Float32Array(0), 1);
  ref.copy(b);
  a.array.set(data);
  b.copyArray(data);
  a.array.set([8, 7], 2);
  b.set([8, 7], 2);
  expect(a.array).toEqual(b.array);
  expect(clone.array).toEqual(ref.array);
  expect(clone.itemSize).toBe(ref.itemSize);
  const uv = new BufferAttribute(a.array, 2),
    other = new T.BufferAttribute(b.array, 2);
  const m = new Matrix3().setUvTransform(0.3, 0.1, 2, 1, -0.25, 0.1, 0.3);
  transformAttribute(uv, m);
  other.applyMatrix3(new T.Matrix3().fromArray(m.elements));
  expect(uv.array).toEqual(other.array);
});

it("encodes r187 binary16 writes at every width and preserves untouched components", () => {
  const a = new Float16BufferAttribute(new Uint16Array(12), 4);
  const b = new T.Float16BufferAttribute(new Uint16Array(12), 4);
  a.setX(0, 0.333);
  b.setX(0, 0.333);
  a.setY(0, -4.7);
  b.setY(0, -4.7);
  a.setZ(0, 0.00002);
  b.setZ(0, 0.00002);
  a.setW(0, 32768);
  b.setW(0, 32768);
  expect(a.getZ(0)).toBe(b.getZ(0));
  a.setXY(1, -0.25, 1.7);
  b.setXY(1, -0.25, 1.7);
  a.setXYZ(2, 2, 4, -8.1);
  b.setXYZ(2, 2, 4, -8.1);
  expect(a.array).toEqual(b.array);
  a.setXYZW(1, -0, 9, 0.125, 1024.67);
  b.setXYZW(1, -0, 9, 0.125, 1024.67);
  expect(a.array).toEqual(b.array);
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
  const stream = new InterleavedStream(data.slice(), 5),
    ref = new T.InterleavedBuffer(data.slice(), 5);
  const a = stream.field(1, 4),
    b = new T.InterleavedBufferAttribute(ref, 4, 1);
  a.setComponent(0, 1, -2);
  b.setComponent(0, 1, -2);
  a.setComponent(0, 0, 9);
  b.setX(0, 9);
  a.setComponent(0, 2, 3.75);
  b.setZ(0, 3.75);
  a.setComponent(0, 3, -0.6);
  b.setW(0, -0.6);
  expect([a.getComponent(0, 0), a.getY(0), a.getZ(0), a.getW(0)]).toEqual([
    b.getComponent(0, 0),
    b.getY(0),
    b.getZ(0),
    b.getW(0),
  ]);
  setAttributeElement(a, 0, 8, 3);
  b.setXY(0, 8, 3);
  setAttributeElement(a, 1, 1, 4, 0.1);
  b.setXYZ(1, 1, 4, 0.1);
  setAttributeElement(a, 2, 1, -1, 4, 3);
  b.setXYZW(2, 1, -1, 4, 3);
  expect(stream.array).toEqual(ref.array);
  const clone = stream.clone(),
    copy = new T.InterleavedBuffer(new Float32Array(0), 1);
  copy.copy(ref);
  const detached = b.clone({});
  stream.copyRecord(2, stream, 1);
  ref.copyAt(2, ref, 1);
  stream.array.set([88, 7], 0);
  stream.markDirty(0, 1);
  ref.set([88, 7], 0);
  expect(stream.array).toEqual(ref.array);
  expect(clone.array).toEqual(copy.array);
  expect(clone.field(1, 4).getX(0)).toBe(detached.getX(0));
  const m = new Matrix4().makeScale(2, -3, 0.25).setPosition(-1, 0.5, 2);
  const matrix = new T.Matrix4().fromArray(m.elements);
  transformAttribute(a, m);
  b.applyMatrix4(matrix);
  expect(stream.array).toEqual(ref.array);
  transformAttribute(a, new Matrix3().getNormalMatrix(m), "normal");
  b.applyNormalMatrix(new T.Matrix3().getNormalMatrix(matrix));
  expect(stream.array).toEqual(ref.array);
  transformAttribute(a, m, "direction");
  b.transformDirection(matrix);
  expect(stream.array).toEqual(ref.array);
});

it("maps dirty interleaved records into packed scalar ranges at each divisor", () => {
  const attr = new BufferAttribute(new Float32Array(12), 4),
    ref = new T.BufferAttribute(new Float32Array(12), 4);
  markAttributeRangesDirty(attr, [
    { start: 2, count: 3 },
    { start: 8, count: 2 },
  ]);
  ref.addUpdateRange(2, 3);
  ref.addUpdateRange(8, 2);
  expect(attr.uploadRangesSince(0)).toEqual(ref.updateRanges);
  ref.clearUpdateRanges();
  expect(attr.uploadRangesSince(attr.version) ?? []).toEqual(ref.updateRanges);
  const stream = new InterleavedStream(new Float32Array(15), 5, "instance", 2);
  const source = new T.InstancedInterleavedBuffer(new Float32Array(15), 5, 2);
  const field = stream.field(1, 3);
  const version = field.version;
  stream.array[6] = 5;
  stream.markDirty(1, 1);
  source.array[6] = 5;
  source.addUpdateRange(5, 5);
  const [{ start, count }] = source.updateRanges;
  const factor = (source.meshPerAttribute * field.itemSize) / source.stride;
  expect(field.uploadRangesSince(version)).toEqual([
    { start: start * factor, count: count * factor },
  ]);
  expect(field.getX(2)).toBe(source.array[6]);
  expect(field.getX(3)).toBe(source.array[6]);
  source.clearUpdateRanges();
  expect(field.uploadRangesSince(field.version) ?? []).toEqual(
    source.updateRanges,
  );
  stream.markDirty(2, 1);
  expect(field.uploadRangesSince(version)).toBeUndefined();
  stream.markDirty();
  expect(field.uploadRangesSince).toBeUndefined();
});

it("imports packed and strided r187 copies with instance repeats and independent storage", () => {
  const data = { attributes: {}, interleavedBuffers: {}, arrayBuffers: {} };
  const points = new T.BufferAttribute(new Float32Array(9), 3);
  data.attributes.position = points.toJSON();
  const src = new T.InstancedBufferAttribute(
    Float32Array.of(2, 4),
    1,
    false,
    3,
  );
  const packed = new T.InstancedBufferAttribute(new Float32Array(0), 1);
  packed.copy(src);
  src.setX(0, 44);
  data.attributes.size = packed.toJSON();
  const stream = new T.InstancedInterleavedBuffer(
    Float32Array.of(0, 3, 2, 0, 9, 8),
    3,
    2,
  );
  const temp = new T.InstancedInterleavedBuffer(new Float32Array(), 1);
  temp.copy(stream);
  const saved = temp.clone({});
  expect(saved.array).toEqual(temp.array);
  stream.array.fill(0);
  const field = new T.InterleavedBufferAttribute(temp, 2, 1);
  data.interleavedBuffers[temp.uuid] = temp.toJSON(data);
  data.attributes.offset = field.toJSON(data);
  const ordinary = new T.InterleavedBuffer(
    Float32Array.of(99, 1, 88, 2, 77, 3),
    2,
  );
  const values = ordinary.clone({});
  data.interleavedBuffers[ordinary.uuid] = ordinary.toJSON(data);
  data.attributes.factor = new T.InterleavedBufferAttribute(
    ordinary,
    1,
    1,
  ).toJSON(data);
  const { geometry } = parseThreeBufferGeometry({ data });
  try {
    expect(geometry.getAttribute("size").array).toEqual(
      Float32Array.of(2, 2, 2, 4, 4, 4),
    );
    expect(geometry.getAttribute("offset").array).toEqual(
      Float32Array.of(3, 2, 3, 2, 9, 8, 9, 8),
    );
    expect(geometry.getAttribute("factor").array).toEqual(
      values.array.filter((_, i) => i % 2 === 1),
    );
  } finally {
    geometry.dispose();
  }
});
