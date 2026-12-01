import { writeCubeFaceShadowMatrix } from "../src/shadow-atlas.js";
import { expect, it, vi } from "vitest";
import { Vector3 } from "@fourjs/math";
import {
  RenderTarget,
  captureVoxelShadowMaps,
  createSceneLights,
  type ShadowMapCapture,
} from "../src/index.js";

it("freezes atlas geometry and depth while preserving the existing observer", async () => {
  const atlas = new RenderTarget({ width: 2, height: 2, depthTexture: true }),
    lights = createSceneLights();
  lights.shadowMapSize = 2;
  lights.shadowTileCount = 1;
  lights.shadowAtlasColumns = lights.shadowAtlasRows = 1;
  const publish = vi.fn();
  const existing: ShadowMapCapture = { owners: new Map(), publish },
    owner = { shadow: { bias: 0 } };
  const r = {
    shadowMapCapture: existing,
    renderEffect: vi.fn(),
    readPixels: vi.fn(() =>
      Promise.resolve(
        new Uint8Array([
          0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255,
          255,
        ]).buffer,
      ),
    ),
  };
  const result = await captureVoxelShadowMaps(r, () => {
    r.shadowMapCapture.owners.set(owner, [0, 1]);
    r.shadowMapCapture.owners.set({}, [1, 1]);
    r.shadowMapCapture.publish(atlas, lights, false);
  });
  expect(r.shadowMapCapture).toBe(existing);
  expect(publish).toHaveBeenCalledOnce();
  existing.owners.clear();
  lights.shadowTileMatrices[0].elements.fill(0);
  expect(result(owner, new Vector3(-0.5, -0.5, 0))).toBe(0);
  expect(result(owner, new Vector3(0.5, -0.5, 0))).toBe(1);
  expect(result(owner, new Vector3(2, 0, 0))).toBe(1);
  expect(result({}, new Vector3())).toBeUndefined();
  expect(
    (
      await captureVoxelShadowMaps(r, () =>
        r.shadowMapCapture.publish(null, lights, true),
      )
    )(owner, new Vector3()),
  ).toBeUndefined();
  await expect(
    captureVoxelShadowMaps(r, () => {
      throw new Error("draw failed");
    }),
  ).rejects.toThrow("draw failed");
  expect(r.shadowMapCapture).toBe(existing);
  atlas.dispose();
});

it("selects all six point faces from a top-first atlas and leaves out-of-range receivers lit", async () => {
  const atlas = new RenderTarget({ width: 3, height: 2, depthTexture: true }),
    lights = createSceneLights();
  lights.shadowTileCount = 6;
  lights.shadowMapSize = 1;
  lights.shadowAtlasColumns = 3;
  lights.shadowAtlasRows = 2;
  const owner = {},
    pixels = new Uint8Array(24);
  for (let face = 0; face < 6; face++) {
    writeCubeFaceShadowMatrix(
      lights.shadowTileMatrices[face],
      face,
      0,
      0,
      0,
      1,
      8,
    );
    const i = (1 - Math.floor(face / 3)) * 3 + (face % 3);
    if (face % 2) pixels.fill(255, i * 4, i * 4 + 4);
  }
  const renderer: {
    shadowMapCapture?: ShadowMapCapture;
    renderEffect: () => void;
    readPixels: () => Promise<ArrayBuffer>;
  } = {
    renderEffect: () => {},
    readPixels: () => Promise.resolve(pixels.buffer),
  };
  const sample = await captureVoxelShadowMaps(renderer, () => {
    renderer.shadowMapCapture!.owners.set(owner, [0, 6]);
    renderer.shadowMapCapture!.publish(atlas, lights, true);
  });
  for (let face = 0; face < 6; face++)
    expect(
      sample(
        owner,
        new Vector3().setComponent(face >> 1, (face % 2 ? -1 : 1) * 3),
      ),
    ).toBe(face % 2);
  expect(sample(owner, new Vector3(9, 0, 0))).toBe(1);
  atlas.dispose();
});
