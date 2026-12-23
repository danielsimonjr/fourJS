import { expect, it } from "vitest";
import { summarizeBackendMemory } from "../src/inspector-backend-memory.js";

/**
 * Challenger coverage for #1389: the r187 side of the byte formulas, read
 * from three@0.187.0's own `Info` implementation (the module behind
 * `renderer.info.memory` on its WebGPU renderer).
 *
 * The rows pin where fourJS's description agrees with r187's record and where
 * the two deliberately diverge. Where they diverge, a comment gives the exact
 * number r187 produces.
 */

it("agrees with r187 on the RGBA8, RGBA16F and RGBA32F texel formulas", () => {
  expect(
    summarizeBackendMemory({ textures: [{ width: 4, height: 4 }] })
      .textureBytes,
  ).toBe(64);

  expect(
    summarizeBackendMemory({ textures: [{ width: 8, height: 8 }] })
      .textureBytes,
  ).toBe(256);

  // Half-float RGBA: two bytes per channel, four channels.
  expect(
    summarizeBackendMemory({
      textures: [{ width: 4, height: 4, bytesPerTexel: 8 }],
    }).textureBytes,
  ).toBe(128);

  // Full float RGBA: four bytes per channel.
  expect(
    summarizeBackendMemory({
      textures: [{ width: 4, height: 4, bytesPerTexel: 16 }],
    }).textureBytes,
  ).toBe(256);
});

it("agrees with r187 on cube faces described through the depth field", () => {
  // r187 bills a cube texture's six faces by treating it as depth 6.
  expect(
    summarizeBackendMemory({
      textures: [{ width: 4, height: 4, depth: 6 }],
    }).textureBytes,
  ).toBe(384);
});

it("pins r187's mip-chain billing beside the description's base-level-only total", () => {
  // r187 approximates a generated chain at `size * 1.333` (not 4/3) and bills
  // an explicit chain mip by mip: 64 + 16 + 4 = 84.
  // Without mip fields the description bills the base level only — 64 for the
  // same texture. Setting generateMipmaps closes the gap to r187's record.
  expect(
    summarizeBackendMemory({ textures: [{ width: 4, height: 4 }] })
      .textureBytes,
  ).toBe(64);
  expect(
    summarizeBackendMemory({
      textures: [{ width: 4, height: 4, generateMipmaps: true }],
    }).textureBytes,
  ).toBe(85);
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

it("pins r187's one-byte placeholder for a compressed texture", () => {
  // r187 returns literally 1 byte for any compressed texture — a placeholder,
  // not a block-size sum. The closest description the interface can express
  // (one byte per texel) bills 16 for the same 4x4 surface. Neither number is
  // the real BC storage.
  // r187's one-byte placeholder is not copied: describe the real block size with
  // byteLength when known, or accept a mismatch with the placeholder.
  expect(
    summarizeBackendMemory({
      textures: [{ width: 4, height: 4, byteLength: 1 }],
    }).textureBytes,
  ).toBe(1);
  expect(
    summarizeBackendMemory({
      textures: [{ width: 4, height: 4, bytesPerTexel: 1 }],
    }).textureBytes,
  ).toBe(16);
});

it("pins r187's ignore-samples texture rule beside the multiplied description", () => {
  // r187's texture formula never reads a sample count, so it bills a
  // multisampled sampled texture at one sample: 64.
  // fourJS multiplies the samples into the described storage, which is what a
  // WebGPU backend actually allocates for a multisampled sampled texture.
  expect(
    summarizeBackendMemory({
      textures: [{ width: 4, height: 4, samples: 4 }],
    }).textureBytes,
  ).toBe(256);
});

it("sums the vertex and index bytes that r187 bills in separate rows", () => {
  // The 36-byte position stream and the 6-byte index bill separately in r187; the
  // fourJS caller bills both inside one geometry byteLength (42 here), which
  // is the sum of the two r187 rows.
  expect(
    summarizeBackendMemory({
      buffers: [{ byteLength: 36 }, { byteLength: 6 }],
    }).bufferBytes,
  ).toBe(42);
});

it("bills one shared interleaved buffer once, not per attribute like r187", () => {
  // One 96-byte interleaved buffer carrying two attributes. r187 resolves each
  // attribute to the shared data and bills the full 96 bytes per attribute —
  // 192 for 96 real bytes. A fourJS description bills the buffer once.
  expect(
    summarizeBackendMemory({ buffers: [{ byteLength: 96 }] }).bufferBytes,
  ).toBe(96);
});
