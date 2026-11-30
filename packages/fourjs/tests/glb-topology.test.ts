import { createGltfLoader, GltfAsset } from "@fourjs/assets";
import { BufferGeometry, type GeometryDrawMode } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { expect, it } from "vitest";
import { exportMeshSceneGlb } from "../src/export-mesh-scene.js";
import { instantiateGltf } from "../src/gltf.js";

const positions = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]);
async function read(bytes: ArrayBuffer) {
  return createGltfLoader().load(new Response(bytes), "mesh.glb");
}
it.each(["lines", "points"] as const)(
  "round trips indexed and unindexed %s through native meshes and GLB",
  async (mode) => {
    for (const indices of [undefined, new Uint16Array([3, 0, 1, 2])]) {
      const geometry = new BufferGeometry({ positions, indices, mode });
      const mesh = new Mesh(geometry, new StandardMaterial());
      const a = await read(exportMeshSceneGlb(mesh));
      const p = a.meshes[0].primitives[0];
      expect(p.mode).toBe(mode);
      expect(p.positions).toEqual(positions);
      expect(p.indices).toEqual(indices);
      const b = await read(exportMeshSceneGlb(instantiateGltf(a).scene!));
      expect(b.meshes[0].primitives[0]).toMatchObject({ mode, positions });
      expect(b.meshes[0].primitives[0].indices).toEqual(indices);
      geometry.dispose();
      mesh.material.dispose();
    }
  },
);

it.each([
  [2, "lines", [0, 1, 1, 2, 2, 3, 3, 0]],
  [3, "lines", [0, 1, 1, 2, 2, 3]],
  [5, "triangles", [0, 1, 2, 2, 1, 3]],
  [6, "triangles", [0, 1, 2, 0, 2, 3]],
] as const)(
  "exports the ordered segments or triangles of imported glTF mode %i",
  async (mode, native, expected) => {
    const data = {
      asset: { version: "2.0" },
      buffers: [
        {
          byteLength: positions.byteLength,
          uri:
            "data:application/octet-stream;base64," +
            Buffer.from(positions.buffer).toString("base64"),
        },
      ],
      bufferViews: [{ buffer: 0, byteLength: positions.byteLength }],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 4, type: "VEC3" },
      ],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode }] }],
      nodes: [{ mesh: 0 }],
      scenes: [{ nodes: [0] }],
      scene: 0,
    };
    const asset = await createGltfLoader().load(
      new Response(JSON.stringify(data)),
      "strip.gltf",
    );
    const exported = await read(
      exportMeshSceneGlb(instantiateGltf(asset).scene!),
    );
    const p = exported.meshes[0].primitives[0];
    expect(p.mode).toBe(native);
    expect(p.positions).toEqual(positions);
    expect(Array.from(p.indices!)).toEqual(expected);
  },
);

it("rejects unknown draw modes, odd line lists and invalid mutable index references", () => {
  const invalidMode = "line-strip" as GeometryDrawMode;
  expect(() => new BufferGeometry({ positions, mode: invalidMode })).toThrow(
    /draw mode/,
  );
  const indices = new Uint16Array([0, 1]);
  const geometry = new BufferGeometry({ positions, mode: "lines", indices });
  expect(() => {
    geometry.mode = invalidMode;
  }).toThrow(/draw mode/);
  expect(geometry.mode).toBe("lines");
  expect(
    () =>
      new BufferGeometry({
        positions: positions.subarray(0, 9),
        mode: "lines",
      }),
  ).toThrow(/multiple/);
  expect(
    () =>
      new BufferGeometry({
        positions,
        mode: "lines",
        indices: new Uint16Array([0]),
      }),
  ).toThrow(/multiple/);
  indices[0] = 5;
  const mesh = new Mesh(geometry, new StandardMaterial());
  expect(() => exportMeshSceneGlb(mesh)).toThrow(/indices/);
  geometry.dispose();
  mesh.material.dispose();
});

it("round trips tangent-only morphs and poses the original signed tangent before rendering", async () => {
  const xyz = Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0);
  const normals = xyz.map((_, i) => (i % 3 === 2 ? 1 : 0));
  const tangents = Float32Array.of(1, 0, 0, -1, 1, 0, 0, 1, 1, 0, 0, -1);
  const target = xyz.map((_, i) => (i % 3 === 1 ? 1 : 0));
  const geometry = new BufferGeometry({
    positions: xyz,
    normals,
    tangents,
    tangents1: target,
    extraMorphTargets: [
      { positions: xyz, tangents: target.map((v) => (v ? -v : 0)) },
    ],
  });
  const mesh = new Mesh(geometry, new StandardMaterial());
  const first = await read(exportMeshSceneGlb(mesh));
  const fromStreams = instantiateGltf(
    new GltfAsset({
      url: first.url,
      materials: first.materials,
      textures: first.textures,
      nodes: first.nodes,
      scenes: first.scenes,
      defaultScene: first.defaultScene,
      skins: first.skins,
      animations: first.animations,
      ignored: first.ignored,
      meshes: first.meshes.map((m) => ({ ...m, morphTargetCount: undefined })),
    }),
  );
  expect((fromStreams.nodes[0] as Mesh).morphTargetWeights).toEqual(
    new Float32Array(2),
  );
  const inst = instantiateGltf(first);
  const native = inst.nodes[0] as Mesh;
  expect(native.morphTargetWeights).toEqual(new Float32Array(2));
  native.morphTargetWeights![0] = 0.75;
  native.morphTargetWeights![1] = 0.25;
  expect(Array.from(native.geometry.tangents!.slice(0, 4))).toEqual([
    0, 0.5, 0, -1,
  ]);
  const again = await read(exportMeshSceneGlb(inst.scene!));
  expect(again.meshes[0].primitives[0]).toMatchObject({
    tangents,
    tangents1: target,
    extraMorphTargets: [{ tangents: target.map((v) => (v ? -v : 0)) }],
  });
  expect(again.nodes.find((n) => n.mesh !== null)?.morphWeights).toEqual(
    Float32Array.of(0.75, 0.25),
  );
});

it("round trips submitted material ranges, overlaps and partial primitive tails", async () => {
  const xyz = Float32Array.from({ length: 27 }, (_, i) =>
    i % 3 === 0 ? i / 3 : 0,
  );
  const primary = new StandardMaterial({ vertexColors: true }),
    secondary = new StandardMaterial({ vertexColors: false });
  for (const indices of [
    undefined,
    Uint16Array.of(8, 7, 6, 5, 4, 3, 2, 1, 0),
    Uint32Array.of(8, 7, 6, 5, 4, 3, 2, 1, 0),
  ]) {
    const geometry = new BufferGeometry({
      positions: xyz,
      positions1: xyz,
      colors: new Float32Array(36).fill(1),
      indices,
    });
    geometry.setDrawRange(1, 7);
    geometry.addGroup(0, 5, 1);
    geometry.addGroup(3, 5, 0);
    geometry.addGroup(3, 3, 1);
    geometry.addGroup(1, 3, 8);
    geometry.addGroup(8, 1, 0);
    const mesh = new Mesh(geometry, [primary, secondary]);
    for (const materials of [true, false]) {
      const asset = await read(exportMeshSceneGlb(mesh, { materials }));
      const primitives = asset.meshes[0].primitives;
      expect(primitives.map((p) => Array.from(p.indices!))).toEqual(
        [
          [1, 2, 3],
          [3, 4, 5],
          [3, 4, 5],
        ].map((range) => range.map((i) => indices?.[i] ?? i)),
      );
      expect(primitives.map((p) => !!p.colors)).toEqual(
        materials ? [false, true, false] : [true, true, true],
      );
      expect(primitives.map((p) => p.material)).toEqual(
        materials ? [0, 1, 0] : [null, null, null],
      );
      expect(instantiateGltf(asset).scene).toBeDefined();
      asset.dispose();
    }
    const single = await read(exportMeshSceneGlb(new Mesh(geometry, primary)));
    expect(Array.from(single.meshes[0].primitives[0].indices!)).toEqual(
      [1, 2, 3, 4, 5, 6].map((i) => indices?.[i] ?? i),
    );
    single.dispose();
    geometry.clearGroups();
    const empty = await read(exportMeshSceneGlb(mesh));
    expect(empty.meshes).toHaveLength(0);
    expect(empty.nodes).toHaveLength(1);
    empty.dispose();
  }
});
