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

it("keeps the live probe order as blocks shrink and the comb walk wraps", () => {
  // A partial last block and enough teeth to empty several full blocks.
  const ring = comb(132);
  const last = ring.length - 1;
  const expected = [last, 0, 1, 1, 2, 3, 1, 3, 4, 1, 4, 5];
  for (let i = 5; i < last; i += 4) {
    expected.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  expected.push(last - 1, last, 1);
  for (let i = 5; i < last; i += 4) {
    expected.push(1, i, i + 3);
    if (i + 4 < last) expected.push(1, i + 3, i + 4);
  }
  expect([...triangulatePolygon(ring)]).toEqual(expected);
  expect(triangulationWork).toBe(69964);
  expect([...triangulatePolygon(ring.reverse())]).toEqual(
    expected.map((i) => last - i),
  );
  expect(triangulationWork).toBe(69964);
});

it("charges the live span across a bridge in an indexed ring", () => {
  const frame = [
    { x: -2, y: -2 },
    { x: 130, y: -2 },
    { x: 130, y: 5 },
    { x: -2, y: 5 },
  ];
  const hole = comb(128);
  const indices = triangulatePolygon(frame, [hole]);
  expect(indices).toHaveLength(3 * (frame.length + hole.length));
  expect([...indices.slice(0, 9)]).toEqual([1, 2, 6, 1, 6, 5, 1, 5, 4]);
  expect([...indices.slice(-6)]).toEqual([3, 14, 11, 3, 11, 10]);
  expect(triangulationWork).toBe(69182);
});

it.each([
  [255, 64_263],
  [256, 64_771],
  [257, 65_281],
])(
  "refreshes a reflex corner and charges the first blocker at %i vertices",
  (length, work) => {
    const last = length - 1;
    // At 256 vertices the index switches on and position 128 starts a block.
    // A shallow notch becomes convex as soon as 127 is clipped. A deeper one
    // lies exactly on the diagonal from 127 to the last point.
    for (const depth of [4, last - 128]) {
      const ring = Array.from({ length }, (_, x) => ({
        x,
        y: x * x + (x === 128 ? depth : 0),
      }));
      const expected: number[] = [];
      const fanEnd = depth === 4 ? last - 1 : 126;
      for (let i = 0; i < fanEnd; i += 1) expected.push(last, i, i + 1);
      if (depth !== 4) {
        expected.push(126, 127, 128);
        for (let i = 129; i < last; i += 1) expected.push(128, i, i + 1);
        expected.push(128, last, 126);
      }
      expect([...triangulatePolygon(ring)]).toEqual(expected);
      expect(triangulationWork).toBe(depth === 4 ? work : work + 1);
    }
  },
);
