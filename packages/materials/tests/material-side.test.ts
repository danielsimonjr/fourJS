import { expect, it } from "vitest";
import {
  StandardMaterial,
  resolveMaterialSide,
  type MaterialSide,
} from "../src/index.js";

it("preserves valid constructed or assigned sides when rejecting invalid face selections", () => {
  const m = new StandardMaterial({ side: "double", shadowSide: "front" });
  expect([m.side, m.shadowSide]).toEqual(["double", "front"]);
  for (const side of ["front", "back", "double"] as const) {
    m.side = side;
    m.shadowSide = null;
    expect(resolveMaterialSide(m)).toBe(side);
    expect(resolveMaterialSide(m, true)).toBe(
      { front: "back", back: "front", double: "double" }[side],
    );
  }
  expect(() => {
    m.side = "invalid" as MaterialSide;
  }).toThrow(RangeError);
  expect(() => {
    m.shadowSide = "invalid" as MaterialSide;
  }).toThrow(RangeError);
  expect([m.side, m.shadowSide]).toEqual(["double", null]);
  expect(resolveMaterialSide(undefined)).toBe("front");
  m.dispose();
});
