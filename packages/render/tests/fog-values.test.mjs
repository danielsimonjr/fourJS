import { expect, it } from "vitest";
import { Fog as ThreeFog, FogExp2 as ThreeExp } from "three";
import { Group } from "@fourjs/scene";
import { Fog, FogExp2 } from "../src/fog-values.ts";
import { getSceneFog, setSceneFog } from "../src/scene-fog.ts";

it.each([
  [Fog, ThreeFog],
  [FogExp2, ThreeExp],
])(
  "matches r187 default coefficients, CSS and hex colors, clone independence and authored JSON",
  (Native, Ref) => {
    for (const color of [undefined, 0x785632, "rgb(12, 64, 230)"]) {
      const source = new Native(color),
        expected = new Ref(color);
      source.name = expected.name = "valley";
      expect(source.toJSON()).toEqual(expected.toJSON());
      const root = new Group();
      setSceneFog(root, source);
      expect(getSceneFog(root)).toBe(source);
      const copy = source.clone(),
        referenceCopy = expected.clone();
      copy.color[0] = referenceCopy.color.r = 0.875;
      expect(copy.toJSON()).toEqual(referenceCopy.toJSON());
      expect(source.toJSON()).toEqual(expected.toJSON());
    }
  },
);

it("preserves authored coefficients when the source fog changes after cloning", () => {
  const linear = new Fog("#3167a4", 2.75, 93),
    reference = new ThreeFog("#3167a4", 2.75, 93);
  const copy = linear.clone(),
    expected = reference.clone();
  linear.near = reference.near = 4;
  linear.far = reference.far = 70;
  expect(linear.toJSON()).toEqual(reference.toJSON());
  expect(copy.toJSON()).toEqual(expected.toJSON());
  expect([copy.near, copy.far]).toEqual([2.75, 93]);
  const haze = new FogExp2(0x8e91a8, 0.055),
    exp = new ThreeExp(0x8e91a8, 0.055);
  const layer = haze.clone(),
    snapshot = exp.clone();
  haze.density = exp.density = 0;
  expect(haze.toJSON()).toEqual(exp.toJSON());
  expect(layer.toJSON()).toEqual(snapshot.toJSON());
  expect(layer.density).toBe(0.055);
});
