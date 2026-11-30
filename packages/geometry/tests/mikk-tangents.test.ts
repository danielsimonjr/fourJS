import { expect, it } from "vitest";
import { BufferGeometry, withMikkTangents } from "../src/index.js";
it("expands indexed corners and preserves channels, source storage and generator output", () => {
  const positions = Float32Array.of(0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0);
  const g = new BufferGeometry({
    positions,
    normals: Float32Array.from(positions, (_, i) => (i % 3 === 2 ? 1 : 0)),
    uvs: Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1),
    indices: Uint16Array.of(0, 1, 2, 0, 2, 3),
    positions1: positions.slice(),
  });
  const frames = Float32Array.from({ length: 24 }, (_, i) =>
    i % 4 === 0 || i % 4 === 3 ? 1 : 0,
  );
  const result = withMikkTangents(g, {
    generateTangents(p, n, uv) {
      expect([p.length, n.length, uv.length]).toEqual([18, 18, 12]);
      return frames;
    },
  });
  expect(result.indices).toBeUndefined();
  expect(result.positions1).toEqual(result.positions);
  expect(result.tangents?.[3]).toBe(-1);
  expect(frames[3]).toBe(1);
  expect(g.tangents).toBeUndefined();
  expect(
    withMikkTangents(result, { generateTangents: () => frames }, false)
      .tangents?.[3],
  ).toBe(1);
  expect(() =>
    withMikkTangents(g, { generateTangents: () => new Float32Array() }),
  ).toThrow(RangeError);
});
