import { boxGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, Renderable } from "@fourjs/render";
import { Scene } from "@fourjs/scene";
import {
  decodeSceneDocument,
  encodeSceneDocument,
  instantiateScene,
  serializeScene,
} from "@fourjs/serialization";
import { expect, it } from "vitest";
import { resourceCatalog, registerSceneNodeTypes } from "../src/index.js";
it("round-trips material slot order, repeated material references and empty arrays", () => {
  const g = boxGeometry(),
    a = new UnlitMaterial(),
    b = new UnlitMaterial(),
    scene = new Scene();
  scene.add(new Mesh(g, [b, a, b]), new Renderable(g, []));
  const io = registerSceneNodeTypes({
    geometries: resourceCatalog([["box", g]]),
    materials: resourceCatalog([
      ["a", a],
      ["b", b],
    ]),
  });
  const saved = encodeSceneDocument(
    serializeScene(scene, io.components, io.write),
  );
  const restored = instantiateScene(
    decodeSceneDocument(saved),
    io.components,
    io.read,
  );
  const [first, second] = restored.children as readonly Renderable[];
  expect(first.geometry).toBe(g);
  expect(first.material).toEqual([b, a, b]);
  expect(second.material).toEqual([]);
  expect(
    encodeSceneDocument(serializeScene(restored, io.components, io.write)),
  ).toBe(saved);
});
