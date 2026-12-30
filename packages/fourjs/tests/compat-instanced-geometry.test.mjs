import { it, expect } from "vitest";
import { usesGeometryAttributeRate } from "@fourjs/render";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";
import * as W from "../src/compat/webgpu.js";
import * as T from "../src/compat/tsl.js";

const reference = recorded(
  new URL("../../geometry/tests/three-geometry-json.test.ts", import.meta.url),
);

it("matches the recorded r187 InstancedBufferGeometry JSON, including the editable divisor", () => {
  expect(W.InstancedBufferGeometry).toBe(F.InstancedBufferGeometry);
  const source = reference("instance divisors");
  const loaded = new F.BufferGeometryLoader().parse(source);
  expect(loaded).toBeInstanceOf(F.InstancedBufferGeometry);
  const authored = new F.InstancedBufferGeometry()
    .setAttribute(
      "position",
      new F.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
    )
    .setAttribute(
      "offset",
      new F.InstancedBufferAttribute(Uint16Array.of(2, 4), 1, false, 2),
    );
  authored.instanceCount = 3;
  for (const geometry of [authored, loaded]) {
    expect({ ...geometry.toJSON(), uuid: source.uuid }).toEqual(source);
    expect(geometry.getAttribute("offset").meshPerAttribute).toBe(2);
    expect(geometry.native.getAttribute("offset").array).toEqual(
      Uint16Array.of(2, 2, 4, 4),
    );
    expect(geometry.native.drawRange.instanceCount).toBe(3);
    geometry.instanceCount = 0;
    geometry.getAttribute("offset").setX(1, 8);
    expect(geometry.native.getAttribute("offset").array).toEqual(
      Uint16Array.of(2, 2, 8, 8),
    );
    expect(geometry.native.drawRange.instanceCount).toBe(0);
    geometry.dispose();
  }
});

it("keeps instance ordering, shared interleaved records and count across expansion, cloning and stream replacement", () => {
  const plane = new F.PlaneGeometry(2, 1);
  const geometry = new F.InstancedBufferGeometry().copy(plane);
  expect(geometry.instanceCount).toBe(Infinity);
  const fields = new F.InstancedInterleavedBuffer(
    new Float32Array([1, 2, 3, 4, 5, 6]),
    3,
    2,
  );
  geometry.setAttribute(
    "shift",
    new F.InterleavedBufferAttribute(fields, 2, 0),
  );
  geometry.setAttribute("gain", new F.InterleavedBufferAttribute(fields, 1, 2));
  geometry.setAttribute(
    "paint",
    new F.InstancedBufferAttribute(new Uint8Array([0, 255]), 1, true, 2),
  );
  geometry.setAttribute(
    "color",
    new F.Float32BufferAttribute(new Float32Array(12).fill(0.25), 3),
  );
  geometry.addGroup(0, 6);
  geometry.computeBoundingSphere();
  const fromJSON = new F.BufferGeometryLoader().parse(
    JSON.parse(JSON.stringify(geometry)),
  );
  expect(fromJSON.instanceCount).toBe(Infinity);
  expect(fromJSON.getAttribute("color").itemSize).toBe(3);
  expect(fromJSON.native.drawRange.instanceCount).toBe(Infinity);
  expect(fromJSON.groups).toEqual(geometry.groups);
  geometry.instanceCount = 3;
  expect(geometry.wireframe().drawRange.instanceCount).toBe(3);
  geometry.instanceCount = 0;
  expect(geometry.wireframe().drawRange.instanceCount).toBe(0);
  geometry.instanceCount = 3;
  expect(geometry.copy(geometry)).toBe(geometry);
  geometry.setDrawRange(0, 3);
  const copied = geometry.clone();
  const expanded = geometry.toNonIndexed();
  expect(expanded.index).toBeNull();
  expect(expanded.getAttribute("position").count).toBe(6);
  for (const clone of [copied, expanded]) {
    expect(clone.isInstancedBufferGeometry).toBe(true);
    expect(clone.instanceCount).toBe(3);
    expect(clone.getAttribute("paint").array).toEqual(Uint8Array.of(0, 255));
    const stream = clone.getAttribute("gain").data;
    expect(stream).toBe(clone.getAttribute("shift").data);
    expect(stream).not.toBe(fields);
    stream.array[2] = 12;
    stream.needsUpdate = true;
    expect(clone.native.getAttribute("gain").array).toEqual(
      Float32Array.of(12, 12, 6, 6),
    );
    expect(fields.array[2]).toBe(3);
    const before = clone.native;
    clone.deleteAttribute("shift");
    expect(clone.native).not.toBe(before);
    expect(before.disposed).toBe(true);
    expect(clone.native.drawRange.instanceCount).toBe(3);
  }
  copied.copy(plane);
  expect(copied.instanceCount).toBe(Infinity);
  expect(copied.hasAttribute("gain")).toBe(false);
  for (const g of [geometry, plane, copied, expanded, fromJSON]) g.dispose();
});

it("round trips shared instance geometry through ObjectLoader and validates authored counts before use", () => {
  const loader = new F.BufferGeometryLoader();
  const source = reference("instance divisors");
  delete source.isInstancedBufferGeometry;
  const geometry = loader.parse(source);
  const scene = new F.Scene(),
    material = new F.MeshBasicMaterial();
  const nested = new F.InstancedMesh(geometry, material, 2);
  expect(() => nested.syncResources()).toThrow(/InstancedMesh control/);
  nested.dispose();
  const first = new F.Mesh(geometry, material),
    second = first.clone();
  scene.add(first, second);
  const loaded = new F.ObjectLoader().parse(scene.toJSON());
  const [a, b] = loaded.children;
  expect(a.geometry).toBe(b.geometry);
  expect(a.geometry.instanceCount).toBe(source.instanceCount);
  expect(a.geometry.getAttribute("offset").isInstancedBufferAttribute).toBe(
    true,
  );
  for (const count of [-1, NaN, 0.5, 1_048_577, "3"]) {
    expect(() => {
      geometry.instanceCount = count;
    }).toThrow(RangeError);
    expect(() => loader.parse({ ...source, instanceCount: count })).toThrow(
      RangeError,
    );
  }
  expect(geometry.instanceCount).toBe(3);
  expect(() =>
    loader.parse({ ...source, isInstancedBufferGeometry: false }),
  ).toThrow(/instanced/);
  expect(() =>
    loader.parse({ ...source, isInstancedBufferGeometry: 1 }),
  ).toThrow(/instanced/);
  for (const mesh of [first, second, a, b]) mesh.native.dispose();
  geometry.dispose();
  material.dispose();
  a.geometry.dispose();
  a.material.dispose();
});

it("distinguishes implicit and explicit input rates and rebuilds only on position-node replacement", () => {
  const positionNode = T.positionLocal.add(T.attribute("shift", "vec3"));
  const material = new W.MeshBasicNodeMaterial({
    positionNode,
    colorNode: T.attribute("tint", "vec3", "vertex"),
  });
  const initial = material.native;
  expect(usesGeometryAttributeRate(initial, "shift")).toBe(true);
  expect(usesGeometryAttributeRate(initial, "tint")).toBe(false);
  expect(material.native).toBe(initial);
  const copy = material.clone();
  expect(copy.positionNode).toBe(positionNode);
  material.positionNode = T.float(2);
  expect(() => material.native).toThrow(/positionNode/);
  expect(initial.disposed).toBe(false);
  material.positionNode = null;
  expect(material.native).not.toBe(initial);
  expect(initial.disposed).toBe(true);
  expect(usesGeometryAttributeRate(material.native, "shift")).toBe(false);
  copy.dispose();
  material.dispose();
});
