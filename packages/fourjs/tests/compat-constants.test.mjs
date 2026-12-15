import { expect, it } from "vitest";
import * as Three from "three";
import * as WebGPU from "three/webgpu";
import * as constants from "three/src/constants.js";
import * as F from "../src/compat/three.js";
import * as GPU from "../src/compat/webgpu.js";

for (const [path, reference, actual] of [
  ["three", Three, F],
  ["three/webgpu", WebGPU, GPU],
]) {
  it(`exposes every r187 constant at the ${path} alias`, () => {
    expect(Object.keys(constants)).toHaveLength(211);
    for (const [name, value] of Object.entries(constants)) {
      expect(reference[name], name).toStrictEqual(value);
      expect(actual[name], name).toStrictEqual(reference[name]);
      if (typeof reference[name] === "object") {
        const other = actual === F ? GPU : F;
        expect(actual[name]).toBe(other[name]);
        expect(actual[name]).not.toBe(reference[name]);
      }
    }
    expect(actual).not.toHaveProperty("MeshMaterialView");
    expect(actual).not.toHaveProperty("MaterialColor");
  });
}

it("accepts both mipmap filter spellings and preserves native sampler semantics", () => {
  const bytes = new Uint8Array(16);
  for (const [legacy, current, native] of [
    [
      F.NearestMipMapNearestFilter,
      Three.NearestMipmapNearestFilter,
      "nearest-mipmap-nearest",
    ],
    [
      F.NearestMipMapLinearFilter,
      Three.NearestMipmapLinearFilter,
      "nearest-mipmap-linear",
    ],
    [
      F.LinearMipMapNearestFilter,
      Three.LinearMipmapNearestFilter,
      "linear-mipmap-nearest",
    ],
    [
      F.LinearMipMapLinearFilter,
      Three.LinearMipmapLinearFilter,
      "linear-mipmap-linear",
    ],
  ]) {
    const texture = new F.DataTexture(bytes, 2, 2);
    const reference = new Three.DataTexture(bytes, 2, 2);
    texture.generateMipmaps = reference.generateMipmaps = true;
    texture.minFilter = legacy;
    reference.minFilter = current;
    expect(texture.toJSON().minFilter).toBe(reference.toJSON().minFilter);
    expect(texture.native.minFilter).toBe(native);
    texture.dispose();
    reference.dispose();
  }
});

it("keeps native byte and transform constraints when more identifiers are available", () => {
  const texture = new F.DataTexture();
  expect(texture.type).toBe(Three.UnsignedByteType);
  texture.type = F.HalfFloatType;
  expect(() => texture.native).toThrow(/unsigned-byte/);
  const track = new GPU.NumberKeyframeTrack(".position[x]", [0, 1], [1, 2]);
  expect(track.getInterpolation()).toBe(WebGPU.InterpolateLinear);
  expect(() => track.setInterpolation(GPU.InterpolateSmooth)).toThrow(
    /discrete or linear/,
  );
  expect(track.getInterpolation()).toBe(WebGPU.InterpolateLinear);
  texture.dispose();
});
