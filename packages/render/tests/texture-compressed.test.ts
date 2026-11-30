import { registerExtendedTextureFormats } from "@fourjs/core";
import { describe, expect, it } from "vitest";

import { Texture, compressedLevelBytes } from "../src/index.js";
import type { TextureSource } from "../src/index.js";

const level = (n: number): Uint8Array => new Uint8Array(n);
const base = (extra: Partial<TextureSource> = {}): TextureSource => ({
  width: 8,
  height: 8,
  format: "bc7-rgba-unorm",
  levels: [level(64), level(16)],
  ...extra,
});

describe("compressed texture sources (§77, R-30c)", () => {
  it("computes block-aligned level sizes", () => {
    expect(compressedLevelBytes(8, 8)).toBe(64);
    expect(compressedLevelBytes(2, 1)).toBe(16);
    expect(compressedLevelBytes(5, 5)).toBe(64);
  });

  it("accepts a chain and exposes format, levels, bytes and mip state", () => {
    const t = new Texture(base({ minFilter: "linear-mipmap-linear" }));
    expect(t.format).toBe("bc7-rgba-unorm");
    expect(t.levels).toHaveLength(2);
    expect(t.byteLength).toBe(80);
    expect(t.mipmaps).toBe(true);
    expect(t.data).toBeNull();
    t.dispose();
    const single = new Texture(base({ levels: [level(64)] }));
    expect(single.mipmaps).toBe(false);
    single.dispose();
  });

  it("requires six square, equally sized block images at every authored cube level", () => {
    const t = new Texture(
      base({ dimension: "cube", levels: [level(384), level(96), level(96)] }),
    );
    expect(t.depth).toBe(6);
    expect(t.byteLength).toBe(576);
    t.dispose();
    for (const extra of [
      { height: 4 },
      { depth: 5 },
      { levels: [level(384), level(95)] },
    ])
      expect(() => new Texture(base({ dimension: "cube", ...extra }))).toThrow(
        RangeError,
      );
  });
  it("defaults to rgba8unorm with no levels", () => {
    const t = new Texture({ width: 1, height: 1 });
    expect(t.format).toBe("rgba8unorm");
    expect(t.levels).toBeNull();
    t.dispose();
  });

  it("refuses inconsistent sources (§85)", () => {
    const bad = (extra: Partial<TextureSource>): void =>
      expect(() => new Texture(base(extra))).toThrow(RangeError);
    bad({ format: "bc9" as never });
    bad({ dimension: "cube" });
    bad({ depth: 2 });
    bad({ data: new Uint8Array(256) });
    bad({ mipmaps: true });
    bad({ width: 6 });
    bad({ height: 6 });
    bad({ levels: undefined });
    bad({ levels: [] });
    bad({ levels: [level(64), level(16), level(16), level(16), level(16)] });
    bad({ levels: [level(64), level(15)] });
    expect(
      () => new Texture({ width: 4, height: 4, levels: [level(16)] }),
    ).toThrow(RangeError);
    expect(
      () =>
        new Texture(
          base({ minFilter: "linear-mipmap-linear", levels: [level(64)] }),
        ),
    ).toThrow(RangeError);
  });
});

it("validates per-format block extent, byte length and linear-only channels", () => {
  registerExtendedTextureFormats();
  expect(compressedLevelBytes(9, 7, "bc1-rgba-unorm")).toBe(48);
  expect(compressedLevelBytes(12, 12, "astc-6x6-unorm")).toBe(64);
  expect(compressedLevelBytes(3, 3, "astc-6x6-unorm")).toBe(16);
  const source = {
    width: 12,
    height: 12,
    format: "astc-6x6-unorm" as const,
    levels: [new Uint8Array(64), new Uint8Array(16)],
  };
  expect(new Texture(source).levels).toHaveLength(2);
  expect(() => new Texture({ ...source, width: 8 })).toThrow(/multiples of 6/);
  expect(
    () =>
      new Texture({
        width: 4,
        height: 4,
        format: "bc4-r-snorm",
        colorSpace: "srgb",
        levels: [new Uint8Array(8)],
      }),
  ).toThrow(/linear/);
});

it("counts all array layers at every block-aligned mip", () => {
  const levels = [level(192), level(48), level(48)];
  const t = new Texture(base({ dimension: "array", depth: 3, levels }));
  expect(t.byteLength).toBe(288);
  expect(t.depth).toBe(3);
  for (const options of [
    { depth: undefined },
    { depth: 2 },
    { levels: [...levels, level(16)] },
    { dimension: "3d" as const },
  ])
    expect(
      () =>
        new Texture(base({ dimension: "array", depth: 3, levels, ...options })),
    ).toThrow(RangeError);
  t.dispose();
});
