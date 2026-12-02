import { expect, it } from "vitest";
import { Texture } from "@fourjs/render";
import { Scene } from "@fourjs/scene";
import { instantiateScene, serializeScene } from "@fourjs/serialization";
import { buildGlyphAtlas, createSdfGlyphAtlas } from "@fourjs/text";
import {
  registerSceneNodeTypes,
  resourceCatalog,
  SdfTextMaterial,
  Text,
} from "../src/index.js";

it("round-trips a distance label with shared atlas material and ordinary Text layout", () => {
  const metrics = buildGlyphAtlas();
  const atlas = createSdfGlyphAtlas(
    metrics,
    new Float32Array(metrics.width * metrics.height),
    4,
  );
  const texture = new Texture({ ...atlas, filter: "linear" });
  const material = new SdfTextMaterial(texture, { color: [0.5, 1, 0, 0.75] });
  const label = new Text(atlas, material, {
    text: "A ?\nZ",
    size: 2,
    align: "center",
  });
  const scene = new Scene();
  scene.add(label);
  const io = registerSceneNodeTypes({
    atlas,
    materials: resourceCatalog([["ink", material]]),
  });
  const copy = instantiateScene(
    serializeScene(scene, io.components, io.write),
    io.components,
    io.read,
  ).children[0];
  expect(copy).toBeInstanceOf(Text);
  expect(copy.layout).toEqual(label.layout);
  expect(copy.material).toBe(material);
  expect(material.map).toBe(texture);
  expect(material.transparent).toBe(true);
  expect(material.depthWrite).toBe(false);
  expect(material.blendMode).toBe("source-over");
  material.setTexture("glyphAtlas", null);
  expect(() => new Text(atlas, material)).toThrow(/samples the glyph atlas/);
});
