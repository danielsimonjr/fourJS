import { expect, it, vi } from "vitest";
import { Rectangle2 } from "@fourjs/math";
import { Texture, RenderTarget } from "@fourjs/render";
import {
  WebgpuRenderer,
  copyWebgpuFramebufferToTexture,
} from "../src/index.js";
import { webgpuTargetResources } from "../src/target-resources.js";
import {
  createRecordingGpu,
  withHostGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
it("copies only the requested rows in bottom-up order from the resolved texture", async () => {
  const rec = createRecordingGpu(),
    renderer = new WebgpuRenderer();
  const src = new RenderTarget({ width: 8, height: 6, samples: 4 }),
    dst = new Texture({ width: 4, height: 4, mipmaps: true, role: "data" });
  const copy = () =>
    copyWebgpuFramebufferToTexture(renderer, src, dst, {
      mipLevel: 1,
      region: new Rectangle2(3, 1, 2, 2),
    });
  expect(copy).toThrow(/live/);
  await withHostGpu(rec.gpu, () => renderer.initialize({ canvas: rec.canvas }));
  const [device, targets, textures] = renderer[webgpuTargetResources]();
  expect(copy).toThrow(/unavailable/);
  const encoder = device!.createCommandEncoder();
  const transfer = vi.fn();
  encoder.copyTextureToTexture = transfer;
  vi.spyOn(device!, "createCommandEncoder").mockReturnValue(encoder);
  copy();
  expect(
    transfer.mock.calls.map(([a, b, size]) => [
      a.origin,
      b.origin,
      b.mipLevel,
      size,
    ]),
  ).toEqual([
    [[3, 4, 0], [0, 0, 0], 1, [2, 1, 1]],
    [[3, 3, 0], [0, 1, 0], 1, [2, 1, 1]],
  ]);
  vi.spyOn(targets!, "acquire").mockReturnValueOnce(null);
  expect(copy).toThrow(/resources/);
  vi.spyOn(textures!, "acquireResource").mockReturnValueOnce(null);
  expect(copy).toThrow(/resources/);
  src.dispose();
  dst.dispose();
  renderer.dispose();
});
