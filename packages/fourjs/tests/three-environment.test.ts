import * as T from "three";
import { expect, it } from "vitest";
import {
  Texture,
  getCubeBackgroundSettings,
  getSceneBackgroundDefaults,
  getEnvironmentIntensity,
  getEnvironmentLight,
  getSceneTextureBackground,
  decodeFloat16,
  float16Words,
} from "@fourjs/render";
import { parseThreeObject } from "../src/three-object.js";
import { parseThreeTextureResources } from "../src/three-texture.js";

function cube() {
  return new T.CubeTexture(
    Array.from(
      { length: 6 },
      (_, i) =>
        new T.DataTexture(
          Uint8Array.from({ length: 16 }, (_, n) =>
            n % 4 === 3 ? 255 : i * 20 + Math.floor(n / 4),
          ),
          2,
          2,
        ),
    ),
  );
}
it("imports a six-face source in native handedness and binds independent backdrop and lighting state", () => {
  const scene = new T.Scene(),
    t = cube();
  scene.background = scene.environment = t;
  scene.backgroundIntensity = 0.4;
  scene.environmentIntensity = 0.7;
  scene.backgroundBlurriness = 0.2;
  scene.environmentRotation.set(0.3, 0.8, -0.25, "ZYX");
  const asset = parseThreeObject(scene.toJSON()),
    background = getCubeBackgroundSettings(asset.root)!,
    light = getEnvironmentLight(asset.root)!;
  expect(background.texture).toBe(light.texture);
  expect([
    background.intensity,
    background.blurriness,
    light.intensity,
  ]).toEqual([0.4, 0.2, 0.7]);
  expect([...light.orientation!]).toEqual([
    ...Float32Array.from(
      new T.Quaternion()
        .setFromEuler(scene.environmentRotation)
        .invert()
        .toArray(),
    ),
  ]);
  const data = light.texture.data!;
  for (const [f, src] of [1, 0, 2, 3, 4, 5].entries()) {
    expect([0, 1, 2, 3].map((i) => data[(4 * f + i) * 4])).toEqual(
      [1, 0, 3, 2].map((n) => 20 * src + n),
    );
  }
  asset.dispose();
  expect(light.texture.disposed).toBe(true);
});
it("converts equirectangular color and HDR sources once per scene asset, releasing generated cubes and preserving caller maps", () => {
  const t = new T.DataTexture(new Uint8Array(8 * 4 * 4).fill(128), 8, 4);
  t.mapping = T.EquirectangularReflectionMapping;
  t.colorSpace = T.SRGBColorSpace;
  const scene = new T.Scene();
  scene.background = scene.environment = t;
  const doc = scene.toJSON();
  const asset = parseThreeObject(doc);
  const result = getEnvironmentLight(asset.root)!.texture;
  expect(result).toBe(getCubeBackgroundSettings(asset.root)!.texture);
  expect(result.width).toBe(4);
  expect(decodeFloat16(float16Words(result.data!)[0])).toBeCloseTo(0.21586, 3);
  asset.dispose();
  expect(result.disposed).toBe(true);
  const input = new Texture({
    width: 8,
    height: 4,
    format: "rgba16float",
    data: new Uint8Array(new Uint16Array(8 * 4 * 4).fill(0x4100).buffer),
  });
  const borrowed = parseThreeObject(doc, { resolveTexture: () => input });
  const output = getEnvironmentLight(borrowed.root)!.texture;
  expect(decodeFloat16(float16Words(output.data!)[0])).toBe(2.5);
  borrowed.dispose();
  expect(input.disposed).toBe(false);
  input.dispose();
});
it("validates scene maps, cube source shape and angular parameters", () => {
  const t = cube(),
    scene = new T.Scene();
  scene.environment = t;
  const doc = scene.toJSON();
  for (const extra of [
    { environment: "missing" },
    { environment: 8 },
    { environmentIntensity: -1 },
    { environmentRotation: [0, 1] },
    { environmentRotation: [0, 0, 0, "XXY"] },
  ]) {
    expect(() =>
      parseThreeObject({ ...doc, object: { ...doc.object, ...extra } }),
    ).toThrow();
  }
  const source = t.source.toJSON();
  for (const url of [
    [],
    Array.from({ length: 6 }, (_, i) => ({
      width: i === 0 ? 2 : 1,
      height: 1,
      data: i === 0 ? [0, 0, 0, 0, 0, 0, 0, 0] : [0, 0, 0, 0],
      type: "Uint8Array",
    })),
  ]) {
    expect(() =>
      parseThreeTextureResources({
        images: [{ ...source, url }],
        textures: [t.toJSON()],
      }),
    ).toThrow(/cube/);
  }
});

it("binds a plain screen map and validates readable panorama storage", () => {
  const t = new T.DataTexture(Uint8Array.of(3, 8, 99, 255), 1, 1),
    s = new T.Scene();
  s.background = t;
  s.backgroundIntensity = 0.35;
  const asset = parseThreeObject(s.toJSON());
  expect(getSceneTextureBackground(asset.root)?.texture).toBe(
    asset.textureResources.resolveTexture(t.uuid),
  );
  expect(getSceneTextureBackground(asset.root)?.intensity).toBe(0.35);
  asset.dispose();
  s.environment = t;
  expect(() => parseThreeObject(s.toJSON())).toThrow(/mapping/);
  t.mapping = T.EquirectangularReflectionMapping;
  const empty = new Texture({ width: 2, height: 1 });
  expect(() =>
    parseThreeObject(s.toJSON(), { resolveTexture: () => empty }),
  ).toThrow(/readable/);
  empty.dispose();
});

it("accepts sparse scene settings and refuses incompatible source types, dimensions and rotations", () => {
  const cube = new Texture({
    width: 1,
    height: 1,
    dimension: "cube",
    data: new Uint8Array(24),
  });
  const doc = {
    object: {
      type: "Scene",
      uuid: "scene",
      background: "live",
      environment: "live",
    },
  };
  const options = { resolveTexture: () => cube };
  const model = parseThreeObject(doc, options);
  expect(getEnvironmentLight(model.root)?.intensity).toBe(1);
  expect(getCubeBackgroundSettings(model.root)?.blurriness).toBe(0);
  model.dispose();
  const invalid: unknown[] = [
    {},
    ["x", 0, 0],
    [0, "y", 0],
    [0, 0, "z"],
    [0, 0, Infinity],
    [0, 0, 0, 2],
    [0, 0, 0, "XYZ", 0],
  ];
  for (const backgroundRotation of invalid)
    expect(() =>
      parseThreeObject(
        { object: { ...doc.object, backgroundRotation } },
        options,
      ),
    ).toThrow(/Euler/);
  expect(() =>
    parseThreeObject(
      { object: { ...doc.object, backgroundBlurriness: 2 } },
      options,
    ),
  ).toThrow(/blurriness/);
  expect(() =>
    parseThreeObject(
      { object: { ...doc.object, backgroundIntensity: "1" } },
      options,
    ),
  ).toThrow(/intensity/);
  const rootOnly = parseThreeObject({
    object: { type: "Scene", uuid: "x", background: null, environment: null },
  });
  rootOnly.dispose();
  cube.dispose();
  expect(() => parseThreeObject(doc, options)).toThrow(/Unresolved/);
  const source = new T.DataTexture(Uint8Array.of(128), 1, 1, T.RedFormat);
  source.mapping = T.EquirectangularReflectionMapping;
  const red = new T.Scene();
  red.environment = source;
  expect(() => parseThreeObject(red.toJSON())).toThrow(/RGBA/);
});

it("decodes referenced cube face URLs in serialized order", () => {
  const faces = Array.from({ length: 6 }, (_, i) => i + ".png");
  const model = parseThreeObject(
    {
      textures: [{ uuid: "cube", image: "faces", mapping: 301 }],
      images: [{ uuid: "faces", url: faces }],
      object: { uuid: "s", type: "Scene", background: 0, environment: "cube" },
    },
    {
      resolveImage: (url) => ({
        width: 1,
        height: 1,
        data: Uint8Array.of(Number.parseInt(url) * 10, 0, 0, 255),
      }),
    },
  );
  const result = getEnvironmentLight(model.root)!.texture;
  expect(result.data![0]).toBe(10);
  expect(result.data![4]).toBe(0);
  expect(getCubeBackgroundSettings(model.root)).toBeUndefined();
  model.dispose();
});

it("retains scalar scene background settings when the imported scene has no texture", () => {
  const asset = parseThreeObject({
    object: {
      uuid: "s",
      type: "Scene",
      backgroundIntensity: 2.3,
      backgroundBlurriness: 0.8,
    },
  });
  try {
    expect(getSceneBackgroundDefaults(asset.root)).toEqual({
      intensity: 2.3,
      blurriness: 0.8,
    });
  } finally {
    asset.dispose();
  }
});

it("imports Three's independent environment strength when its texture is absent", () => {
  const scene = new T.Scene();
  scene.environmentIntensity = 0.74;
  const asset = parseThreeObject(scene.toJSON());
  try {
    expect(getEnvironmentLight(asset.root)).toBeUndefined();
    expect(getEnvironmentIntensity(asset.root)).toBe(0.74);
  } finally {
    asset.dispose();
  }
});
