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
