import { expect, it } from "vitest";
import { Rectangle2 } from "@fourjs/math";
import { Texture, RenderTarget, resolveFramebufferCopy } from "../src/index.js";
it("validates exact mip, source extent and compatible color storage", () => {
  const dst = new Texture({ width: 7, height: 5, mipmaps: true, role: "data" });
  const target = new RenderTarget({ width: 8, height: 8 });
  expect(resolveFramebufferCopy(dst, { mipLevel: 1 }, target)).toEqual({
    mipLevel: 1,
    x: 0,
    y: 0,
    width: 3,
    height: 2,
  });
  expect(resolveFramebufferCopy(dst, { mipLevel: 2 }, null).height).toBe(1);
  for (const mipLevel of [0.5, -1, 3])
    expect(() => resolveFramebufferCopy(dst, { mipLevel })).toThrow(RangeError);
  for (const region of [
    new Rectangle2(-1, 0, 1, 1),
    new Rectangle2(0, -1, 1, 1),
    new Rectangle2(0, 0, 0, 1),
    new Rectangle2(0, 0, 1, 0),
    new Rectangle2(0, 0, 8, 1),
    new Rectangle2(0, 0, 1, 6),
    new Rectangle2(8, 0, 1, 1),
    new Rectangle2(0, 8, 1, 1),
  ])
    expect(() => resolveFramebufferCopy(dst, { region }, target)).toThrow(
      RangeError,
    );
  const hdr = new RenderTarget({ width: 8, height: 8, format: "rgba16float" });
  expect(() => resolveFramebufferCopy(dst, {}, hdr)).toThrow(/component/);
  target.dispose();
  expect(() => resolveFramebufferCopy(dst, {}, target)).toThrow(/live/);
  dst.dispose();
  expect(() => resolveFramebufferCopy(dst, {})).toThrow(/live/);
});
