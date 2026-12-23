import { expect, it, vi } from "vitest";
import { StandardMaterial } from "@fourjs/materials";
import { Texture } from "@fourjs/render";
import { parseThreeObject } from "../src/three-object.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);
/** An r187 scene whose basic and standard materials share one transformed DataTexture */
const fixture = () => reference("textured scene");
it("restores the same native map on basic and standard scene materials, with scene-owned lifetime", () => {
  const doc = fixture();
  const texture = doc.textures[0].uuid;
  const model = parseThreeObject(doc);
  const map = model.textureResources.resolveTexture(texture)!;
  for (const source of doc.materials) {
    const material = model.materials.get(source.uuid)!.material;
    expect("map" in material && material.map).toBe(map);
  }
  const rows = (
    model.materials.get(doc.materials[1].uuid)!.material as StandardMaterial
  ).textureTransformRows!;
  const [u, v] = [0.13, 0.83];
  // Vector2(0.13, 0.83).applyMatrix3(texture.matrix)
  const expected = reference("transformed uv");
  expect((1 + rows[0]) * u + rows[1] * v + rows[2]).toBeCloseTo(expected[0], 6);
  expect(rows[4] * u + (1 + rows[5]) * v + rows[6]).toBeCloseTo(expected[1], 6);
  expect(map.data).toEqual(Uint8Array.of(12, 34, 56, 255));
  model.dispose();
  model.dispose();
  expect(map.disposed).toBe(true);
});
it("decodes a URL-backed map once, and gives caller-provided overrides precedence", () => {
  const doc = fixture();
  const source = {
    ...doc,
    images: [{ uuid: doc.images[0].uuid, url: "paint.png" }],
  };
  const resolveImage = vi.fn(() => ({
    width: 1,
    height: 1,
    data: Uint8Array.of(120, 3, 45, 255),
  }));
  const model = parseThreeObject(source, { resolveImage });
  expect(resolveImage).toHaveBeenCalledTimes(1);
  expect(
    model.textureResources.resolveTexture(doc.textures[0].uuid)?.data,
  ).toEqual(Uint8Array.of(120, 3, 45, 255));
  model.dispose();
  const external = new Texture({ width: 1, height: 1 });
  const override = vi.fn(() => external);
  const borrowed = parseThreeObject(source, {
    resolveImage,
    resolveTexture: override,
  });
  expect(override).toHaveBeenCalledTimes(1);
  expect(resolveImage).toHaveBeenCalledTimes(1);
  borrowed.dispose();
  expect(external.disposed).toBe(false);
  external.dispose();
});
it("releases textures allocated before a later scene parsing failure", () => {
  const doc = fixture();
  const cleanup = vi.spyOn(Texture.prototype, "dispose");
  try {
    expect(() =>
      parseThreeObject({
        ...doc,
        object: { uuid: "root", type: "unsupported", geometry: "missing" },
      }),
    ).toThrow();
    expect(cleanup).toHaveBeenCalledOnce();
  } finally {
    cleanup.mockRestore();
  }
});
