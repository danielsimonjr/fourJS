import { expect, it } from "vitest";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  Mesh,
  NullRenderer,
  buildRenderList,
  beginShaderDrawUpdates,
  setShaderDrawHooks,
} from "../src/index.js";

it("tracks each registration across objects and views, and allows replacement and detachment", () => {
  const b = new NodeMaterialBuilder();
  b.output.color = b.constant([1, 0, 0, 1]);
  const material = b.build(),
    geometry = planeGeometry();
  const mesh = new Mesh(geometry, material),
    scene = new Scene();
  scene.add(mesh);
  const renderer = new NullRenderer();
  const [item] = buildRenderList(scene, []);
  if (item.kind !== "node") throw new Error("Expected a node-material item");
  const view = createFullscreenViewport(new OrthographicCamera());
  const calls: string[] = [];
  try {
    setShaderDrawHooks(material, {
      beforeFrame: () => calls.push("beforeFrame"),
      beforeMaterial: () => calls.push("beforeMaterial"),
      beforeObject: () => calls.push("beforeObject"),
      frame: () => calls.push("frame"),
      material: () => calls.push("material"),
      object: (context) => {
        expect(context.objectId).toBe(mesh.id);
        expect(context.item.material).toBe(material);
        calls.push("object");
      },
      afterObject: () => calls.push("afterObject"),
    });
    const updates = beginShaderDrawUpdates(renderer, scene)!;
    updates.beforeDraw(item, view, 1)?.();
    updates.beforeDraw(item, view, 1)?.();
    updates.beforeDraw(item, view, 2)?.();
    expect(calls).toEqual([
      "beforeFrame",
      "beforeMaterial",
      "beforeObject",
      "frame",
      "material",
      "object",
      "afterObject",
      "beforeObject",
      "object",
      "afterObject",
      "beforeMaterial",
      "beforeObject",
      "material",
      "object",
      "afterObject",
    ]);
    setShaderDrawHooks(material, { object: () => calls.push("replacement") });
    expect(
      beginShaderDrawUpdates(renderer, scene)!.beforeDraw(item, view, 1),
    ).toBeUndefined();
    expect(calls.at(-1)).toBe("replacement");
    setShaderDrawHooks(material, null);
    expect(updates.beforeDraw(item, view, 3)).toBeUndefined();
    expect(calls.at(-1)).toBe("replacement");
  } finally {
    setShaderDrawHooks(material, null);
    material.dispose();
    geometry.dispose();
    renderer.dispose();
  }
});
