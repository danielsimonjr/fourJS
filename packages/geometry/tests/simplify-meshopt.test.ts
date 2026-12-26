import { expect, it } from "vitest";
import {
  BufferGeometry,
  BufferAttribute,
  mergeVertices,
  simplifyGeometryByVertexCount,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

interface Streams {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  index?: Uint16Array;
}
interface Simplified {
  position: Float32Array;
  normal?: Float32Array;
  uv?: Float32Array;
  label: Uint16Array;
  index: number[];
}

it("matches r187's exact collapse order and compacted attributes for indexed and welded torus knots", async () => {
  for (const [indexed, normals, uv, remove] of [
    [true, true, true, 60],
    [false, true, true, 45],
    [true, true, false, 14],
    [true, false, true, 20],
    [true, false, false, 9999],
    [false, false, false, -2],
  ] as const) {
    const knot = reference<Streams>(indexed ? "indexed knot" : "expanded knot");
    const native = new BufferGeometry({
      positions: knot.position,
      normals: normals ? knot.normal : undefined,
      uvs: uv ? knot.uv : undefined,
      indices: knot.index,
    });
    const ids = Uint16Array.from({ length: native.vertexCount }, (_, i) =>
      indexed ? i % 13 : 0,
    );
    new BufferAttribute(ids, 1, true).attach(native, "label");
    const instance = new BufferAttribute(
      new Float32Array([1, 2]),
      1,
      false,
      "instance",
    );
    instance.attach(native, "phase");
    const original = native.positions.slice();
    const result = await simplifyGeometryByVertexCount(native, remove);
    const expected = reference<Simplified>(`remove ${remove} vertices`);
    expect(Array.from(result.indices!)).toEqual(expected.index);
    expect(result.positions).toEqual(expected.position);
    if (normals) expect(result.normals).toEqual(expected.normal);
    if (uv) expect(result.uvs).toEqual(expected.uv);
    expect(result.getAttribute("label")?.array).toEqual(expected.label);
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
  const g = new BufferGeometry({ positions });
  const uv = Uint16Array.of(0, 0, 0, 1, 0, 0);
  new BufferAttribute(uv, 1, true).attach(g, "data");
  const result = await simplifyGeometryByVertexCount(g, 0);
  const ref = reference<Pick<Simplified, "position"> & { index: Uint32Array }>(
    "negative weld bucket",
  );
  expect(result.vertexCount).toBe(3);
  expect(result.positions).toEqual(ref.position);
  expect(result.indices).toEqual(ref.index);
});

it("rejects non-finite in-place edits even on vertices that compaction would discard", async () => {
  const mesh = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0),
    indices: Uint16Array.of(0, 1, 2),
  });
  try {
    for (const [axis, value] of [NaN, Infinity, -Infinity].entries()) {
      mesh.positions[9 + axis] = value;
      await expect(simplifyGeometryByVertexCount(mesh, 0)).rejects.toThrow(
        RangeError,
      );
      expect(mesh.positions[9 + axis]).toBe(value);
      mesh.positions[9 + axis] = 0;
    }
    const restored = await simplifyGeometryByVertexCount(mesh, 0);
    expect(restored.vertexCount).toBe(3);
    restored.dispose();
  } finally {
    mesh.dispose();
  }
});
