import { expect, it } from "vitest";
import {
  UnlitMaterial,
  resolveMaterialSide,
  type MaterialSide,
} from "../src/index.js";
it("resolves live color and inverse caster sides, honors overrides and rejects unknown face values", () => {
  const material = new UnlitMaterial({ side: "back", shadowSide: "double" });
  expect(resolveMaterialSide(material)).toBe("back");
  expect(resolveMaterialSide(material, true)).toBe("double");
  material.shadowSide = null;
  for (const side of ["front", "back", "double"] as const) {
    material.side = side;
    expect(resolveMaterialSide(material, true)).toBe(
      { front: "back", back: "front", double: "double" }[side],
    );
  }
  expect(resolveMaterialSide(undefined)).toBe("front");
  expect(() => {
    material.side = "invalid" as MaterialSide;
  }).toThrow();
  expect(() => {
    material.shadowSide = "invalid" as MaterialSide;
  }).toThrow();
  material.dispose();
});
