import { expect, it } from "vitest";
import { createTriangleBlurEffect } from "../src/index.js";
it("shares blur graphs and retains independent axes for each pass", () => {
  const delta: [number, number] = [0, 0.2];
  const vertical = createTriangleBlurEffect(delta);
  delta[1] = 0;
  expect(vertical.uniforms).toEqual({ delta: [0, 0.2] });
  expect(vertical.graph).toBe(createTriangleBlurEffect().graph);
  expect(() => createTriangleBlurEffect([0, NaN])).toThrow();
});
