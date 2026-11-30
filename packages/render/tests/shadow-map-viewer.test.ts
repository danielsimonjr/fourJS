import { expect, it, vi } from "vitest";
import {
  createSceneLights,
  RenderTarget,
  ShadowMapViewer,
} from "../src/index.js";
import type { EffectRenderPass, ShadowMapCapture } from "../src/index.js";

it("selects live tiles without owning the source or output", () => {
  const renderEffect = vi.fn<(pass: EffectRenderPass) => void>();
  const renderer: {
    shadowMapCapture?: ShadowMapCapture;
    renderEffect: typeof renderEffect;
  } = { renderEffect };
  const viewer = new ShadowMapViewer(renderer);
  const rect = { x: 0, y: 0, width: 8, height: 8 };
  expect(() => new ShadowMapViewer(renderer)).toThrow();
  expect(viewer.render(0, rect)).toBe(false);
  const atlas = new RenderTarget({ width: 16, height: 16, depthTexture: true });
  const output = new RenderTarget({ width: 8, height: 8 });
  const lights = createSceneLights();
  Object.assign(lights, {
    shadowAtlasColumns: 2,
    shadowAtlasRows: 2,
    shadowTileCount: 3,
  });
  const light = {};
  viewer.owners.set(light, [1, 2]);
  viewer.publish(atlas, lights, true);
  for (const selection of [-1, 3, 1.5, {}])
    expect(viewer.render(selection, rect)).toBe(false);
  for (const face of [-1, 2, 0.5])
    expect(viewer.render(light, rect, output, face)).toBe(false);
  expect(viewer.render(1, rect, atlas)).toBe(false);
  expect(viewer.render(light, rect, output, 1)).toBe(true);
  expect(renderer.renderEffect).toHaveBeenLastCalledWith(
    expect.objectContaining({
      target: output,
      rect,
      effect: expect.objectContaining({ uniforms: { tile: [0, 0, 0.5, 0.5] } }),
    }),
  );
  viewer.publish(atlas, lights, false);
  expect(viewer.render(2, rect)).toBe(true);
  expect(renderer.renderEffect).toHaveBeenLastCalledWith(
    expect.objectContaining({
      target: null,
      effect: expect.objectContaining({
        uniforms: { tile: [0, 0.5, 0.5, 0.5] },
      }),
    }),
  );
  output.dispose();
  expect(viewer.render(0, rect, output)).toBe(false);
  viewer.publish(null, lights, true);
  expect(viewer.owners.size).toBe(0);
  viewer.dispose();
  viewer.dispose();
  expect(renderer.shadowMapCapture).toBeUndefined();
  expect(atlas.disposed).toBe(false);
  atlas.dispose();
  viewer.publish(atlas, lights, true);
  expect(viewer.render(0, rect)).toBe(false);
});
