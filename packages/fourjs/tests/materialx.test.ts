import { expect, it } from "vitest";
import { instantiateMaterialXSurface } from "../src/materialx.js";
it("maps coat tint, partial transmission, film and emission to native physical parameters", () => {
  const inputs = new Map(
    Object.entries({
      base_color: [1, 0.5, 0],
      coat: [1],
      coat_color: [0.5, 1, 1],
      transmission: [0.5],
      transmission_color: [0, 0, 1],
      thin_film_thickness: [425],
      emission: [2],
      emission_color: [0, 0.25, 0.5],
      opacity: [0.6, 0.6, 0.6],
    }),
  );
  const m = instantiateMaterialXSurface({
    name: "paint",
    shader: "standard",
    inputs,
  });
  expect([...m.baseColor]).toEqual([0.25, 0.25, 0.5, 1]);
  expect([...m.emissive]).toEqual([0, 0.5, 1]);
  expect(m.transmission).toBe(0.5);
  expect(m.thickness).toBe(1);
  expect(m.transparent).toBe(true);
  expect(m.opacity).toBeCloseTo(0.6);
  expect([...m.iridescenceThicknessRange]).toEqual([425, 425]);
  inputs.set("coat", [1, 2]);
  expect(() =>
    instantiateMaterialXSurface({ name: "bad", shader: "standard", inputs }),
  ).toThrow(/coat/);
});
