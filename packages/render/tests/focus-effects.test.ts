import { expect, it } from "vitest";
import {
  createFocusEffect,
  createTiltShiftEffect,
} from "../src/focus-effects.js";
it("shares kernels across sizes and axes", () => {
  expect(createFocusEffect(1, 2).graph).toBe(createFocusEffect(3, 4).graph);
  expect(createTiltShiftEffect("vertical").uniforms).toEqual({
    axisStep: [0, 1 / 512],
    focusRow: 0.35,
  });
  expect(createTiltShiftEffect("vertical").graph).toBe(
    createTiltShiftEffect("horizontal").graph,
  );
});
it("rejects undefined axes, nonfinite parameters and empty targets", () => {
  for (const f of [
    () => createTiltShiftEffect("z" as "vertical"),
    () => createTiltShiftEffect("vertical", NaN),
    () => createTiltShiftEffect("horizontal", 1, NaN),
    () => createFocusEffect(Infinity, 2),
    () => createFocusEffect(0, 2),
    () => createFocusEffect(1, NaN),
    () => createFocusEffect(2, 0),
    () => createFocusEffect(1, 1, NaN),
    () => createFocusEffect(1, 1, 1, NaN),
  ])
    expect(f).toThrow(RangeError);
});
