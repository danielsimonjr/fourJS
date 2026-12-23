import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createVoxVolumeLoader } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);
const file = Uint8Array.from(
  readFileSync(new URL("./fixtures/vox/occupancy.vox", import.meta.url)),
);
it("matches each occupied and empty voxel and the upstream 3D sampler", async () => {
  const { models } = await createVoxVolumeLoader().load(
    new Response(file),
    "shape.vox",
  );
  // Single-channel volume with linear magnification and nearest minification in r187.
  const ref = recording("occupancy volume");
  const volume = models[0];
  expect(volume).toMatchObject({
    width: ref.width,
    height: ref.height,
    depth: ref.depth,
    format: "r8unorm",
    filter: "linear",
    minFilter: "nearest",
  });
  expect(volume.data).toEqual(ref.data);
  expect([...volume.data].filter((x) => x === 255)).toHaveLength(28);
  expect(volume.data[1 + 5 * (1 + 3)]).toBe(255);
});
it("loads volume data without surface-mesh allocation under a tight working budget", async () => {
  const decode = (maximumDecodedBytes) =>
    createVoxVolumeLoader({ maximumDecodedBytes }).load(
      new Response(file),
      "shape.vox",
    );
  await expect(decode(1024 + 48 + 60)).resolves.toMatchObject({
    models: [{ width: 5 }],
  });
  await expect(decode(1024 + 48 + 59)).rejects.toThrow(/maximumDecodedBytes/);
});
