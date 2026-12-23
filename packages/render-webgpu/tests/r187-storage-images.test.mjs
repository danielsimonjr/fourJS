import { supportedCompressedFormats } from "../src/wgpu-texture.js";
import { expect, it } from "vitest";
import {
  createRecordingGpu,
  withHostGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
import {
  WebgpuRenderer,
  WebgpuDepthCube,
  WgpuComputeCache,
} from "../src/index.js";

it("maps the r187 storage shapes to distinct compute layouts and preserves array layers at mip one", async () => {
  const gpu = createRecordingGpu(),
    renderer = new WebgpuRenderer();
  await withHostGpu(gpu.gpu, () => renderer.initialize({ canvas: gpu.canvas }));
  try {
    for (const { extra, viewDimension, depth, slices } of [
      { extra: {}, viewDimension: "2d", depth: 1, slices: 1 },
      { extra: { depth: 4 }, viewDimension: "3d", depth: 4, slices: 2 },
      { extra: { layers: 4 }, viewDimension: "2d-array", depth: 4, slices: 4 },
    ]) {
      const texture = renderer.createStorageTexture({
        width: 6,
        height: 4,
        ...extra,
        mipLevelCount: 2,
      });
      // The r187 storage textures report these sizes after setSize.
      expect([texture.width, texture.height, texture.depth]).toEqual([
        6,
        4,
        depth,
      ]);
      expect(gpu.callsOf("device.createTexture").at(-1).args[0]).toMatchObject({
        dimension: viewDimension === "3d" ? "3d" : "2d",
        size: [6, 4, texture.depth],
      });
      expect(texture.externalRecord(renderer.nativeDevice).byteLength).toBe(
        4 * (24 * texture.depth + 6 * slices),
      );
      expect(gpu.callsOf("texture.createView").at(-1).args[1]).toMatchObject({
        dimension: viewDimension,
      });
      renderer.compute({
        shader: "kernel",
        workgroups: [1, 1, 1],
        bindings: [{ texture, mipLevel: 1 }],
      });
      expect(
        gpu.callsOf("device.createBindGroupLayout").at(-1).args[0].entries[0]
          .storageTexture.viewDimension,
      ).toBe(viewDimension);
      expect(gpu.callsOf("texture.createView").at(-1).args[1]).toEqual({
        dimension: viewDimension,
        baseMipLevel: 1,
        mipLevelCount: 1,
      });
      expect(
        (await renderer.readStorageTexture(texture, slices - 1, 1)).byteLength,
      ).toBe(24);
      expect(
        gpu.callsOf("encoder.copyTextureToBuffer").at(-1).args[0],
      ).toMatchObject({ origin: [0, 0, slices - 1], mipLevel: 1 });
      await expect(
        renderer.readStorageTexture(texture, slices, 1),
      ).rejects.toThrow(/slice/);
      texture.dispose();
    }
  } finally {
    renderer.dispose();
  }
});
it("validates array layers independently of 2D extents and never derives mip count from layers", () => {
  const gpu = createRecordingGpu();
  const cache = new WgpuComputeCache({
    ...gpu.device,
    limits: { maxTextureArrayLayers: 5, maxTextureDimension2D: 2 },
  });
  const make = (layers, extra = {}) =>
    cache.createStorageTexture(
      { width: 2, height: 2, layers, ...extra },
      false,
    );
  for (const layers of [0, 1.5, 6])
    expect(() => make(layers)).toThrow(/layers/);
  expect(() => make(1, { depth: 1 })).toThrow(/both/);
  expect(() => make(5, { mipLevelCount: 3 })).toThrow(/mip count/);
  expect(gpu.callsOf("device.createTexture")).toHaveLength(0);
  expect(make(5).depth).toBe(5);
  expect(make(1).dimension).toBe("array");
  cache.dispose();
});
it("allocates six square depth views matching CubeDepthTexture", async () => {
  const gpu = createRecordingGpu(),
    renderer = new WebgpuRenderer();
  await withHostGpu(gpu.gpu, () => renderer.initialize({ canvas: gpu.canvas }));
  const native = new WebgpuDepthCube(renderer, 7);
  try {
    const { size, format } = gpu.callsOf("device.createTexture").at(-1).args[0];
    expect(format).toBe("depth32float");
    expect(size).toEqual([7, 7, 6]);
    expect(
      gpu
        .callsOf("texture.createView")
        .slice(-6)
        .map((c) => c.args[1].baseArrayLayer),
    ).toEqual([0, 1, 2, 3, 4, 5]);
  } finally {
    native.dispose();
    renderer.dispose();
  }
});
it("matches r187 integral drawing-buffer dimensions", async () => {
  const gpu = createRecordingGpu(),
    native = new WebgpuRenderer();
  await withHostGpu(gpu.gpu, () => native.initialize({ canvas: gpu.canvas }));
  try {
    // The last column is the drawing buffer size of the r187 CanvasTarget,
    // Renderer, WebGPURenderer and Backend. After setPixelRatio(1) and
    // setSize(h, w) their size is [h, w].
    for (const [w, h, scale, buffer] of [
      [6, 4, 1.5, [9, 6]],
      [13, 5, 2, [26, 10]],
      [3, 7, 1, [3, 7]],
    ]) {
      native.resize(w, h, scale);
      expect([gpu.canvas.width, gpu.canvas.height]).toEqual(buffer);
      native.resize(h, w);
      expect([gpu.canvas.width, gpu.canvas.height]).toEqual([h, w]);
      native.resize(w, h, scale);
      expect([gpu.canvas.width, gpu.canvas.height]).toEqual(buffer);
    }
  } finally {
    native.dispose();
  }
});

it("maps WebGPU device features to supported compression families", () => {
  for (const name of ["bc", "etc2", "astc"]) {
    const features = new Set(["texture-compression-" + name]);
    const formats = supportedCompressedFormats(features);
    for (const [family, format] of [
      ["bc", "bc7-rgba-unorm"],
      ["astc", "astc-4x4-unorm"],
      ["etc2", "etc2-rgba8unorm"],
    ]) {
      // WebGPUBackend.hasFeature in r187 is true for the same family only.
      expect(formats.includes(format)).toBe(family === name);
    }
  }
});
