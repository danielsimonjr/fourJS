import { expect, it } from "vitest";
import * as Three from "three";
import {
  PointLight,
  SpotLight,
  RectAreaLight,
  getLightPower,
  setLightPower,
} from "../src/index.js";

it("matches the flux and intensity queries of r187 emitters", () => {
  const area = new RectAreaLight({ width: 5, height: 3, intensity: 2 });
  for (const [native, reference] of [
    [
      new PointLight({ intensity: 2 / Math.PI }),
      new Three.PointLight(0xffffff, 2),
    ],
    [
      new SpotLight({ intensity: 2 / Math.PI }),
      new Three.SpotLight(0xffffff, 2),
    ],
    [area, new Three.RectAreaLight(0xffffff, 2, 5, 3)],
  ] as const) {
    expect(getLightPower(native)).toBeCloseTo(reference.power, 12);
    for (const value of [19, 0]) {
      setLightPower(native, value);
      reference.power = value;
      expect(getLightPower(native)).toBeCloseTo(reference.power, 12);
      expect(native.intensity).toBeCloseTo(
        reference.intensity / (native === area ? 1 : Math.PI),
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
