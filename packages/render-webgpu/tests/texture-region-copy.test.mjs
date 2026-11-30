import { expect, it, vi } from "vitest";
import { Texture, RenderTarget } from "@fourjs/render";
import { copyWebgpuTextureRegion } from "../src/texture-region-copy.ts";
import { webgpuTargetResources } from "../src/target-resources.ts";
it("encodes selected origins and mips without touching CPU texels and reports unavailable devices", () => {
  const a = new Texture({ width: 8, height: 8, mipmaps: true }),
    b = new Texture({ width: 8, height: 8, mipmaps: true });
  const encoder = { finish: () => ({}), copyTextureToTexture: vi.fn() },
    device = {
      createCommandEncoder: () => encoder,
      queue: { submit: vi.fn() },
    };
  const textures = { acquireResource: vi.fn((t) => ({ texture: t })) };
  const r = { [webgpuTargetResources]: () => [device, null, textures] };
  const run = () =>
    copyWebgpuTextureRegion(r, a, b, {
      sourceMip: 1,
      destinationMip: 2,
      sourceOrigin: [1, 0, 0],
      destinationOrigin: [0, 1, 0],
      extent: [2, 1, 1],
    });
  const target = new RenderTarget({ width: 8, height: 8 });
  expect(() => copyWebgpuTextureRegion(r, a, target)).toThrow(/acquire/);
  const color = {};
  const rr = {
    [webgpuTargetResources]: () => [
      device,
      { acquire: () => ({ texture: color, colorTexture: color }) },
      textures,
    ],
  };
  copyWebgpuTextureRegion(rr, a, target);
  target.dispose();
  run();
  expect(encoder.copyTextureToTexture).toHaveBeenCalledWith(
    { texture: a, origin: [1, 0, 0], mipLevel: 1 },
    { texture: b, origin: [0, 1, 0], mipLevel: 2 },
    [2, 1, 1],
  );
  r.deviceLost = true;
  expect(run).toThrow(/live/);
  r.deviceLost = false;
  textures.acquireResource.mockReturnValueOnce(null);
  expect(run).toThrow(/acquire/);
  encoder.copyTextureToTexture = undefined;
  expect(run).toThrow(/unavailable/);
  a.dispose();
  b.dispose();
});
