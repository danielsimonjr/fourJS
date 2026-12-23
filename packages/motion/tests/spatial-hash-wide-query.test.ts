/**
 * A radius query whose cell box is larger than the grid's contents tests the
 * entries directly. The cell walk costs `(2 * radius / cellSize + 1)^3` bucket
 * lookups, which never ends for an infinite radius or centre.
 */
import { describe, expect, it } from "vitest";

import { SpatialHash } from "../src/spatial-hash.js";

function filled(): SpatialHash<string> {
  const hash = new SpatialHash<string>({ cellSize: 1 });
  hash.insert(3, 50, 0, 0, "far");
  hash.insert(1, 0.5, 0, 0, "near");
  hash.insert(2, -4, 2, 1, "middle");
  return hash;
}

describe("SpatialHash wide queries", () => {
  it("answers an infinite radius with every entry, in insertion order", () => {
    const hash = filled();
    expect(hash.query(0, 0, 0, Number.POSITIVE_INFINITY, [])).toEqual([
      "far",
      "near",
      "middle",
    ]);
    expect(hash.queryKeys(0, 0, 0, Number.POSITIVE_INFINITY, [], 1)).toEqual([
      3, 2,
    ]);
  });

  it("answers a radius far larger than the cell size without walking cells", () => {
    const hash = filled();
    const started = performance.now();
    expect(hash.query(0, 0, 0, 1e9, [])).toEqual(["far", "near", "middle"]);
    expect(hash.queryKeys(0, 0, 0, 1e6, [])).toEqual([3, 1, 2]);
    expect(hash.query(0, 0, 0, 10, [])).toEqual(["near", "middle"]);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("returns nothing for a centre that is not finite", () => {
    const hash = filled();
    expect(hash.query(Number.POSITIVE_INFINITY, 0, 0, 1, [])).toEqual([]);
    expect(hash.query(0, Number.NEGATIVE_INFINITY, 0, 5, [])).toEqual([]);
    expect(hash.query(Number.NaN, 0, 0, 5, [])).toEqual([]);
    expect(hash.queryKeys(0, 0, 0, Number.NaN, [])).toEqual([]);
  });

  it("agrees with the cell walk on a crowded grid", () => {
    const hash = new SpatialHash<number>({ cellSize: 1 });
    let seed = 12345;
    const next = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const points: [number, number, number][] = [];
    for (let key = 0; key < 400; key += 1) {
      const point: [number, number, number] = [
        next() * 6 - 3,
        next() * 6 - 3,
        next() * 6 - 3,
      ];
      points.push(point);
      hash.insert(key, point[0], point[1], point[2], key);
    }
    // Radius 1 walks 27 cells (under 400 entries); radius 4 would walk 729
    // cells (over 400 entries) and so tests the entries directly.
    for (const radius of [1, 4]) {
      const expected = points
        .map(([x, y, z], key) => ({ key, d: x * x + y * y + z * z }))
        .filter(({ d }) => d <= radius * radius)
        .map(({ key }) => key);
      expect(hash.query(0, 0, 0, radius, [])).toEqual(expected);
      expect(hash.queryKeys(0, 0, 0, radius, [])).toEqual(expected);
    }
  });
});
