import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import {
  Bone,
  Group,
  MorphWeights,
  Skeleton,
  ScreenCamera,
  OrthographicCamera,
  PerspectiveCamera,
} from "@fourjs/scene";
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
  const m = new StandardMaterial({
    emissive: [0, 3, 0],
    ior: 1.8,
    clearcoat: 0.7,
    clearcoatRoughness: 0.25,
  });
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
          KHR_materials_clearcoat: {
            clearcoatFactor: 0.7,
            clearcoatRoughnessFactor: 0.25,
          },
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

it("rejects unrepresentable lens offsets and leaves camera export optional", () => {
  const ortho = new OrthographicCamera({
    left: 0,
    right: 2,
    bottom: -1,
    top: 1,
  });
  expect(() => exportMeshSceneGlb(ortho, { cameras: true })).toThrow(
    /centered/,
  );
  expect(() => exportMeshSceneGlb(ortho)).not.toThrow();
  const camera = new PerspectiveCamera();
  camera.setViewOffset(100, 100, 10, 0, 50, 50);
  expect(() => exportMeshSceneGlb(camera, { cameras: true })).toThrow(
    /view offset/,
  );
  camera.clearViewOffset();
  expect(() => exportMeshSceneGlb(camera, { cameras: true })).not.toThrow();
});

it("preserves camera scale semantics within the exported subtree", () => {
  const parent = new Group(),
    camera = new PerspectiveCamera();
  parent.add(camera);
  parent.transform.scale.set(2, 1, 1);
  expect(() => exportMeshSceneGlb(parent, { cameras: true })).toThrow(/scale/);
  expect(() => exportMeshSceneGlb(camera, { cameras: true })).not.toThrow();
  camera.ignoreViewScale = true;
  expect(() => exportMeshSceneGlb(parent, { cameras: true })).not.toThrow();
  expect(() =>
    exportMeshSceneGlb(new ScreenCamera(), { cameras: true }),
  ).toThrow(/perspective or orthographic/);
});
