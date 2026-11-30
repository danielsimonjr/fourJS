import { it, expect, vi } from "vitest";
import { Vector3 } from "three";
import {
  RollerCoasterShadowGeometry,
  SkyGeometry,
} from "three/addons/misc/RollerCoaster.js";
import {
  rollerCoasterShadowGeometry,
  rollerCoasterSkyGeometry,
} from "../src/index.js";
it("matches r187 shadow winding and track projection across turns and changing height", () => {
  const curve = {
    getPointAt: (t) => new Vector3(4 * t, Math.sin(t * 8), Math.cos(t * 5)),
  };
  for (const steps of [1, 8, 32]) {
    const geometry = rollerCoasterShadowGeometry(curve, steps);
    const reference = new RollerCoasterShadowGeometry(curve, steps);
    for (const [i, value] of reference.attributes.position.array.entries())
      expect(geometry.positions[i]).toBeCloseTo(value, 6);
    geometry.dispose();
    reference.dispose();
  }
  expect(() => rollerCoasterShadowGeometry(curve, 0)).toThrow();
});
it("matches every r187 sky vertex with a seeded source", () => {
  function rng() {
    let state = 21;
    return () =>
      (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  }
  // Three's BufferGeometry constructor draws random numbers for the UUID.
  const random = rng(),
    draws = [];
  const spy = vi.spyOn(Math, "random").mockImplementation(() => {
    const v = random();
    draws.push(v);
    return v;
  });
  let ref;
  try {
    ref = new SkyGeometry();
  } finally {
    spy.mockRestore();
  }
  const values = draws.slice(-400);
  const sky = rollerCoasterSkyGeometry(() => values.shift());
  expect(sky.positions).toEqual(ref.attributes.position.array);
  expect(rollerCoasterSkyGeometry(rng(), 0).vertexCount).toBe(0);
  expect(() => rollerCoasterSkyGeometry(rng(), -1)).toThrow();
  expect(() => rollerCoasterSkyGeometry(() => 1)).toThrow();
  ref.dispose();
  sky.dispose();
});
