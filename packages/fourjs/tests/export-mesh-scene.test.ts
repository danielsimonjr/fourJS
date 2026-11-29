import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh, Texture } from "@fourjs/render";
import { materialTextureWriter } from "../src/glb-material-textures.js";
import { Bone, Group, MorphWeights, Skeleton } from "@fourjs/scene";
import { expect, it } from "vitest";
import { exportMeshSceneGlb } from "../src/export-mesh-scene.js";

it("exports per-node morph weights and excludes skinned bind poses", () => {
  const root = new Group();
  const positions = new Float32Array(9);
  const geometry = new BufferGeometry({ positions, positions1: positions });
  const mesh = new Mesh(geometry, new StandardMaterial());
  mesh.name = "morph";
  mesh.addComponent(new MorphWeights([0.75]));
  root.add(mesh);
  const bytes = exportMeshSceneGlb(root);
  const json = new TextDecoder().decode(
    new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12, true)),
  );
  expect(JSON.parse(json)).toMatchObject({
    nodes: [{ children: [1] }, { name: "morph", weights: [0.75] }],
  });
  mesh.skeleton = new Skeleton(
    [new Bone()],
    new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  );
  expect(() => exportMeshSceneGlb(root)).toThrow(/skeleton/);
});

it("captures shared standard factors and rejects unsupported image and blending state", () => {
  const g = new BufferGeometry({ positions: new Float32Array(9) });
  const m = new StandardMaterial({ emissive: [0, 3, 0], ior: 1.8 });
  const group = new Group();
  group.add(new Mesh(g, m), new Mesh(g, m));
  const bytes = exportMeshSceneGlb(group, { materials: true });
  const data = JSON.parse(
    new TextDecoder().decode(
      new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12, true)),
    ),
  );
  expect(data).toMatchObject({
    materials: [
      {
        emissiveFactor: [0, 1, 0],
        extensions: {
          KHR_materials_ior: { ior: 1.8 },
          KHR_materials_emissive_strength: { emissiveStrength: 3 },
        },
      },
    ],
  });
  m.transparent = true;
  m.blendMode = "additive";
  expect(() => exportMeshSceneGlb(group, { materials: true })).toThrow(
    /blending/,
  );
});

it("encodes colour and data slots in their designated transfer functions and rejects unrepresentable sampling", () => {
  const pixels = Uint8Array.of(128, 128, 128, 64);
  const linear = new Texture({ width: 1, height: 1, data: pixels });
  const srgb = new Texture({
    width: 1,
    height: 1,
    data: pixels,
    colorSpace: "srgb",
  });
  const m = new StandardMaterial({
    map: linear,
    emissiveMap: linear,
    normalMap: srgb,
    metalRoughnessMap: srgb,
    occlusionMap: srgb,
  });
  m.setTextureTransform("map", { repeat: [0, -2], rotation: 0.5 });
  const write = materialTextureWriter();
  const slots = write(m);
  expect(slots.baseColorTexture?.image.data).toEqual(
    Uint8Array.of(188, 188, 188, 64),
  );
  expect(slots.normalTexture?.image.data).toEqual(
    Uint8Array.of(55, 55, 55, 64),
  );
  expect(slots.baseColorTexture?.image).toBe(slots.emissiveTexture?.image);
  expect(slots.normalTexture?.image).toBe(slots.occlusionTexture?.image);
  expect(slots.baseColorTexture?.transform?.scale[0]).toBe(0);
  m.occlusionStrength = 2;
  expect(() => write(m)).toThrow(/occlusion/);
  m.occlusionStrength = 0.5;
  m.map = new Texture({ width: 1, height: 1 });
  expect(() => write(m)).toThrow(/RGBA8/);
  linear.dispose();
  m.map = linear;
  expect(() => write(m)).toThrow(/RGBA8/);
});
