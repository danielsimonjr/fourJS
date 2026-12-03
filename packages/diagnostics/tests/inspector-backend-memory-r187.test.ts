import { expect, it } from "vitest";
import { InterleavedBuffer } from "three/src/core/InterleavedBuffer.js";
import { InterleavedBufferAttribute } from "three/src/core/InterleavedBufferAttribute.js";
import Info from "three/src/renderers/common/Info.js";
import {
  FloatType,
  HalfFloatType,
  RGBAFormat,
  UnsignedByteType,
} from "three/src/constants.js";
import { summarizeBackendMemory } from "../src/inspector-backend-memory.js";

/**
 * Challenger coverage for #1389: the r187 side of the byte formulas, probed
 * against three@0.187.0's own `Info` implementation (the module behind
 * `renderer.info.memory` on the `three/webgpu` renderer the browser fixture
 * compares against) rather than against the fixture's expectations.
 *
 * The rows pin where fourJS's description agrees with r187's record and where
 * the two deliberately diverge, each with the exact number r187 produces, so a
 * divergence claim in the guide cannot drift from what r187 actually bills.
 */

type ProbeTexture = {
  isCompressedTexture: boolean;
  isCubeTexture: boolean;
  type: number;
  format: number;
  width: number;
  height: number;
  depth: number;
  mipmaps: unknown[];
  generateMipmaps: boolean;
  samples?: number;
};

function probeTexture(overrides: Partial<ProbeTexture> = {}): ProbeTexture {
  return {
    isCompressedTexture: false,
    isCubeTexture: false,
    type: UnsignedByteType,
    format: RGBAFormat,
    width: 4,
    height: 4,
    depth: 1,
    mipmaps: [],
    generateMipmaps: false,
    ...overrides,
  };
}

/** r187's own byte formula for one texture description. */
function r187TextureBytes(texture: ProbeTexture): number {
  const probe = new Info() as unknown as {
    _getTextureMemorySize(texture: object): number;
  };
  return probe._getTextureMemorySize(texture);
}

it("agrees with r187 on the RGBA8, RGBA16F and RGBA32F texel formulas", () => {
  expect(r187TextureBytes(probeTexture())).toBe(64);
  expect(
    summarizeBackendMemory({ textures: [{ width: 4, height: 4 }] })
      .textureBytes,
  ).toBe(64);

  expect(r187TextureBytes(probeTexture({ width: 8, height: 8 }))).toBe(256);
  expect(
    summarizeBackendMemory({ textures: [{ width: 8, height: 8 }] })
      .textureBytes,
  ).toBe(256);

  // Half-float RGBA: two bytes per channel, four channels.
  expect(r187TextureBytes(probeTexture({ type: HalfFloatType }))).toBe(128);
  expect(
    summarizeBackendMemory({
      textures: [{ width: 4, height: 4, bytesPerTexel: 8 }],
    }).textureBytes,
  ).toBe(128);

  // Full float RGBA: four bytes per channel.
  expect(r187TextureBytes(probeTexture({ type: FloatType }))).toBe(256);
  expect(
    summarizeBackendMemory({
      textures: [{ width: 4, height: 4, bytesPerTexel: 16 }],
    }).textureBytes,
  ).toBe(256);
});

it("agrees with r187 on cube faces described through the depth field", () => {
  // r187 bills a cube texture's six faces by treating it as depth 6.
  expect(r187TextureBytes(probeTexture({ isCubeTexture: true }))).toBe(384);
  expect(
    summarizeBackendMemory({
      textures: [{ width: 4, height: 4, depth: 6 }],
    }).textureBytes,
  ).toBe(384);
});

it("pins r187's mip-chain billing beside the description's base-level-only total", () => {
  // r187 approximates a generated chain at `size * 1.333` (not 4/3) and bills
  // an explicit chain mip by mip: 64 + 16 + 4 = 84.
  expect(r187TextureBytes(probeTexture({ generateMipmaps: true }))).toBe(85);
  expect(
    r187TextureBytes(
      probeTexture({ width: 16, height: 8, generateMipmaps: true }),
    ),
  ).toBe(682);
  expect(
    r187TextureBytes(
      probeTexture({
        mipmaps: [
          { width: 2, height: 2 },
          { width: 1, height: 1 },
        ],
      }),
    ),
  ).toBe(84);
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
  // the real BC storage; the divergence stays pinned here rather than silent.
  expect(r187TextureBytes(probeTexture({ isCompressedTexture: true }))).toBe(1);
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
  expect(r187TextureBytes(probeTexture({ samples: 4 }))).toBe(64);
  // fourJS multiplies the samples into the described storage, which is what a
  // WebGPU backend actually allocates for a multisampled sampled texture.
  expect(
    summarizeBackendMemory({
      textures: [{ width: 4, height: 4, samples: 4 }],
    }).textureBytes,
  ).toBe(256);
});

it("bills an index buffer in r187's separate index row, and the total falls back on destroy", () => {
  const info = new Info();
  const position = {
    array: new Float32Array(9),
    count: 3,
    itemSize: 3,
  };
  const index = {
    array: new Uint16Array(3),
    count: 3,
    itemSize: 1,
  };
  info.createAttribute(position as never);
  info.createIndexAttribute(index as never);
  // The 36-byte position stream and the 6-byte index bill separately; the
  // fourJS caller bills both inside one geometry byteLength (42 here), which
  // is the sum of the two r187 rows.
  expect(info.memory.attributesSize).toBe(36);
  expect(info.memory.indexAttributesSize).toBe(6);
  expect(
    summarizeBackendMemory({
      buffers: [{ byteLength: 36 }, { byteLength: 6 }],
    }).bufferBytes,
  ).toBe(42);
  info.destroyAttribute(index as never);
  info.destroyAttribute(position as never);
  expect(info.memory.attributesSize).toBe(0);
  expect(info.memory.indexAttributesSize).toBe(0);
});

it("pins r187's per-attribute billing of one shared interleaved buffer", () => {
  const info = new Info();
  // One 96-byte interleaved buffer carrying two attributes. r187 resolves each
  // attribute to the shared data and bills the full 96 bytes per attribute —
  // 192 for 96 real bytes. A fourJS description bills the buffer once.
  const data = new InterleavedBuffer(new Float32Array(24), 4);
  const first = new InterleavedBufferAttribute(data, 2, 0);
  const second = new InterleavedBufferAttribute(data, 2, 2);
  info.createAttribute(first as never);
  info.createAttribute(second as never);
  expect(data.array.byteLength).toBe(96);
  expect(info.memory.attributesSize).toBe(192);
  expect(
    summarizeBackendMemory({ buffers: [{ byteLength: 96 }] }).bufferBytes,
  ).toBe(96);
  info.destroyAttribute(first as never);
  info.destroyAttribute(second as never);
  expect(info.memory.attributesSize).toBe(0);
});

it("returns a described texture's r187 bytes to zero on destroy", () => {
  const info = new Info();
  const texture = probeTexture() as never;
  info.createTexture(texture);
  expect(info.memory.textures).toBe(1);
  expect(info.memory.texturesSize).toBe(64);
  info.destroyTexture(texture);
  expect(info.memory.textures).toBe(0);
  expect(info.memory.texturesSize).toBe(0);
  expect(info.memory.total).toBe(0);
});
