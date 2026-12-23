import { expect, it } from "vitest";
import { mapTextureUv } from "@fourjs/materials";
import { Vector2 } from "@fourjs/math";
import { Texture } from "@fourjs/render";
import {
  threeImageURL,
  parseThreeTextureResources,
} from "../src/three-texture.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches r187 source size and the embedded typed pixel table", () => {
  for (const depth of [undefined, 3]) {
    const data = Uint8Array.from({ length: 8 * (depth ?? 1) }, (_, i) => i);
    // TextureSource.toJSON() and getSize()
    const { image, size } = reference(`depth ${depth}`);
    const native = new Texture({
      width: 2,
      height: 1,
      data,
      ...(depth ? { dimension: "3d", depth } : {}),
    });
    expect([native.width, native.height, native.depth]).toEqual([
      size[0],
      size[1],
      size[2] || 1,
    ]);
    const actual = threeImageURL(native);
    expect(actual).toMatchObject(image.url);
    if (depth) expect(actual).toMatchObject({ dimension: "3d", depth });
    native.dispose();
  }
});

it("imports r187 texture settings and maps rotated, repeated UVs on both axes", () => {
  const samples = [
    [0, 0],
    [0.5, 0.5],
    [-1.24, 3.5],
    [1, 1],
  ];
  for (const flipY of [true, false]) {
    for (const wrapName of ["repeat", "clamp", "mirrored"]) {
      // The saved texture and its transformUv() results
      const { doc, uvs } = reference(`${wrapName}, flipY ${flipY}`);
      const { uuid } = doc.textures[0];
      const loaded = parseThreeTextureResources(doc);
      const native = loaded.resolveTexture(uuid);
      const binding = loaded.bindings.get(uuid);
      expect(native.name).toBe("rotated");
      for (const [i, [x, y]] of samples.entries()) {
        const expected = uvs[i];
        const uv = mapTextureUv(
          native,
          { x, y },
          new Vector2(),
          binding.matrix,
          flipY,
        );
        expect(uv.x).toBeCloseTo(expected[0], 11);
        expect(uv.y).toBeCloseTo(expected[1], 11);
      }
      loaded.dispose();
    }
  }
});
