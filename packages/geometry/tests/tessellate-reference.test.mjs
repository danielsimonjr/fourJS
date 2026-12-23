import { expect, it } from "vitest";
import { BufferGeometry, tessellateMesh } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([1, 3])(
  "matches r187 tessellated triangles and interpolated normals and UV sets for %i passes",
  (passes) => {
    const positions = new Float32Array([0, 0, 0, 4, 0, 0, 0, 1, 0, 2, 4, 0]),
      indices = new Uint16Array([0, 1, 2, 2, 1, 3]),
      uvs = new Float32Array([0, 0, 1, 0, 0, 1, 0.6, 0.9]),
      uvs1 = uvs.slice().reverse(),
      normals = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0]);
    const native = new BufferGeometry({
      positions,
      indices,
      uvs,
      uvs1,
      normals,
    });
    const ref = reference(`${passes} passes`);
    const actual = tessellateMesh(native, 1.1, passes);
    for (const [key, values] of [
      ["position", actual.positions],
      ["normal", actual.normals],
      ["uv", actual.uvs],
      ["uv1", actual.uvs1],
    ])
      expect(values).toEqual(ref[key]);
  },
);
