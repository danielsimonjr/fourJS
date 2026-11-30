import { expect, it } from "vitest";
import {
  COPY_EFFECT,
  MaskedEffectSequence,
  RenderTarget,
  type EffectRenderPass,
  validateEffectRenderPass,
} from "../src/index.js";
it("replaces and clears mask scopes across swaps and releases resized temporaries", () => {
  const pass = new MaskedEffectSequence(),
    make = () => new RenderTarget({ width: 7, height: 4 }),
    source = make(),
    mask = make(),
    other = make(),
    out = make(),
    calls: EffectRenderPass[] = [];
  const renderer = {
    renderEffect(p: EffectRenderPass) {
      validateEffectRenderPass(p);
      calls.push(p);
    },
  };
  const coverage = mask.colorTexture;
  pass.render(
    renderer,
    source,
    [
      { kind: "mask", coverage },
      COPY_EFFECT,
      { kind: "mask", coverage: other.colorTexture, inverse: true },
      COPY_EFFECT,
      { kind: "clear-mask" },
      COPY_EFFECT,
    ],
    out,
  );
  expect(calls).toHaveLength(6);
  for (const [i, c] of [
    [1, mask],
    [3, other],
  ] as const) {
    const effect = calls[i].effect;
    expect(effect.kind === "graph" && effect.textures?.coverage).toBe(
      c.colorTexture,
    );
  }
  const original = calls[0].target!;
  pass.render(renderer, source, []);
  expect(calls.at(-1)?.source).toBe(source.colorTexture);
  expect(original.disposed).toBe(false);
  source.resize(8, 4);
  pass.render(renderer, source, []);
  expect(original.disposed).toBe(true);
  source.resize(8, 5);
  pass.render(renderer, source, []);
  const hdr = new RenderTarget({ width: 8, height: 5, format: "rgba16float" });
  pass.render(renderer, hdr, []);
  const srgb = new RenderTarget({
    width: 8,
    height: 5,
    format: "rgba16float",
    colorSpace: "srgb",
  });
  pass.render(renderer, srgb, []);
  expect(() => pass.render(renderer, source, [], source)).toThrow();
  out.dispose();
  expect(() => pass.render(renderer, source, [], out)).toThrow();
  expect(() => pass.render(renderer, out, [])).toThrow();
  pass.dispose();
  pass.dispose();
  expect(() => pass.render(renderer, source, [])).toThrow();
  for (const t of [source, mask, other, hdr, srgb]) t.dispose();
});
