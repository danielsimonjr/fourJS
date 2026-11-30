import { expect, it } from "vitest";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createGltfLoader } from "@fourjs/assets";
import { instantiateGltf } from "../src/gltf.ts";

it("preserves per-scene application metadata and optional extensions from the r187 loader", async () => {
  const json = {
    asset: { version: "2.0" },
    scene: 1,
    scenes: [
      {
        extras: { label: "first", destinations: [1, 2] },
        extensions: { VENDOR_tour: { visits: [0] } },
      },
      {
        extras: { label: "second", destinations: [] },
        extensions: { VENDOR_tour: { visits: [1] } },
      },
      {},
    ],
    extensionsUsed: ["VENDOR_tour"],
  };
  const ref = await new GLTFLoader().parseAsync(JSON.stringify(json), "");
  const asset = await createGltfLoader().load(Response.json(json), "tour.gltf");
  const live = instantiateGltf(asset);
  for (const i of [0, 1]) {
    const { gltfExtensions, ...extras } = ref.scenes[i].userData;
    expect(live.scenes[i].metadata.gltfExtras).toEqual(extras);
    expect(live.scenes[i].metadata.gltfExtensions).toEqual(gltfExtensions);
  }
  expect(live.scenes[2].metadata).toEqual({});
  live.scene.metadata.gltfExtensions.VENDOR_tour.visits.push(7);
  live.scene.metadata.gltfExtras.destinations.push(4);
  const fresh = instantiateGltf(asset).scene;
  expect(fresh.metadata.gltfExtensions.VENDOR_tour.visits).toEqual([1]);
  expect(fresh.metadata.gltfExtras.destinations).toEqual([]);
  asset.dispose();
});
