import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  VOXLoader,
  buildData3DTexture,
} from "three/addons/loaders/VOXLoader.js";
import { LinearFilter, NearestFilter, RedFormat } from "three";
import { createVoxVolumeLoader } from "../src/index.js";
const file = Uint8Array.from(
  readFileSync(new URL("./fixtures/vox/occupancy.vox", import.meta.url)),
);
it("matches each occupied and empty voxel and the upstream 3D sampler", async () => {
  const { models } = await createVoxVolumeLoader().load(
    new Response(file),
    "shape.vox",
  );
  const [chunk] = new VOXLoader().parse(file.buffer);
  const ref = buildData3DTexture(chunk),
    volume = models[0];
  expect(volume).toMatchObject({
    width: ref.image.width,
    height: ref.image.height,
    depth: ref.image.depth,
    format: "r8unorm",
    filter: "linear",
    minFilter: "nearest",
  });
  expect([ref.format, ref.magFilter, ref.minFilter]).toEqual([
    RedFormat,
    LinearFilter,
    NearestFilter,
  ]);
  expect(volume.data).toEqual(ref.image.data);
  expect([...volume.data].filter((x) => x === 255)).toHaveLength(28);
  expect(volume.data[1 + 5 * (1 + 3)]).toBe(255);
  ref.dispose();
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
