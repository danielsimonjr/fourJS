import { runInNewContext } from "node:vm";
import { Rectangle2 } from "@fourjs/math";
import { describe, expect, it } from "vitest";

import { Texture, textureMemoryBytes } from "../src/index.js";

describe("cube / array / 3D texture sources (§77, R-30c)", () => {
  it("accepts a cube with six faces and reports depth 6", () => {
    const t = new Texture({
      width: 2,
      height: 2,
      dimension: "cube",
      data: new Uint8Array(2 * 2 * 6 * 4),
    });
    expect(t.dimension).toBe("cube");
    expect(t.name).toBe("");
    expect(t.depth).toBe(6);
    expect(t.byteLength).toBe(96);
    t.dispose();
  });

  it("exposes an optional source name the same way other descriptor fields do", () => {
    const named = new Texture({ width: 1, height: 1, name: "albedo" });
    expect(named.name).toBe("albedo");
    named.dispose();
  });

  it("accepts an explicit cube depth of 6 and a 2d depth of 1", () => {
    new Texture({ width: 1, height: 1, dimension: "cube", depth: 6 }).dispose();
    expect(new Texture({ width: 1, height: 1, depth: 1 }).depth).toBe(1);
  });

  it("refuses a non-square cube and a contradicting depth", () => {
    expect(
      () => new Texture({ width: 2, height: 1, dimension: "cube" }),
    ).toThrow(/square/);
    expect(
      () => new Texture({ width: 1, height: 1, dimension: "cube", depth: 5 }),
    ).toThrow(RangeError);
    expect(() => new Texture({ width: 1, height: 1, depth: 2 })).toThrow(
      RangeError,
    );
  });

  it("requires an integer depth for array and 3d", () => {
    for (const dimension of ["array", "3d"] as const) {
      expect(() => new Texture({ width: 1, height: 1, dimension })).toThrow(
        /depth/,
      );
      expect(
        () => new Texture({ width: 1, height: 1, dimension, depth: 1.5 }),
      ).toThrow(RangeError);
      expect(
        () => new Texture({ width: 1, height: 1, dimension, depth: 0 }),
      ).toThrow(RangeError);
    }
  });

  it("refuses data whose layer count does not match", () => {
    expect(
      () =>
        new Texture({
          width: 2,
          height: 2,
          dimension: "cube",
          data: new Uint8Array(2 * 2 * 5 * 4),
        }),
    ).toThrow(/layers\/faces\/slices/);
    expect(
      () =>
        new Texture({
          width: 2,
          height: 2,
          dimension: "array",
          depth: 3,
          data: new Uint8Array(2 * 2 * 2 * 4),
        }),
    ).toThrow(RangeError);
  });

  it("bills layers, and mip chains per kind", () => {
    const before = textureMemoryBytes();
    const array = new Texture({
      width: 4,
      height: 4,
      dimension: "array",
      depth: 3,
      mipmaps: true,
    });
    // (16 + 4 + 1) texels x 3 layers x 4 bytes
    expect(array.byteLength).toBe(252);
    const volume = new Texture({
      width: 4,
      height: 4,
      dimension: "3d",
      depth: 4,
      mipmaps: true,
    });
    // 4x4x4 + 2x2x2 + 1x1x1 = 73 texels
    expect(volume.byteLength).toBe(292);
    const cube = new Texture({
      width: 4,
      height: 4,
      dimension: "cube",
      mipmaps: true,
    });
    expect(cube.byteLength).toBe(504);
    expect(textureMemoryBytes() - before).toBe(252 + 292 + 504);
    array.dispose();
    volume.dispose();
    cube.dispose();
    expect(textureMemoryBytes()).toBe(before);
  });

  it("re-bills when the source changes kind", () => {
    const t = new Texture({ width: 2, height: 2 });
    t.source = { width: 2, height: 2, dimension: "cube" };
    expect(t.byteLength).toBe(96);
    t.dispose();
  });

  it("refuses regional markDirty on a non-2d texture", () => {
    const t = new Texture({ width: 2, height: 2, dimension: "cube" });
    expect(() => t.markDirty(new Rectangle2(0, 0, 1, 1))).toThrow(/2D only/);
    t.markDirty();
    expect(t.getDirtyRegion(0)).toBeNull();
    t.dispose();
  });
});

it.each(["r8unorm", "rg8unorm"] as const)(
  "validates %s storage and accounts for reducing volume mip dimensions",
  (format) => {
    const channels = format === "r8unorm" ? 1 : 2;
    const baseline = textureMemoryBytes();
    const fields = {
      width: 5,
      height: 3,
      depth: 3,
      dimension: "3d" as const,
      format,
      mipmaps: true,
    };
    const t = new Texture({ ...fields, data: new Uint8Array(45 * channels) });
    expect(t.byteLength).toBe((45 + 2 + 1) * channels);
    expect(textureMemoryBytes() - baseline).toBe(t.byteLength);
    expect(
      () => new Texture({ ...fields, data: new Uint8Array(45 * channels - 1) }),
    ).toThrow(/bytes/);
    expect(() => new Texture({ ...fields, role: "color" })).toThrow(/linear/);
    expect(() => new Texture({ ...fields, colorSpace: "srgb" })).toThrow(
      /linear/,
    );
    t.dispose();
    expect(textureMemoryBytes()).toBe(baseline);
  },
);

it.each(["rgba8sint", "rgba8uint"] as const)(
  "requires exact 2D base-level sampling for %s",
  (format) => {
    const source = { width: 3, height: 2, format, data: new Uint8Array(24) };
    const texture = new Texture(source);
    expect(texture.filter).toBe("nearest");
    expect(texture.minFilter).toBe("nearest");
    expect(texture.byteLength).toBe(24);
    for (const options of [
      { dimension: "array" as const, depth: 1 },
      { mipmaps: true },
      { colorSpace: "srgb" as const },
      { filter: "linear" as const },
      { minFilter: "linear" as const },
      { anisotropy: 2 },
    ])
      expect(() => new Texture({ ...source, ...options })).toThrow(RangeError);
    texture.dispose();
  },
);

it("retains the exact native float32 pixels, byte offset and storage size", () => {
  const baseline = textureMemoryBytes();
  const data = Float32Array.of(-1, 1 + 2 ** -17, 4, 0.5, 1, 8).subarray(1, 5);
  const source = { width: 1, height: 1, format: "rgba32float" as const, data };
  const texture = new Texture(source);
  expect(texture.byteLength).toBe(16);
  expect(texture.filter).toBe("nearest");
  expect(texture.data!.buffer).toBe(data.buffer);
  expect(texture.data!.byteOffset).toBe(4);
  const replacement = Float32Array.of(4, 5, 6, 1);
  texture.source = { ...source, data: replacement };
  expect(texture.data!.buffer).toBe(replacement.buffer);
  expect(() => new Texture({ ...source, width: 2 })).toThrow(/bytes/);
  expect(() => new Texture({ ...source, colorSpace: "srgb" })).toThrow(
    /linear/,
  );
  expect(() => new Texture({ ...source, dimension: "cube" })).toThrow(/2D/);
  texture.dispose();
  expect(textureMemoryBytes()).toBe(baseline);
});

it("shares float32 pixel buffers supplied by another JavaScript realm", () => {
  const pixels = runInNewContext(
    "Float32Array.of(1.00001, 8, 12, 1)",
  ) as Float32Array;
  expect(pixels).not.toBeInstanceOf(Float32Array);
  const texture = new Texture({
    width: 1,
    height: 1,
    format: "rgba32float",
    data: pixels,
  });
  expect(texture.data!.buffer).toBe(pixels.buffer);
  expect(
    () =>
      new Texture({
        width: 1,
        height: 1,
        format: "rgba8unorm",
        data: pixels,
      } as unknown as ConstructorParameters<typeof Texture>[0]),
  ).toThrow(/Float32Array/);
  texture.dispose();
});
