import { expect, it } from "vitest";
import { Matrix4 } from "@fourjs/math";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, ShaderGraphBuilder } from "@fourjs/materials";
import {
  Scene,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  NullRenderer,
  Mesh,
  ShaderVelocityBindings,
  beginShaderDrawUpdates,
  buildRenderList,
  setShaderDrawHooks,
} from "../src/index.js";

it("holds a completed object's previous pose for every view and leaves skipped poses out of history", () => {
  const scene = new Scene(),
    camera = new PerspectiveCamera(),
    view = createFullscreenViewport(camera),
    b = new NodeMaterialBuilder(),
    velocity = new ShaderVelocityBindings(b);
  b.output.color = b.vec4(velocity.read(), 0, 1);
  velocity.projectionMatrix = new Matrix4();
  const material = b.build(),
    geometry = planeGeometry(),
    renderer = new NullRenderer(),
    secondRenderer = new NullRenderer(),
    mesh = new Mesh(geometry, material);
  scene.add(mesh);
  setShaderDrawHooks(material, velocity.hooks);
  const values = () =>
    ["previous", "current"].map(
      (key) => material.getUniform("fourVelocity0_" + key)[12],
    );
  const draw = (x: number, finish: boolean, active = renderer) => {
    mesh.position.set(x, 0, 0);
    resolveWorldTransforms(scene);
    const [item] = buildRenderList(scene, []);
    if (item.kind !== "node") throw Error("Expected a node material");
    const frame = beginShaderDrawUpdates(active, scene)!;
    const after = frame.beforeDraw(item, view, 0);
    if (finish) after?.();
    return { frame, item };
  };
  try {
    draw(1, false);
    draw(2, true);
    expect(values()).toEqual([2, 2]);
    draw(3, false);
    expect(values()).toEqual([2, 3]);
    const { frame, item } = draw(5, true);
    expect(values()).toEqual([2, 5]);
    frame.beforeDraw(item, view, 1)?.();
    expect(values()).toEqual([2, 5]);
    draw(2, true, secondRenderer);
    expect(values()).toEqual([2, 2]);
    draw(6, true);
    expect(values()).toEqual([5, 6]);
    const unknown = {
      ...item,
      worldMatrix: new Matrix4().makeTranslation(7, 0, 0),
    };
    frame.beforeDraw(unknown, view, 2)?.();
    expect(values()).toEqual([7, 7]);
    velocity.projectionMatrix = null;
    draw(6, true);
    expect(material.getUniform("fourVelocity0_current")[0]).toBeCloseTo(
      camera.projectionMatrix.elements[0],
    );
    const unused = new NodeMaterialBuilder(),
      other = new ShaderVelocityBindings(unused);
    other.read();
    unused.output.color = unused.constant([1, 1, 1, 1]);
    const plain = unused.build();
    try {
      setShaderDrawHooks(plain, other.hooks);
      expect(() =>
        frame.beforeDraw({ ...item, material: plain }, view, 0)?.(),
      ).not.toThrow();
    } finally {
      setShaderDrawHooks(plain, null);
      plain.dispose();
    }
    expect(
      () => new ShaderVelocityBindings(new ShaderGraphBuilder("screen")),
    ).toThrow(/surface/);
  } finally {
    setShaderDrawHooks(material, null);
    material.dispose();
    geometry.dispose();
    renderer.dispose();
    secondRenderer.dispose();
  }
});
