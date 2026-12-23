import { expect, it } from "vitest";
import { createGltfLoader } from "@fourjs/assets";
import { instantiateGltf } from "../src/gltf.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("preserves per-scene application metadata and optional extensions like the r187 loader", async () => {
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
  const asset = await createGltfLoader().load(Response.json(json), "tour.gltf");
  const live = instantiateGltf(asset);
  const userData = recording("scene user data");
  for (const i of [0, 1]) {
    const { gltfExtensions, ...extras } = userData[i];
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
