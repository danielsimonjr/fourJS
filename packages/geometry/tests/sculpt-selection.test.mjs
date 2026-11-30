import { sculptGeometry } from "../src/index.js";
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

it.each(["drag", "smooth"])(
  "keeps the back-facing fan fixed while applying a %s stroke",
  (tool) => {
    const positions = [0, 0, 0.4, -1, -1, 0, 2, -1, 0, 1, 1, 0, -1, 1, 0];
    const indices = [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1];
    const g = new BufferGeometry({
      positions: new Float32Array(positions),
      indices: new Uint16Array(indices),
      normals: new Float32Array([
        0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1,
      ]),
    });
    const before = g.positions.slice();
    const stroke =
      tool === "drag"
        ? { tool, offset: { x: 0, y: 0, z: 1 } }
        : { tool, strength: 1 };
    expect(
      sculptGeometry(g, { x: 0, y: 0, z: 0 }, 4, stroke, { x: 0, y: 0, z: -1 }),
    ).toBe(1);
    expect(g.positions.slice(3)).toEqual(before.slice(3));
    expect(g.positions[2]).not.toBe(before[2]);
    g.dispose();
  },
);
