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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/texture-computation-page.json" with { type: "json" };
const recorded = recordedPage(recording);
window.computeTextures = async function (gpu) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  r.resize(4, 1);
  const seedBytes = (offset) =>
    Uint8Array.from({ length: 16 }, (_, i) => (i * 73 + offset) % 256);
  const seed = (offset) =>
    new Texture({
      width: 4,
      height: 1,
      data: seedBytes(offset),
      role: "data",
      filter: "nearest",
    });
  const p = seed(0),
    v = seed(61);
  const pb = new ShaderGraphBuilder("screen"),
    vb = new ShaderGraphBuilder("screen");
  pb.output.color = pb
    .sampler("source")
    .add(pb.sampler("velocity", pb.attribute("uv").add([0.04, 0])));
  vb.output.color = vb
    .sampler("velocity")
    .subtract(vb.sampler("position").multiply(0.25));
  const n = new TextureComputation(4, 1, [
    { name: "position", initial: p, kernel: pb.graph() },
    { name: "velocity", initial: v, kernel: vb.graph() },
  ]);
  const names = ["position", "velocity"];
  const label = (name, alternate) => name + (alternate ? " alternate" : "");
  n.initialize(r);
  let maxError = 0,
    minimum = Infinity,
    maximum = -Infinity,
    comparisons = 0;
  for (let i = 0; i < 7; i++) {
    for (const name of names)
      for (const alternate of [false, true]) {
        const actual = new Float32Array(
          await r.readPixels(n.target(name, alternate)),
        );
        const expected = r187(label(name, alternate));
        for (let j = 0; j < 16; j++) {
          maxError = Math.max(maxError, Math.abs(actual[j] - expected[j]));
          minimum = Math.min(minimum, expected[j]);
          maximum = Math.max(maximum, expected[j]);
          comparisons++;
        }
      }
    n.compute(r);
  }
  // Replace only one live generation using external data, keeping its history
  // and the dependent velocity variable intact.
  const replacement = seed(177);
  n.renderTexture(r, replacement, n.target("position"));
  let copyError = 0,
    copyCount = 0;
  async function compareCopy(output, expected) {
    const actual = new Float32Array(await r.readPixels(output));
    for (let j = 0; j < actual.length; j++) {
      copyCount++;
      copyError = Math.max(copyError, Math.abs(actual[j] - expected[j]));
    }
  }
  for (const alternate of [false, true])
    for (const name of names)
      await compareCopy(
        n.target(name, alternate),
        r187("replaced " + label(name, alternate)),
      );
  n.compute(r);
  await compareCopy(n.target("velocity"), r187("recomputed velocity"));
  const external = new RenderTarget({
    width: 2,
    height: 1,
    format: "rgba16float",
    depth: false,
  });
  n.renderTexture(r, n.target("velocity").colorTexture, external);
  await compareCopy(external, r187("external"));
  external.dispose();
  replacement.dispose();
  n.dispose();
  p.dispose();
  v.dispose();
  r.dispose();
  return { maxError, minimum, maximum, comparisons, copyCount, copyError };
};
document.body.dataset.computeTextures = "ready";
