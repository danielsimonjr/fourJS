import * as T from "three";
import { expect, it, vi } from "vitest";
import { Texture } from "@fourjs/render";
import { parseThreeObject } from "../src/three-object.js";

function fixture() {
  const tex = new T.DataTexture(Uint8Array.of(12, 34, 56, 255), 1, 1);
  const a = new T.MeshBasicMaterial({ map: tex }),
    b = new T.MeshStandardMaterial({ map: tex });
  const geom = new T.BufferGeometry();
  geom.setAttribute(
    "position",
    new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  geom.setAttribute("uv", new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
  const scene = new T.Scene();
  scene.add(new T.Mesh(geom, a), new T.Mesh(geom, b));
  return { doc: scene.toJSON(), tex, a, b };
}
it("restores the same native map on basic and standard scene materials, with scene-owned lifetime", () => {
  const { doc, tex, a, b } = fixture();
  const model = parseThreeObject(doc);
  const map = model.textureResources.resolveTexture(tex.uuid)!;
  expect(model.materials.get(a.uuid)!.material.map).toBe(map);
  expect(model.materials.get(b.uuid)!.material.map).toBe(map);
  expect(map.data).toEqual(Uint8Array.of(12, 34, 56, 255));
  model.dispose();
  model.dispose();
  expect(map.disposed).toBe(true);
});
it("decodes a URL-backed map once, and gives caller-provided overrides precedence", () => {
  const { doc, tex } = fixture();
  const source = {
    ...doc,
    images: [{ uuid: tex.source.uuid, url: "paint.png" }],
  };
  const resolveImage = vi.fn(() => ({
    width: 1,
    height: 1,
    data: Uint8Array.of(120, 3, 45, 255),
  }));
  const model = parseThreeObject(source, { resolveImage });
  expect(resolveImage).toHaveBeenCalledTimes(1);
  expect(model.textureResources.resolveTexture(tex.uuid)?.data).toEqual(
    Uint8Array.of(120, 3, 45, 255),
  );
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
  const { doc } = fixture();
  const cleanup = vi.spyOn(Texture.prototype, "dispose");
  try {
    expect(() =>
      parseThreeObject({
        ...doc,
        object: { uuid: "root", type: "unsupported" },
      }),
    ).toThrow();
    expect(cleanup).toHaveBeenCalledOnce();
  } finally {
    cleanup.mockRestore();
  }
});
