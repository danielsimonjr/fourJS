import { expect, it } from "vitest";
import * as F from "../src/compat/three.js";
import * as GPU from "../src/compat/webgpu.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

const constantValues = recording("constants");
for (const [path, actual] of [
  ["three", F],
  ["three/webgpu", GPU],
]) {
  it(`exposes every r187 constant at the ${path} alias`, () => {
    expect(Object.keys(constantValues)).toHaveLength(211);
    for (const [name, value] of Object.entries(constantValues)) {
      expect(actual[name], name).toStrictEqual(value);
      if (typeof value === "object") {
        const other = actual === F ? GPU : F;
        expect(actual[name]).toBe(other[name]);
      }
    }
    expect(actual).not.toHaveProperty("MeshMaterialView");
    expect(actual).not.toHaveProperty("MaterialColor");
  });
}

it("accepts both mipmap filter spellings and preserves native sampler semantics", () => {
  const r187 = recording.inOrder("accepts both mipmap filter spellings");

  const bytes = new Uint8Array(16);
  for (const [legacy, native] of [
    [F.NearestMipMapNearestFilter, "nearest-mipmap-nearest"],
    [F.NearestMipMapLinearFilter, "nearest-mipmap-linear"],
    [F.LinearMipMapNearestFilter, "linear-mipmap-nearest"],
    [F.LinearMipMapLinearFilter, "linear-mipmap-linear"],
  ]) {
    const texture = new F.DataTexture(bytes, 2, 2);
    texture.generateMipmaps = true;
    texture.minFilter = legacy;
    expect(texture.toJSON().minFilter).toBe(r187("minFilter"));
    expect(texture.native.minFilter).toBe(native);
    texture.dispose();
  }
});

it("keeps native byte and transform constraints when more identifiers are available", () => {
  const texture = new F.DataTexture();
  expect(texture.type).toBe(1009);
  texture.type = F.HalfFloatType;
  expect(() => texture.native).toThrow(/unsigned-byte/);
  const track = new GPU.NumberKeyframeTrack(".position[x]", [0, 1], [1, 2]);
  expect(track.getInterpolation()).toBe(2301);
  expect(() => track.setInterpolation(GPU.InterpolateSmooth)).toThrow(
    /discrete or linear/,
  );
  expect(track.getInterpolation()).toBe(2301);
  texture.dispose();
});
