import { RenderTarget, Texture, TextureComputation } from "@fourjs/render";
import { ShaderGraphBuilder } from "@fourjs/materials";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import * as T from "three";
import { GPUComputationRenderer } from "three/addons/misc/GPUComputationRenderer.js";
window.computeTextures = async function (gpu) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  r.resize(4, 1);
  const t = new T.WebGLRenderer(),
    reference = new GPUComputationRenderer(4, 1, t);
  function seeds(offset) {
    const bytes = Uint8Array.from(
      { length: 16 },
      (_, i) => (i * 73 + offset) % 256,
    );
    const native = new Texture({
      width: 4,
      height: 1,
      data: bytes,
      role: "data",
      filter: "nearest",
    });
    const upstream = reference.createTexture();
    for (let i = 0; i < 16; i++) upstream.image.data[i] = bytes[i] / 255;
    return { native, upstream };
  }
  const p = seeds(0),
    v = seeds(61);
  const pb = new ShaderGraphBuilder("screen"),
    vb = new ShaderGraphBuilder("screen");
  pb.output.color = pb
    .sampler("source")
    .add(pb.sampler("velocity", pb.attribute("uv").add([0.04, 0])));
  vb.output.color = vb
    .sampler("velocity")
    .subtract(vb.sampler("position").multiply(0.25));
  const n = new TextureComputation(4, 1, [
    { name: "position", initial: p.native, kernel: pb.graph() },
    { name: "velocity", initial: v.native, kernel: vb.graph() },
  ]);
  const pos = reference.addVariable(
    "position",
    "void main(){vec2 uv=gl_FragCoord.xy/resolution.xy;gl_FragColor=texture2D(position,uv)+texture2D(velocity,uv+vec2(.04,0.));}",
    p.upstream,
  );
  const vel = reference.addVariable(
    "velocity",
    "void main(){vec2 uv=gl_FragCoord.xy/resolution.xy;gl_FragColor=texture2D(velocity,uv)-texture2D(position,uv)*0.25;}",
    v.upstream,
  );
  for (const variable of [pos, vel])
    reference.setVariableDependencies(variable, [pos, vel]);
  const error = reference.init();
  if (error) throw Error(error);
  n.initialize(r);
  let maxError = 0,
    minimum = Infinity,
    maximum = -Infinity,
    comparisons = 0;
  for (let i = 0; i < 7; i++) {
    for (const variable of [pos, vel])
      for (const alternate of [false, true]) {
        const actual = new Float32Array(
          await r.readPixels(n.target(variable.name, alternate)),
        );
        const expected = new Float32Array(16);
        t.readRenderTargetPixels(
          alternate
            ? reference.getAlternateRenderTarget(variable)
            : reference.getCurrentRenderTarget(variable),
          0,
          0,
          4,
          1,
          expected,
        );
        for (let j = 0; j < 16; j++) {
          maxError = Math.max(maxError, Math.abs(actual[j] - expected[j]));
          minimum = Math.min(minimum, expected[j]);
          maximum = Math.max(maximum, expected[j]);
          comparisons++;
        }
      }
    n.compute(r);
    reference.compute();
  }
  // Replace only one live generation using external data, keeping its history
  // and the dependent velocity variable intact.
  const replacement = seeds(177);
  n.renderTexture(r, replacement.native, n.target("position"));
  reference.renderTexture(
    replacement.upstream,
    reference.getCurrentRenderTarget(pos),
  );
  let copyError = 0,
    copyCount = 0;
  async function compareCopy(output, referenceOutput) {
    const actual = new Float32Array(await r.readPixels(output));
    const expected = new Float32Array(actual.length);
    t.readRenderTargetPixels(
      referenceOutput,
      0,
      0,
      output.width,
      output.height,
      expected,
    );
    for (let j = 0; j < actual.length; j++) {
      copyCount++;
      copyError = Math.max(copyError, Math.abs(actual[j] - expected[j]));
    }
  }
  for (const alternate of [false, true])
    for (const variable of [pos, vel]) {
      await compareCopy(
        n.target(variable.name, alternate),
        alternate
          ? reference.getAlternateRenderTarget(variable)
          : reference.getCurrentRenderTarget(variable),
      );
    }
  n.compute(r);
  reference.compute();
  await compareCopy(
    n.target("velocity"),
    reference.getCurrentRenderTarget(vel),
  );
  const external = new RenderTarget({
      width: 2,
      height: 1,
      format: "rgba16float",
      depth: false,
    }),
    small = reference.createRenderTarget(2, 1);
  n.renderTexture(r, n.target("velocity").colorTexture, external);
  reference.renderTexture(reference.getCurrentRenderTarget(vel).texture, small);
  await compareCopy(external, small);
  external.dispose();
  small.dispose();
  replacement.native.dispose();
  replacement.upstream.dispose();
  n.dispose();
  p.native.dispose();
  v.native.dispose();
  reference.dispose();
  r.dispose();
  t.dispose();
  return { maxError, minimum, maximum, comparisons, copyCount, copyError };
};
document.body.dataset.computeTextures = "ready";
