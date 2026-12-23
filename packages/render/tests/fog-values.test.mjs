import { expect, it } from "vitest";
import { Group } from "@fourjs/scene";
import { Fog, FogExp2 } from "../src/fog-values.ts";
import { getSceneFog, setSceneFog } from "../src/scene-fog.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([
  ["Fog", Fog],
  ["FogExp2", FogExp2],
])(
  "matches recorded r187 %s default coefficients, CSS and hex colors, clone independence and authored JSON",
  (name, Native) => {
    for (const color of [undefined, 0x785632, "rgb(12, 64, 230)"]) {
      const source = new Native(color),
        expected = reference(`${name} ${color}`);
      source.name = "valley";
      expect(source.toJSON()).toEqual(expected.source);
      const root = new Group();
      setSceneFog(root, source);
      expect(getSceneFog(root)).toBe(source);
      const copy = source.clone();
      copy.color[0] = 0.875;
      expect(copy.toJSON()).toEqual(expected.copy);
      expect(source.toJSON()).toEqual(expected.source);
    }
  },
);

it("preserves authored coefficients when the source fog changes after cloning", () => {
  const r187 = reference("edited fog and its clone");
  const linear = new Fog("#3167a4", 2.75, 93);
  const copy = linear.clone();
  linear.near = 4;
  linear.far = 70;
  expect(linear.toJSON()).toEqual(r187.linear);
  expect(copy.toJSON()).toEqual(r187.copy);
  expect([copy.near, copy.far]).toEqual([2.75, 93]);
  const haze = new FogExp2(0x8e91a8, 0.055);
  const layer = haze.clone();
  haze.density = 0;
  expect(haze.toJSON()).toEqual(r187.haze);
  expect(layer.toJSON()).toEqual(r187.layer);
  expect(layer.density).toBe(0.055);
});
