import { expect, it } from "vitest";
import {
  triangulatePolygon,
  triangulationWork,
  MAXIMUM_TRIANGULATION_WORK,
} from "../src/tessellation.js";
import { GeometryWorkLimitError } from "../src/work-limit.js";

function comb(width: number) {
  const ring = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
  ];
  for (let x = width; x > 0; x -= 2) {
    ring.push(
      { x, y: 3 },
      { x: x - 1, y: 3 },
      { x: x - 1, y: 1 },
      { x: x - 2, y: 1 },
    );
  }
  return ring;
}

// Index arrays and logical work recorded before the probe reorder at 49ee242.
it("keeps comb ear order and the first blocker in both windings", () => {
  const ring = comb(8);
  const original = [
    17, 0, 1, 1, 2, 3, 1, 3, 4, 1, 4, 5, 5, 6, 7, 5, 7, 8, 9, 10, 11, 9, 11, 12,
    13, 14, 15, 13, 15, 16, 16, 17, 1, 1, 5, 8, 1, 8, 9, 1, 9, 12, 1, 12, 13, 1,
    13, 16,
  ];
  expect([...triangulatePolygon(ring)]).toEqual(original);
  expect(triangulationWork).toBe(276);
  expect([...triangulatePolygon(ring.reverse())]).toEqual(
    original.map((i) => 17 - i),
  );
  expect(triangulationWork).toBe(276);
});

it("still blocks an ear on its diagonal and handles the duplicated corners of a hole bridge", () => {
  const arrow = [
    { x: 0, y: 0 },
    { x: 2, y: 0 },
    { x: 2, y: 2 },
    { x: 1, y: 1 },
    { x: 0, y: 2 },
  ];
  expect([...triangulatePolygon(arrow)]).toEqual([1, 2, 3, 3, 4, 0, 3, 0, 1]);
  expect(triangulationWork).toBe(16);
  const frame = [
    { x: 0, y: 0 },
    { x: 12, y: 0 },
    { x: 12, y: 9 },
    { x: 0, y: 9 },
  ];
  const hole = [
    { x: 1, y: 1 },
    { x: 1, y: 3 },
    { x: 5, y: 3 },
    { x: 5, y: 1 },
  ];
  expect([...triangulatePolygon(frame, [hole])]).toEqual([
    1, 6, 7, 1, 7, 4, 6, 1, 2, 6, 2, 3, 0, 1, 4, 0, 4, 5, 5, 6, 3, 5, 3, 0,
  ]);
  expect(triangulationWork).toBe(82);
});

it("charges all logical probes and retains the work refusal on oversized rings", () => {
  const ring = comb(1024);
  expect(triangulatePolygon(ring)).toHaveLength(6144);
  expect(triangulationWork).toBe(4196356);
  const oversized = comb(16384);
  expect(() => triangulatePolygon(oversized)).toThrow(GeometryWorkLimitError);
  expect(triangulationWork).toBe(
    (oversized.length * (oversized.length - 1)) / 2,
  );
  expect(triangulationWork).toBeGreaterThan(MAXIMUM_TRIANGULATION_WORK);
});
