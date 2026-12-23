import { expect, it } from "vitest";
import { BufferGeometry, creasedNormalsGeometry } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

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
    for (let i = 0; i < 2; i++) mesh.addGroup(i * 3, 3, i);
    const angle = 2;
    const result = creasedNormalsGeometry(mesh, angle, 0.01);
    expect(result.normals).toEqual(reference(`offset ${offset}`));
    expect(result.positions).toEqual(positions);
    expect(result.uvs).toEqual(uvs);
    expect(result.groups).toEqual([
      { start: 0, count: 3, materialIndex: 0 },
      { start: 3, count: 3, materialIndex: 1 },
    ]);
    expect(creasedNormalsGeometry(mesh, angle).normals.slice(0, 3)).toEqual(
      Float32Array.of(0, 0, 1),
    );
    expect(
      creasedNormalsGeometry(mesh, angle, Number.MIN_VALUE).normals,
    ).toEqual(creasedNormalsGeometry(mesh, angle).normals);
    expect(() => creasedNormalsGeometry(mesh, angle, -1)).toThrow(RangeError);
  },
);
