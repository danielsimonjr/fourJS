/** Public defaults from Appendix A, independent of individual solver backends. */
import { describe, expect, it } from "vitest";
import { SI_UNITS } from "@fourjs/core";
import {
  DEFAULT_FIXED_DELTA_TIME,
  DEFAULT_MAXIMUM_SUB_STEPS,
} from "@fourjs/motion";
import {
  DEFAULT_CCD_MODE,
  DEFAULT_DETERMINISM_LEVEL,
  DEFAULT_FRICTION_COMBINE_MODE,
  DEFAULT_GRAVITY_Y,
  DEFAULT_RESTITUTION_COMBINE_MODE,
  DEFAULT_SLEEPING_CONFIG,
} from "@fourjs/physics";
import { SoftBodySystem } from "@fourjs/physics-soft";
import {
  AUTO_RENDERER_ORDER,
  MAX_DIRECTIONAL_LIGHTS,
  MAX_PUNCTUAL_LIGHTS,
  MAX_LIGHT_SLOTS,
} from "@fourjs/render";

describe("Appendix A cross-package defaults", () => {
  it("runs a bounded fixed step in SI units", () => {
    expect(DEFAULT_FIXED_DELTA_TIME).toBe(1 / 60);
    expect(DEFAULT_MAXIMUM_SUB_STEPS).toBe(5);
    expect(DEFAULT_DETERMINISM_LEVEL).toBe("same-runtime");
    expect(SI_UNITS).toMatchObject({
      length: "meter",
      mass: "kilogram",
      time: "second",
      angle: "radian",
      scale: { lengthToMeters: 1, massToKilograms: 1 },
    });
  });
  it("keeps world, material, sleep and soft body defaults consistent", () => {
    expect(DEFAULT_GRAVITY_Y).toBe(-9.81);
    expect(DEFAULT_FRICTION_COMBINE_MODE).toBe("average");
    expect(DEFAULT_RESTITUTION_COMBINE_MODE).toBe("maximum");
    expect(DEFAULT_CCD_MODE).toBe("disabled");
    expect(DEFAULT_SLEEPING_CONFIG).toEqual({
      enabled: true,
      linearThreshold: 0.01,
      angularThreshold: 0.01,
      timeThreshold: 0.5,
    });
    expect(new SoftBodySystem().priority).toBe(610);
  });
  it("preserves backend preferences and shared light capacity", () => {
    expect(AUTO_RENDERER_ORDER.slice(0, 3)).toEqual([
      "webgpu",
      "webgl2",
      "canvas2d",
    ]);
    expect(MAX_DIRECTIONAL_LIGHTS).toBe(4);
    expect(MAX_PUNCTUAL_LIGHTS).toBe(8);
    expect(MAX_LIGHT_SLOTS).toBe(11);
  });
});
