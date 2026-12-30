import { expect, it, vi } from "vitest";
import * as F from "../src/compat/webgpu.js";

it("keeps a stable map while WebGL textures change and borrows each handle", () => {
  const one = {},
    two = {};
  const owner = {
    isTexture: vi.fn((t) => t === one || t === two),
    deleteTexture: vi.fn(),
  };
  const map = new F.ExternalTexture(null, 3, 2);
  const view = map.native;
  expect(view.externalRecord(owner)).toBeNull();
  expect(() => map.validate()).toThrow(/live/);
  map.sourceTexture = {};
  expect(() => view.externalRecord(owner)).toThrow(/live/);
  map.sourceTexture = one;
  map.validate();
  expect(view.externalRecord(owner).texture).toBe(one);
  expect(() => view.externalRecord({})).toThrow(/another/);
  const copy = map.clone();
  expect(copy.native).not.toBe(view);
  expect(copy.sourceTexture).toBe(one);
  expect(copy.native.externalRecord(owner).texture).toBe(one);
  expect(copy.nativeCube).toBeNull();
  const version = map.version;
  map.sourceTexture = one;
  expect(map.version).toEqual(version);
  map.sourceTexture = two;
  expect(map.native).toBe(view);
  expect(view.externalRecord(owner).texture).toBe(two);
  expect(() => map.toJSON()).toThrow(/Rebind/);
  map.dispose();
  map.dispose();
  expect(view.externalRecord(owner)).toBeNull();
  expect(() => (map.sourceTexture = one)).toThrow(/disposed/);
  expect(() => map.native).toThrow(/disposed/);
  expect(() => copy.copy(map)).toThrow(/live/);
  expect(copy.native.externalRecord(owner).texture).toBe(one);
  copy.dispose();
  expect(owner.deleteTexture).not.toHaveBeenCalled();
});

it("copies dimensions and uses a checked device import for WebGPU handles", async () => {
  expect(() => new F.ExternalTexture({}, 0, 1)).toThrow(/dimensions/);
  const texture = {
    dimension: "2d",
    depthOrArrayLayers: 1,
    width: 4,
    height: 2,
    mipLevelCount: 1,
    createView: () => ({}),
    destroy: vi.fn(),
  };
  const device = {
    createSampler: vi.fn(() => ({})),
    createBindGroupLayout: () => ({}),
    createBindGroup: () => ({}),
    pushErrorScope: vi.fn(),
    popErrorScope: async () => null,
  };
  const dest = new F.ExternalTexture(texture);
  const view = dest.native;
  expect(() => view.externalRecord(device)).toThrow(/fromWebGPU/);
  const map = await F.ExternalTexture.fromWebGPU(device, texture, "nearest");
  expect(map.magFilter).toBe(F.NearestFilter);
  expect(device.createSampler).toHaveBeenCalledWith(
    expect.objectContaining({ minFilter: "nearest" }),
  );
  expect(dest.copy(dest)).toBe(dest);
  dest.copy(map);
  expect(dest.native).toBe(view);
  expect([view.width, view.height]).toEqual([4, 2]);
  map.dispose();
  expect(view.externalRecord(device).texture).toBe(texture);
  dest.dispose();
  expect(texture.destroy).not.toHaveBeenCalled();
});

it("allocates independent bounded framebuffer storage and validates pixel layout", () => {
  expect(() => new F.FramebufferTexture(-2, 2)).toThrow(RangeError);
  expect(() => new F.FramebufferTexture(8192, 8192)).toThrow(RangeError);
  const map = new F.FramebufferTexture(4, 2);
  expect(map.isFramebufferTexture).toBe(true);
  expect(map.native.format).toBe("rgba8unorm");
  expect(map.nativeCube).toBeNull();
  const version = map.source.version;
  const copy = map.clone();
  expect(map.source.version).toBe(version);
  expect(map.source).not.toBe(copy.source);
  expect(copy.native).not.toBe(map.native);
  expect(copy.copy(copy)).toBe(copy);
  copy.type = F.HalfFloatType;
  copy.needsUpdate = true;
  expect(copy.native.format).toBe("rgba16float");
  copy.colorSpace = F.SRGBColorSpace;
  expect(() => copy.validate()).toThrow(/linear/);
  expect(() => copy.copy(new F.Texture())).toThrow(/FramebufferTexture/);
  expect(() => copy.toJSON()).toThrow(/framebuffer/);
  copy.dispose();
  map.dispose();
});
