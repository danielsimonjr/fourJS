import { expect, it } from "vitest";
import { teapotGeometry } from "../src/index.js";
it("tessellates all patches with outward unit normals and no collapsed pole triangles", () => {
  const g = teapotGeometry({ size: 2, segments: 4 });
  expect(g.vertexCount).toBe(32 * 25);
  expect(g.indices!.length / 3).toBe(32 * 2 * 16 - 8 * 4);
  const p = g.positions;
  for (let i = 0; i < g.indices!.length; i += 3) {
    const a = g.indices![i] * 3,
      b = g.indices![i + 1] * 3,
      c = g.indices![i + 2] * 3;
    const ab = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
    const ac = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    expect(
      Math.hypot(
        ab[1] * ac[2] - ab[2] * ac[1],
        ab[2] * ac[0] - ab[0] * ac[2],
        ab[0] * ac[1] - ab[1] * ac[0],
      ),
    ).toBeGreaterThan(0);
  }
  for (let i = 0; i < g.normals!.length; i += 3)
    expect(Math.hypot(...g.normals!.subarray(i, i + 3))).toBeCloseTo(1, 5);
  expect(g.uvs!.slice(0, 2)).toEqual(Float32Array.of(1, 1));
});
it("selects separate lid, body, and bottom patches and supports original proportions", () => {
  const lid = teapotGeometry({
    size: 1,
    segments: 2,
    body: false,
    bottom: false,
  });
  const original = teapotGeometry({
    size: 1,
    segments: 2,
    body: false,
    bottom: false,
    fitLid: false,
    blinn: false,
  });
  expect(lid.vertexCount).toBe(8 * 9);
  expect(lid.indices!.length / 3).toBe(56);
  expect(lid.positions[1]).toBe(1);
  expect(original.positions[1]).toBe(1);
  expect(
    Math.max(...original.positions.filter((_, i) => i % 3 === 0)),
  ).toBeLessThan(Math.max(...lid.positions.filter((_, i) => i % 3 === 0)));
  expect(
    teapotGeometry({ lid: false, bottom: false, body: false }).vertexCount,
  ).toBe(0);
  expect(() => teapotGeometry({ segments: 1 })).toThrow();
  expect(() => teapotGeometry({ segments: 1e9 })).toThrow();
});
