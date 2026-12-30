import { expect, it } from "vitest";
import { groupPathRings } from "../src/index.js";

it("retains source ring identity and validates coordinates before consuming closers", () => {
  const a = { x: 0, y: 0 },
    points = [a, { x: 1, y: 0 }, { x: 0, y: 1 }, a];
  const good = { points };
  expect(() =>
    groupPathRings([good, { points: [{ x: NaN, y: 0 }] }], "nonzero"),
  ).toThrow(/finite/);
  expect(() => groupPathRings([good], "invalid" as "nonzero")).toThrow(
    /fill rule/,
  );
  expect(points).toHaveLength(4);
  expect(groupPathRings([good], "nonzero")[0].outline).toBe(points);
  expect(points).toHaveLength(3);
});
