import { createUsdLoader } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { expect, it } from "vitest";
import { instantiateUsd } from "../src/usd.js";
import { exportMeshSceneUsdz } from "../src/usdz.js";

const colors = [
  new StandardMaterial({ baseColor: [1, 0, 0, 1] }),
  new StandardMaterial({ baseColor: [0, 1, 0, 1] }),
];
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
  3,
  0,
  0,
  4,
  0,
  0,
  3,
  1,
  0,
  6,
  0,
  0,
  7,
  0,
  0,
  6,
  1,
  0,
);
async function roundtrip(mesh: Mesh<StandardMaterial | StandardMaterial[]>) {
  return instantiateUsd(
    await createUsdLoader().load(
      new Response(exportMeshSceneUsdz(mesh)),
      "groups.usdz",
    ),
  );
}

it.each([true, false])(
  "round-trips selected triangle draws, shared bindings and UVs (indexed=%s)",
  async (indexed) => {
    const g = new BufferGeometry({
      positions,
      indices: indexed ? Uint16Array.of(0, 1, 2, 8, 6, 7, 4, 5, 3) : undefined,
      uvs: Float32Array.from({ length: 18 }, (_, i) => i),
    });
    g.setDrawRange(3, 6);
    g.addGroup(0, 6, 1);
    g.addGroup(6, 3, 0);
    g.addGroup(3, 3, 1);
    g.addGroup(3, 3, 5);
    g.addGroup(8, 3, 0);
    const mesh = new Mesh(g, colors);
    const scene = await roundtrip(mesh);
    expect(scene.meshes.map((m) => Array.from(m.material.baseColor))).toEqual([
      [0, 1, 0, 1],
      [1, 0, 0, 1],
      [0, 1, 0, 1],
    ]);
    expect(scene.shaders.get(scene.meshes[0].material)).toBe(
      scene.shaders.get(scene.meshes[2].material),
    );
    const ranges = indexed
      ? [
          [8, 6, 7],
          [4, 5, 3],
        ]
      : [
          [3, 4, 5],
          [6, 7, 8],
        ];
    const expected = ranges.map((vertices) =>
      vertices.flatMap((i) => Array.from(positions.subarray(i * 3, i * 3 + 3))),
    );
    expect(scene.meshes.map((m) => Array.from(m.geometry.positions))).toEqual([
      expected[0],
      expected[1],
      expected[0],
    ]);
    expect(Array.from(scene.meshes[0].geometry.uvs!)).toEqual(
      ranges[0].flatMap((i) => [i * 2, i * 2 + 1]),
    );
    scene.dispose();
  },
);

it("uses the scalar material and restricts a draw even without active groups", async () => {
  const g = new BufferGeometry({ positions });
  g.setDrawRange(3, 4);
  g.addGroup(0, 3, 0);
  const scene = await roundtrip(new Mesh(g, colors[0]));
  expect(scene.meshes).toHaveLength(1);
  expect(Array.from(scene.meshes[0].geometry.positions)).toEqual(
    Array.from(positions.slice(9, 18)),
  );
  scene.dispose();
  g.clearGroups();
  const empty = await roundtrip(new Mesh(g, colors));
  expect(empty.meshes).toHaveLength(0);
  empty.dispose();
});

it.each(["points", "lines"] as const)(
  "round-trips grouped indexed %s attributes in selected element order",
  async (mode) => {
    const g = new BufferGeometry({
      mode,
      positions,
      indices: Uint16Array.of(2, 5, 3, 7, 4, 1),
    });
    g.setDrawRange(1, 4);
    g.addGroup(1, 2, 0);
    g.addGroup(3, 2, 1);
    const mesh = new Mesh(g, colors);
    mesh.metadata.usdWidths = Float32Array.from(
      { length: 9 },
      (_, i) => 10 + i,
    );
    mesh.metadata.usdPointIds = BigInt64Array.from(
      { length: 9 },
      (_, i) => BigInt(i) + 9007199254740993n,
    );
    const scene = await roundtrip(mesh);
    expect(scene.meshes.map((m) => Array.from(m.geometry.positions))).toEqual(
      [
        [5, 3],
        [7, 4],
      ].map((pair) =>
        pair.flatMap((i) => Array.from(positions.slice(i * 3, i * 3 + 3))),
      ),
    );
    expect(scene.meshes.map((m) => m.metadata.usdWidths)).toEqual([
      Float32Array.of(15, 13),
      Float32Array.of(17, 14),
    ]);
    if (mode === "points")
      expect(scene.meshes[1].metadata.usdPointIds).toEqual(
        BigInt64Array.of(9007199254741000n, 9007199254740997n),
      );
    scene.dispose();
  },
);
