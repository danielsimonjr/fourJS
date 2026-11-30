import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import {
  RenderTarget,
  SmaaPass,
  validateEffectRenderPass,
  type GraphEffect,
} from "../src/index.js";

const target = () => new RenderTarget({ width: 16, height: 12 });
it("decodes the exact reference lookup texels and shares the kernels across pass instances", () => {
  const pass = new SmaaPass(),
    source = target(),
    edges = target(),
    weights = target(),
    out = target();
  const options = { source, edges, weights, target: out };
  const p = pass.createPasses(options);
  expect(p.map((x) => x.target)).toEqual([edges, weights, out]);
  for (const item of p) validateEffectRenderPass(item);
  const effects = p.map((x) => x.effect as GraphEffect);
  const { area, search } = effects[1].textures!;
  if (!("data" in area) || !("data" in search))
    throw new Error("Expected CPU-backed lookup tables");
  const hash = (v: Uint8Array) => createHash("sha256").update(v).digest("hex");
  expect([area.width, area.height, area.filter]).toEqual([30, 30, "linear"]);
  expect(hash(area.data!)).toBe(
    "3613723e6300fafcdf50a9c69fa80b9f7cb4e78470826c6d5a5a53f8e5908f1f",
  );
  expect([search.width, search.height, search.filter]).toEqual([
    66,
    33,
    "nearest",
  ]);
  expect(hash(search.data!)).toBe(
    "544fe86b45d5bfcdf493a8307cd7523fd8e68da7d10d281b822f18b996408465",
  );
  const second = new SmaaPass();
  expect((second.createPasses(options)[1].effect as GraphEffect).graph).toBe(
    effects[1].graph,
  );
  for (const item of [source, edges, weights]) item.resize(32, 24);
  for (const effect of effects)
    expect(effect.uniforms!.texel).toEqual([1 / 32, 1 / 24]);
  expect(effects[0].uniforms!.threshold).toBe(0.1);
  pass.dispose();
  pass.dispose();
  expect(area.disposed && search.disposed).toBe(true);
  expect(() => pass.createPasses(options)).toThrow(/disposed/);
  second.dispose();
});
it("rejects read/write hazards, nonlinear intermediates, mismatched sizes and invalid thresholds", () => {
  const pass = new SmaaPass(),
    source = target(),
    edges = target(),
    weights = target(),
    o = { source, edges, weights };
  for (const invalid of [
    { edges: source },
    { weights: source },
    { weights: edges },
    { target: source },
    { target: weights },
    { edges: new RenderTarget({ width: 15, height: 12 }) },
    { weights: new RenderTarget({ width: 16, height: 13 }) },
    { edges: new RenderTarget({ width: 16, height: 12, colorSpace: "srgb" }) },
    { threshold: 0 },
    { threshold: 2 },
    { threshold: NaN },
  ])
    expect(() => pass.createPasses({ ...o, ...invalid })).toThrow(RangeError);
  const feedbackFree = pass.createPasses({
    ...o,
    target: edges,
    threshold: 0.25,
  });
  for (const item of feedbackFree) validateEffectRenderPass(item);
  expect(pass.createPasses(o)[2].target).toBeNull();
  pass.dispose();
});
