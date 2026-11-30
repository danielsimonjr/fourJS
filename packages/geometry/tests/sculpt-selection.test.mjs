import { expect, it } from "vitest";
import {
  areaCenter,
  areaNormal,
  getFrontVertices,
} from "three/addons/misc/SculptorTools.js";
import { BufferGeometry, selectSculptSurface } from "../src/index.js";
it("matches r187 front-facing, grazing and unrestricted brush selections", () => {
  const positions = new Float32Array([0, 0, 0, 0.5, 0, 0, 0, 0.5, 0]);
  const normals = new Float32Array([0, 0, 1, 0, 0, -1, 1, 0, 0]);
  const g = new BufferGeometry({ positions, normals });
  const mesh = { getVertices: () => positions, getNormals: () => normals };
  for (const eye of [null, [0, 0, 1], [0, 0, -1], [1, 0, 0]]) {
    const hit = selectSculptSurface(
      g,
      { x: 0, y: 0, z: 0 },
      1,
      eye ? { x: eye[0], y: eye[1], z: eye[2] } : undefined,
    );
    const expected = eye
      ? getFrontVertices(mesh, [0, 1, 2], eye)
      : new Uint32Array([0, 1, 2]);
    expect(hit.indices).toEqual(expected);
    expect(Object.values(hit.center)).toEqual(areaCenter(mesh, expected));
    expect(hit.normal && Object.values(hit.normal)).toEqual(
      areaNormal(mesh, expected),
    );
  }
  expect(selectSculptSurface(g, { x: 5, y: 0, z: 0 }, 1).center).toBeNull();
  const bare = new BufferGeometry({ positions });
  expect(selectSculptSurface(bare, { x: 0, y: 0, z: 0 }, 0.5).indices).toEqual(
    new Uint32Array([0]),
  );
  expect(bare.normals).toBeDefined();
  expect(() => selectSculptSurface(g, { x: 0, y: 0, z: 0 }, 0)).toThrow();
  bare.dispose();
  g.dispose();
});
