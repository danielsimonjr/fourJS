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
import * as T from "three/webgpu";
import { convertToTexture, rtt, texture, uniform, uv, vec4 } from "three/tsl";

window.shaderRenderTextureProbe = async function (gpu) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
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
  const gain = uniform(0.25),
    node = vec4(uv().x.mul(0.75).add(0.02), gain, 0.125, 1);
  const upstream = rtt(node, null, null, {
    resolutionScale: 0.5,
    type: T.UnsignedByteType,
  });
  const consumer = new T.MeshBasicNodeMaterial();
  consumer.fragmentNode = upstream;
  const quad = new T.QuadMesh(consumer);
  ref.setSize(8, 2);
  const presentation = new T.RenderTarget(8, 2);
  ref.setRenderTarget(presentation);
  const records = [];
  async function compare(actual, expected) {
    const pixels = [...new Uint8Array(await native.readPixels(actual))];
    const oracle = Array.from(
      await ref.readRenderTargetPixelsAsync(
        expected,
        0,
        0,
        expected.width,
        expected.height,
      ),
    );
    records.push({
      actual: pixels,
      expected: oracle,
      width: actual.width,
      height: actual.height,
    });
  }
  try {
    quad.render(ref); // Set up r187’s graph before driving individual frame updates.
    for (const mode of ["first", "cached", "invalidated", "resized"]) {
      if (mode === "cached") {
        pass.autoUpdate = upstream.autoUpdate = false;
        // r187 marks a resized target dirty for an extra refresh. Freeze the populated image.
        upstream.textureNeedsUpdate = false;
        uniforms.gain = gain.value = 0.75;
      }
      if (mode === "invalidated") {
        pass.invalidate();
        upstream.textureNeedsUpdate = true;
      }
      if (mode === "resized") {
        pass.autoUpdate = upstream.autoUpdate = true;
        source.resize(6, 2);
        ref.setSize(6, 2);
      }
      pass.update(native, source.colorTexture);
      upstream.updateBefore({ renderer: ref });
      await compare(pass.target, upstream.renderTarget);
    }
    const converted = convertToShaderTexture(
      effect,
      native,
      source.colorTexture,
      { size: [3, 1], format: "rgba8" },
    );
    const upstreamConverted = convertToTexture(node, 3, 1, {
      type: T.UnsignedByteType,
    });
    try {
      consumer.fragmentNode = upstreamConverted;
      consumer.needsUpdate = true;
      quad.render(ref);
      await compare(converted.renderTarget, upstreamConverted.renderTarget);
      const image = texture(upstreamConverted.value);
      if (
        convertToTexture(image) !== image ||
        convertToShaderTexture(converted, native, source.colorTexture) !==
          converted
      )
        throw new Error("Conversion changed an existing texture");
    } finally {
      converted.renderTarget.dispose();
      upstreamConverted.dispose();
    }
    return records;
  } finally {
    pass.dispose();
    source.dispose();
    upstream.dispose();
    consumer.dispose();
    native.dispose();
    presentation.dispose();
    await ref.dispose();
  }
};
document.body.dataset.shaderRtt = "ready";
