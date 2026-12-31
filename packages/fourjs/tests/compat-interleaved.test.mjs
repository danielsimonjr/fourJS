import { expect, it, vi } from "vitest";
import * as F from "../src/compat/three.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(
  new URL(
    "../../geometry/tests/r187-attribute-streams.test.mjs",
    import.meta.url,
  ),
);

it("matches r187 field edits, copies and transforms while preserving padding", () => {
  const array = Float32Array.of(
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
  const data = new F.InterleavedBuffer(array, 5);
  const a = new F.InterleavedBufferAttribute(data, 4, 1);
  expect(a.array).toBe(array);
  a.setY(0, -2).setX(0, 9).setZ(0, 3.75).setW(0, -0.6);
  expect([a.getX(0), a.getY(0), a.getZ(0), a.getW(0)]).toEqual(
    reference("interleaved components"),
  );
  a.setXY(0, 8, 3).setXYZ(1, 1, 4, 0.1).setXYZW(2, 1, -1, 4, 3);
  expect(array).toEqual(reference("interleaved edits"));
  const copy = data.clone();
  data.copyAt(2, data, 1).set([88, 7], 0);
  expect(array).toEqual(reference("interleaved copies"));
  expect(copy.array).toEqual(reference("cloned stream"));
  expect(new F.InterleavedBufferAttribute(copy, 4, 1).getX(0)).toEqual(
    reference("cloned field"),
  );
  const m = new F.Matrix4().makeScale(2, -3, 0.25).setPosition(-1, 0.5, 2);
  expect(a.applyMatrix4(m)).toBe(a);
  expect(array).toEqual(reference("transformed points"));
  a.applyNormalMatrix(new F.Matrix3().getNormalMatrix(m));
  expect(array).toEqual(reference("transformed normals"));
  a.transformDirection(m);
  expect(array).toEqual(reference("transformed directions"));
  expect(a.clone()).toBeInstanceOf(F.BufferAttribute);
  expect(a.clone().array).toEqual(a.native.array);
  expect(JSON.parse(JSON.stringify(a)).array).toEqual([...a.native.array]);
});

function triangle() {
  const stream = new F.InterleavedBuffer(
    Float32Array.of(0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0, 2, 0, 1, 0, 0, 1, 3),
    6,
  ).setUsage(F.DynamicDrawUsage);
  const field = (size, offset) =>
    new F.InterleavedBufferAttribute(stream, size, offset);
  const g = new F.BufferGeometry()
    .setAttribute("position", field(3, 0))
    .setAttribute("uv", field(2, 3))
    .setAttribute("heat", field(1, 5))
    .setAttribute("height", field(1, 2))
    .setIndex([1, 2, 0]);
  g.attributes.heat.name = "temperature";
  g.attributes.heat.gpuType = 1013;
  return g;
}

it("publishes direct edits and overlapping fields to native geometry, bounds and mesh reads", () => {
  const g = triangle(),
    mesh = new F.Mesh(g);
  const { position, heat, height } = g.attributes,
    data = position.data;
  const native = g.native;
  const field = native.getAttribute("heat");
  expect(native.webglUsage.positions).toBe(F.DynamicDrawUsage);
  expect(field.webglUsage).toBe(F.DynamicDrawUsage);
  const uploaded = vi.fn();
  field.onUpload();
  new F.InterleavedBufferAttribute(data, 1, 5).attach(native, "custom");
  expect(native.getAttribute("custom")).toBe(field);
  data.onUpload(uploaded);
  field.onUpload();
  expect(uploaded).toHaveBeenCalledOnce();
  height.setX(2, 4);
  expect(position.getZ(2)).toBe(4);
  expect(mesh.getVertexPosition(2, new F.Vector3()).toArray()).toEqual([
    0, 1, 4,
  ]);
  mesh.syncResources();
  expect(g.native).toBe(native);
  expect(native.positions[8]).toBe(4);
  g.computeBoundingSphere();
  expect(g.boundingSphere.center.toArray()).toEqual([0.5, 0.5, 2]);
  data.array[11] = 12;
  expect(heat.getX(1)).toBe(12);
  expect(field.getX(1)).toBe(2);
  data.addUpdateRange(11, 1);
  const version = field.version;
  heat.needsUpdate = false;
  expect(field.version).toBe(version);
  heat.needsUpdate = true;
  expect(field.getX(1)).toBe(12);
  expect(field.uploadRangesSince(version)).toEqual([{ start: 1, count: 1 }]);
  data.clearUpdateRanges();
  data.array[9] = -1;
  data.needsUpdate = true;
  expect(g.native.uvs[2]).toBe(-1);
  data.copy(new F.InterleavedBuffer(data.array, 6));
  expect(g.native).not.toBe(native);
  expect(g.native.getAttribute("heat").webglUsage).toBeUndefined();
  expect(g.native.getAttribute("heat").array).toEqual(
    Float32Array.of(1, 12, 3),
  );
  g.dispose();
  mesh.material.dispose();
});

it("keeps a single independent buffer through copies, geometry JSON and object JSON", () => {
  const g = triangle();
  const data = g.toJSON().data;
  expect(Object.keys(data.arrayBuffers)).toHaveLength(1);
  expect(Object.keys(data.interleavedBuffers)).toHaveLength(1);
  const mesh = new F.Mesh(g);
  const restored = new F.ObjectLoader().parse(
    JSON.parse(JSON.stringify(mesh.toJSON())),
  );
  for (const saved of [
    g.clone(),
    new F.BufferGeometryLoader().parse({ data }),
    restored.geometry,
  ]) {
    const { position, heat, uv } = saved.attributes;
    expect(position.data).toBe(uv.data);
    expect(heat.data).toBe(position.data);
    expect(heat.data).not.toBe(g.attributes.heat.data);
    expect(heat.array).not.toBe(g.attributes.heat.array);
    expect(heat.name).toBe("temperature");
    expect(heat.gpuType).toBe(1013);
    expect(heat.data.usage).toBe(F.DynamicDrawUsage);
    position.setX(0, 4);
    expect(saved.native.positions[0]).toBe(4);
    expect(g.native.positions[0]).toBe(0);
    heat.setX(1, 10);
    expect(saved.native.getAttribute("heat").getX(1)).toBe(10);
    saved.dispose();
  }
  const expanded = g.toNonIndexed();
  expect(expanded.attributes.position).toBeInstanceOf(F.BufferAttribute);
  expect(expanded.attributes.heat.array).toEqual(Float32Array.of(2, 3, 1));
  expect(expanded.native.uvs).toEqual(Float32Array.of(1, 0, 0, 1, 0, 0));
  expanded.dispose();
  g.dispose();
  mesh.material.dispose();
  restored.material.dispose();
});

it("reimports recorded r187 repeated instance fields without baking their divisors", () => {
  const data = reference("packed and strided copies");
  const g = new F.BufferGeometryLoader().parse({ data });
  const { offset, factor } = g.attributes;
  expect(offset.data).toBeInstanceOf(F.InstancedInterleavedBuffer);
  expect(offset.data.meshPerAttribute).toBe(2);
  expect(offset.count).toBe(2);
  expect(offset.native.array).toEqual(Float32Array.of(3, 2, 3, 2, 9, 8, 9, 8));
  expect(offset.clone()).toBeInstanceOf(F.InstancedBufferAttribute);
  expect(factor.native.array).toEqual(Float32Array.of(1, 2, 3));
  const saved = g.toJSON().data;
  expect(saved.interleavedBuffers[saved.attributes.offset.data]).toMatchObject({
    isInstancedInterleavedBuffer: true,
    meshPerAttribute: 2,
    stride: 3,
    usage: 35044,
  });
  const cloned = g.toNonIndexed().clone();
  const stream = cloned.attributes.offset;
  expect(stream.data.meshPerAttribute).toBe(2);
  stream.setXY(0, 5, 6);
  expect(cloned.native.getAttribute("offset").array).toEqual(
    Float32Array.of(5, 6, 5, 6, 9, 8, 9, 8),
  );
  expect(offset.getX(0)).toBe(3);
  cloned.dispose();
  g.dispose();
});

it("converts signed and clamped fields in shader units and serializes only authored subviews", () => {
  const bytes = Int8Array.of(9, -128, 1, 127, 2, 0, -1, -9);
  const source = new F.InterleavedBuffer(bytes.subarray(1, 5), 2);
  const a = new F.InterleavedBufferAttribute(source, 1, 0, true);
  expect([a.getX(0), a.getX(1)]).toEqual([-1, 1]);
  a.setX(1, 0.5);
  expect(bytes[3]).toBe(64);
  const tables = {};
  const layout = a.toJSON(tables);
  const storage = tables.interleavedBuffers[layout.data];
  expect(storage.usage).toBe(F.StaticDrawUsage);
  expect(
    new Int8Array(Uint32Array.from(tables.arrayBuffers[storage.buffer]).buffer),
  ).toEqual(bytes.slice(1, 5));
  const clamped = new F.InterleavedBuffer(Uint8ClampedArray.of(1, 2, 3), 3);
  const b = new F.InterleavedBufferAttribute(clamped, 1, 1, true);
  b.setX(0, 2);
  expect(b.getX(0)).toBe(1);
  expect(b.native.array).toEqual(Uint8Array.of(255));
  const c = new F.InterleavedBufferAttribute(clamped, 1, 1);
  c.setX(0, 40);
  expect(b.toJSON({})).toMatchObject({
    array: [40],
    type: "Uint8ClampedArray",
    normalized: true,
  });
  clamped.copyAt(0, new F.InterleavedBuffer(Int16Array.of(-1, 0, 300), 3), 0);
  expect(clamped.array).toEqual(Uint8ClampedArray.of(0, 0, 255));
  expect(() => clamped.copyAt(1, clamped, 0)).toThrow(/records/);
  expect(() => clamped.toJSON({})).toThrow(/32-bit/);
});

it("rejects invalid layouts, update ranges, repeated allocation and malformed JSON", () => {
  const data = new F.InterleavedBuffer(new Float32Array(4), 2);
  expect(() => new F.InterleavedBuffer(data.array, 3)).toThrow(/stride/);
  expect(() => new F.InterleavedBufferAttribute(data, 2, 1)).toThrow(/exceeds/);
  const field = new F.InterleavedBufferAttribute(data, 2, 0);
  expect(() => field.getY(2)).toThrow(/outside/);
  expect(() => field.getW(0)).toThrow(/outside/);
  expect(() => data.addUpdateRange(1, 4)).toThrow(/outside/);
  expect(() => data.setUsage(2)).toThrow(/usage/);
  const interleavedIndex = new F.InterleavedBufferAttribute(
    new F.InterleavedBuffer(Uint16Array.of(0, 1, 0, 2), 2),
    1,
    1,
  );
  expect(() => new F.BufferGeometry().setIndex(interleavedIndex)).toThrow(
    /packed/,
  );
  const other = new F.InstancedInterleavedBuffer(data.array, 2, 2 ** 28);
  expect(() => data.copy(other)).toThrow(/rates/);
  expect(() => new F.InterleavedBufferAttribute(other, 2, 0)).toThrow(/64 MiB/);
  const g = triangle(),
    json = g.toJSON();
  json.data.attributes.uv.offset = 6;
  expect(() => new F.BufferGeometryLoader().parse(json)).toThrow(/layout/);
  g.dispose();
});
