import { expect, it } from "vitest";
import {
  DotScreenPass,
  FilmPass,
  RenderTarget,
  validateEffectRenderPass,
  type EffectRenderPass,
} from "../src/index.js";
it("sizes the halftone with its source and reuses its program across settings", () => {
  const src = new RenderTarget({ width: 5, height: 7 }),
    pass = new DotScreenPass(),
    draws: EffectRenderPass[] = [];
  const renderer = {
    renderEffect(p: EffectRenderPass) {
      validateEffectRenderPass(p);
      draws.push(p);
    },
  };
  pass.render(renderer, src);
  expect(draws[0].effect).toMatchObject({
    uniforms: { size: [5, 7], center: [0.5, 0.5], angle: 1.57, scale: 1 },
  });
  const graph = pass.effect(5, 7).graph;
  src.resize(8, 4);
  pass.center.set(2, 3);
  pass.angle = 0;
  pass.scale = 0.25;
  pass.render(renderer, src);
  expect(draws[1].effect).toMatchObject({
    graph,
    uniforms: { size: [8, 4], center: [2, 3], angle: 0, scale: 0.25 },
  });
  expect(() => pass.effect(0, 2)).toThrow(RangeError);
});
it("keeps film clocks independent and advances only on successful rendering", () => {
  const src = new RenderTarget({ width: 2, height: 2 }),
    pass = new FilmPass(),
    other = new FilmPass(0.25, true);
  expect(pass.effect().uniforms).toEqual({
    intensity: 0.5,
    grayscale: 0,
    time: 0,
  });
  pass.render({ renderEffect: validateEffectRenderPass }, src, null, 0.25);
  pass.render({ renderEffect: validateEffectRenderPass }, src, null, 0.5);
  expect(pass.time).toBe(0.75);
  expect(other.effect(2).uniforms).toEqual({
    intensity: 0.25,
    grayscale: 1,
    time: 2,
  });
  expect(other.time).toBe(0);
  expect(() =>
    pass.render(
      {
        renderEffect() {
          throw Error("failure");
        },
      },
      src,
      null,
      0.3,
    ),
  ).toThrow("failure");
  expect(pass.time).toBe(0.75);
  expect(() => pass.effect(NaN)).toThrow(RangeError);
});
