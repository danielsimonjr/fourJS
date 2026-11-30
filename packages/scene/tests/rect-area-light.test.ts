import { expect, it } from "vitest";
import { RectAreaLight } from "../src/light.js";
it("initializes one-sided light geometry and rejects invalid dimensions", () => {
  const light = new RectAreaLight({ color: "#ff0000", width: 0 });
  expect(light.color).toEqual([1, 0, 0]);
  expect([light.width, light.height, light.intensity]).toEqual([0, 10, 1]);
  expect(() => new RectAreaLight({ height: -1 })).toThrow();
  expect(() => new RectAreaLight({ intensity: NaN })).toThrow();
  const zeros = () => new Float32Array(4);
  const slot = {
    punctualPositions: zeros(),
    punctualDirections: zeros(),
    punctualParams: zeros(),
    punctualColors: zeros(),
  };
  light.writeLightSlot(slot, 0);
  expect(Array.from(slot.punctualParams)).toEqual([0, 5, 0, -1]);
  expect(Array.from(slot.punctualColors)).toEqual([1, 0, 0, 0]);
});
