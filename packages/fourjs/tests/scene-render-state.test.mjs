import { expect, it } from "vitest";
import {
  Scene as ThreeScene,
  CubeTexture,
  MeshStandardMaterial,
  Fog as ThreeFog,
  FogExp2 as ThreeExp,
} from "three";
import { Scene } from "@fourjs/scene";
import { Matrix3 } from "@fourjs/math";
import { StandardMaterial } from "@fourjs/materials";
import {
  Texture,
  Fog,
  FogExp2,
  getSceneFog,
  getSceneBackgroundDefaults,
  setSceneFog,
  setCubeBackground,
  getCubeBackgroundSettings,
  setSceneBackgroundColor,
  getSceneBackgroundColor,
  setSceneTextureBackground,
  getSceneTextureBackground,
  setEnvironmentLight,
  getEnvironmentIntensity,
  getEnvironmentLight,
} from "@fourjs/render";
import {
  serializeScene,
  instantiateScene,
  encodeSceneDocument,
  decodeSceneDocument,
} from "@fourjs/serialization";
import {
  registerSceneNodeTypes,
  resourceCatalog,
} from "../src/scene-serializers.ts";
import { cloneSceneNode } from "../src/scene-node-copy.ts";

it("copies scene values independently while keeping the native resource catalog shared", () => {
  const reference = new ThreeScene();
  reference.fog = new ThreeExp(0x315a72, 0.08);
  reference.fog.name = "mist";
  reference.background = reference.environment = new CubeTexture();
  reference.overrideMaterial = new MeshStandardMaterial();
  reference.backgroundBlurriness = 0.42;
  reference.environmentIntensity = 0.65;
  const expected = new ThreeScene();
  expected.copy(reference);
  const source = new Scene();
  const fog = new FogExp2(0x315a72, 0.08);
  fog.name = "mist";
  const sky = new Texture({ width: 1, height: 1, dimension: "cube" });
  const surface = new StandardMaterial();
  source.overrideMaterial = surface;
  setSceneFog(source, fog);
  setCubeBackground(source, sky, { blurriness: 0.42 });
  setEnvironmentLight(source, sky, 0.65);
  const actual = cloneSceneNode(source);
  fog.density = reference.fog.density = 0;
  const snapshot = getSceneFog(actual);
  expect(snapshot.density).toBe(expected.fog.density);
  expect(snapshot.density).toBe(0.08);
  expect(snapshot.name).toBe("mist");
  expect(expected.fog.name).toBe("");
  const background = getCubeBackgroundSettings(actual);
  const environment = getEnvironmentLight(actual);
  expect(background.blurriness).toBe(expected.backgroundBlurriness);
  expect(environment.intensity).toBe(expected.environmentIntensity);
  expect(background.texture).toBe(sky);
  expect(environment.texture).toBe(sky);
  expect(actual.overrideMaterial).toBe(surface);
  expect(expected.background).not.toBe(reference.background);
  expect(expected.environment).not.toBe(reference.environment);
  expect(expected.overrideMaterial).not.toBe(reference.overrideMaterial);
  for (const asset of [
    sky,
    surface,
    reference.background,
    reference.overrideMaterial,
    expected.background,
    expected.environment,
    expected.overrideMaterial,
  ])
    asset.dispose();
});

it.each([
  [Fog, ThreeFog],
  [FogExp2, ThreeExp],
])(
  "restores authored fog, lighting and background settings through a native document",
  (NativeFog, RefFog) => {
    const scene = new Scene(),
      reference = new ThreeScene(),
      cube = new Texture({ width: 1, height: 1, dimension: "cube" }),
      screen = new Texture({ width: 1, height: 1 }),
      material = new StandardMaterial();
    const rotation = { x: 8, y: -0.5, z: 0.3, order: "ZYX" },
      envRotation = { x: -0.45, y: 2, z: 0.7, order: "XZY" };
    reference.backgroundRotation.set(
      rotation.x,
      rotation.y,
      rotation.z,
      rotation.order,
    );
    reference.environmentRotation.set(
      envRotation.x,
      envRotation.y,
      envRotation.z,
      envRotation.order,
    );
    reference.backgroundBlurriness = 0.25;
    reference.backgroundIntensity = 1.75;
    reference.environmentIntensity = 0.65;
    reference.fog = new RefFog(0x735a89);
    reference.fog.name = "hill";
    const fog = new NativeFog(0x735a89);
    fog.name = "hill";
    setSceneFog(scene, fog);
    scene.overrideMaterial = material;
    scene.ambientLight[2] = 0.6;
    setSceneBackgroundColor(scene, [0.1, 0.2, 0.3]);
    setSceneTextureBackground(scene, screen, {
      intensity: 0.4,
      matrix: new Matrix3().set(2, 0, 0.2, 0, 3, 0.25, 0, 0, 1),
    });
    setCubeBackground(scene, cube, {
      intensity: reference.backgroundIntensity,
      blurriness: reference.backgroundBlurriness,
      rotation,
    });
    setEnvironmentLight(
      scene,
      cube,
      reference.environmentIntensity,
      envRotation,
    );
    const io = registerSceneNodeTypes({
      materials: resourceCatalog([["mat", material]]),
      textures: resourceCatalog([
        ["sky", cube],
        ["screen", screen],
      ]),
    });
    const encode = (n) =>
      encodeSceneDocument(serializeScene(n, io.components, io.write));
    const text = encode(scene);
    const restored = instantiateScene(
      decodeSceneDocument(text),
      io.components,
      io.read,
    );
    expect(encode(restored)).toBe(text);
    const r = reference.toJSON().object;
    for (const copy of [restored, cloneSceneNode(scene)]) {
      expect(copy.overrideMaterial).toBe(material);
      expect(copy.ambientLight).toEqual(scene.ambientLight);
      const haze = getSceneFog(copy);
      expect(haze.name).toBe(r.fog.name);
      expect(haze.color).toEqual(fog.color);
      expect(haze.color).not.toBe(fog.color);
      expect(getSceneBackgroundColor(copy)).toEqual(
        getSceneBackgroundColor(scene),
      );
      const c = getCubeBackgroundSettings(copy),
        e = getEnvironmentLight(copy);
      expect(c.texture).toBe(e.texture);
      expect(c.texture).toBe(cube);
      expect([
        c.rotation.x,
        c.rotation.y,
        c.rotation.z,
        c.rotation.order,
      ]).toEqual(r.backgroundRotation);
      expect([
        e.rotation.x,
        e.rotation.y,
        e.rotation.z,
        e.rotation.order,
      ]).toEqual(r.environmentRotation);
      expect([c.intensity, c.blurriness, e.intensity]).toEqual([
        r.backgroundIntensity,
        r.backgroundBlurriness,
        r.environmentIntensity,
      ]);
      expect(getSceneTextureBackground(copy).transform.elements).toEqual(
        getSceneTextureBackground(scene).transform.elements,
      );
      expect(getSceneTextureBackground(copy).texture).toBe(screen);
    }
    material.dispose();
    cube.dispose();
    screen.dispose();
  },
);

it("supports legacy empty scenes and validates serialized resource and transform fields", () => {
  const cube = new Texture({ width: 1, height: 1, dimension: "cube" }),
    screen = new Texture({ width: 1, height: 1 });
  const io = registerSceneNodeTypes({
    textures: resourceCatalog([
      ["sky", cube],
      ["screen", screen],
      ["bad", {}],
    ]),
  });
  const read = (data) =>
    instantiateScene(
      { formatVersion: 1, nodes: [{ type: "scene", data }] },
      io.components,
      io.read,
    );
  expect(
    getSceneFog(read({ fog: { kind: "linear", color: [0, 0, 0] } })),
  ).toMatchObject({ near: 1, far: 1000 });
  expect(
    getSceneFog(read({ fog: { kind: "exp2", color: [1, 0, 0] } })),
  ).toMatchObject({ density: 0.00025 });
  expect(
    getSceneFog(read({ fog: { kind: "future", color: [0, 0, 0] } })),
  ).toBeUndefined();
  expect(() => read({ textureBackground: { texture: "bad" } })).toThrow(
    /native Texture/,
  );
  expect(() =>
    read({ textureBackground: { texture: "screen", matrix: [0] } }),
  ).toThrow(/UV matrix/);
  expect(() =>
    read({ cubeBackground: { texture: "sky", rotation: [0, 0, 0, 42] } }),
  ).toThrow(/Euler/);
  const defaults = { intensity: 2.7, blurriness: 0.45 };
  const authored = read({
    backgroundDefaults: defaults,
    environmentIntensity: 0.63,
  });
  expect(getEnvironmentIntensity(cloneSceneNode(authored))).toBe(0.63);
  expect(
    serializeScene(authored, io.components, io.write).nodes[0].data
      .environmentIntensity,
  ).toBe(0.63);
  expect(getSceneBackgroundDefaults(cloneSceneNode(authored))).toEqual(
    defaults,
  );
  expect(
    serializeScene(authored, io.components, io.write).nodes[0].data
      .backgroundDefaults,
  ).toEqual(defaults);
  expect(getSceneBackgroundDefaults(read({}))).toBeUndefined();
  const scene = read({ environment: { texture: "sky" } });
  expect(getEnvironmentLight(scene).intensity).toBe(1);
  const json = serializeScene(scene, io.components, io.write);
  expect(json.nodes[0].data.environment.rotation).toBeUndefined();
  const uncatalogued = registerSceneNodeTypes();
  expect(() =>
    serializeScene(scene, uncatalogued.components, uncatalogued.write),
  ).toThrow(/textures/);
  cube.dispose();
  screen.dispose();
});
