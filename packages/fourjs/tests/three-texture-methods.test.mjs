import { expect, it } from "vitest";
import * as T from "three";
import { mapTextureUv } from "@fourjs/materials";
import { Vector2 } from "@fourjs/math";
import { Texture } from "@fourjs/render";
import {
  threeImageURL,
  parseThreeTextureResources,
} from "../src/three-texture.js";

it("matches r187 source size and the embedded typed pixel table", () => {
  for (const depth of [undefined, 3]) {
    const data = Uint8Array.from({ length: 8 * (depth ?? 1) }, (_, i) => i);
    const ref = new T.TextureSource({ width: 2, height: 1, data, depth });
    const size = ref.getSize(new T.Vector3());
    const image = ref.toJSON();
    const native = new Texture({
      width: 2,
      height: 1,
      data,
      ...(depth ? { dimension: "3d", depth } : {}),
    });
    expect([native.width, native.height, native.depth]).toEqual([
      size.x,
      size.y,
      size.z || 1,
    ]);
    const actual = threeImageURL(native);
    expect(actual).toMatchObject(image.url);
    if (depth) expect(actual).toMatchObject({ dimension: "3d", depth });
    native.dispose();
  }
});

it("imports r187 texture settings and maps rotated, repeated UVs on both axes", () => {
  const source = new T.DataTexture(new Uint8Array(4), 1, 1);
  for (const flipY of [true, false]) {
    for (const wrapS of [
      T.RepeatWrapping,
      T.ClampToEdgeWrapping,
      T.MirroredRepeatWrapping,
    ]) {
      source.setValues({
        name: "rotated",
        wrapS,
        wrapT: T.MirroredRepeatWrapping,
        flipY,
        center: new T.Vector2(0.2, 0.3),
        offset: new T.Vector2(-0.7, 0.6),
        repeat: new T.Vector2(2, -3),
        rotation: 0.13,
      });
      source.updateMatrix();
      const meta = { textures: {}, images: {} };
      const texture = source.toJSON(meta);
      const loaded = parseThreeTextureResources({
        textures: [texture],
        images: Object.values(meta.images),
      });
      const native = loaded.resolveTexture(source.uuid);
      const binding = loaded.bindings.get(source.uuid);
      expect(native.name).toBe(source.name);
      for (const [x, y] of [
        [0, 0],
        [0.5, 0.5],
        [-1.24, 3.5],
        [1, 1],
      ]) {
        const expected = source.transformUv(new T.Vector2(x, y));
        const uv = mapTextureUv(
          native,
          { x, y },
          new Vector2(),
          binding.matrix,
          flipY,
        );
        expect(uv.x).toBeCloseTo(expected.x, 11);
        expect(uv.y).toBeCloseTo(expected.y, 11);
      }
      loaded.dispose();
    }
  }
  source.dispose();
});
