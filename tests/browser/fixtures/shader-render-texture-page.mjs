import { ShaderGraphBuilder } from "@fourjs/materials";
import {
  RenderTarget,
  ShaderRenderTexture,
  convertToShaderTexture,
} from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-render-texture-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.shaderRenderTextureProbe = async function (gpu) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const b = new ShaderGraphBuilder("screen"),
    uniforms = { gain: 0.25 };
  b.output.color = b.vec4(
    b.uv().swizzle("x").multiply(0.75).add(0.02),
    b.uniform("gain", "float"),
    0.125,
    1,
  );
  const effect = { kind: "graph", graph: b.graph(), uniforms };
  const source = new RenderTarget({ width: 8, height: 2, depth: false });
  const pass = new ShaderRenderTexture(effect, {
    format: "rgba8",
    resolutionScale: 0.5,
  });
  const records = [];
  async function compare(actual, oracle) {
    const pixels = [...new Uint8Array(await native.readPixels(actual))];
    records.push({
      actual: pixels,
      expected: oracle,
      width: actual.width,
      height: actual.height,
    });
  }
  try {
    for (const mode of ["first", "cached", "invalidated", "resized"]) {
      if (mode === "cached") {
        pass.autoUpdate = false;
        uniforms.gain = 0.75;
      }
      if (mode === "invalidated") {
        pass.invalidate();
      }
      if (mode === "resized") {
        pass.autoUpdate = true;
        source.resize(6, 2);
      }
      pass.update(native, source.colorTexture);
      const oracle = r187("pixels");
      await compare(pass.target, oracle);
    }
    const converted = convertToShaderTexture(
      effect,
      native,
      source.colorTexture,
      { size: [3, 1], format: "rgba8" },
    );
    try {
      const oracle = r187("converted");
      await compare(converted.renderTarget, oracle);
      if (
        convertToShaderTexture(converted, native, source.colorTexture) !==
        converted
      )
        throw new Error("Conversion changed an existing texture");
    } finally {
      converted.renderTarget.dispose();
    }
    return records;
  } finally {
    pass.dispose();
    source.dispose();
    native.dispose();
  }
};
document.body.dataset.shaderRtt = "ready";
