import { expect, it } from "vitest";
import { sceneDepthProbe } from "./helpers/scene-depth.js";

it("collects the deepest drawable before and after both 512-level scene round trips", () => {
  const expected = { levels: 512, direct: [511], interpolated: [511] };
  expect(sceneDepthProbe()).toEqual({
    original: expected,
    text: expected,
    binary: expected,
  });
});
