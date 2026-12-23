import { Scene, PerspectiveCamera } from "@fourjs/scene";
import {
  ShaderGraphBuilder,
  shaderRTT,
  shaderPerspectiveDepthToViewZ,
  shaderViewZToOrthographicDepth,
} from "@fourjs/materials";
import { expect, it } from "vitest";
import { PassNode, RenderTarget, ShaderRenderTexture } from "../src/index.js";
import { evaluateScreenGraph } from "./support/evaluate-screen-graph.mjs";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("keeps live current/previous selectors and applies the pass layer mask only during a draw", () => {
  // Selector states, layer masks and target sizes of a three r187 PassNode
  // taken through the same calls.
  const r187 = reference("pass history");
  const native = new PassNode(
    PassNode.COLOR,
    new Scene(),
    new PerspectiveCamera(),
  );
  const initialLayers = native.camera.layers;
  const actual = [];
  const draw = {
    render: (_, views, __, target) => {
      actual.push(views[0].layerMask ?? views[0].camera.layers);
      expect(target).toBe(native.renderTarget);
    },
  };
  const output = native.getTextureNode();
  const initial = native.getTexture();
  native.toggleTexture();
  expect(native.getTexture()).toBe(initial);
  const previous = native.getPreviousTextureNode();
  const secondary = previous.texture;
  try {
    expect(native.getTextureNode()).toBe(output);
    expect(native.getPreviousTextureNode()).toBe(previous);
    expect(native.getLayers()).toEqual(r187.initialLayers);
    expect(native.setLayers(1 << 4)).toBe(native);
    expect(native.getLayers()).toBe(r187.layers);
    expect(native.getResolutionScale()).toBe(r187.scales[0]);
    expect(native.setResolutionScale(0.5)).toBe(native);
    expect(native.getResolutionScale()).toBe(r187.scales[1]);
    native.setSize(9, 7);
    expect([initial.width, initial.height]).toEqual(r187.size);
    const version = initial.version;
    native.setSize(9, 7);
    expect(initial.version).toBe(version);
    let step = 0;
    function check() {
      const { outputIsInitial, previousIsInitial } = r187.steps[step++];
      expect(output.texture === initial).toBe(outputIsInitial);
      expect(previous.texture === initial).toBe(previousIsInitial);
      expect(output.texture).not.toBe(previous.texture);
      expect(output.texture).toBe(native.getTexture("output"));
      expect(previous.texture).toBe(native.getPreviousTexture("output"));
      expect([secondary.width, secondary.height]).toEqual([
        initial.width,
        initial.height,
      ]);
    }
    check();
    native.toggleTexture("output");
    check();
    for (let i = 0; i < 3; i++) {
      native.render(draw);
      check();
      expect(native.camera.layers).toBe(initialLayers);
    }
    expect(actual).toEqual(r187.masks);
    native.setLayers(null);
    expect(native.getLayers()).toBeNull();
    expect(() => native.setLayers(NaN)).toThrow();
    expect(() => native.setResolutionScale(NaN)).toThrow(/scale/);
    expect(() => native.setSize(1.1, 2)).toThrow(/integer/);
    expect(() => native.getPreviousTexture("depth")).toThrow(/depth/i);
  } finally {
    native.dispose();
  }
  expect(initial.disposed).toBe(true);
  expect(secondary.disposed).toBe(true);
  expect(() => native.getPreviousTexture()).toThrow(/disposed/);
  expect(() => native.setSize(10, 10)).toThrow(/disposed/);
});

it("matches the depth pass's perspective reconstruction and linearization", () => {
  // The r187 depth pass compiles its view depth to
  // near * far / ((far - near) * depth - far), and its linear depth to
  // (viewZ + near) / (near - far).
  for (const depth of [0, 0.5, 1]) {
    const b = new ShaderGraphBuilder("screen");
    const vz = shaderPerspectiveDepthToViewZ(b, depth, 1, 10);
    b.output.color = b.vec4(
      vz,
      shaderViewZToOrthographicDepth(b, vz, 1, 10),
      0,
      1,
    );
    const expected = 10 / (9 * depth - 10);
    expect(evaluateScreenGraph(b.graph(), {})).toEqual([
      expected,
      (expected + 1) / -9,
      0,
      1,
    ]);
  }
});

it("applies a fixed RTT scale on explicit sizing even when the multiplier is unchanged", () => {
  // Target sizes and submitted draw widths of a three r187 RTTNode.
  const r187 = reference("scaled render texture");
  const b = new ShaderGraphBuilder("screen");
  const effect = shaderRTT(b, [1, 0, 0, 1], 9, 7, {
    resolutionScale: 0.5,
    autoUpdate: false,
  }).content;
  const native = new ShaderRenderTexture(effect, {
    size: [9, 7],
    resolutionScale: 0.5,
    autoUpdate: false,
  });
  const source = new RenderTarget({ width: 9, height: 7 });
  const draws = [];
  const draw = { renderEffect: ({ target }) => draws.push(target.width) };
  const handle = native.target.colorTexture;
  try {
    expect(native.getResolutionScale()).toBe(r187.scale);
    let step = 0;
    function compare() {
      const { size, draws: submitted } = r187.steps[step++];
      expect([native.target.width, native.target.height]).toEqual(size);
      expect(native.update(draw, source.colorTexture)).toBe(handle);
      expect(draws).toEqual(submitted);
    }
    compare();
    compare();
    expect(native.setResolutionScale(0.5)).toBe(native);
    compare();
    native.setSize(21, 19);
    compare();
    native.resolutionScale = 1;
    compare();
    expect(() => native.setSize(0, 2)).toThrow(/size/);
    expect(
      () => new ShaderRenderTexture(effect, { resolutionScale: Infinity }),
    ).toThrow(/scale/);
  } finally {
    native.dispose();
    source.dispose();
  }
  expect(handle.disposed).toBe(true);
});
