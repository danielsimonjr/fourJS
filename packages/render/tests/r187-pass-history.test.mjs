import * as T from "three/webgpu";
import { vec4 } from "three/tsl";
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

function referenceRenderer() {
  const renderer = new T.WebGPURenderer({
    canvas: { width: 9, height: 7, style: {} },
  });
  renderer.getDrawingBufferSize = (out) => out.set(9, 7);
  renderer.hasFeature = () => false;
  renderer.hasCompatibility = () => false;
  return renderer;
}

it("keeps live current/previous selectors and applies the pass layer mask only during a draw", () => {
  const renderer = referenceRenderer();
  const camera = new T.PerspectiveCamera();
  const three = new T.PassNode(T.PassNode.COLOR, new T.Scene(), camera);
  const native = new PassNode(
    PassNode.COLOR,
    new Scene(),
    new PerspectiveCamera(),
  );
  const initialLayers = native.camera.layers;
  const layers = new T.Layers();
  layers.set(4);
  const actual = [],
    expected = [];
  renderer.render = (_, c) => expected.push(c.layers.mask);
  const draw = {
    render: (_, views, __, target) => {
      actual.push(views[0].layerMask ?? views[0].camera.layers);
      expect(target).toBe(native.renderTarget);
    },
  };
  const output = native.getTextureNode();
  const initial = native.getTexture();
  const refStart = three.getTexture("output");
  native.toggleTexture();
  expect(native.getTexture()).toBe(initial);
  const previous = native.getPreviousTextureNode();
  const refOutput = three.getTextureNode(),
    refPrevious = three.getPreviousTextureNode();
  const secondary = previous.texture;
  try {
    expect(three.setup({ renderer })).toBe(refOutput);
    expect(three.isCacheable()).toBe(false);
    expect(native.getTextureNode()).toBe(output);
    expect(native.getPreviousTextureNode()).toBe(previous);
    expect(native.getLayers()).toEqual(three.getLayers());
    expect(native.setLayers(layers.mask)).toBe(native);
    three.setLayers(layers);
    expect(native.getLayers()).toBe(three.getLayers().mask);
    expect(native.getResolutionScale()).toBe(three.getResolutionScale());
    expect(native.setResolutionScale(0.5)).toBe(native);
    three.setResolutionScale(0.5);
    expect(native.getResolutionScale()).toBe(three.getResolutionScale());
    native.setSize(9, 7);
    three.setSize(9, 7);
    expect([initial.width, initial.height]).toEqual([
      three.renderTarget.width,
      three.renderTarget.height,
    ]);
    const version = initial.version;
    native.setSize(9, 7);
    expect(initial.version).toBe(version);
    function check() {
      expect(output.texture === initial).toBe(refOutput.value === refStart);
      expect(previous.texture === initial).toBe(refPrevious.value === refStart);
      expect(output.texture).not.toBe(previous.texture);
      expect(output.texture).toBe(native.getTexture("output"));
      expect(previous.texture).toBe(native.getPreviousTexture("output"));
      expect(refPrevious.value).toBe(three.getPreviousTexture("output"));
      expect([secondary.width, secondary.height]).toEqual([
        initial.width,
        initial.height,
      ]);
    }
    check();
    three.toggleTexture("output");
    native.toggleTexture("output");
    check();
    for (let i = 0; i < 3; i++) {
      native.render(draw);
      three.updateBefore({ renderer });
      check();
      expect(camera.layers.mask).toBe(1);
      expect(native.camera.layers).toBe(initialLayers);
    }
    expect(actual).toEqual(expected);
    native.setLayers(null);
    expect(native.getLayers()).toBeNull();
    expect(() => native.setLayers(NaN)).toThrow();
    expect(() => native.setResolutionScale(NaN)).toThrow(/scale/);
    expect(() => native.setSize(1.1, 2)).toThrow(/integer/);
    expect(() => native.getPreviousTexture("depth")).toThrow(/depth/i);
  } finally {
    native.dispose();
    three.dispose();
  }
  expect(initial.disposed).toBe(true);
  expect(secondary.disposed).toBe(true);
  expect(() => native.getPreviousTexture()).toThrow(/disposed/);
  expect(() => native.setSize(10, 10)).toThrow(/disposed/);
});

it("matches the depth pass's perspective reconstruction and linearization", () => {
  const renderer = referenceRenderer();
  renderer.render = () => {};
  const pass = new T.PassNode(
    T.PassNode.DEPTH,
    new T.Scene(),
    new T.PerspectiveCamera(60, 1, 1, 10),
  );
  try {
    pass.updateBefore({ renderer });
    expect(pass.setup({ renderer })).toBe(pass.getLinearDepthNode());
    const compiler = new T.GLSLNodeBuilder(null, renderer);
    compiler.setShaderStage("fragment");
    const z = compiler.flowStagesNode(pass.getViewZNode(), "float");
    const linear = compiler.flowStagesNode(pass.getLinearDepthNode(), "float");
    const projection =
      "( ( nodeUniform0 * nodeUniform1 ) / ( ( ( nodeUniform1 - nodeUniform0 ) * nodeVar4 ) - nodeUniform1 ) )";
    expect(z.code + z.result).toContain(projection);
    expect(linear.result).toBe(
      `( ( ${projection} + nodeUniform0 ) / ( nodeUniform0 - nodeUniform1 ) )`,
    );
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
  } finally {
    pass.dispose();
  }
});

it("applies a fixed RTT scale on explicit sizing even when the multiplier is unchanged", () => {
  const renderer = referenceRenderer();
  const submitted = [];
  renderer.render = () => submitted.push(renderer.getRenderTarget().width);
  const three = new T.RTTNode(vec4(1, 0, 0, 1), 9, 7, {
    resolutionScale: 0.5,
    autoUpdate: false,
  });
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
  const clone = three.clone();
  try {
    three.setup(new T.GLSLNodeBuilder(null, renderer));
    expect(native.getResolutionScale()).toBe(three.getResolutionScale());
    function compare() {
      expect([native.target.width, native.target.height]).toEqual([
        three.renderTarget.width,
        three.renderTarget.height,
      ]);
      expect(clone.value).toBe(three.value);
      three.updateBefore({ renderer });
      expect(native.update(draw, source.colorTexture)).toBe(handle);
      expect(draws).toEqual(submitted);
    }
    compare();
    compare();
    expect(native.setResolutionScale(0.5)).toBe(native);
    three.setResolutionScale(0.5);
    compare();
    native.setSize(21, 19);
    three.setSize(21, 19);
    compare();
    native.resolutionScale = 1;
    three.setResolutionScale(1);
    compare();
    expect(() => native.setSize(0, 2)).toThrow(/size/);
    expect(
      () => new ShaderRenderTexture(effect, { resolutionScale: Infinity }),
    ).toThrow(/scale/);
  } finally {
    native.dispose();
    source.dispose();
    three.dispose();
  }
  expect(handle.disposed).toBe(true);
});
