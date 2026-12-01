import { expect, it } from "vitest";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, ShaderGraphBuilder } from "@fourjs/materials";
import {
  Scene,
  PerspectiveCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  Mesh,
  NullRenderer,
  Texture,
  ShaderBackgroundBindings,
  beginShaderDrawUpdates,
  buildRenderList,
  getSceneBackgroundDefaults,
  setCubeBackground,
  setSceneBackgroundDefaults,
  setSceneTextureBackground,
  setShaderDrawHooks,
} from "../src/index.js";

it("binds active cube, UV and untextured background properties on each render", () => {
  const scene = new Scene(),
    builder = new NodeMaterialBuilder(),
    bindings = new ShaderBackgroundBindings(builder);
  const scalars = bindings
    .read("intensity")
    .add(bindings.read("blurriness"))
    .add(builder.uniform("app", "float"));
  builder.output.color = bindings
    .read("rotation")
    .multiply([1, 0, 0, 0])
    .add(scalars);
  const material = builder.build(),
    geometry = planeGeometry(),
    renderer = new NullRenderer();
  const cube = new Texture({ width: 1, height: 1, dimension: "cube" }),
    flat = new Texture({ width: 1, height: 1 });
  const view = createFullscreenViewport(new PerspectiveCamera());
  scene.add(new Mesh(geometry, material));
  const [item] = buildRenderList(scene, []);
  if (item.kind !== "node") throw Error("Expected a node material");
  const update = () => {
    beginShaderDrawUpdates(renderer, scene)!.beforeDraw(item, view, 0);
    return [
      material.getUniform("fourBackgroundIntensity")[0],
      material.getUniform("fourBackgroundBlurriness")[0],
      material.getUniform("fourBackgroundRotation")[0],
    ];
  };
  try {
    setShaderDrawHooks(material, { material: bindings.update });
    material.setUniform("app", 0.25);
    setSceneBackgroundDefaults(scene, null);
    expect(update()).toEqual([1, 0, 1]);
    setSceneBackgroundDefaults(scene, {});
    expect(getSceneBackgroundDefaults(scene)).toEqual({
      intensity: 1,
      blurriness: 0,
    });
    const levels = { intensity: 3, blurriness: 0.5 };
    setSceneBackgroundDefaults(scene, levels);
    levels.intensity = 1;
    expect(update()).toEqual([3, 0.5, 1]);
    setCubeBackground(scene, cube, {
      intensity: 2,
      blurriness: 0.25,
      rotation: { x: 0, y: Math.PI, z: 0 },
    });
    expect(update()).toEqual([2, 0.25, -1]);
    setSceneTextureBackground(scene, flat, { intensity: 0.75 });
    expect(update()).toEqual([0.75, 0.5, 1]);
    setSceneTextureBackground(scene, null);
    expect(update()).toEqual([2, 0.25, -1]);
    setCubeBackground(scene, null);
    setSceneBackgroundDefaults(scene, null);
    expect(update()).toEqual([1, 0, 1]);
    expect(material.getUniform("app")[0]).toBe(0.25);
  } finally {
    setShaderDrawHooks(material, null);
    material.dispose();
    geometry.dispose();
    renderer.dispose();
    cube.dispose();
    flat.dispose();
  }
});

it("validates authored background ranges and draw binding domain", () => {
  const scene = new Scene();
  for (const value of [-1, NaN, Infinity])
    expect(() =>
      setSceneBackgroundDefaults(scene, { intensity: value }),
    ).toThrow(RangeError);
  for (const value of [-1, NaN, 1.1])
    expect(() =>
      setSceneBackgroundDefaults(scene, { blurriness: value }),
    ).toThrow(RangeError);
  expect(
    () => new ShaderBackgroundBindings(new ShaderGraphBuilder("screen")),
  ).toThrow(/surface/);
});
