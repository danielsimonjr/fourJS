import { expect, it } from "vitest";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, ShaderGraphBuilder } from "@fourjs/materials";
import {
  Scene,
  DirectionalLight,
  PointLight,
  SpotLight,
  SunLight,
  PerspectiveCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  Mesh,
  NullRenderer,
  ShaderLightBindings,
  Texture,
  beginShaderDrawUpdates,
  buildRenderList,
  setShaderDrawHooks,
} from "../src/index.js";

it("binds independently reachable uniforms for multiple live lights on one graph", () => {
  const scene = new Scene(),
    camera = new PerspectiveCamera(),
    builder = new NodeMaterialBuilder();
  const sun = new SunLight(),
    spot = new SpotLight(),
    point = new PointLight(),
    directional = new DirectionalLight();
  spot.position.set(1, 2, 3);
  point.position.set(-3, 1, 4);
  directional.position.set(2, -4, 0);
  scene.add(sun, spot, point, directional);
  const sources = [spot, point, directional, sun].map(
    (light) => new ShaderLightBindings(builder, light),
  );
  let total = builder.vec3(builder.uniform("app", "float"), 0, 0);
  for (const [i, binding] of sources.entries()) {
    total = total
      .add(binding.read("position"))
      .add(binding.read("viewPosition"))
      .add(binding.projectionUV());
    if (i !== 1)
      total = total
        .add(binding.read("targetPosition"))
        .add(binding.read("targetDirection"));
  }
  builder.output.color = builder.vec4(total, 1);
  const material = builder.build(),
    geometry = planeGeometry(),
    renderer = new NullRenderer(),
    texture = new Texture({ width: 2, height: 1 });
  scene.add(new Mesh(geometry, material));
  const [item] = buildRenderList(scene, []);
  if (item.kind !== "node") throw Error("Expected a node material");
  const view = createFullscreenViewport(camera);
  const update = () =>
    beginShaderDrawUpdates(renderer, scene)!.beforeDraw(item, view, 0);
  try {
    setShaderDrawHooks(material, {
      material: (c) => sources.forEach((binding) => binding.update(c)),
    });
    material.setUniform("app", 0.5);
    update();
    expect([...material.getUniform("fourLight0_targetPosition")]).toEqual([
      1, 2, 2,
    ]);
    expect([...material.getUniform("fourLight0_targetDirection")]).toEqual([
      0, 0, 1,
    ]);
    expect(
      [...material.getUniform("fourLight1_shadowMatrix")].slice(12),
    ).toEqual([3, -1, -4, 1]);
    expect([...material.getUniform("fourLight2_targetPosition")]).toEqual([
      2, -4, -1,
    ]);
    expect([...material.getUniform("fourLight3_targetPosition")]).toEqual([
      0, 0, 0,
    ]);
    const original = [...material.getUniform("fourLight0_shadowMatrix")];
    spot.projector = true;
    spot.projectorMap = texture;
    spot.range = 8;
    update();
    expect([...material.getUniform("fourLight0_shadowMatrix")]).not.toEqual(
      original,
    );
    spot.shadowProjection = { focus: 0.8, aspect: 1.3 };
    camera.position.x = 0.5;
    camera.updateViewMatrix();
    update();
    expect([...material.getUniform("fourLight1_viewPosition")]).toEqual([
      -3.5, 1, 4,
    ]);
    expect(material.getUniform("app")[0]).toBe(0.5);
    expect(() => sources[1].read("targetPosition")).toThrow(/no target/);
    expect(() => sources[1].read("targetDirection")).toThrow(/no target/);
    expect(
      () => new ShaderLightBindings(new ShaderGraphBuilder("screen"), point),
    ).toThrow(/surface/);
  } finally {
    setShaderDrawHooks(material, null);
    texture.dispose();
    material.dispose();
    geometry.dispose();
    renderer.dispose();
  }
});
