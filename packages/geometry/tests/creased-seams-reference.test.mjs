import { expect, it } from "vitest";
import * as three from "three";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { BufferGeometry, creasedNormalsGeometry } from "../src/index.js";

it.each([0.003, -0.003, 0.015])(
  "compares r187 normals across material and UV seams offset by %s",
  (offset) => {
    const positions = new Float32Array(
      [
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        [offset, 0, 0],
        [offset, 0, 1],
        [1 + offset, 0, 0],
      ].flat(),
    );
    const uvs = Float32Array.of(0, 0, 1, 0, 0, 1, 1, 1, 0, 1, 1, 0);
    const indices = Uint16Array.of(0, 1, 2, 3, 4, 5);
    const mesh = new BufferGeometry({ positions, uvs, indices });
    const ref = new three.BufferGeometry();
    ref.setAttribute("position", new three.BufferAttribute(positions, 3));
    ref.setAttribute("uv", new three.BufferAttribute(uvs, 2));
    ref.setIndex(new three.BufferAttribute(indices, 1));
    for (let i = 0; i < 2; i++) {
      mesh.addGroup(i * 3, 3, i);
      ref.addGroup(i * 3, 3, i);
    }
    const angle = 2;
    const result = creasedNormalsGeometry(mesh, angle, 0.01),
      expected = toCreasedNormals(ref, angle);
    expect(result.normals).toEqual(expected.getAttribute("normal").array);
    expect(result.positions).toEqual(positions);
    expect(result.uvs).toEqual(uvs);
    expect(result.groups).toEqual(expected.groups);
    expect(creasedNormalsGeometry(mesh, angle).normals.slice(0, 3)).toEqual(
      Float32Array.of(0, 0, 1),
    );
    expect(
      creasedNormalsGeometry(mesh, angle, Number.MIN_VALUE).normals,
    ).toEqual(creasedNormalsGeometry(mesh, angle).normals);
    expect(() => creasedNormalsGeometry(mesh, angle, -1)).toThrow(RangeError);
  },
);
