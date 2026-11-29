import { createGltfLoader } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import {
  Group,
  PerspectiveCamera,
  OrthographicCamera,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { exportMeshSceneGlb, instantiateGltf } from "fourJS";
import { validateBytes } from "gltf-validator";
import { expect, it } from "vitest";

async function validate(bytes: ArrayBuffer) {
  const { issues } = await validateBytes(new Uint8Array(bytes));
  expect(issues.numErrors, JSON.stringify(issues.messages)).toBe(0);
  expect(issues.numWarnings, JSON.stringify(issues.messages)).toBe(0);
}

it("writes a JSON-only camera GLB with automatic aspect and infinite far", async () => {
  const camera = new PerspectiveCamera({
    near: 0.25,
    far: Infinity,
    fieldOfView: 0.75,
  });
  camera.name = "wide";
  const bytes = exportMeshSceneGlb(camera, { cameras: true });
  await validate(bytes);
  expect(20 + new DataView(bytes).getUint32(12, true)).toBe(bytes.byteLength);
  const asset = await createGltfLoader().load(
    new Response(bytes),
    "camera.glb",
  );
  expect(asset.cameras).toHaveLength(1);
  const restored = instantiateGltf(asset).nodes[0];
  expect(restored).toBeInstanceOf(PerspectiveCamera);
  expect(restored).toMatchObject({
    name: "wide",
    near: 0.25,
    far: Infinity,
    fieldOfView: 0.75,
    autoAspect: true,
  });
  asset.dispose();
});

it("round-trips both authored lens types in a mesh hierarchy", async () => {
  const root = new Group();
  root.position.set(1, 2, 3);
  const geometry = new BufferGeometry({
    positions: new Float32Array([0, 0, 0]),
    mode: "points",
  });
  const material = new StandardMaterial({ roughness: 0.37 });
  const mesh = new Mesh(geometry, material);
  mesh.position.set(5, 0, 0);
  const perspective = new PerspectiveCamera({
    fieldOfView: 1.3,
    aspect: 1.5,
    autoAspect: false,
    near: 0.2,
    far: 150,
  });
  const orthographic = new OrthographicCamera({
    left: -4,
    right: 4,
    bottom: -2,
    top: 2,
    near: 0,
    far: 50,
  });
  orthographic.position.set(0, 2, 0);
  root.add(mesh, perspective);
  mesh.add(orthographic);
  const bytes = exportMeshSceneGlb(root, { materials: true, cameras: true });
  await validate(bytes);
  const asset = await createGltfLoader().load(new Response(bytes), "rig.glb");
  const { nodes } = instantiateGltf(asset);
  expect(nodes[1]).toBeInstanceOf(Mesh);
  expect(nodes[2]).toMatchObject({
    near: 0.2,
    far: 150,
    aspect: 1.5,
    autoAspect: false,
    fieldOfView: 1.3,
  });
  expect(nodes[3]).toBeInstanceOf(OrthographicCamera);
  expect(nodes[3]).toMatchObject({
    left: -4,
    right: 4,
    bottom: -2,
    top: 2,
    near: 0,
    far: 50,
  });
  expect(nodes[3].parent).toBe(nodes[1]);
  resolveWorldTransforms(nodes[0]);
  expect([...nodes[3].transform.worldMatrix.elements.slice(12, 15)]).toEqual([
    6, 4, 3,
  ]);
  asset.dispose();
  geometry.dispose();
  material.dispose();
});
