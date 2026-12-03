/**
 * Tests for #1389's inspector accounting: program variants and the general
 * buffer/texture byte totals an application describes.
 *
 * The numbers here are literals computed by hand — `4 * 4 * 4` is 64, and a
 * four-sample 4×4 RGBA8 target is `4 * 4 * 4 * 4 + 4 * 4 * 4` = 320 — so a
 * regression in the arithmetic fails here without a GPU.
 */

import { describe, expect, it } from "vitest";

import {
  countProgramVariants,
  summarizeBackendMemory,
} from "../src/inspector-backend-memory.js";

describe("countProgramVariants", () => {
  it("counts distinct keys once each, in any order", () => {
    expect(countProgramVariants([])).toBe(0);
    expect(countProgramVariants(["unlit"])).toBe(1);
    expect(countProgramVariants(["unlit", "unlit", "lit"])).toBe(2);
    expect(countProgramVariants(["lit", "unlit", "lit", "unlit"])).toBe(2);
  });

  it("keeps a decorated key distinct from its base", () => {
    // A caller that names `unlit:map` and `unlit` is describing two compiler
    // inputs, and this function does not guess that they are one.
    expect(countProgramVariants(["unlit", "unlit:map"])).toBe(2);
  });
});

describe("summarizeBackendMemory", () => {
  it("summarises an empty description to zeros", () => {
    expect(summarizeBackendMemory()).toEqual({
      programs: 0,
      buffers: 0,
      bufferBytes: 0,
      textures: 0,
      textureBytes: 0,
      targets: 0,
      targetColorBytes: 0,
      targetDepthBytes: 0,
      totalBytes: 0,
    });
  });

  it("bills a 4x4 RGBA8 texture at 64 bytes rather than 256", () => {
    const memory = summarizeBackendMemory({
      textures: [{ width: 4, height: 4 }],
    });
    expect(memory.textures).toBe(1);
    expect(memory.textureBytes).toBe(64);
    expect(memory.totalBytes).toBe(64);
  });

  it("follows an 8x8 texture to 256 bytes", () => {
    const four = summarizeBackendMemory({
      textures: [{ width: 4, height: 4 }],
    });
    const eight = summarizeBackendMemory({
      textures: [{ width: 8, height: 8 }],
    });
    expect(eight.textureBytes - four.textureBytes).toBe(8 * 8 * 4 - 4 * 4 * 4);
    expect(eight.textureBytes).toBe(256);
  });

  it("bills a multisampled target as samples plus one resolve image", () => {
    const single = summarizeBackendMemory({
      targets: [{ width: 4, height: 4 }],
    });
    const four = summarizeBackendMemory({
      targets: [{ width: 4, height: 4, samples: 4 }],
    });
    expect(single.targetColorBytes).toBe(64);
    // 4 * 4 * 4 colour bytes per sample, four samples, plus one 64-byte
    // resolve: 256 + 64.
    expect(four.targetColorBytes).toBe(320);
    expect(four.textureBytes).toBe(320);
    expect(four.totalBytes).toBe(320);
  });

  it("bills target colour and depth attachments separately", () => {
    const withDepth = summarizeBackendMemory({
      targets: [{ width: 4, height: 4, depthBytesPerTexel: 2 }],
    });
    expect(withDepth.targetColorBytes).toBe(4 * 4 * 4);
    expect(withDepth.targetDepthBytes).toBe(4 * 4 * 2);
    expect(withDepth.textureBytes).toBe(4 * 4 * 4 + 4 * 4 * 2);
  });

  it("bills a sampled texture's layers independently of a target's resolve", () => {
    const layered = summarizeBackendMemory({
      textures: [{ width: 4, height: 4, depth: 6, samples: 2 }],
    });
    // Array layers multiply; a sampled texture has no resolve image.
    expect(layered.textureBytes).toBe(4 * 4 * 6 * 4 * 2);
  });

  it("sums buffers, textures and targets once each into the total", () => {
    const memory = summarizeBackendMemory({
      programs: ["unlit", "lit", "unlit"],
      buffers: [{ byteLength: 36 }, { byteLength: 12 }],
      textures: [{ width: 4, height: 4 }],
      targets: [{ width: 4, height: 4, samples: 4 }],
    });
    expect(memory).toEqual({
      programs: 2,
      buffers: 2,
      bufferBytes: 48,
      textures: 1,
      textureBytes: 64 + 320,
      targets: 1,
      targetColorBytes: 320,
      targetDepthBytes: 0,
      totalBytes: 48 + 64 + 320,
    });
  });

  it("bills an explicit mip chain and a generated chain like r187", () => {
    expect(
      summarizeBackendMemory({
        textures: [{ width: 4, height: 4, generateMipmaps: true }],
      }).textureBytes,
    ).toBe(85);
    // 16×8 RGBA8 is 512 bytes; r187's 1.333 factor rounds to 682, while
    // Math.round((512 * 4) / 3) is 683. Pin the r187 number.
    expect(
      summarizeBackendMemory({
        textures: [{ width: 16, height: 8, generateMipmaps: true }],
      }).textureBytes,
    ).toBe(682);
    expect(
      summarizeBackendMemory({
        textures: [
          {
            width: 4,
            height: 4,
            mipmaps: [
              { width: 2, height: 2 },
              { width: 1, height: 1 },
            ],
          },
        ],
      }).textureBytes,
    ).toBe(84);
  });

  it("honours a byteLength override for block-compressed storage", () => {
    expect(
      summarizeBackendMemory({
        textures: [{ width: 4, height: 4, byteLength: 1 }],
      }).textureBytes,
    ).toBe(1);
  });

  it("rejects products that exceed Number.MAX_SAFE_INTEGER", () => {
    const wide = Math.floor(Number.MAX_SAFE_INTEGER / 4) + 1;
    expect(() =>
      summarizeBackendMemory({ textures: [{ width: wide, height: 4 }] }),
    ).toThrow(/exceeds Number\.MAX_SAFE_INTEGER/);
    expect(() =>
      summarizeBackendMemory({
        targets: [{ width: wide, height: 4, depthBytesPerTexel: 4 }],
      }),
    ).toThrow(/exceeds Number\.MAX_SAFE_INTEGER/);
  });

  it("rejects a fractional or negative size instead of rounding it", () => {
    expect(() =>
      summarizeBackendMemory({ textures: [{ width: 4.5, height: 4 }] }),
    ).toThrow(/texture width must be a finite integer/);
    expect(() =>
      summarizeBackendMemory({ buffers: [{ byteLength: -1 }] }),
    ).toThrow(/buffer byteLength must be a finite integer/);
    expect(() =>
      summarizeBackendMemory({
        targets: [{ width: 4, height: 4, samples: 0 }],
      }),
    ).toThrow(/target samples must be a finite integer/);
    expect(() =>
      summarizeBackendMemory({
        targets: [{ width: 4, height: 4, depthBytesPerTexel: 1.5 }],
      }),
    ).toThrow(/target depthBytesPerTexel must be a finite integer/);
    expect(() =>
      summarizeBackendMemory({
        textures: [{ width: 4, height: 4, samples: 0 }],
      }),
    ).toThrow(/texture samples must be a finite integer/);
    expect(() =>
      summarizeBackendMemory({ textures: [{ width: 4, height: 4, depth: 0 }] }),
    ).toThrow(/texture depth must be a finite integer/);
    expect(() =>
      summarizeBackendMemory({
        textures: [{ width: 4, height: 4, bytesPerTexel: NaN }],
      }),
    ).toThrow(/texture bytesPerTexel must be a finite integer/);
  });
});
