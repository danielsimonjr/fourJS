import { expect, it } from "vitest";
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
  fog.density = 0;
  const snapshot = getSceneFog(actual);
  expect(snapshot.density).toBe(0.08);
  expect(snapshot.name).toBe("mist");
  const background = getCubeBackgroundSettings(actual);
  const environment = getEnvironmentLight(actual);
  expect(background.blurriness).toBe(0.42);
  expect(environment.intensity).toBe(0.65);
  expect(background.texture).toBe(sky);
  expect(environment.texture).toBe(sky);
  expect(actual.overrideMaterial).toBe(surface);
  // An r187 Scene.copy keeps the density, blurriness and intensity too. It
  // drops the fog name and clones the textures and override material.
  sky.dispose();
  surface.dispose();
});

it.each([[Fog], [FogExp2]])(
  "restores authored fog, lighting and background settings through a native document",
  (NativeFog) => {
    const scene = new Scene(),
      cube = new Texture({ width: 1, height: 1, dimension: "cube" }),
      screen = new Texture({ width: 1, height: 1 }),
      material = new StandardMaterial();
    const rotation = { x: 8, y: -0.5, z: 0.3, order: "ZYX" },
      envRotation = { x: -0.45, y: 2, z: 0.7, order: "XZY" };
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
      intensity: 1.75,
      blurriness: 0.25,
      rotation,
    });
    setEnvironmentLight(scene, cube, 0.65, envRotation);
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
    // An r187 scene with these settings serializes the same fog name, rotations
    // and intensities.
    for (const copy of [restored, cloneSceneNode(scene)]) {
      expect(copy.overrideMaterial).toBe(material);
      expect(copy.ambientLight).toEqual(scene.ambientLight);
      const haze = getSceneFog(copy);
      expect(haze.name).toBe("hill");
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
      ]).toEqual([8, -0.5, 0.3, "ZYX"]);
      expect([
        e.rotation.x,
        e.rotation.y,
        e.rotation.z,
        e.rotation.order,
      ]).toEqual([-0.45, 2, 0.7, "XZY"]);
      expect([c.intensity, c.blurriness, e.intensity]).toEqual([
        1.75, 0.25, 0.65,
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
