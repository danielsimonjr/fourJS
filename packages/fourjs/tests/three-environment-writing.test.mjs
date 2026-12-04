import { afterEach, expect, it, vi } from "vitest";
import * as T from "three";
import { Matrix3 } from "@fourjs/math";
import { Scene } from "@fourjs/scene";
import {
  Texture,
  getCubeBackgroundSettings,
  getSceneTextureBackground,
  getEnvironmentLight,
  setEnvironmentLight,
  setCubeBackground,
  setSceneTextureBackground,
  setSceneBackgroundDefaults,
} from "@fourjs/render";
import { parseThreeObject, writeThreeObject } from "../src/index.ts";

afterEach(() => vi.unstubAllGlobals());

it.each(["rgba8unorm", "rgba16float"])(
  "writes distinct oriented %s cube texels shared by the background and environment, retaining independent illumination",
  (format) => {
    vi.stubGlobal("HTMLImageElement", class {});
    const scene = new Scene();
    const pixels = Array.from({ length: 96 }, (_, i) =>
      format === "rgba16float" ? 0x3000 + i * 13 : i * 2,
    );
    const data =
      format === "rgba16float"
        ? new Uint8Array(Uint16Array.from(pixels).buffer)
        : Uint8Array.from(pixels);
    const texture = new Texture({
      width: 2,
      height: 2,
      dimension: "cube",
      format,
      data,
      mipmaps: true,
    });
    const rotation = { x: 0.22, y: -0.6, z: 0.97, order: "ZYX" };
    setCubeBackground(scene, texture, {
      intensity: 0.4,
      blurriness: 0.17,
      rotation,
    });
    setEnvironmentLight(scene, texture, 2.1, { ...rotation, order: "YXZ" });
    const doc = writeThreeObject(scene);
    expect(doc.images).toHaveLength(1);
    expect(doc.textures).toHaveLength(1);
    const copy = new T.ObjectLoader().parse(doc);
    expect(copy.background).toBe(copy.environment);
    expect(copy.backgroundRotation.toArray()).toEqual([
      0.22,
      -0.6,
      0.97,
      "ZYX",
    ]);
    expect(copy.environmentRotation.toArray()).toEqual([
      0.22,
      -0.6,
      0.97,
      "YXZ",
    ]);
    expect([
      copy.backgroundIntensity,
      copy.backgroundBlurriness,
      copy.environmentIntensity,
    ]).toEqual([0.4, 0.17, 2.1]);
    for (const [face, source] of [1, 0, 2, 3, 4, 5].entries()) {
      const indices = [1, 0, 3, 2].flatMap((i) =>
        pixels.slice(source * 16 + i * 4, source * 16 + i * 4 + 4),
      );
      expect(Array.from(copy.background.image[face].image.data)).toEqual(
        indices,
      );
    }
    const reload = parseThreeObject(doc);
    expect(getCubeBackgroundSettings(reload.root).texture).toBe(
      getEnvironmentLight(reload.root).texture,
    );
    expect(getEnvironmentLight(reload.root).texture.data).toEqual(data);
    reload.dispose();
    texture.dispose();
  },
);

it.each([
  [2, -3],
  [0, 4],
  [0, 0],
])(
  "preserves signed or zero repeat (%s, %s), offset, sampler state and editable screen pixels",
  (sx, sy) => {
    const scene = new Scene();
    const texture = new Texture({
      width: 2,
      height: 1,
      format: "rg8unorm",
      data: Uint8Array.of(11, 99, 24, 55),
      wrapS: "repeat",
      wrapT: "mirrored-repeat",
      filter: "nearest",
      minFilter: "nearest",
      colorSpace: "linear",
    });
    const matrix = new Matrix3().setUvTransform(
      0.3,
      -0.4,
      sx,
      sy,
      0.57,
      0.11,
      0.24,
    );
    setSceneBackgroundDefaults(scene, { blurriness: 0.37 });
    setSceneTextureBackground(scene, texture, { intensity: 1.8, matrix });
    texture.data[2] = 77;
    const doc = writeThreeObject(scene);
    const copy = new T.ObjectLoader().parse(doc);
    expect(copy.background.isDataTexture).toBe(true);
    copy.background.updateMatrix();
    copy.background.matrix.elements.forEach((v, i) =>
      expect(v).toBeCloseTo(matrix.elements[i], 6),
    );
    expect([
      copy.background.wrapS,
      copy.background.wrapT,
      copy.background.magFilter,
      copy.background.format,
      copy.background.colorSpace,
    ]).toEqual([
      T.RepeatWrapping,
      T.MirroredRepeatWrapping,
      T.NearestFilter,
      T.RGFormat,
      T.LinearSRGBColorSpace,
    ]);
    expect([copy.backgroundIntensity, copy.backgroundBlurriness]).toEqual([
      1.8, 0.37,
    ]);
    expect([...copy.background.image.data]).toEqual([11, 99, 77, 55]);
    const reload = parseThreeObject(doc);
    expect([...getSceneTextureBackground(reload.root).texture.data]).toEqual([
      11, 99, 77, 55,
    ]);
    reload.dispose();
    texture.dispose();
  },
);

it("keeps the colour space an untagged background texture resolves to, as the scene writer wrote before the shared texture helper", () => {
  // An untagged fourJS texture resolves R-15's "linear" colour space, which
  // r187 spells "srgb-linear"; only a texture that opts out of colour
  // management entirely serialises r187's NoColorSpace "". Writing "" would
  // re-label working-space texels as unmanaged colour for every Three
  // consumer of the document, and it is a change to an existing generated
  // record rather than one of the fields the shared helper adds.
  const cubeReference = new T.CubeTexture([]);
  cubeReference.colorSpace = T.LinearSRGBColorSpace;
  const flatReference = new T.DataTexture(new Uint8Array(4), 1, 1);
  flatReference.colorSpace = T.LinearSRGBColorSpace;
  const cubeScene = new Scene();
  const cube = new Texture({
    width: 1,
    height: 1,
    dimension: "cube",
    data: new Uint8Array(24),
    mipmaps: true,
  });
  const flatScene = new Scene();
  const flat = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(1, 2, 3, 255),
  });
  try {
    setCubeBackground(cubeScene, cube);
    setSceneTextureBackground(flatScene, flat, { intensity: 1 });
    expect(writeThreeObject(cubeScene).textures[0].colorSpace).toBe(
      cubeReference.toJSON().colorSpace,
    );
    expect(writeThreeObject(flatScene).textures[0].colorSpace).toBe(
      flatReference.toJSON().colorSpace,
    );
  } finally {
    cube.dispose();
    flat.dispose();
  }
});

it("keeps untextured background and environment strengths across a Three round trip", () => {
  const original = new T.Scene();
  original.background = new T.Color(0x332255);
  original.backgroundIntensity = 0.7;
  original.backgroundBlurriness = 0.2;
  original.environmentIntensity = 0;
  const native = parseThreeObject(original.toJSON());
  const result = new T.ObjectLoader().parse(writeThreeObject(native.root));
  expect([
    result.background.getHex(),
    result.backgroundBlurriness,
    result.backgroundIntensity,
    result.environmentIntensity,
  ]).toEqual([0x332255, 0.2, 0.7, 0]);
  native.dispose();
});

it("uses explicit external definitions for GPU-only storage and refuses unrepresentable transforms", () => {
  const scene = new Scene();
  const texture = new Texture({ width: 1, height: 1 });
  setSceneTextureBackground(scene, texture);
  expect(() => writeThreeObject(scene)).toThrow(/external Three texture/);
  const options = {
    sceneTexture: () => "external",
    textures: [{ uuid: "external", image: "pixels" }],
    images: [
      {
        uuid: "pixels",
        url: { width: 1, height: 1, data: [1, 2, 3, 255], type: "Uint8Array" },
      },
    ],
  };
  expect(() => writeThreeObject(scene, { ...options, images: [] })).toThrow(
    /definitions/,
  );
  const doc = writeThreeObject(scene, options);
  const output = new T.ObjectLoader().parse(doc);
  expect([...output.background.image.data]).toEqual([1, 2, 3, 255]);
  setSceneTextureBackground(scene, texture, {
    matrix: new Matrix3().set(1, 0.5, 0, 0, 1, 0, 0, 0, 1),
  });
  expect(() => writeThreeObject(scene, options)).toThrow(/sheared UV/);
  texture.dispose();
});

it("keeps supplied IDs intact and shares a generated cube across scene roots", () => {
  const scene = new Scene(),
    other = new Scene();
  scene.add(other);
  const texture = new Texture({
    width: 1,
    height: 1,
    dimension: "cube",
    data: new Uint8Array(24),
  });
  setCubeBackground(scene, texture);
  setEnvironmentLight(other, texture);
  const reservedImage = { uuid: texture.id + "-image", url: "reserved.png" };
  const reservedTexture = { uuid: texture.id, image: reservedImage.uuid };
  const doc = writeThreeObject(scene, {
    textures: [reservedTexture],
    images: [reservedImage],
  });
  expect(doc.textures).toHaveLength(2);
  expect(doc.images).toHaveLength(2);
  expect(doc.textures[0]).toEqual(reservedTexture);
  expect(doc.images[0]).toEqual(reservedImage);
  expect(doc.object.background).toBe(doc.object.children[0].environment);
  expect(doc.object.background).not.toBe(reservedTexture.uuid);
  const external = writeThreeObject(scene, {
    sceneTexture: () => reservedTexture.uuid,
    textures: [reservedTexture],
    images: [reservedImage],
  });
  expect(external.object.background).toBe(reservedTexture.uuid);
  expect(external.textures).toHaveLength(1);
  texture.dispose();
});
