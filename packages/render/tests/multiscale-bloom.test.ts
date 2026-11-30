import { expect, it } from "vitest";
import {
  createGaussianBloomPasses,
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

it("validates the full-size feedback-free Gaussian pass chain and controls its kernel", () => {
  const target = () => new RenderTarget({ width: 16, height: 8 }),
    source = target(),
    horizontal = target(),
    vertical = target(),
    output = target();
  const options = { source, horizontal, vertical, target: output };
  try {
    for (const strength of [1, 0.25]) {
      const passes = createGaussianBloomPasses({ ...options, strength });
      for (const pass of passes) validateEffectRenderPass(pass);
      expect(passes.map((p) => p.target)).toEqual([
        horizontal,
        vertical,
        output,
      ]);
    }
    expect(
      createGaussianBloomPasses({ source, horizontal, vertical })[2].target,
    ).toBeNull();
    for (const invalid of [
      { strength: NaN },
      { sigma: 0 },
      { horizontal: source },
      { vertical: horizontal },
      { vertical: source },
      { target: source },
      { target: vertical },
    ])
      expect(() =>
        createGaussianBloomPasses({ ...options, ...invalid }),
      ).toThrow();
    horizontal.resize(3, 8);
    expect(() => createGaussianBloomPasses(options)).toThrow();
    horizontal.resize(16, 9);
    expect(() => createGaussianBloomPasses(options)).toThrow();
  } finally {
    for (const t of [source, horizontal, vertical, output]) t.dispose();
  }
});
