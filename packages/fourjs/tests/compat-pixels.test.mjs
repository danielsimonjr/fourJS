import { afterEach, expect, it, vi } from "vitest";
import * as T from "../src/compat/three.js";
import * as Modern from "../src/compat/webgpu.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const evidence = (path) => recorded(new URL("../../" + path, import.meta.url));
const manager = T.ColorManagement;
const linear = T.LinearSRGBColorSpace;
const srgb = T.SRGBColorSpace;

afterEach(() => {
  manager.enabled = true;
  manager.workingColorSpace = linear;
  vi.unstubAllGlobals();
});

// Recorded sRGB values come from Math.pow and differ by a few ULP across libm implementations.
function expectRelativeClose(actual, expected, label) {
  expect(actual).toHaveLength(expected.length);
  for (let i = 0; i < expected.length; i++) {
    const a = actual[i];
    const b = expected[i];
    expect(
      Math.abs(a - b) <= 1e-14 * Math.max(1, Math.abs(b)),
      label ?? "channel " + i + ": " + a + " vs " + b,
    ).toBe(true);
  }
}

it("matches the recorded sRGB transfer through signed and extended components", () => {
  const check = evidence("math/tests/coordinate-reference.test.mjs").inOrder(
    "ColorManagement conversion in both sRGB",
  );
  expect(manager).toBe(Modern.ColorManagement);
  expect(manager.enabled).toBe(true);
  expect(manager.workingColorSpace).toBe(linear);
  for (const [from, to] of [
    [srgb, linear],
    [linear, srgb],
  ]) {
    for (const values of [
      [-0.1, 0.0031308, 0.04045],
      [0.45, 0.9, 1.2],
    ]) {
      const color = new T.Color(...values);
      const expected = check("convert");
      const copy = new T.Color();
      if (from === srgb) copy.copySRGBToLinear(color);
      else copy.copyLinearToSRGB(color);
      expectRelativeClose(copy.toArray(), expected);
      expect(color.toArray()).toEqual(values);
      expect(manager.convert(color, from, to)).toBe(color);
      expectRelativeClose(color.toArray(), expected);
    }
  }
  const raw = new T.Color(0.25, 0.5, 0.75);
  expect(manager.convert(raw, linear, linear)).toBe(raw);
  manager.convert(raw, T.NoColorSpace, srgb);
  manager.convert(raw, srgb, T.NoColorSpace);
  expect(raw.toArray()).toEqual([0.25, 0.5, 0.75]);
  expect(() => manager.convert(raw, "invalid", srgb)).toThrow(/Unknown/);
  expect(raw.toArray()).toEqual([0.25, 0.5, 0.75]);
});

it("converts CSS, packed colors and RGB copies, with separate explicit and automatic paths", () => {
  const color = new T.Color();
  const expected = evidence(
    "math/tests/color-scalar-reference.test.ts",
  ).inOrder("packed RGB and CSS output in encoded");
  for (const space of [srgb, linear]) {
    for (const hex of [0, 0x01020f, 0xffffff, 0xff6699, -0.2, 1.5]) {
      expect(color.setHex(hex, space)).toBe(color);
      expect(color.toArray()).toEqual(expected("ref"));
      expect(color.getHex(space)).toBe(expected("getHex"));
      expect(color.getStyle(space)).toBe(expected("getStyle"));
    }
  }
  expect(color.setStyle("#808080", linear).getHexString(linear)).toBe("808080");
  const output = {};
  expect(color.getRGB(output)).toBe(output);
  expect(output).toEqual({ r: 128 / 255, g: 128 / 255, b: 128 / 255 });
  color.setRGB(0.5, 0.25, 1, srgb);
  const encoded = color.getRGB(new T.Color(), srgb);
  expect(encoded.r).toBeCloseTo(0.5, 4);
  expect(color.r).toBeCloseTo(0.21404114, 7);
  manager.enabled = false;
  expect(color.setHex(0x800000).r).toBe(128 / 255);
  expect(color.setStyle("#008000").g).toBe(128 / 255);
  manager.colorSpaceToWorking(color, srgb);
  expect(color.g).toBe(128 / 255);
  expect(color.convertSRGBToLinear().g).toBeCloseTo(0.2158605, 6);
  expect(color.convertLinearToSRGB().g).toBeCloseTo(128 / 255, 4);
});

it("publishes converted values once to linked light and material storage", () => {
  const light = new T.DirectionalLight();
  const material = new T.MeshStandardMaterial();
  const target = material.native;
  try {
    for (const [color, storage] of [
      [material.color, target.baseColor],
      [light.color, light.native.color],
    ]) {
      color.setRGB(0.5, 0, 1, srgb);
      expect(storage[0]).toBeCloseTo(0.21404114, 6);
      expect(manager.workingToColorSpace(color, srgb)).toBe(color);
      expect(storage[0]).toBeCloseTo(0.5, 4);
      expect(manager.colorSpaceToWorking(color, srgb)).toBe(color);
      expect(storage[0]).toBeCloseTo(color.r, 6);
    }
  } finally {
    material.dispose();
    light.dispose();
  }
});

it("uses native wide-gamut metadata and supports registered Matrix3 primaries", () => {
  expect(manager.getTransfer(T.NoColorSpace)).toBe(T.LinearTransfer);
  expect(manager.getTransfer("display-p3")).toBe(T.SRGBTransfer);
  expect(manager.getToneMappingMode("extended-srgb")).toBe("extended");
  expect(manager.getPrimaries(srgb)).toEqual([
    0.64, 0.33, 0.3, 0.6, 0.15, 0.06,
  ]);
  const target = new T.Vector3();
  expect(manager.getLuminanceCoefficients(target, linear)).toBe(target);
  expect(target.toArray()).toEqual([0.2126, 0.7152, 0.0722]);
  manager.workingColorSpace = "rec2020-linear";
  expect(manager.getLuminanceCoefficients(target).toArray()).toEqual([
    0.2627, 0.678, 0.0593,
  ]);
  const result = new T.Color().setRGB(-0.3, 0.2, 1.35, "display-p3");
  expect(result.r).toBeCloseTo(0.08368278048303834, 12);
  expect(result.b).toBeCloseTo(1.9569295231608779, 12);
  expect(() => (manager.workingColorSpace = srgb)).toThrow(/linear/);
  const base = manager.spaces[linear];
  const forward = new T.Matrix3(0, 1, 0, 0, 0, 1, 1, 0, 0);
  const inverse = forward.clone().transpose();
  const brg = {
    ...base,
    primaries: [0.15, 0.06, 0.64, 0.33, 0.3, 0.6],
    toXYZ: base.toXYZ.clone().multiply(forward),
    fromXYZ: inverse.multiply(base.fromXYZ),
    luminanceCoefficients: [0.0722, 0.2126, 0.7152],
  };
  manager.define({ brg });
  brg.toXYZ.identity();
  manager.workingColorSpace = "brg";
  const custom = new T.Color().setRGB(0.2, 0.4, 0.8, linear);
  expect(custom.r).toBeCloseTo(0.8, 6);
  expect(custom.g).toBeCloseTo(0.2, 6);
  expect(custom.b).toBeCloseTo(0.4, 6);
  expect(manager.workingToColorSpace(custom, linear).r).toBeCloseTo(0.2, 6);
  expect(manager.spaces.brg.workingColorSpaceConfig.unpackColorSpace).toBe(
    "srgb",
  );
  expect(
    manager.spaces.brg.outputColorSpaceConfig.drawingBufferColorSpace,
  ).toBe("srgb");
  expect(() => manager.define({ brg: manager.spaces[srgb] })).toThrow(/linear/);
});

it("rejects unsupported transfers and malformed matrices before changing the registry", () => {
  const base = manager.spaces[linear];
  const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  manager.define({ xyz: { ...base, toXYZ: identity, fromXYZ: identity } });
  expect(manager.spaces.xyz.toXYZ.equals(new T.Matrix3())).toBe(true);
  for (const invalid of [
    { transfer: "log" },
    { toXYZ: [1, 0, 0] },
    { whitePoint: [0.3, NaN] },
    { outputColorSpaceConfig: { toneMappingMode: "unknown" } },
  ]) {
    expect(() =>
      manager.define({ pending: base, broken: { ...base, ...invalid } }),
    ).toThrow();
    expect(manager.spaces.pending).toBeUndefined();
  }
  expect(() => manager.define({ "": base })).toThrow(/name/);
});

it("centers recorded UV fits without mutating unrelated texture state", () => {
  const transforms = evidence("materials/tests/fit-texture-uv.test.ts")(
    "transforms",
  );
  const texture = new T.Texture();
  texture.rotation = 0.5;
  for (const { image, aspect, mode, repeat, offset } of transforms) {
    texture.image = image;
    expect(T.TextureUtils[mode](texture, aspect)).toBe(texture);
    for (const [i, value] of repeat.entries())
      expect(texture.repeat.toArray()[i]).toBeCloseTo(value, 10);
    for (const [i, value] of offset.entries())
      expect(texture.offset.toArray()[i]).toBeCloseTo(value, 10);
    expect(texture.rotation).toBe(0.5);
    expect(texture.version).toBe(0);
  }
  expect(() => T.TextureUtils.contain(texture, 0)).toThrow();
  texture.dispose();
});

it("publishes the new UV transform on a retained native material", () => {
  const bytes = T.TextureUtils.getByteLength(64, 32);
  const map = new T.DataTexture(new Uint8Array(bytes), 64, 32);
  const material = new T.MeshStandardMaterial({ map });
  const native = material.native;
  try {
    expect(bytes).toBe(8192);
    T.TextureUtils.cover(map, 1);
    expect(material.native).toBe(native);
    expect(native.textureTransformRows[0]).toBe(-0.5);
    expect(native.textureTransformRows[2]).toBe(0.25);
    T.TextureUtils.fill(map);
    expect(material.native.textureTransformRows).toBeNull();
  } finally {
    material.dispose();
    map.dispose();
  }
});

it("accounts for one packed image level without a device or a texture allocation", () => {
  const bytes = T.TextureUtils.getByteLength;
  expect(bytes(2, 3)).toBe(24);
  for (const [format, type, stride] of [
    [T.AlphaFormat, T.ByteType, 1],
    [T.RedFormat, T.UnsignedByteType, 1],
    [T.RedIntegerFormat, T.ShortType, 2],
    [T.DepthFormat, T.UnsignedShortType, 2],
    [T.RGFormat, T.HalfFloatType, 4],
    [T.RGIntegerFormat, T.IntType, 8],
    [T.RGBFormat, T.FloatType, 12],
    [T.RGBIntegerFormat, T.UnsignedIntType, 12],
    [T.RGBAFormat, T.HalfFloatType, 8],
    [T.RGBAIntegerFormat, T.ByteType, 4],
    [T.RGBAFormat, T.UnsignedShort4444Type, 2],
    [T.RGBAFormat, T.UnsignedShort5551Type, 2],
    [T.DepthStencilFormat, T.UnsignedInt248Type, 4],
    [T.RGBFormat, T.UnsignedInt5999Type, 4],
    [T.RGBFormat, T.UnsignedInt101111Type, 4],
  ])
    expect(bytes(5, 7, format, type)).toBe(35 * stride);
  for (const [format, amount] of [
    [T.RGB_S3TC_DXT1_Format, 48],
    [T.RGBA_S3TC_DXT1_Format, 48],
    [T.RGBA_S3TC_DXT3_Format, 96],
    [T.RGB_ETC1_Format, 48],
    [T.RGBA_ETC2_EAC_Format, 96],
    [T.RGBA_ASTC_5x4_Format, 64],
    [T.RGBA_ASTC_10x6_Format, 32],
    [T.RED_RGTC1_Format, 48],
    [T.RED_GREEN_RGTC2_Format, 96],
    [T.RGBA_BPTC_Format, 96],
    [T.RGB_PVRTC_2BPPV1_Format, 32],
    [T.RGBA_PVRTC_2BPPV1_Format, 32],
    [T.RGB_PVRTC_4BPPV1_Format, 48],
    [T.RGBA_PVRTC_4BPPV1_Format, 48],
  ])
    expect(bytes(9, 7, format)).toBe(amount);
  expect(bytes(1, 1, T.RGBA_PVRTC_4BPPV1_Format)).toBe(32);
  for (const [format, type] of [
    [T.RGFormat, T.UnsignedShort4444Type],
    [T.RGBAFormat, T.UnsignedInt248Type],
    [T.RGBAFormat, T.UnsignedInt5999Type],
    [T.RGBFormat, -1],
    [-1, T.UnsignedByteType],
    [90000, T.UnsignedByteType],
  ])
    expect(() => bytes(1, 2, format, type)).toThrow();
  for (const width of [0, -1, 0.5, NaN, Number.MAX_SAFE_INTEGER])
    expect(() => bytes(width, 7)).toThrow();
});

it("creates fresh block canvases using the ambient XHTML document or an explicit host", () => {
  const host = {
    createElementNS(namespaceURI, localName) {
      return { namespaceURI, localName, style: {} };
    },
  };
  const fixture = evidence("fourjs/tests/core-host-r187.test.mjs").inOrder(
    "creates a fresh XHTML block canvas in",
  );
  expect(() => T.createCanvasElement()).toThrow(/document/);
  vi.stubGlobal("document", host);
  const canvas = T.createCanvasElement();
  expect(canvas).toEqual(fixture("createCanvasElement"));
  expect(T.createCanvasElement(host)).not.toBe(canvas);
});
