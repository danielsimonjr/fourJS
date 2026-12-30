import { afterEach, expect, it, vi } from "vitest";
import {
  liveRenderTargetCount,
  liveTextureCount,
  textureMemoryBytes,
  renderTargetMemoryBytes,
} from "@fourjs/render";
import {
  WebglRenderer,
  copyWebglTextureSlice,
  readWebglTextureSlice,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  copyWebgpuTextureSlice,
  readWebgpuTextureSlice,
} from "@fourjs/render-webgpu";
import * as F from "../src/compat/webgpu.js";

vi.mock("@fourjs/render-webgl", async (importOriginal) => ({
  ...(await importOriginal()),
  copyWebglTextureSlice: vi.fn(),
  readWebglTextureSlice: vi.fn(),
}));
vi.mock("@fourjs/render-webgpu", async (importOriginal) => ({
  ...(await importOriginal()),
  copyWebgpuTextureSlice: vi.fn(),
  readWebgpuTextureSlice: vi.fn(),
}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
const memory = () => [
  liveRenderTargetCount(),
  liveTextureCount(),
  textureMemoryBytes(),
  renderTargetMemoryBytes(),
];

function device(gpu = false) {
  const backend = gpu ? WebgpuRenderer.prototype : WebglRenderer.prototype;
  const caps = { maxTextureSize: 512, floatRenderTargets: true };
  vi.spyOn(backend, "initialize").mockResolvedValue();
  if (!gpu) vi.spyOn(backend, "initialized", "get").mockReturnValue(true);
  else
    vi.spyOn(backend, "nativeDevice", "get").mockReturnValue({
      limits: { maxTextureDimension3D: 32, maxTextureArrayLayers: 8 },
    });
  vi.spyOn(backend, "capabilities", "get").mockReturnValue(caps);
  vi.spyOn(backend, "resize").mockImplementation(() => {});
  vi.spyOn(backend, "dispose").mockImplementation(() => {});
  const draw = vi.spyOn(backend, "render").mockImplementation(() => {});
  const canvas = {
    width: 64,
    height: 64,
    getContext: () => ({
      getParameter: (value) => (value === 0x8073 ? 32 : 8),
    }),
  };
  const renderer = gpu
    ? new F.WebGPURenderer({ canvas })
    : new F.WebGLRenderer({ canvas });
  const copy = gpu ? copyWebgpuTextureSlice : copyWebglTextureSlice;
  const read = gpu ? readWebgpuTextureSlice : readWebglTextureSlice;
  return { renderer, caps, draw, copy, read };
}

it.each([
  [F.RenderTarget3D, F.RenderTarget, F.Data3DTexture, "isRenderTarget3D", "3d"],
  [
    F.WebGL3DRenderTarget,
    F.WebGLRenderTarget,
    F.Data3DTexture,
    "isWebGL3DRenderTarget",
    "3d",
  ],
  [
    F.WebGLArrayRenderTarget,
    F.WebGLRenderTarget,
    F.DataArrayTexture,
    "isWebGLArrayRenderTarget",
    "array",
  ],
])(
  "keeps %s dimensions, native identity and ownership through resize",
  (Constructor, Base, Kind, tag, dimension) => {
    const before = memory(),
      target = new Constructor(7, 3, 5);
    const map = target.texture,
      native = map.native;
    expect(target).toBeInstanceOf(Base);
    expect(target[tag]).toBe(true);
    expect(map).toBeInstanceOf(Kind);
    expect(map.isRenderTargetTexture).toBe(true);
    expect(native).toMatchObject({
      width: 7,
      height: 3,
      depth: 5,
      dimension,
      data: null,
    });
    expect(() => map.toJSON()).toThrow(/runtime/);
    const clone = map.clone();
    expect(clone.native).not.toBe(native);
    clone.dispose();
    target.setSize(8, 6, 3);
    expect([target.width, target.height, target.depth]).toEqual([8, 6, 3]);
    expect(target.texture).toBe(map);
    expect(map.native).toBe(native);
    expect(native).toMatchObject({ width: 8, height: 6, depth: 3 });
    const revision = native.version;
    target.setSize(8, 6);
    expect(native.version).toBe(revision);
    expect(() => target.setSize(10, 10, 0)).toThrow(/depth/);
    expect(() => target.setSize(18000, 1, 1)).toThrow(/dimension/);
    expect([map.width, map.height, map.depth]).toEqual([8, 6, 3]);
    expect(native.version).toBe(revision);
    target.dispose();
    target.dispose();
    expect(native.disposed).toBe(true);
    expect(() => target.setSize(1, 1)).toThrow(/Disposed/);
    expect(memory()).toEqual(before);
    const blank = new Constructor();
    expect(blank.depth).toBe(1);
    blank.dispose();
  },
);

it("accounts for every mip and layer and the draw surface before acquiring GPU resources", () => {
  const before = memory();
  for (const options of [
    { format: F.RGBFormat },
    { type: F.FloatType },
    { colorSpace: F.SRGBColorSpace },
    { magFilter: -1 },
    { minFilter: -1 },
    { minFilter: F.LinearMipmapLinearFilter },
    { samples: 2 },
    { wrapR: 333 },
    { type: F.HalfFloatType, format: F.RedFormat },
  ])
    expect(() => new F.WebGL3DRenderTarget(1, 2, 3, options)).toThrow(
      RangeError,
    );
  expect(() => new F.RenderTarget3D(1024, 1024, 17)).toThrow(/64 MiB/);
  expect(
    () =>
      new F.WebGLArrayRenderTarget(1024, 1024, 16, { generateMipmaps: true }),
  ).toThrow(/mip chain/);
  expect(
    () => new F.RenderTarget3D(4096, 4096, 1, { format: F.RedFormat }),
  ).toThrow(/surface/);
  expect(() => new F.WebGLArrayRenderTarget(0, 2, 2)).toThrow(/dimensions/);
  expect(() => new F.RenderTarget3D(1, 1, -1)).toThrow(/depth/);
  const target = new F.RenderTarget3D(1, 1, 3, {
    depthBuffer: false,
    samples: 4,
    wrapS: F.RepeatWrapping,
    wrapT: F.RepeatWrapping,
    wrapR: F.RepeatWrapping,
    minFilter: F.NearestFilter,
    magFilter: F.NearestFilter,
  });
  expect(target.texture.native.wrapR).toBe("repeat");
  expect(target.native.samples).toBe(4);
  target.texture.type = F.HalfFloatType;
  target.texture.needsUpdate = true;
  expect(() => target.layers.address(0, 0)).toThrow(/component/);
  target.dispose();
  expect(memory()).toEqual(before);
});

it.each([false, true])(
  "routes layer and mip to the selected GPU backend (WebGPU = %s)",
  async (gpu) => {
    const before = memory(),
      { renderer, draw, copy, read, caps } = device(gpu);
    await renderer.init();
    const scene = new F.Scene(),
      eye = new F.PerspectiveCamera();
    const volume = new F.WebGL3DRenderTarget(8, 4, 5, {
      generateMipmaps: true,
    });
    const array = new F.WebGLArrayRenderTarget(8, 4, 5, {
      generateMipmaps: true,
    });
    renderer.setRenderTarget(volume, 1, 1);
    const frame = new F.FramebufferTexture();
    expect(() => renderer.copyFramebufferToTexture(frame)).toThrow(/2D target/);
    frame.dispose();
    expect(() => renderer.setRenderTarget(volume, 2, 1)).toThrow(/layer/);
    expect(() => renderer.setRenderTarget(volume, 1, 5)).toThrow(/mip/);
    expect(() => renderer.setRenderTarget(array, 5)).toThrow(/layer/);
    expect([
      renderer.getActiveCubeFace(),
      renderer.getActiveMipmapLevel(),
    ]).toEqual([1, 1]);
    renderer.render(scene, eye);
    expect(draw.mock.calls[0][3]).toBe(volume.native);
    expect([volume.native.width, volume.native.height]).toEqual([4, 2]);
    expect([volume.width, volume.height, volume.depth]).toEqual([8, 4, 5]);
    expect(copy).toHaveBeenCalledWith(renderer.native, volume.native, {
      texture: volume.texture.native,
      layer: 1,
      mipLevel: 1,
    });
    renderer.setRenderTarget(array, 4, 1);
    await renderer.renderAsync(scene, eye);
    expect(copy).toHaveBeenLastCalledWith(renderer.native, array.native, {
      texture: array.texture.native,
      layer: 4,
      mipLevel: 1,
    });
    const bytes = new Uint8Array([6, 7, 8, 9]);
    read.mockReturnValue(bytes.buffer);
    const out = new Uint8Array(4);
    expect(
      await renderer.readRenderTargetPixelsAsync(array, 3, 1, 1, 1, out, 4, 1),
    ).toBe(out);
    expect(out).toEqual(bytes);
    expect(read).toHaveBeenCalledWith(
      renderer.native,
      { texture: array.texture.native, layer: 4, mipLevel: 1 },
      expect.objectContaining({ x: 3, y: 1, width: 1, height: 1 }),
    );
    await expect(
      renderer.readRenderTargetPixelsAsync(array, 4, 1, 1, 1, out, 4, 1),
    ).rejects.toThrow();
    await expect(
      renderer.readRenderTargetPixelsAsync(volume, 0, 0, 1, 1, out, 2, 1),
    ).rejects.toThrow();
    if (!gpu) {
      out.fill(0);
      renderer.readRenderTargetPixels(array, 3, 1, 1, 1, out, 4, 1);
      expect(out).toEqual(bytes);
    }
    draw.mockImplementationOnce(() => {
      throw new Error("draw failed");
    });
    expect(() => renderer.render(scene, eye)).toThrow(/draw failed/);
    expect(copy).toHaveBeenCalledTimes(2);
    array.setSize(2, 2, 3);
    expect(() => renderer.render(scene, eye)).toThrow(/layer/);
    const hdr = new F.RenderTarget3D(1, 1, 2, { type: F.HalfFloatType });
    renderer.setRenderTarget(hdr);
    caps.floatRenderTargets = false;
    expect(() => renderer.render(scene, eye)).toThrow(/float/);
    caps.floatRenderTargets = true;
    read.mockReturnValue(new Float32Array([0, 0.5, 1, 2]).buffer);
    expect([
      ...(await renderer.readRenderTargetPixelsAsync(hdr, 0, 0, 1, 1)),
    ]).toEqual([0, 14336, 15360, 16384]);
    array.setSize(1, 1, 9);
    renderer.setRenderTarget(array);
    expect(() => renderer.render(scene, eye)).toThrow(/device/);
    volume.setSize(33, 2);
    renderer.setRenderTarget(volume);
    expect(() => renderer.render(scene, eye)).toThrow(/device/);
    volume.dispose();
    await expect(
      renderer.readRenderTargetPixelsAsync(volume, 0, 0, 1, 1),
    ).rejects.toThrow(/live/);
    hdr.dispose();
    array.dispose();
    renderer.dispose();
    expect(memory()).toEqual(before);
  },
);

it("caps the padded staging and expanded HDR result of a requested region", async () => {
  const before = memory(),
    { renderer, caps, read } = device();
  await renderer.init();
  caps.maxTextureSize = 1e6;
  const tall = new F.WebGLArrayRenderTarget(4095, 4097, 1, {
    depthBuffer: false,
  });
  const hdr = new F.WebGLArrayRenderTarget(2800, 1600, 1, {
    type: F.HalfFloatType,
    depthBuffer: false,
  });
  await expect(
    renderer.readRenderTargetPixelsAsync(tall, 0, 0, 4095, 4097),
  ).rejects.toThrow(/64 MiB/);
  await expect(
    renderer.readRenderTargetPixelsAsync(hdr, 0, 0, 2800, 1600),
  ).rejects.toThrow(/64 MiB/);
  expect(read).not.toHaveBeenCalled();
  tall.dispose();
  hdr.dispose();
  renderer.dispose();
  expect(memory()).toEqual(before);
});

it("keeps ordinary depth attachments unattached when layered depth is requested", () => {
  const before = memory();
  const depth = new F.DepthTexture(2, 2);
  expect(() => new F.RenderTarget3D(2, 2, 2, { depthTexture: depth })).toThrow(
    /Layered/,
  );
  const array = new F.WebGLArrayRenderTarget();
  expect(() => (array.depthTexture = depth)).toThrow(/Layered/);
  expect(depth.renderTarget).toBeNull();
  expect(array.depthTexture).toBeNull();
  array.dispose();
  depth.dispose();
  expect(memory()).toEqual(before);
});
