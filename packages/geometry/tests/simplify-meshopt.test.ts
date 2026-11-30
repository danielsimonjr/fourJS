import { expect, it } from "vitest";
import * as THREE from "three";
import { SimplifyModifier } from "three/addons/modifiers/SimplifyModifier.js";
import {
  BufferGeometry,
  BufferAttribute,
  mergeVertices,
  simplifyGeometryByVertexCount,
} from "../src/index.js";

it("matches r187's exact collapse order and compacted attributes for indexed and welded torus knots", async () => {
  for (const [indexed, normals, uv, remove] of [
    [true, true, true, 60],
    [false, true, true, 45],
    [true, true, false, 14],
    [true, false, true, 20],
    [true, false, false, 9999],
    [false, false, false, -2],
  ] as const) {
    const indexedRef = new THREE.TorusKnotGeometry(1, 0.35, 24, 8);
    const ref = indexed ? indexedRef : indexedRef.toNonIndexed();
    if (!normals) ref.deleteAttribute("normal");
    if (!uv) ref.deleteAttribute("uv");
    const positions = Float32Array.from(ref.getAttribute("position").array);
    const native = new BufferGeometry({
      positions,
      normals: normals
        ? Float32Array.from(ref.getAttribute("normal").array)
        : undefined,
      uvs: uv ? Float32Array.from(ref.getAttribute("uv").array) : undefined,
      indices: ref.index ? Uint16Array.from(ref.index.array) : undefined,
    });
    const ids = Uint16Array.from({ length: native.vertexCount }, (_, i) =>
      indexed ? i % 13 : 0,
    );
    ref.setAttribute("label", new THREE.Uint16BufferAttribute(ids, 1, true));
    new BufferAttribute(ids, 1, true).attach(native, "label");
    const instance = new BufferAttribute(
      new Float32Array([1, 2]),
      1,
      false,
      "instance",
    );
    instance.attach(native, "phase");
    const original = native.positions.slice();
    const [result, expected] = await Promise.all([
      simplifyGeometryByVertexCount(native, remove),
      new SimplifyModifier().modify(ref, remove),
    ]);
    expect(Array.from(result.indices!)).toEqual(
      Array.from(expected.index!.array),
    );
    expect(result.positions).toEqual(expected.getAttribute("position").array);
    if (normals)
      expect(result.normals).toEqual(expected.getAttribute("normal").array);
    if (uv) expect(result.uvs).toEqual(expected.getAttribute("uv").array);
    expect(result.getAttribute("label")?.array).toEqual(
      expected.getAttribute("label").array,
    );
    expect(result.getAttribute("phase")?.array).toEqual(instance.array);
    expect(result.positions).not.toBe(native.positions);
    expect(native.positions).toEqual(original);
  }
});
it("preserves named seams during welding, drops unused vertices and validates its inputs", async () => {
  const source = new BufferGeometry({
    positions: Float32Array.of(
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      1,
      0,
    ),
  });
  new BufferAttribute(Uint8Array.of(1, 1, 1, 2, 1, 1), 1, true).attach(
    source,
    "tag",
  );
  new BufferAttribute(Float32Array.of(0.1, 0.1, 0.1, 0.1, 0.1, 0.1), 1).attach(
    source,
    "heat",
  );
  expect(mergeVertices(source).vertexCount).toBe(4);
  const g = await simplifyGeometryByVertexCount(source, 0);
  expect(g.vertexCount).toBe(4);
  const empty = new BufferGeometry({
    positions: new Float32Array(0),
    indices: new Uint32Array(),
  });
  expect((await simplifyGeometryByVertexCount(empty, 2)).vertexCount).toBe(0);
  const indices = new Uint32Array([0, 1, 2]);
  const indexed = new BufferGeometry({ positions: source.positions, indices });
  expect(
    (await simplifyGeometryByVertexCount(indexed, 0)).indices,
  ).toBeInstanceOf(Uint32Array);
  await expect(simplifyGeometryByVertexCount(source, NaN)).rejects.toThrow(
    RangeError,
  );
  const lines = new BufferGeometry({
    positions: new Float32Array(6),
    mode: "lines",
  });
  await expect(simplifyGeometryByVertexCount(lines, 0)).rejects.toThrow(
    /triangle/,
  );
  const pending = simplifyGeometryByVertexCount(indexed, 0);
  indexed.dispose();
  await expect(pending).rejects.toThrow(/disposed/);
  await expect(simplifyGeometryByVertexCount(indexed, 0)).rejects.toThrow(
    /live/,
  );
});

it("matches r187 weld buckets for small negative coordinates and normalized attributes", async () => {
  const positions = Float32Array.of(
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    1,
    0,
    -0.00009,
    0,
    0,
    1,
    0,
    0,
    0,
    1,
    0,
  );
  const g = new BufferGeometry({ positions }),
    t = new THREE.BufferGeometry();
  t.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const uv = Uint16Array.of(0, 0, 0, 1, 0, 0);
  t.setAttribute("data", new THREE.BufferAttribute(uv, 1, true));
  new BufferAttribute(uv, 1, true).attach(g, "data");
  const result = await simplifyGeometryByVertexCount(g, 0),
    ref = await new SimplifyModifier().modify(t, 0);
  expect(result.vertexCount).toBe(3);
  expect(result.positions).toEqual(ref.getAttribute("position").array);
  expect(result.indices).toEqual(ref.index!.array);
});
