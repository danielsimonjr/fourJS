import { createGltfLoader } from "@fourjs/assets";
import { planeGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh, Texture } from "@fourjs/render";
import { expect, it } from "vitest";
import { exportMeshSceneGlb } from "../src/export-mesh-scene.js";
import { instantiateGltf } from "../src/gltf.js";

it("round trips height fields through EXT_materials_bump and preserves the signed strength and UV transform", async () => {
  const data = Uint8Array.of(32, 70, 100, 255);
  const tex = new Texture({ width: 1, height: 1, data });
  const mesh = new Mesh(
    planeGeometry(),
    new StandardMaterial({
      normalMap: tex,
      heightMapped: true,
      normalScale: -0.75,
    }),
  );
  mesh.material.setTextureTransform("normalMap", { offset: [0.25, 0.5] });
  const bytes = exportMeshSceneGlb(mesh, { materials: true });
  const json = JSON.parse(
    new TextDecoder().decode(
      new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12, true)),
    ),
  );
  expect(json.extensionsUsed).toContain("EXT_materials_bump");
  expect(json.materials[0].normalTexture).toBeUndefined();
  expect(json.materials[0].extensions.EXT_materials_bump).toMatchObject({
    bumpFactor: -0.75,
    bumpTexture: { index: 0 },
  });
  const asset = await createGltfLoader({
    decodeTexture: () => ({ width: 1, height: 1, data }),
  }).load(new Response(bytes), "height.glb");
  const mat = instantiateGltf(asset).materials[0];
  expect(mat.heightMapped).toBe(true);
  expect(mat.normalScale).toBe(-0.75);
  expect(mat.normalMap?.colorSpace).toBe("linear");
  expect(asset.ignored).toEqual([]);
  expect(
    mat.textureTransformRows!.every(
      (v, i) => v === mesh.material.textureTransformRows![i],
    ),
  ).toBe(true);
});
