import { describe, expect, it } from "vitest";
import {
  contactShadowPass,
  weightedTransparencyPass,
  type DepthImage,
  NullRenderer,
  RenderGraph,
  Texture,
} from "../src/index.js";

function image(z: number[], color: number[] = [240, 100, 80, 128]): DepthImage {
  return {
    width: z.length,
    height: 1,
    depth: new Float32Array(z),
    color: new Uint8Array(z.flatMap(() => color)),
  };
}
function texture() {
  return new Texture({ width: 1, height: 1 });
}

describe("§66 weighted transparency", () => {
  it("weights nearer layers and combines coverage independently of draw order", () => {
    const background = image([1], [0, 255, 0, 0]);
    const layers = [image([0], [255, 0, 0, 128]), image([1], [0, 0, 255, 128])];
    const out = texture();
    const graph = new RenderGraph();
    graph.addPass("resolve", weightedTransparencyPass(background, layers, out));
    const renderer = new NullRenderer();
    graph.execute(renderer);
    expect(out.data).toEqual(new Uint8Array([253, 0, 3, 192]));
    const version = out.version;
    layers.reverse();
    graph.execute(renderer);
    expect(out.version).toBeGreaterThan(version);
    expect(out.data).toEqual(new Uint8Array([253, 0, 3, 192]));
    out.dispose();
  });
  it("preserves uncovered pixels and rejects hidden fragments", () => {
    const background = image([0.2, 0.9, 0.9], [0, 255, 0, 255]);
    const red = image([0.5, 0.5, 0.5], [255, 0, 0, 128]);
    red.color[7] = 0;
    const out = texture();
    const graph = new RenderGraph();
    graph.addPass("resolve", weightedTransparencyPass(background, [red], out));
    graph.execute(new NullRenderer());
    expect(out.data).toEqual(
      new Uint8Array([0, 255, 0, 255, 0, 255, 0, 255, 128, 127, 0, 255]),
    );
    expect(background.color[8]).toBe(0);
    out.dispose();
  });
  it("validates depth and dimensions before publishing", () => {
    const out = texture();
    const version = out.version;
    for (const bad of [
      image([NaN]),
      image([-1]),
      image([1, 1]),
      { ...image([1]), color: new Uint8Array(0) },
    ]) {
      const graph = new RenderGraph();
      graph.addPass(
        "resolve",
        weightedTransparencyPass(image([1]), [bad], out),
      );
      expect(() => graph.execute(new NullRenderer())).toThrow(RangeError);
      expect(out.version).toBe(version);
    }
    out.dispose();
  });
});

describe("§69 contact shadows", () => {
  it("skips sky, bias, deep discontinuities and offscreen rays without altering coverage", () => {
    const source = image([1, 0.5, 0.49, 0.4, 0.1, 0.5]);
    const graph = new RenderGraph();
    const out = texture();
    graph.addPass(
      "contact",
      contactShadowPass(
        source,
        { lightSegment: [1, 0, 0], thickness: 0.1, bias: 0.02, strength: 0.5 },
        out,
      ),
    );
    graph.execute(new NullRenderer());
    const expected = new Uint8Array(source.color);
    expected.set([120, 50, 40, 128], 8);
    expect(out.data).toEqual(expected);
    out.dispose();
  });
  it("marches against interpolated ray depth and stops at the requested reach", () => {
    const source = image([0.8, 0.8, 0.5]);
    const graph = new RenderGraph();
    const out = texture();
    graph.addPass(
      "contact",
      contactShadowPass(
        source,
        { lightSegment: [2, 0, -0.25], thickness: 0.1 },
        out,
      ),
    );
    graph.execute(new NullRenderer());
    expect(out.data?.slice(0, 8)).toEqual(
      new Uint8Array([0, 0, 0, 128, 240, 100, 80, 128]),
    );
    out.dispose();
  });
  it("bounds ray work and rejects invalid tolerances", () => {
    const out = texture();
    for (const options of [
      { dx: 65, bias: 0 },
      { dx: 0, bias: 0 },
      { dx: 1, bias: 0.1 },
    ]) {
      const graph = new RenderGraph();
      graph.addPass(
        "contact",
        contactShadowPass(
          image([1]),
          {
            lightSegment: [options.dx, 0, 0],
            thickness: 0.1,
            bias: options.bias,
          },
          out,
        ),
      );
      expect(() => graph.execute(new NullRenderer())).toThrow(RangeError);
    }
    out.dispose();
  });
});
