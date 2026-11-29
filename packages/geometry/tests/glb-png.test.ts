import { inflateSync } from "node:zlib";
import { expect, it } from "vitest";
import { encodeRgbaPng } from "../src/glb-png.js";
import {
  BufferGeometry,
  exportMeshHierarchyGlb,
  type GlbSurface,
} from "../src/index.js";

it("writes aligned embedded images and multiple DEFLATE blocks in top-down row order", () => {
  const width = 8192,
    height = 2;
  const data = new Uint8Array(width * height * 4).map(
    (_, i) => (i + Math.floor(i / (width * 4))) % 256,
  );
  const image = { width, height, data };
  const sampler = {
    magFilter: 9729,
    minFilter: 9729,
    wrapS: 10497,
    wrapT: 10497,
  };
  const surface: GlbSurface = {
    color: [1, 1, 1, 1],
    metalness: 1,
    roughness: 1,
    emissive: [0, 0, 0],
    ior: 1.5,
    transparent: false,
    textures: {
      baseColorTexture: {
        image,
        sampler,
        transform: { rotation: 1, offset: [0, 0], scale: [1, 1] },
      },
      emissiveTexture: { image, sampler },
      normalTexture: { image, sampler: { ...sampler, magFilter: 9728 } },
    },
  };
  const geometry = new BufferGeometry({
    positions: new Float32Array(9),
    uvs: new Float32Array(6),
  });
  expect(() =>
    exportMeshHierarchyGlb(
      [
        {
          geometry: new BufferGeometry({ positions: new Float32Array(9) }),
          surface,
        },
      ],
      [0],
    ),
  ).toThrow(/UV/);
  const result = exportMeshHierarchyGlb([{ geometry, surface }], [0]);
  const length = new DataView(result).getUint32(12, true);
  const doc = JSON.parse(
    new TextDecoder().decode(new Uint8Array(result, 20, length)),
  );
  expect(doc.textures).toHaveLength(2);
  expect(doc.images).toHaveLength(1);
  const bv = doc.bufferViews[doc.images[0].bufferView];
  const imageBytes = new Uint8Array(
    result,
    28 + length + bv.byteOffset,
    bv.byteLength,
  );
  const view = new DataView(imageBytes.buffer, imageBytes.byteOffset);
  const raw = inflateSync(imageBytes.subarray(41, 41 + view.getUint32(33)));
  expect(raw[0]).toBe(0);
  expect(raw[width * 4 + 1]).toBe(0);
  expect(Uint8Array.from(raw.subarray(1, 1 + width * 4))).toEqual(
    data.subarray(width * 4),
  );
  expect(Uint8Array.from(raw.subarray(width * 4 + 2))).toEqual(
    data.subarray(0, width * 4),
  );
});
it.each([
  [0, 2],
  [1, 0],
  [1.5, 1],
  [1, 1.5],
  [2, 2],
])("rejects inconsistent RGBA8 dimensions %i by %i", (w, h) => {
  expect(() => encodeRgbaPng(w, h, new Uint8Array(4))).toThrow(/RGBA8/);
});

it("requires continuous UV semantics in a GLB", () => {
  const geometry = new BufferGeometry({
    positions: new Float32Array(9),
    uvs1: new Float32Array(6),
  });
  expect(() => exportMeshHierarchyGlb([{ geometry }], [0])).toThrow(
    /TEXCOORD_1 requires TEXCOORD_0/,
  );
});
