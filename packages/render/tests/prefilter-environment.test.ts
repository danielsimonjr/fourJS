import { Color, SRGBColorSpace, LinearSRGBColorSpace } from "three";
import { describe, expect, it } from "vitest";
import {
  createPrefilteredEnvironment,
  createRadianceCube,
  decodeFloat16,
  float16Words,
  SHADOW_CUBE_FACES,
  Texture,
} from "../src/index.js";

describe("GGX-prefiltered HDR cubes", () => {
  it("preserves a constant HDR field across every face, odd input extent and output roughness", () => {
    const edge = 5;
    const data = Float32Array.from(
      { length: edge * edge * 24 },
      (_, i) => [4, 0.25, 12, 1][i % 4],
    );
    const input = createRadianceCube({ width: edge, height: edge, data });
    const filtered = createPrefilteredEnvironment(input, {
      faceSize: 8,
      samples: 32,
      sigma: 0.5,
    });
    try {
      expect(filtered.radianceMips?.map((bytes) => bytes.byteLength)).toEqual([
        4 * 4 * 48,
        2 * 2 * 48,
        48,
      ]);
      expect(filtered.byteLength).toBe((64 + 16 + 4 + 1) * 48);
      for (const bytes of [filtered.data!, ...filtered.radianceMips!]) {
        const values = float16Words(bytes);
        values.forEach((v, i) =>
          expect(decodeFloat16(v)).toBe([4, 0.25, 12, 1][i % 4]),
        );
      }
    } finally {
      input.dispose();
      filtered.dispose();
    }
  });

  it("limits blur to the antipode and preserves the zero-radius source", () => {
    const data = Float32Array.from({ length: 96 }, (_, i) => (i < 16 ? 1 : 0));
    const src = { width: 2, height: 2, data };
    const bake = (sigma: number) =>
      createPrefilteredEnvironment(src, { faceSize: 2, samples: 16, sigma });
    for (const sigma of [-1, NaN, Infinity])
      expect(() => bake(sigma)).toThrow(/sigma/);
    const sharp = bake(0),
      full = bake(Math.PI),
      clamped = bake(12);
    try {
      expect(decodeFloat16(float16Words(sharp.data!)[0])).toBe(1);
      expect(decodeFloat16(float16Words(full.data!)[0])).toBeLessThan(0.5);
      expect(full.data).toEqual(clamped.data);
      expect(full.radianceMips).toEqual(clamped.radianceMips);
    } finally {
      sharp.dispose();
      full.dispose();
      clamped.dispose();
    }
  });
  it("refreshes a retained environment atomically and permits an in-place bake", () => {
    const src = { width: 1, height: 1, data: new Float32Array(24).fill(0.25) };
    const target = createPrefilteredEnvironment(src, { faceSize: 2 });
    const old = target.source;
    const version = target.version;
    try {
      expect(() =>
        createPrefilteredEnvironment(
          { ...src, data: new Float32Array(1) },
          { target },
        ),
      ).toThrow();
      expect(target.source).toBe(old);
      src.data.fill(0.75);
      expect(createPrefilteredEnvironment(src, { target })).toBe(target);
      expect(target.width).toBe(2);
      expect(target.version).toBe(version + 1);
      expect(decodeFloat16(float16Words(target.data!)[0])).toBe(0.75);
      expect(
        createPrefilteredEnvironment(target, { target, faceSize: 1 }),
      ).toBe(target);
      expect(target.width).toBe(1);
      expect(target.radianceMips).toHaveLength(0);
    } finally {
      target.dispose();
    }
    expect(() => createPrefilteredEnvironment(src, { target })).toThrow(
      /live cube/,
    );
  });

  it.each(["srgb", "linear"] as const)(
    "prefilters %s RGBA8 into linear HDR radiance across every output mip",
    (colorSpace) => {
      const rgba = [121, 178, 76, 255];
      const data = Uint8Array.from({ length: 24 * 4 }, (_, i) => rgba[i % 4]);
      const input = new Texture({
        width: 2,
        height: 2,
        dimension: "cube",
        format: "rgba8unorm",
        colorSpace,
        data,
      });
      const output = createPrefilteredEnvironment(input, {
        faceSize: 4,
        samples: 16,
      });
      const c = new Color().setRGB(
        rgba[0] / 255,
        rgba[1] / 255,
        rgba[2] / 255,
        colorSpace === "srgb" ? SRGBColorSpace : LinearSRGBColorSpace,
      );
      const oracle = [c.r, c.g, c.b, 1];
      for (const level of [output.data!, ...output.radianceMips!]) {
        float16Words(level).forEach((word, i) =>
          expect(decodeFloat16(word)).toBeCloseTo(oracle[i % 4], 3),
        );
      }
      expect(input.data).toBe(data);
      output.dispose();
      input.dispose();
    },
  );

  it("matches directional cosine-weighted radiance for the roughest GGX lobe", () => {
    const edge = 15;
    const data = new Float32Array(24 * edge * edge);
    let index = 0;
    for (const { forward, right, up } of SHADOW_CUBE_FACES)
      for (let row = 0; row < edge; row++)
        for (let col = 0; col < edge; col++) {
          const s = 1 - (2 * (col + 0.5)) / edge,
            t = 1 - (2 * (row + 0.5)) / edge;
          data[index] =
            2 + (forward[2] + s * right[2] + t * up[2]) / Math.hypot(1, s, t);
          data[index + 3] = 1;
          index += 4;
        }
    const cube = createPrefilteredEnvironment(
      { width: edge, height: edge, data },
      { faceSize: 4, samples: 512 },
    );
    try {
      const last = float16Words(cube.radianceMips!.at(-1)!);
      expect(decodeFloat16(last[4 * 4])).toBeCloseTo(2 + 2 / 3, 1);
      expect(decodeFloat16(last[5 * 4])).toBeCloseTo(2 - 2 / 3, 1);
    } finally {
      cube.dispose();
    }
  });

  it("rejects invalid inputs and incomplete authored mip chains", () => {
    const raw = { width: 1, height: 1, data: new Float32Array(24) };
    expect(() => createPrefilteredEnvironment(raw, { samples: 0 })).toThrow(
      /samples/,
    );
    expect(() => createPrefilteredEnvironment(raw, { faceSize: 1025 })).toThrow(
      /faceSize/,
    );
    expect(() => createPrefilteredEnvironment({ ...raw, height: 2 })).toThrow(
      /square/,
    );
    raw.data[1] = NaN;
    expect(() => createPrefilteredEnvironment(raw)).toThrow(
      /radiance|face data/,
    );
    const source = {
      width: 2,
      height: 2,
      dimension: "cube",
      format: "rgba16float",
      mipmaps: true,
      data: new Uint8Array(192),
    } as const;
    expect(() => new Texture({ ...source, radianceMips: [] })).toThrow(
      /mip chain/,
    );
    expect(
      () => new Texture({ ...source, radianceMips: [new Uint8Array(4)] }),
    ).toThrow(/mip chain/);
  });
});
