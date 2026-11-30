import { expect, it } from "vitest";
import {
  createBleachBypassEffect,
  createRgbShiftEffect,
} from "../src/index.js";
it("computes signed UV shifts and keeps bleach strengths in separate uniforms", () => {
  const east = createRgbShiftEffect(),
    north = createRgbShiftEffect(0.3, Math.PI / 2);
  expect(east.graph).toBe(north.graph);
  expect(east.uniforms?.offset).toEqual([0.005, 0]);
  expect(north.uniforms?.offset).toEqual([expect.closeTo(0, 10), 0.3]);
  expect(createBleachBypassEffect(0).graph).toBe(
    createBleachBypassEffect().graph,
  );
  expect(createBleachBypassEffect(0.5).uniforms).toEqual({ opacity: 0.5 });
  expect(() => createRgbShiftEffect(Infinity)).toThrow();
  expect(() => createRgbShiftEffect(1, NaN)).toThrow();
  expect(() => createBleachBypassEffect(NaN)).toThrow();
});
