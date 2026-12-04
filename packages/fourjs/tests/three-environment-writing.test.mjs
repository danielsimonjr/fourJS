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

/**
 * Challenger rows (#1402b review) for the refactor that moved the environment
 * writer onto the shared `threeImageURL` helper. The helper changed the `url`
 * key order and widened which dimensions are embedded, so each row pins one
 * property the existing scene rows only reach indirectly.
 */

it("writes a backdrop image's url in r187's key order, not the batch writer's older order", () => {
  // The refactor replaced the local `imageURL`, whose record was
  // `{ width, height, data, type }`, with the shared helper's
  // `{ data, width, height, type }`. A key-by-key comparison of the pixel
  // values passes either way; only serialized order catches the swap, and the
  // scene row that covers this asserts pixels, not order.
  const scene = new Scene();
  const bytes = Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8);
  const texture = new Texture({
    width: 2,
    height: 1,
    data: bytes,
    colorSpace: "linear",
    filter: "nearest",
    minFilter: "nearest",
  });
  setSceneTextureBackground(scene, texture, { intensity: 1 });
  const doc = writeThreeObject(scene);
  expect(doc.images).toHaveLength(1);
  const reference = new T.DataTexture(bytes, 2, 1);
  reference.colorSpace = T.LinearSRGBColorSpace;
  const refMeta = { textures: {}, images: {} };
  const refRecord = reference.toJSON(refMeta);
  expect(JSON.stringify(doc.images[0].url)).toBe(
    JSON.stringify(refMeta.images[refRecord.image].url),
  );
  expect(Object.keys(doc.images[0].url)).toEqual([
    "data",
    "width",
    "height",
    "type",
  ]);
  texture.dispose();
});

it("refuses an environment cube whose mip chain lives in radianceMips", () => {
  // `threeImageURL` refuses `source.cubeMips` so a base-face record cannot
  // silently drop authored levels. A GGX-prefiltered environment — the shape
  // `prefilter-environment.ts` produces, and the one `setEnvironmentLight` is
  // routinely handed — keeps its chain in `radianceMips`, which
  // `Texture.cubeMips` also reports. Before this PR's refactor the environment
  // writer's local `imageURL` read `source.cubeMips` off the live texture and
  // refused; the shared helper reads `texture.source.cubeMips`, so a
  // prefiltered environment now writes six base faces with no chain. This row
  // is a regression from `main`, not only a coverage gap.
  const scene = new Scene();
  const texture = new Texture({
    width: 2,
    height: 2,
    dimension: "cube",
    format: "rgba16float",
    colorSpace: "linear",
    data: new Uint8Array(192).fill(1),
    radianceMips: [new Uint8Array(48).fill(2)],
    filter: "linear",
    minFilter: "linear-mipmap-linear",
    mipmaps: true,
  });
  expect(texture.cubeMips).toHaveLength(1);
  expect(texture.source.cubeMips).toBeUndefined();
  setEnvironmentLight(scene, texture, 1);
  expect(() => writeThreeObject(scene)).toThrow(/external Three texture/);
  texture.dispose();
});

it("writes one image entry when two textures share a source object", () => {
  // r187 keeps one UUID per `TextureSource`, so a background and an
  // environment built from the same source write one image entry, and the PR
  // states that contract as a challenger target for the writer. The
  // environment writer keys its own cache on the `Texture` instance
  // (`imageIds.get(source)`), so two instances over one source object get two
  // entries even though `threeImageURL` produces identical records for them.
  // This is pre-existing (`origin/main` writes two entries too), not a
  // regression from the refactor — but the refactor is where the writer gained
  // a source-keyed `WeakMap`, so it is the packet that can close the gap and
  // the one whose "one record per shared source" claim this row tests.
  const scene = new Scene();
  const source = {
    width: 2,
    height: 2,
    dimension: "cube",
    data: new Uint8Array(96).fill(3),
  };
  const background = new Texture(source);
  const environment = new Texture(source);
  expect(environment.source).toBe(background.source);
  setCubeBackground(scene, background);
  setEnvironmentLight(scene, environment, 1.2);
  const doc = writeThreeObject(scene);
  const backgroundRecord = doc.textures.find(
    (t) => t.uuid === doc.object.background,
  );
  const environmentRecord = doc.textures.find(
    (t) => t.uuid === doc.object.environment,
  );
  expect(backgroundRecord).toBeDefined();
  expect(environmentRecord).toBeDefined();
  expect(doc.images).toHaveLength(1);
  expect(environmentRecord.image).toBe(backgroundRecord.image);
  // r187's reference: `clone()` shares the source, so one image entry.
  const faces = Array.from(
    { length: 6 },
    () => new T.DataTexture(new Uint8Array(16), 2, 2),
  );
  const refCube = new T.CubeTexture(faces);
  const refMeta = { textures: {}, images: {} };
  const refFirst = refCube.toJSON(refMeta);
  const refSecond = refCube.clone().toJSON(refMeta);
  expect(refSecond.image).toBe(refFirst.image);
  expect(Object.keys(refMeta.images)).toHaveLength(1);
  background.dispose();
  environment.dispose();
});
