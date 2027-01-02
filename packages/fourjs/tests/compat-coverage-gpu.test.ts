import { describe, expect, it } from "vitest";
import { GPUComputationRenderer } from "../src/compat/addons/misc/GPUComputationRenderer.js";

const filled = (gpu: GPUComputationRenderer, value: number) => {
  const texture = gpu.createTexture();
  texture.image.data.fill(value);
  return texture;
};

describe("GPUComputationRenderer targets", () => {
  it("keeps pixels on a resize to the same size", () => {
    const gpu = new GPUComputationRenderer(2, 2);
    const target = gpu.createRenderTarget();
    target.texture.image.data[0] = 5;
    target.setSize(2, 2);
    expect(target.texture.image.data[0]).toBe(5);
    target.texture.needsUpdate = false;
    target.setSize(3, 2);
    expect(target.texture.image.data).toHaveLength(24);
    target.dispose();
  });

  it("leaves foreign targets alone", () => {
    const gpu = new GPUComputationRenderer(1, 1);
    const foreign = new GPUComputationRenderer(1, 1).createRenderTarget();
    gpu.renderTexture(filled(gpu, 3), foreign);
    expect(foreign.texture.image.data[0]).toBe(0);

    const kernel = gpu.addVariable("k", () => [1, 1, 1, 1], filled(gpu, 0));
    kernel.renderTargets[1] = foreign;
    const text = gpu.addVariable("s", "void main() {}", filled(gpu, 0));
    text.renderTargets[0] = foreign;
    gpu.compute();
    expect(foreign.texture.image.data[0]).toBe(0);
    gpu.dispose();
  });
});
