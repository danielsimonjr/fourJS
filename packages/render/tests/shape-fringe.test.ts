import { UnlitMaterial } from "@fourjs/materials";
import { expect, it } from "vitest";
import { Rectangle } from "../src/index.js";

it("modulates the fill opacity without fading the stroke", () => {
  const material = new UnlitMaterial({ vertexColors: true, transparent: true });
  const shape = new Rectangle({
    width: 2,
    height: 2,
    material,
    fringeWidth: 0.1,
    fill: { kind: "solid", color: [1, 0, 0, 0.5] },
    stroke: { width: 0.1, paint: { kind: "solid", color: [0, 1, 0, 1] } },
  });
  const colors = Array.from(shape.geometry.colors ?? []);
  expect(colors.slice(0, 16)).toEqual(Array(4).fill([1, 0, 0, 0.5]).flat());
  expect(colors.slice(16, 32)).toEqual(Array(4).fill([1, 0, 0, 0]).flat());
  expect(colors.slice(32, 36)).toEqual([0, 1, 0, 1]);
  shape.dispose();
  material.dispose();
});

it("requires both blending and per-vertex colour", () => {
  for (const options of [{ transparent: true }, { vertexColors: true }]) {
    const material = new UnlitMaterial(options);
    expect(() => new Rectangle({ material, fringeWidth: 0.01 })).toThrow(
      RangeError,
    );
    material.dispose();
  }
});
