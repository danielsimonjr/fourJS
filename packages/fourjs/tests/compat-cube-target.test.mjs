import { afterEach, expect, it, vi } from "vitest";
import {
  encodeFloat16,
  getMaterialEnvironment,
  liveRenderTargetCount,
  liveTextureCount,
  textureMemoryBytes,
} from "@fourjs/render";
import { WebglRenderer, readWebglPixelsSync } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import * as F from "../src/compat/webgpu.js";

vi.mock("@fourjs/render-webgl", async (importOriginal) => ({
  ...(await importOriginal()),
  readWebglPixelsSync: vi.fn(),
}));

afterEach(() => {
  vi.restoreAllMocks();
  readWebglPixelsSync.mockReset();
});
const memory = () => [
  liveRenderTargetCount(),
  liveTextureCount(),
  textureMemoryBytes(),
];

function device(gpu = false) {
  const backend = gpu ? WebgpuRenderer.prototype : WebglRenderer.prototype;
  const capabilities = {
    backend: gpu ? "webgpu" : "webgl2",
    floatRenderTargets: true,
    maxTextureSize: 64,
  };
  vi.spyOn(backend, "initialize").mockResolvedValue();
  if (!gpu) vi.spyOn(backend, "initialized", "get").mockReturnValue(true);
  vi.spyOn(backend, "capabilities", "get").mockReturnValue(capabilities);
  vi.spyOn(backend, "resize").mockImplementation(() => {});
  const render = vi.spyOn(backend, "render").mockImplementation(() => {});
  const read = vi
    .spyOn(backend, "readPixels")
    .mockResolvedValue(new Uint8Array(24).buffer);
  const sync = gpu
    ? undefined
    : vi.fn((target) => {
        const values = target.width * target.height * 4;
        if (target.format === "rgba16float")
          return new Float32Array(values).fill(1.5).buffer;
        return Uint8Array.from({ length: values }, (_, i) => i).buffer;
      });
  vi.spyOn(backend, "dispose").mockImplementation(() => {});
  const Renderer = gpu ? F.WebGPURenderer : F.WebGLRenderer;
  const renderer = new Renderer({
    canvas: { width: 64, height: 64, style: {}, getContext: () => null },
  });
  if (sync) {
    readWebglPixelsSync.mockImplementation((native, ...args) => {
      expect(native).toBe(renderer.native);
      return sync(...args);
    });
  }
  return { renderer, render, sync, read, capabilities };
}

it("captures an oriented six-eye atlas synchronously and restores the previous cube address", async () => {
  const before = memory(),
    { renderer, render, sync } = device();
  const cube = new F.WebGLCubeRenderTarget(2),
    previous = new F.WebGLCubeRenderTarget(4);
  const probe = new F.CubeCamera(0.1, 100, cube),
    surface = cube.texture.native;
  expect(cube.texture).toBeInstanceOf(F.CubeTexture);
  expect(cube.texture.isRenderTargetTexture).toBe(true);
  expect(cube.texture.nativeCube).toBeNull();
  expect(
    cube.isCubeRenderTarget &&
      cube.isWebGLRenderTarget &&
      cube.isWebGLCubeRenderTarget,
  ).toBe(true);
  expect(probe.children).toHaveLength(6);
  expect(probe.children.map((c) => c.fov)).toEqual(Array(6).fill(90));
  const origin = new F.Group(),
    scene = new F.Scene();
  origin.position.set(3, 4, 5);
  origin.rotation.y = Math.PI * 0.5;
  origin.add(probe);
  probe.position.set(0, 0, 1);
  probe.layers.set(2);
  renderer.setRenderTarget(previous, 3, 1);
  expect(probe.update(renderer, scene)).toBeUndefined();
  expect(probe.children[0].getWorldPosition(new F.Vector3()).toArray()).toEqual(
    [4, 4, 5],
  );
  expect(probe.children[0].getWorldDirection(new F.Vector3()).z).toBeCloseTo(
    -1,
  );
  expect(probe.children[1].layers.mask).toBe(4);
  expect(renderer.getRenderTarget()).toBe(previous);
  expect(renderer.getActiveCubeFace()).toBe(3);
  expect(renderer.getActiveMipmapLevel()).toBe(1);
  const [, views, , atlas] = render.mock.calls[0];
  expect(views.map((v) => [v.x, v.y])).toEqual([
    [0, 0],
    [2, 0],
    [4, 0],
    [0, 2],
    [2, 2],
    [4, 2],
  ]);
  expect([atlas.width, atlas.height]).toEqual([6, 4]);
  expect(sync).toHaveBeenCalledWith(atlas);
  expect(cube.texture.nativeCube).toBe(surface);
  expect([...cube.readFace(0, 0, 2, 2)]).toEqual([
    0, 1, 2, 3, 4, 5, 6, 7, 24, 25, 26, 27, 28, 29, 30, 31,
  ]);
  const pixels = new Uint8Array(4);
  renderer.readRenderTargetPixels(cube, 1, 1, 1, 1, pixels, 5);
  expect([...pixels]).toEqual([92, 93, 94, 95]);
  expect(
    await renderer.readRenderTargetPixelsAsync(cube, 0, 0, 1, 1, pixels, 1),
  ).toBe(pixels);
  expect([...pixels]).toEqual([8, 9, 10, 11]);
  const material = new F.MeshStandardMaterial({ envMap: cube.texture });
  expect(getMaterialEnvironment(material.native).texture).toBe(surface);
  probe.activeMipmapLevel = 1;
  probe.update(renderer, scene);
  expect([...surface.cubeMips[0]]).toEqual(
    Array.from({ length: 24 }, (_, i) => i),
  );
  renderer.setRenderTarget(cube, 2, 1);
  renderer.render(scene, new F.PerspectiveCamera());
  expect([...surface.cubeMips[0].slice(8, 12)]).toEqual([0, 1, 2, 3]);
  renderer.setRenderTarget(cube, 2);
  renderer.render(scene, new F.PerspectiveCamera());
  expect([...cube.readFace(0, 0, 1, 1, undefined, 2)]).toEqual([0, 1, 2, 3]);
  expect([...cube.readFace(0, 0, 1, 1, undefined, 3)]).toEqual([
    48, 49, 50, 51,
  ]);
  const copy = cube.texture.clone();
  expect(() => copy.toJSON()).toThrow(/runtime/);
  cube.setSize(4);
  cube.setSize(4, 4);
  expect(cube.width).toBe(cube.height);
  expect(cube.size).toBe(4);
  expect(cube.texture.native).toBe(surface);
  expect(surface.data).toBeNull();
  expect(surface.cubeMips).toBeUndefined();
  expect(copy.native.data).toHaveLength(96);
  copy.dispose();
  material.dispose();
  cube.dispose();
  cube.dispose();
  expect([surface.disposed, atlas.disposed, cube.native.disposed]).toEqual([
    true,
    true,
    true,
  ]);
  previous.dispose();
  renderer.dispose();
  expect(memory()).toEqual(before);
});

it("supports bounded local panorama conversion, clear, linear HDR and half-word readback", async () => {
  const before = memory(),
    { renderer, read } = device();
  const options = {
    type: F.HalfFloatType,
    samples: 4,
    magFilter: F.NearestFilter,
    minFilter: F.NearestFilter,
    generateMipmaps: true,
  };
  const hdr = new F.CubeRenderTarget(2, options),
    cube = new F.WebGLCubeRenderTarget(2);
  const panorama = new F.DataTexture(
    new Uint8Array([255, 0, 0, 255, 255, 0, 0, 255]),
    2,
    1,
  );
  expect(cube.fromEquirectangularTexture(renderer, panorama)).toBe(cube);
  expect([...cube.readFace(0, 0, 1, 1, undefined, 4)]).toEqual([
    255, 0, 0, 255,
  ]);
  renderer.setClearColor(0x00ff00, 0.5);
  cube.clear(renderer, false);
  expect([...cube.readFace(0, 0, 1, 1)]).toEqual([255, 0, 0, 255]);
  cube.clear(renderer);
  expect([...cube.readFace(0, 0, 1, 1)]).toEqual([0, 255, 0, 128]);
  hdr.clear(renderer);
  expect([...hdr.readFace(1, 1, 1, 1)]).toEqual([0, 15360, 0, 14336]);
  expect(hdr.texture.native.mipmaps).toBe(true);
  const scene = new F.Scene();
  const probe = new F.CubeCamera(0.1, 3, hdr);
  probe.activeMipmapLevel = 1;
  probe.update(renderer, scene);
  renderer.setRenderTarget(hdr, 1);
  renderer.render(scene, new F.PerspectiveCamera());
  const expected = Array(4).fill(encodeFloat16(1.5));
  expect([
    ...(await renderer.readRenderTargetPixelsAsync(
      hdr,
      0,
      0,
      1,
      1,
      undefined,
      1,
    )),
  ]).toEqual(expected);
  const flat = new F.WebGLRenderTarget(1, 1, options);
  const out = new Uint16Array(4);
  renderer.readRenderTargetPixels(flat, 0, 0, 1, 1, out);
  expect([...out]).toEqual(expected);
  read.mockResolvedValueOnce(new Float32Array(4).fill(1.5).buffer);
  expect([
    ...(await renderer.readRenderTargetPixelsAsync(flat, 0, 0, 1, 1)),
  ]).toEqual(expected);
  expect(() =>
    renderer.readRenderTargetPixels(flat, 0, 0, 1, 1, new Uint8Array(4)),
  ).toThrow(/buffer/);
  expect(() => hdr.fromEquirectangularTexture(renderer, cube.texture)).toThrow(
    /panorama/,
  );
  panorama.dispose();
  expect(() => hdr.fromEquirectangularTexture(renderer, panorama)).toThrow(
    /panorama/,
  );
  flat.dispose();
  cube.dispose();
  hdr.dispose();
  renderer.dispose();
  expect(memory()).toEqual(before);
});

it("rejects malformed options and regions before drawing, and preserves the last complete capture after failures", () => {
  const before = memory(),
    { renderer, render, capabilities, sync } = device();
  for (const value of [0, 1.2, 2048, NaN])
    expect(() => new F.WebGLCubeRenderTarget(value)).toThrow(/raster/);
  for (const options of [
    { type: F.FloatType },
    { format: F.RGBFormat },
    { samples: 2 },
    { minFilter: -1 },
    { minFilter: F.LinearMipmapLinearFilter },
    { magFilter: -1 },
    { colorSpace: F.SRGBColorSpace },
  ])
    expect(() => new F.WebGLCubeRenderTarget(1, options)).toThrow(/RGBA/);
  const cube = new F.CubeRenderTarget(),
    probe = new F.CubeCamera(0.1, 1, cube);
  expect(() => new F.CubeCamera(0.1, 1, {})).toThrow(/target/);
  expect(() => new F.CubeCamera(0.1, 0.1, cube)).toThrow(/clipping/);
  expect(() => cube.setSize(2, 3)).toThrow(/square/);
  expect(() => renderer.setRenderTarget(null, 1)).toThrow(/Face/);
  expect(() => renderer.setRenderTarget(cube, 7)).toThrow(/face/);
  expect(() => renderer.setRenderTarget(cube, 0, 1)).toThrow(/level/);
  expect(renderer.getRenderTarget()).toBeNull();
  expect(() => cube.readFace(0, 0, 1, 1)).toThrow(/clearing/);
  expect(() => cube.readFace(0, 0, 2, 1)).toThrow(/region/);
  expect(() => cube.readFace(0, 0, 1, 1, new Uint16Array(4))).toThrow(/buffer/);
  cube.texture.mapping = F.UVMapping;
  expect(() => cube.clear(renderer)).toThrow(/mapping/);
  cube.texture.mapping = F.CubeReflectionMapping;
  renderer.setClearAlpha(NaN);
  expect(() => cube.clear(renderer)).toThrow(/color/);
  renderer.setClearColor(0xff0000);
  cube.clear(renderer);
  probe.coordinateSystem = -1;
  expect(() => probe.updateCoordinateSystem()).toThrow(/coordinate/);
  const scene = new F.Scene();
  capabilities.maxTextureSize = 2;
  expect(() => probe.update(renderer, scene)).toThrow(/device/);
  capabilities.maxTextureSize = 32;
  const hdr = new F.CubeRenderTarget(1, { type: F.HalfFloatType });
  capabilities.floatRenderTargets = false;
  expect(() => new F.CubeCamera(0.1, 1, hdr).update(renderer, scene)).toThrow(
    /float/,
  );
  expect(render).not.toHaveBeenCalled();
  render.mockImplementationOnce(() => {
    throw new Error("draw failed");
  });
  expect(() => probe.update(renderer, scene)).toThrow(/draw failed/);
  expect(renderer.getRenderTarget()).toBeNull();
  sync.mockReturnValueOnce(new ArrayBuffer(1));
  expect(() => probe.update(renderer, scene)).toThrow(/Incomplete/);
  expect([...cube.readFace(0, 0, 1, 1)]).toEqual([255, 0, 0, 255]);
  probe.update(renderer, scene);
  expect([...cube.readFace(0, 0, 1, 1)]).toEqual([0, 1, 2, 3]);
  cube.dispose();
  hdr.dispose();
  renderer.dispose();
  expect(() => probe.update(renderer, scene)).toThrow(/disposed/);
  expect(memory()).toEqual(before);
});

it("awaits WebGPU staging, preserves newer colors and releases captures on rejection or disposal", async () => {
  const before = memory(),
    { renderer, read } = device(true);
  await renderer.init();
  const cube = new F.CubeRenderTarget(),
    probe = new F.CubeCamera(0.1, 10, cube),
    scene = new F.Scene();
  const capture = probe.update(renderer, scene);
  expect(renderer.getRenderTarget()).toBeNull();
  expect(probe.coordinateSystem).toBe(F.WebGPUCoordinateSystem);
  expect(() => probe.update(renderer, scene)).toThrow(/in progress/);
  expect(() => cube.setSize(2)).toThrow(/resize/);
  renderer.setClearColor(0xff0000);
  cube.clear(renderer);
  await capture;
  expect([...cube.readFace(0, 0, 1, 1)]).toEqual([255, 0, 0, 255]);
  read.mockRejectedValueOnce(new Error("lost device"));
  await expect(probe.update(renderer, scene)).rejects.toThrow(/lost device/);
  await probe.update(renderer, scene);
  expect([...cube.readFace(0, 0, 1, 1)]).toEqual([0, 0, 0, 0]);
  renderer.setRenderTarget(cube, 4);
  const eye = new F.PerspectiveCamera();
  expect(() => renderer.render(scene, eye)).toThrow(/renderAsync/);
  read.mockResolvedValueOnce(new Uint8Array([77, 88, 99, 255]).buffer);
  await renderer.renderAsync(scene, eye);
  expect([...cube.readFace(0, 0, 1, 1, undefined, 4)]).toEqual([
    77, 88, 99, 255,
  ]);
  const pending = probe.update(renderer, scene);
  cube.dispose();
  await expect(pending).rejects.toThrow(/disposed/);
  renderer.dispose();
  expect(memory()).toEqual(before);
});

it("zero-initializes untouched faces and levels when the first draw writes a non-base mip", () => {
  const before = memory(),
    { renderer } = device();
  const cube = new F.WebGLCubeRenderTarget(2, { generateMipmaps: true });
  expect(cube.texture.native.minFilter).toBe("linear-mipmap-linear");
  renderer.setRenderTarget(cube, 1, 1);
  renderer.render(new F.Scene(), new F.PerspectiveCamera());
  expect([...cube.readFace(0, 0, 1, 1)]).toEqual([0, 0, 0, 0]);
  expect([...cube.texture.native.cubeMips[0].slice(0, 8)]).toEqual([
    0, 0, 0, 0, 0, 1, 2, 3,
  ]);
  cube.dispose();
  renderer.dispose();
  expect(memory()).toEqual(before);
});

it.each([false, true])(
  "resolves an attached depth texture only for targets that requested it (webgpu=%s)",
  async (gpu) => {
    const before = memory(),
      { renderer, render, capabilities } = device(gpu);
    const effects = vi
      .spyOn(renderer.native, "renderEffect")
      .mockImplementation(() => {});
    const target = new F.RenderTarget(6, 4);
    const scene = new F.Scene(),
      camera = new F.PerspectiveCamera();
    await renderer.init();
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    expect(effects).not.toHaveBeenCalled();
    const depth = new F.DepthTexture();
    target.depthTexture = depth;
    capabilities.floatRenderTargets = false;
    expect(() => renderer.render(scene, camera)).toThrow(/float/);
    expect(render).toHaveBeenCalledTimes(1);
    capabilities.floatRenderTargets = true;
    renderer.render(scene, camera);
    const first = effects.mock.calls[0][0];
    expect(first.source).toBe(target.texture);
    expect(first.effect.sourceDepth).toBe(true);
    expect(first.target).toBe(depth.native.renderTarget);
    expect([first.target.width, first.target.height]).toEqual([6, 4]);
    renderer.render(scene, camera);
    expect(effects.mock.calls[1][0].target).toBe(first.target);
    depth.image.width = 5;
    expect(() => renderer.render(scene, camera)).toThrow(/resize/);
    depth.image.width = 6;
    target.depthTexture = null;
    renderer.render(scene, camera);
    expect(effects).toHaveBeenCalledTimes(2);
    depth.dispose();
    target.dispose();
    renderer.dispose();
    expect(memory()).toEqual(before);
  },
);

it.each([false, true])(
  "captures an independent depth atlas, clears and publishes a single face (webgpu=%s)",
  async (gpu) => {
    const before = memory(),
      { renderer, sync, read } = device(gpu);
    await renderer.init();
    const depth = new F.CubeDepthTexture(2);
    const cube = new F.WebGLCubeRenderTarget(1, { depthTexture: depth });
    const scene = new F.Scene(),
      probe = new F.CubeCamera(0.1, 10, cube);
    const effects = vi
      .spyOn(renderer.native, "renderEffect")
      .mockImplementation(() => {});
    const bytes = (target) => {
      const n = target.width * target.height * 4;
      if (target.format !== "rgba16float")
        return new Uint8Array(n).fill(150).buffer;
      return new Float32Array(n).fill(target.width === 1 ? 0.25 : 0.75).buffer;
    };
    read.mockImplementation(async (target) => bytes(target));
    sync?.mockImplementation(bytes);
    await probe.update(renderer, scene);
    const first = effects.mock.calls[0][0];
    expect(first.source.renderTarget.depthTexture).toBe(true);
    expect(first.effect.sourceDepth).toBe(true);
    expect(first.target.format).toBe("rgba16float");
    expect([first.target.width, first.target.height]).toEqual([3, 2]);
    const pixels = () => [...new Uint16Array(depth.nativeCube.data.buffer)];
    expect(pixels()).toEqual(Array(24).fill(encodeFloat16(0.75)));
    cube.clear(renderer, false, true);
    expect(pixels()).toEqual(Array(24).fill(encodeFloat16(1)));
    expect(() => renderer.setRenderTarget(cube, 2, 1)).toThrow(/base faces/);
    renderer.setRenderTarget(cube, 2);
    await renderer.renderAsync(scene, new F.PerspectiveCamera());
    const expected = Array(24).fill(encodeFloat16(1));
    expected.fill(encodeFloat16(0.25), 8, 12);
    expect(pixels()).toEqual(expected);
    cube.clear(renderer, true, false);
    expect(pixels()).toEqual(expected);
    const view = depth.nativeCube;
    cube.setSize(2);
    expect(first.target.disposed).toBe(true);
    expect(depth.nativeCube).toBe(view);
    expect(view.data).toBeNull();
    expect(depth.images[0].width).toBe(2);
    renderer.setRenderTarget(cube, 0);
    await renderer.renderAsync(scene, new F.PerspectiveCamera());
    expect(pixels().slice(0, 16)).toEqual(Array(16).fill(encodeFloat16(0.75)));
    expect(pixels().slice(-16)).toEqual(Array(16).fill(encodeFloat16(1)));
    cube.dispose();
    renderer.dispose();
    expect(memory()).toEqual(before);
  },
);

it("publishes neither color nor depth after a stale asynchronous cube readback", async () => {
  const before = memory(),
    { renderer, read } = device(true);
  await renderer.init();
  vi.spyOn(renderer.native, "renderEffect").mockImplementation(() => {});
  const old = new F.CubeDepthTexture();
  const cube = new F.WebGLCubeRenderTarget(1, { depthTexture: old });
  const scene = new F.Scene(),
    probe = new F.CubeCamera(0.1, 10, cube);
  const stalled = probe.update(renderer, scene);
  const fresh = new F.CubeDepthTexture();
  cube.depthTexture = fresh;
  await stalled;
  expect(old.native.data).toBeNull();
  expect(fresh.native.data).toBeNull();
  expect(cube.texture.native.data).toBeNull();
  read
    .mockResolvedValueOnce(new ArrayBuffer(24))
    .mockResolvedValueOnce(new ArrayBuffer(4));
  await expect(probe.update(renderer, scene)).rejects.toThrow(
    /Incomplete cube depth/,
  );
  expect(cube.texture.native.data).toBeNull();
  expect(fresh.native.data).toBeNull();
  old.dispose();
  cube.dispose();
  renderer.dispose();
  expect(memory()).toEqual(before);
});
