import { expect, it } from "vitest";
import {
  PointLight,
  SpotLight,
  RectAreaLight,
  getLightPower,
  setLightPower,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches the flux and intensity queries of r187 emitters", () => {
  const r187 = recording.inOrder("the flux and intensity queries emitters");

  const area = new RectAreaLight({ width: 5, height: 3, intensity: 2 });
  for (const native of [
    new PointLight({ intensity: 2 / Math.PI }),
    new SpotLight({ intensity: 2 / Math.PI }),
    area,
  ] as const) {
    expect(getLightPower(native)).toBeCloseTo(r187("power"), 12);
    for (const value of [19, 0]) {
      setLightPower(native, value);
      expect(getLightPower(native)).toBeCloseTo(r187("reference.power"), 12);
      expect(native.intensity).toBeCloseTo(
        r187("intensity") / (native === area ? 1 : Math.PI),
        12,
      );
    }
  }
  expect(() => setLightPower(area, -1)).toThrow(RangeError);
  expect(() => setLightPower(area, NaN)).toThrow(RangeError);
  area.width = 0;
  expect(() => setLightPower(area, 10)).toThrow(RangeError);
});

it("validates authored spot shadow lens parameters", async () => {
  const { setSpotShadowProjection } = await import("../src/index.js");
  const lamp = new SpotLight();
  setSpotShadowProjection(lamp);
  expect(lamp.shadowProjection).toEqual({ focus: 1, aspect: 1 });
  for (const [focus, aspect] of [
    [0, 1],
    [1, 0],
    [Infinity, 1],
    [1, NaN],
  ])
    expect(() => setSpotShadowProjection(lamp, focus, aspect)).toThrow(
      RangeError,
    );
});

it("rejects unrepresentable emitter factors and intensities before changing the light", () => {
  for (const side of [1e200, 1e-160]) {
    const area = new RectAreaLight({ width: side, height: side, intensity: 2 });
    expect(() => setLightPower(area, 19)).toThrow(RangeError);
    expect(area.intensity).toBe(2);
  }
});
