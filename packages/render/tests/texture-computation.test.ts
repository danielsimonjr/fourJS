import { expect, it } from "vitest";
import { ShaderGraphBuilder } from "@fourjs/materials";
import {
  TextureComputation,
  Texture,
  RenderTarget,
  type EffectRenderPass,
} from "../src/index.js";
function kernel(input: string) {
  const g = new ShaderGraphBuilder("screen");
  g.output.color = g.sampler(input);
  return g.graph();
}
it("commits all cyclic dependencies together and retries a failed draw from the prior state", () => {
  const initial = new Texture({ width: 2, height: 1 }),
    second = new RenderTarget({ width: 2, height: 1 });
  const compute = new TextureComputation(2, 1, [
    { name: "a", kernel: kernel("b"), initial },
    { name: "b", kernel: kernel("a"), initial: second.colorTexture },
  ]);
  const passes: EffectRenderPass[] = [];
  let fail = false;
  const renderer = {
    renderEffect(p: EffectRenderPass) {
      passes.push(p);
      if (fail && passes.length === 2) throw Error("interrupted");
    },
  };
  expect(() => compute.target("a")).toThrow();
  compute.initialize(renderer);
  expect(passes).toHaveLength(4);
  const a = compute.target("a"),
    b = compute.target("b"),
    next = compute.target("a", true);
  passes.length = 0;
  fail = true;
  expect(() => compute.compute(renderer)).toThrow("interrupted");
  expect(compute.target("a")).toBe(a);
  passes.length = 0;
  fail = false;
  compute.compute(renderer);
  expect(passes[0].effect).toMatchObject({ textures: { b: b.colorTexture } });
  expect(passes[1].effect).toMatchObject({ textures: { a: a.colorTexture } });
  expect(compute.target("a")).toBe(next);
  expect(compute.target("a", true)).toBe(a);
  expect(() => compute.target("absent")).toThrow();
  const other = { renderEffect: renderer.renderEffect.bind(renderer) };
  passes.length = 0;
  compute.compute(other);
  expect(passes).toHaveLength(6);
  initial.dispose();
  expect(() => compute.initialize(renderer)).toThrow(/disposed/);
  compute.dispose();
  compute.dispose();
  expect(a.disposed && b.disposed && next.disposed).toBe(true);
  expect(second.disposed).toBe(false);
  second.dispose();
  expect(() => compute.compute(renderer)).toThrow(/disposed/);
});
it("refuses invalid data-flow declarations before rendering", () => {
  const initial = new Texture({ width: 1, height: 1 }),
    v = { name: "state", initial, kernel: kernel("source") };
  expect(() => new TextureComputation(1, 1, [])).toThrow();
  for (const name of ["source", "two words"])
    expect(() => new TextureComputation(1, 1, [{ ...v, name }])).toThrow();
  expect(() => new TextureComputation(1, 1, [v, v])).toThrow();
  expect(
    () =>
      new TextureComputation(1, 1, [
        v,
        { ...v, name: "other", kernel: kernel("missing") },
      ]),
  ).toThrow(/Unknown/);
  const g = new ShaderGraphBuilder("surface");
  g.output.color = g.constant([1, 0, 0, 1]);
  expect(
    () => new TextureComputation(1, 1, [{ ...v, kernel: g.graph() }]),
  ).toThrow(/screen/);
  initial.dispose();
});

it("copies external textures before initialization and rejects disposed targets and feedback", () => {
  const data = new Texture({ width: 2, height: 1 });
  const c = new TextureComputation(2, 1, [
    { name: "state", initial: data, kernel: kernel("source") },
  ]);
  const output = new RenderTarget({ width: 1, height: 1 });
  const passes: EffectRenderPass[] = [];
  const renderer = {
    renderEffect: (pass: EffectRenderPass) => {
      passes.push(pass);
    },
  };
  c.renderTexture(renderer, data, output);
  expect(passes[0].target).toBe(output);
  expect(passes[0].effect).toMatchObject({ uniforms: { extent: [0.5, 1] } });
  expect(() => c.target("state")).toThrow();
  expect(() => c.renderTexture(renderer, output.colorTexture, output)).toThrow(
    /destination/,
  );
  c.initialize(renderer);
  output.dispose();
  expect(() => c.renderTexture(renderer, data, output)).toThrow(/disposed/);
  expect(() =>
    c.renderTexture(renderer, output.colorTexture, c.target("state")),
  ).toThrow(/disposed/);
  c.dispose();
  expect(() => c.renderTexture(renderer, data, output)).toThrow(/disposed/);
  data.dispose();
});
