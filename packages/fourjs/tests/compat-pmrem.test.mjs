import { expect, it, vi } from "vitest";
import {
  Texture as NativeTexture,
  decodeFloat16,
  encodeFloat16,
  float16Words,
  liveTextureCount,
  textureMemoryBytes,
} from "@fourjs/render";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";
import { PMREMGenerator as GPUFilter } from "../src/compat/webgpu.js";
import { PMREMGenerator as TSLFilter } from "../src/compat/tsl.js";

const schedule = recorded(
  new URL("./r187-panorama-pmrem.test.mjs", import.meta.url),
)("schedule");
const memory = () => [liveTextureCount(), textureMemoryBytes()];
function rgb(texture, face = 0, level = 0) {
  const edge = texture.width >> level;
  const data = level === 0 ? texture.data : texture.radianceMips[level - 1];
  expect(data.byteLength).toBe(6 * edge * edge * 8);
  const samples = float16Words(data);
  const index = 4 * (face * edge * edge + (edge >> 1) * edge + (edge >> 1));
  return [0, 1, 2].map((offset) => decodeFloat16(samples[index + offset]));
}
function panorama() {
  return new F.DataTexture(
    Uint8Array.from({ length: 32 }, (_, i) => [128, 255, 0, 255][i % 4]),
    4,
    2,
  );
}
function face(r, g, b) {
  return {
    width: 4,
    height: 4,
    data: Uint8Array.from({ length: 64 }, (_, i) => [r, g, b, 255][i % 4]),
  };
}

it(
  "retains linear HDR highlights and the recorded r187 capture size",
  { timeout: 30000 },
  () => {
    const before = memory();
    const data = Uint16Array.from({ length: 16 * 8 * 4 }, (_, i) =>
      encodeFloat16([3, 0.5, 1.25, 1][i % 4]),
    );
    const source = new NativeTexture({
      width: 16,
      height: 8,
      data: new Uint8Array(data.buffer),
      format: "rgba16float",
    });
    const generator = new F.PMREMGenerator({});
    for (const draw of schedule.draws)
      expect(
        F.PMREMGenerator.lodToRoughness(draw.mip, schedule.mips.length - 1),
      ).toBeCloseTo(draw.roughness, 12);
    const target = generator.fromEquirectangular(source);
    expect(target.width).toBe(schedule.size);
    expect(target.height).toBe(schedule.size);
    expect(target.texture).toBeInstanceOf(F.Texture);
    expect(target.texture).toMatchObject({
      type: F.HalfFloatType,
      mapping: F.CubeReflectionMapping,
      colorSpace: F.LinearSRGBColorSpace,
      generateMipmaps: false,
    });
    const native = target.texture.nativeCube;
    expect(native).toBe(target.texture.native);
    expect(native.format).toBe("rgba16float");
    expect(native.radianceMips).toHaveLength(Math.log2(schedule.size));
    source.dispose();
    generator.dispose();
    expect(target.disposed).toBe(false);
    for (let lod = 0; lod <= native.radianceMips.length; lod++)
      for (let side = 0; side < 6; side++)
        expect(rgb(native, side, lod)).toEqual([3, 0.5, 1.25]);
    const scene = new F.Scene();
    scene.environment = target.texture;
    expect(() => scene.toJSON()).toThrow(/radiance/);
    const surface = new F.MeshStandardMaterial({ envMap: target.texture });
    expect(() => surface.toJSON()).toThrow(/radiance/);
    surface.dispose();
    expect(target.disposed).toBe(false);
    const copy = target.texture.clone();
    expect(copy.nativeCube).not.toBe(native);
    expect(() => copy.copy(new F.Texture())).toThrow(/PMREM/);
    target.texture.userData = { bad: () => undefined };
    expect(() => target.texture.clone()).toThrow();
    target.dispose();
    target.dispose();
    expect(native.disposed).toBe(true);
    expect(target.texture.nativeCube).toBeNull();
    expect(rgb(copy.native)).toEqual([3, 0.5, 1.25]);
    expect(() => target.texture.clone()).toThrow(/disposed/);
    copy.dispose();
    expect(memory()).toEqual(before);
  },
);

it(
  "filters native cube directions and replaces retained texels after WebGPU initialization",
  { timeout: 30000 },
  async () => {
    expect(TSLFilter).toBe(GPUFilter);
    expect(GPUFilter).not.toBe(F.PMREMGenerator);
    const before = memory();
    const renderer = { init: vi.fn().mockResolvedValue(undefined) };
    const generator = new GPUFilter(renderer);
    const cube = new F.CubeTexture([
      face(255, 0, 0),
      face(0, 255, 0),
      face(0, 0, 255),
      face(255, 255, 255),
      face(255, 0, 255),
      face(0, 0, 0),
    ]);
    const target = await generator.fromCubemapAsync(cube, null);
    expect(renderer.init).toHaveBeenCalledOnce();
    const native = target.texture.native;
    const initial = native.version;
    expect(rgb(native, 0)).toEqual([0, 1, 0]);
    expect(rgb(native, 1)).toEqual([1, 0, 0]);
    expect(rgb(native, 4)).toEqual([1, 0, 1]);
    const rough = rgb(native, 4, 8);
    expect(rough[1]).toBeGreaterThan(0.1);
    expect(rough[0]).toBeLessThan(0.9);
    expect(rough[2]).toBeLessThan(0.9);
    const source = panorama();
    source.colorSpace = F.SRGBColorSpace;
    expect(source.mapping).toBe(F.UVMapping);
    expect(() => generator.fromCubemap(native, target)).toThrow(/distinct/);
    target.texture.mapping = F.UVMapping;
    expect(() => generator.fromEquirectangular(source, target)).toThrow(
      /reflection/,
    );
    target.texture.mapping = F.CubeReflectionMapping;
    expect(native.version).toBe(initial);
    const result = await generator.fromEquirectangularAsync(source, target);
    expect(result).toBe(target);
    expect(result.texture.native).toBe(native);
    expect(native.version).toBeGreaterThan(initial);
    expect(result.texture.version).toBeGreaterThan(0);
    expect(rgb(native)[0]).toBeCloseTo(0.21586, 3);
    expect(rgb(native)[1]).toBe(1);
    expect(source.mapping).toBe(F.UVMapping);
    target.dispose();
    expect(source.native.disposed).toBe(false);
    expect(cube.native.disposed).toBe(false);
    expect(() => generator.fromCubemap(cube, target)).toThrow(/disposed/);
    generator.dispose();
    await expect(generator.fromCubemapAsync(cube)).rejects.toThrow(/disposed/);
    expect(() => generator.fromEquirectangular(source)).toThrow(/disposed/);
    source.dispose();
    cube.dispose();
    expect(memory()).toEqual(before);
  },
);

it("checks limits and readiness before allocating conversion buffers or requesting a render pass", async () => {
  const before = memory();
  const generator = new F.PMREMGenerator({});
  const input = panorama();
  const cube = new F.CubeTexture(
    Array(6).fill({ width: 1024, height: 1024, data: null }),
  );
  const large = new F.DataTexture(null, 4096, 2048);
  expect(() => generator.fromCubemap(cube)).toThrow(/64 MiB/);
  expect(() => generator.fromEquirectangular(large)).toThrow(/64 MiB/);
  expect(() => generator.fromEquirectangular(input, {})).toThrow(/Reuse/);
  expect(() => generator.fromCubemap(input)).toThrow(/dimension/);
  input.source.dataReady = false;
  expect(() => generator.fromEquirectangular(input)).toThrow(/ready/);
  expect(memory()).toEqual(before);
  input.dispose();
  expect(() => generator.fromEquirectangular(input)).toThrow(/live/);
  const unbound = new F.DataTexture(null);
  expect(() => generator.fromEquirectangular(unbound)).toThrow(/readable/);
  const single = new NativeTexture({
    width: 1,
    height: 1,
    format: "r8unorm",
    data: Uint8Array.of(255),
  });
  expect(() => generator.fromEquirectangular(single)).toThrow(/readable/);
  const pending = new GPUFilter({ init: async () => {} });
  const late = pending.fromEquirectangularAsync(large);
  pending.dispose();
  await expect(late).rejects.toThrow(/disposed/);
  generator.dispose();
  for (const texture of [cube, large, single, unbound]) texture.dispose();
  expect(memory()).toEqual(before);
});
