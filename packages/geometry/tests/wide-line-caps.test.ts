import { expect, it } from "vitest";
import {
  appendCapFanIndices,
  defaultWideLineCap,
} from "../src/wide-line-caps.js";

it("defaultWideLineCap keeps dashed, segmented, and path-distance strokes square", () => {
  expect(defaultWideLineCap(false)).toBe("round");
  expect(defaultWideLineCap(true)).toBe("butt");
  expect(defaultWideLineCap({ segments: true })).toBe("butt");
  expect(defaultWideLineCap({ pathUvs: true })).toBe("butt");
  expect(defaultWideLineCap({ dash: true })).toBe("butt");
  expect(defaultWideLineCap({})).toBe("round");
  expect(defaultWideLineCap()).toBe("round");
  expect(
    defaultWideLineCap({ segments: false, pathUvs: false, dash: false }),
  ).toBe("round");
});

it("appendCapFanIndices matches clip-space winding for cap fans", () => {
  const ccw: number[] = [],
    cw: number[] = [];
  appendCapFanIndices(ccw, 10, 3, false);
  appendCapFanIndices(cw, 20, 3, true);
  expect(ccw).toEqual([10, 11, 12, 10, 12, 13, 10, 13, 14]);
  expect(cw).toEqual([20, 22, 21, 20, 23, 22, 20, 24, 23]);
});
