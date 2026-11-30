import { ShapeUtils, Vector2 } from "three";
import { expect, it } from "vitest";
import { extrudeGeometry, triangulatePolygon } from "../src/index.js";

function ring(coordinates, reverse, closed) {
  const points = coordinates.map(([x, y]) => new Vector2(x, y));
  if (reverse) points.reverse();
  if (closed) points.push(points[0].clone());
  return points;
}

function triangleArea(points, indices) {
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const tri = indices.slice(i, i + 3).map((index) => points[index]);
    const signed = ShapeUtils.area(tri);
    expect(signed).toBeGreaterThan(0);
    area += signed;
  }
  return area;
}

it("matches r187 triangle winding and area for mixed hole winding, collinear vertices and optional closing points", () => {
  for (let mask = 0; mask < 64; mask++) {
    const rings = [
      ring(
        [
          [0, 0],
          [5, 0],
          [10, 0],
          [10, 8],
          [0, 8],
        ],
        mask & 1,
        mask & 8,
      ),
      ring(
        [
          [1, 1],
          [3, 1],
          [3, 4],
          [1, 4],
        ],
        mask & 2,
        mask & 16,
      ),
      ring(
        [
          [6, 2],
          [8, 2],
          [8, 4],
          [6, 4],
        ],
        mask & 4,
        mask & 32,
      ),
    ];
    const reference = rings.map((r) => r.slice());
    const triangles = ShapeUtils.triangulateShape(
      reference[0],
      reference.slice(1),
    ).flat();
    const before = rings.map((r) => r.slice());
    const native = Array.from(triangulatePolygon(rings[0], rings.slice(1)));
    expect(rings).toEqual(before);
    const area = triangleArea(reference.flat(), triangles);
    expect(area).toBe(70);
    expect(triangleArea(rings.flat(), native)).toBe(area);
    let offset = 0;
    for (const r of rings) {
      offset += r.length;
      if (r[0].equals(r.at(-1))) expect(native).not.toContain(offset - 1);
    }
  }
});

it("builds the same bevels, walls and caps from explicit and implicit closure", () => {
  const outline = [
      [0, 0],
      [8, 0],
      [8, 5],
      [0, 5],
    ],
    hole = [
      [2, 1],
      [2, 3],
      [4, 3],
      [4, 1],
    ];
  const geometry = (closed) =>
    extrudeGeometry({
      shape: ring(outline, false, closed),
      holes: [ring(hole, false, closed)],
      bevelEnabled: true,
    });
  const plain = geometry(false),
    closed = geometry(true);
  for (const name of ["positions", "normals", "uvs", "indices", "groups"])
    expect(closed[name]).toEqual(plain[name]);
  const doubled = ring(outline, false, true);
  doubled.push(doubled[0]);
  expect(() => triangulatePolygon(doubled)).toThrow(/multiple closing/);
});
