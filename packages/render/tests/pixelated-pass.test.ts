import { expect, it } from "vitest";
import {
  NullRenderer,
  RenderTarget,
  RenderPixelatedPass,
  validateEffectRenderPass,
  type EffectRenderPass,
} from "../src/index.js";
import { Scene, PerspectiveCamera } from "@fourjs/scene";
import { UnlitMaterial } from "@fourjs/materials";
it("sizes independent captures, skips unused normal capture, and restores the scene on failure", () => {
  const pass = new RenderPixelatedPass(3),
    s = new Scene(),
    c = new PerspectiveCamera(),
    dst = new RenderTarget({ width: 13, height: 10 }),
    m = new UnlitMaterial();
  s.overrideMaterial = m;
  const captures: RenderTarget[] = [],
    effects: EffectRenderPass[] = [];
  let fail = true,
    reverse = false;
  const capabilities = new NullRenderer().capabilities;
  const r = {
    capabilities,
    render(
      _s: unknown,
      _v: unknown,
      _i: unknown,
      target?: RenderTarget | null,
    ) {
      captures.push(target!);
      target!.reversedDepthBuffer = reverse;
      if (fail && s.overrideMaterial !== m) throw Error("normals failed");
    },
    renderEffect(e: EffectRenderPass) {
      validateEffectRenderPass(e);
      effects.push(e);
    },
  };
  const render = () => pass.render(r, s, c, dst);
  expect(render).toThrow(/normals failed/);
  expect(s.overrideMaterial).toBe(m);
  fail = false;
  render();
  expect([captures[0].width, captures[0].height]).toEqual([4, 3]);
  expect(pass.pixelSize).toBe(3);
  expect(effects[0].target).toBe(dst);
  for (const [d, n] of [
    [0, 0],
    [0.4, 0],
    [0, 0.3],
    [0.4, 0.3],
  ]) {
    const count = captures.length;
    pass.depthEdgeStrength = d;
    pass.normalEdgeStrength = n;
    render();
    expect(captures.length - count).toBe(n ? 2 : 1);
  }
  reverse = true;
  pass.pixelSize = 20;
  render();
  expect(captures[0].width).toBe(1);
  dst.resize(20, 40);
  render();
  expect(captures[0].height).toBe(2);
  pass.depthEdgeStrength = -1;
  expect(render).toThrow(RangeError);
  expect(() => new RenderPixelatedPass(NaN)).toThrow(RangeError);
  expect(() => {
    pass.pixelSize = 0;
  }).toThrow(RangeError);
  pass.dispose();
  pass.dispose();
  expect(captures.every((t) => t.disposed)).toBe(true);
  expect(dst.disposed).toBe(false);
  expect(render).toThrow(/live/);
  const unused = new RenderPixelatedPass();
  dst.dispose();
  expect(() => unused.render(r, s, c, dst)).toThrow(/live/);
  unused.dispose();
});
