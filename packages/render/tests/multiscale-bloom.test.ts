import { expect, it } from "vitest";
import {
  MultiscaleBloomPass,
  RenderTarget,
  type EffectRenderPass,
  validateEffectRenderPass,
} from "../src/index.js";
it("reuses the HDR pyramid between frames, resizes odd levels and releases each intermediate", () => {
  const pass = new MultiscaleBloomPass(),
    source = new RenderTarget({ width: 33, height: 17 }),
    draws: EffectRenderPass[] = [];
  const renderer = {
    renderEffect(p: EffectRenderPass) {
      validateEffectRenderPass(p);
      draws.push(p);
    },
  };
  const frame = () => pass.render(renderer, source);
  frame();
  expect(draws).toHaveLength(13);
  expect(draws.slice(0, 11).map((d) => d.target!.width)).toEqual([
    17, 17, 17, 9, 9, 5, 5, 3, 3, 2, 2,
  ]);
  const levels = draws.slice(0, 11).map((d) => d.target!),
    versions = levels.map((t) => t.version);
  frame();
  expect(levels.map((t) => t.version)).toEqual(versions);
  source.resize(33, 2);
  frame();
  expect(levels.map((t) => t.height)).toEqual(Array(11).fill(1));
  expect(() => pass.render(renderer, source, source)).toThrow();
  const dead = new RenderTarget({ width: 1, height: 1 });
  dead.dispose();
  expect(() => pass.render(renderer, dead)).toThrow();
  expect(() => pass.render(renderer, source, dead)).toThrow();
  pass.radius = Infinity;
  expect(frame).toThrow();
  pass.radius = 1;
  pass.tints[1][0] = NaN;
  expect(frame).toThrow();
  pass.tints.pop();
  expect(frame).toThrow();
  pass.dispose();
  pass.dispose();
  expect(levels.every((t) => t.disposed)).toBe(true);
  expect(frame).toThrow();
  source.dispose();
});
