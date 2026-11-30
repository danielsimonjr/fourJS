import { expect, it } from "vitest";
import {
  AfterimagePass,
  RenderTarget,
  validateEffectRenderPass,
  type EffectRenderPass,
} from "../src/index.js";

it("retains independent floating-point history, rotates it only after presentation and releases incompatible surfaces", () => {
  const pass = new AfterimagePass(),
    input = new RenderTarget({ width: 4, height: 2 }),
    draws: EffectRenderPass[] = [];
  let fail = false;
  const renderer = {
    renderEffect(p: EffectRenderPass) {
      validateEffectRenderPass(p);
      if (fail && p.effect.kind === "copy") throw Error("failed");
      draws.push(p);
    },
  };
  expect(pass.damp).toBe(0.96);
  for (const invalid of [-1, 1.01, NaN])
    expect(() => {
      pass.damp = invalid;
    }).toThrow(RangeError);
  const frame = () => pass.render(renderer, input);
  frame();
  const first = draws[0].target!;
  expect(first.format).toBe("rgba16float");
  expect(draws[1].target).toBeNull();
  fail = true;
  expect(frame).toThrow("failed");
  fail = false;
  frame();
  expect(draws[2].target).toBe(draws[3].target);
  expect(
    draws[3].effect.kind === "graph" && draws[3].effect.textures?.history,
  ).toBe(first.colorTexture);
  input.resize(4, 3);
  frame();
  expect(first.disposed).toBe(true);
  const resized = draws.at(-1)!.source.renderTarget;
  input.resize(2, 3);
  frame();
  expect(resized.disposed).toBe(true);
  const changed = draws.at(-1)!.source.renderTarget;
  pass.render({ ...renderer }, input);
  expect(changed.disposed).toBe(true);
  const last = draws.at(-1)!.source.renderTarget;
  const srgb = new RenderTarget({ width: 2, height: 3, colorSpace: "srgb" });
  pass.render(renderer, srgb);
  expect(last.disposed).toBe(true);
  const fp32 = new RenderTarget({
    width: 2,
    height: 3,
    colorSpace: "srgb",
    format: "rgba32float",
  });
  pass.render(renderer, fp32);
  expect(draws.at(-1)!.source.renderTarget.format).toBe("rgba32float");
  const end = draws.at(-1)!.source.renderTarget;
  const gone = new RenderTarget({ width: 1, height: 1 });
  gone.dispose();
  expect(() => pass.render(renderer, input, gone)).toThrow(/live/);
  expect(() => pass.render(renderer, gone)).toThrow(/live/);
  pass.dispose();
  pass.dispose();
  expect(end.disposed).toBe(true);
  expect(frame).toThrow(/live/);
  expect(input.disposed).toBe(false);
  input.dispose();
  srgb.dispose();
  fp32.dispose();
});
