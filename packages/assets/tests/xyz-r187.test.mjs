import { it, expect } from "vitest";
import { parseXyz } from "../src/xyz.js";
it("matches r187 XYZ positions and linear RGB, aligning mixed rows with opaque white", async () => {
  const { XYZLoader } = await import("three/addons/loaders/XYZLoader.js");
  const source = "# samples\n1 2 3 128 0 255\n4 5 6\n7 8 9 40 80 120";
  const ref = new XYZLoader().parse(source);
  const actual = parseXyz(source);
  expect(actual.positions).toEqual(ref.attributes.position.array);
  expect(ref.attributes.color.count).toBe(2);
  for (const [i, point] of [0, 2].entries()) {
    for (let c = 0; c < 3; c++)
      expect(actual.colors[point * 4 + c]).toBeCloseTo(
        ref.attributes.color.array[i * 3 + c],
        6,
      );
  }
  expect([...actual.colors.slice(4, 8)]).toEqual([1, 1, 1, 1]);
  ref.dispose();
});
