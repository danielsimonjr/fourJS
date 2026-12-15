import { supportedCompressedFormats } from "../src/wgpu-texture.js";
import { expect, it } from "vitest";
import {
  StorageArrayTexture,
  Storage3DTexture,
  StorageTexture,
  CubeDepthTexture,
  CanvasTarget,
  Backend,
  Renderer,
  WebGPURenderer,
  WebGPUBackend,
  Vector2,
} from "three/webgpu";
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
    const plane = new StorageTexture(1, 1);
    const volume = new Storage3DTexture(1, 1, 1);
    const array = new StorageArrayTexture(1, 1, 1);
    for (const { ref, resize, extra, viewDimension, slices } of [
      {
        ref: plane,
        resize: () => plane.setSize(6, 4),
        extra: {},
        viewDimension: "2d",
        slices: 1,
      },
      {
        ref: volume,
        resize: () => volume.setSize(6, 4, 4),
        extra: { depth: 4 },
        viewDimension: "3d",
        slices: 2,
      },
      {
        ref: array,
        resize: () => array.setSize(6, 4, 4),
        extra: { layers: 4 },
        viewDimension: "2d-array",
        slices: 4,
      },
    ]) {
      let invalidations = 0;
      ref.addEventListener("dispose", () => invalidations++);
      resize();
      resize();
      expect(invalidations).toBe(1);
      const texture = renderer.createStorageTexture({
        width: 6,
        height: 4,
        ...extra,
        mipLevelCount: 2,
      });
      expect([texture.width, texture.height, texture.depth]).toEqual([
        ref.image.width,
        ref.image.height,
        ref.image.depth ?? 1,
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
      ref.dispose();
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
  const ref = new CubeDepthTexture(7),
    native = new WebgpuDepthCube(renderer, 7);
  try {
    const { size, format } = gpu.callsOf("device.createTexture").at(-1).args[0];
    expect(format).toBe("depth32float");
    expect(size).toEqual([
      ref.images[0].width,
      ref.images[0].height,
      ref.images.length,
    ]);
    expect(
      gpu
        .callsOf("texture.createView")
        .slice(-6)
        .map((c) => c.args[1].baseArrayLayer),
    ).toEqual(ref.images.map((_, i) => i));
  } finally {
    native.dispose();
    ref.dispose();
    renderer.dispose();
  }
});
it("matches integral drawing-buffer dimensions across canvas targets and backends", async () => {
  const gpu = createRecordingGpu(),
    native = new WebgpuRenderer();
  await withHostGpu(gpu.gpu, () => native.initialize({ canvas: gpu.canvas }));
  const canvas = () => ({ width: 2, height: 2 });
  const target = new CanvasTarget(canvas());
  const backend = new Backend({ canvas: canvas() });
  const renderer = new Renderer(backend);
  await backend.init(renderer);
  const webgpu = new WebGPURenderer({ canvas: canvas() });
  try {
    for (const [w, h, scale] of [
      [6, 4, 1.5],
      [13, 5, 2],
      [3, 7, 1],
    ]) {
      native.resize(w, h, scale);
      const expected = [gpu.canvas.width, gpu.canvas.height];
      expect(expected).toEqual([w * scale, h * scale]);
      target.setDrawingBufferSize(w, h, scale);
      renderer.setCanvasTarget(target);
      expect(renderer.getCanvasTarget()).toBe(target);
      expect(renderer.getDrawingBufferSize(new Vector2()).toArray()).toEqual(
        expected,
      );
      expect(target.getPixelRatio()).toBe(scale);
      target.setPixelRatio(1);
      target.setSize(h, w, false);
      native.resize(h, w);
      expect(target.getSize(new Vector2()).toArray()).toEqual([
        gpu.canvas.width,
        gpu.canvas.height,
      ]);
      expect(renderer.getSize(new Vector2()).toArray()).toEqual([
        gpu.canvas.width,
        gpu.canvas.height,
      ]);
      native.resize(w, h, scale);
      renderer.setDrawingBufferSize(w, h, scale);
      expect(target.getDrawingBufferSize(new Vector2()).toArray()).toEqual(
        expected,
      );
      webgpu.setDrawingBufferSize(w, h, scale);
      expect(webgpu.getDrawingBufferSize(new Vector2()).toArray()).toEqual(
        expected,
      );
      expect(backend.getDrawingBufferSize().toArray()).toEqual(expected);
    }
  } finally {
    native.dispose();
  }
});

it("maps WebGPUBackend device features to supported compression families", () => {
  const backend = new WebGPUBackend();
  for (const name of ["bc", "etc2", "astc"]) {
    const features = new Set(["texture-compression-" + name]);
    backend.device = { features };
    const formats = supportedCompressedFormats(features);
    for (const [family, format] of [
      ["bc", "bc7-rgba-unorm"],
      ["astc", "astc-4x4-unorm"],
      ["etc2", "etc2-rgba8unorm"],
    ]) {
      expect(formats.includes(format)).toBe(
        backend.hasFeature("texture-compression-" + family),
      );
      expect(formats.includes(format)).toBe(family === name);
    }
  }
});
