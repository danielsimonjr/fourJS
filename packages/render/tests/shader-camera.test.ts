import { expect, it } from "vitest";
import { planeGeometry } from "@fourjs/geometry";
import { Matrix3 } from "@fourjs/math";
import { NodeMaterialBuilder, ShaderGraphBuilder } from "@fourjs/materials";
import {
  Scene,
  PerspectiveCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  Mesh,
  NullRenderer,
  ShaderCameraBindings,
  buildRenderList,
  beginShaderDrawUpdates,
  setShaderDrawHooks,
  type ShaderCameraMember,
} from "../src/index.js";

it("updates only the camera inputs used by each material, including an infinite far plane", () => {
  const b = new NodeMaterialBuilder(),
    live = new ShaderCameraBindings(b);
  let scalar = b.uniform("applicationValue", "float");
  for (const member of [
    "projection",
    "inverseProjection",
    "view",
    "world",
    "normal",
    "near",
    "far",
    "index",
    "position",
    "viewport",
  ] as const satisfies readonly ShaderCameraMember[]) {
    let value = live.read(member);
    if (["projection", "inverseProjection", "view", "world"].includes(member))
      value = value.multiply([1, 0, 0, 0]);
    if (member === "normal") value = value.multiply([1, 0, 0]);
    scalar = scalar.add(
      b.typeOf(value) === "float" ? value : value.swizzle("x"),
    );
  }
  b.output.color = b.vec4(scalar, 0, 0, 1);
  const material = b.build(),
    geometry = planeGeometry(),
    renderer = new NullRenderer();
  const camera = new PerspectiveCamera({ near: 0.5, far: Infinity }),
    scene = new Scene();
  camera.position.set(2, 3, 4);
  camera.updateViewMatrix();
  scene.add(new Mesh(geometry, material));
  const [item] = buildRenderList(scene, []);
  if (item.kind !== "node") throw Error("Expected a node material");
  const view = createFullscreenViewport(camera);
  const rect = { x: 8, y: 2, width: 20, height: 6 };
  try {
    material.setUniform("applicationValue", 0.7);
    setShaderDrawHooks(material, { material: live.update });
    const frame = beginShaderDrawUpdates(renderer, scene)!;
    frame.beforeDraw(item, view, 0, rect, "zero-to-one");
    expect(material.getUniform("fourCamera_far")[0]).toBe(Infinity);
    expect([...material.getUniform("fourCamera_position")]).toEqual([2, 3, 4]);
    expect([...material.getUniform("fourCamera_viewport")]).toEqual([
      8, 2, 20, 6,
    ]);
    expect([...material.getUniform("fourCamera_normal")]).toEqual([
      ...new Matrix3().elements,
    ]);
    camera.normalMatrix = new Matrix3().makeRotation(0.5);
    camera.position.set(-1, 3, 4);
    camera.updateViewMatrix();
    frame.beforeDraw(item, view, 1, rect, "reversed-zero-to-one");
    expect(material.getUniform("fourCamera_index")[0]).toBe(1);
    beginShaderDrawUpdates(renderer, scene)!.beforeDraw(
      item,
      { ...view, cameraIndex: 1 },
      0,
      rect,
      "zero-to-one",
    );
    expect(material.getUniform("fourCamera_index")[0]).toBe(1);
    expect(material.getUniform("fourCamera_position")[0]).toBe(-1);
    expect(material.getUniform("fourCamera_normal")[0]).toBeCloseTo(
      Math.cos(0.5),
    );
    expect(material.getUniform("applicationValue")[0]).toBeCloseTo(0.7);
    const otherBuilder = new NodeMaterialBuilder(),
      sparse = new ShaderCameraBindings(otherBuilder);
    sparse.read("projection");
    otherBuilder.output.color = otherBuilder.vec4(sparse.read("near"), 0, 0, 1);
    const other = otherBuilder.build();
    try {
      setShaderDrawHooks(other, { material: sparse.update });
      frame.beforeDraw(
        { ...item, material: other },
        view,
        0,
        rect,
        "zero-to-one",
      );
      expect(other.getUniform("fourCamera_near")[0]).toBe(0.5);
    } finally {
      setShaderDrawHooks(other, null);
      other.dispose();
    }
  } finally {
    setShaderDrawHooks(material, null);
    material.dispose();
    geometry.dispose();
    renderer.dispose();
  }
});

it("requires a surface graph with an active draw camera", () => {
  expect(
    () => new ShaderCameraBindings(new ShaderGraphBuilder("screen")),
  ).toThrow(/surface/);
});
