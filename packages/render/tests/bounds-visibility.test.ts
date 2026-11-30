import { Box3, Matrix4, Vector3 } from "@fourjs/math";
import { expect, it } from "vitest";
import { projectVisibilityBounds } from "../src/bounds-visibility.js";
it("conservatively rounds projected corners and clips all six half spaces", () => {
  const project = (min: number[], max: number[]) =>
    projectVisibilityBounds(
      new Box3(new Vector3(...min), new Vector3(...max)),
      new Matrix4(),
      10,
      10,
    );
  expect(project([-1.1, -0.42, 0], [0, 0.41, 0])).toEqual({
    x: 0,
    y: 2,
    width: 5,
    height: 6,
    depth: 0.5,
  });
  expect(project([1, 1, 0], [1, 1, 0])).toEqual({
    x: 9,
    y: 9,
    width: 1,
    height: 1,
    depth: 0.5,
  });
  expect(project([0, 0, -2], [0, 0, 0])).toBe(true);
  for (let axis = 0; axis < 3; axis++)
    for (const sign of [-1, 1]) {
      const p = [0, 0, 0];
      p[axis] = 2 * sign;
      expect(project(p, p)).toBe(false);
    }
  expect(projectVisibilityBounds(new Box3(), new Matrix4(), 10, 10)).toBe(
    false,
  );
});
