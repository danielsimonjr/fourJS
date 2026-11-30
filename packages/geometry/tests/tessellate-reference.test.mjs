import { expect, it } from "vitest";
import * as T from "three";
import { TessellateModifier } from "three/addons/modifiers/TessellateModifier.js";
import { BufferGeometry, tessellateMesh } from "../src/index.js";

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
    const three = new T.BufferGeometry();
    three.setIndex(new T.BufferAttribute(indices, 1));
    for (const [key, values, size] of [
      ["position", positions, 3],
      ["normal", normals, 3],
      ["uv", uvs, 2],
      ["uv1", uvs1, 2],
    ])
      three.setAttribute(key, new T.BufferAttribute(values, size));
    const ref = new TessellateModifier(1.1, passes).modify(three),
      actual = tessellateMesh(native, 1.1, passes);
    for (const [key, values] of [
      ["position", actual.positions],
      ["normal", actual.normals],
      ["uv", actual.uvs],
      ["uv1", actual.uvs1],
    ])
      expect(values).toEqual(ref.getAttribute(key).array);
  },
);
