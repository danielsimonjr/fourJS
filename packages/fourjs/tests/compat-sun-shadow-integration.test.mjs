import { expect, it } from "vitest";
import { SunLight } from "../src/compat/addons/lights/SunLight.js";
import { DirectionalLight } from "../src/compat/lights.js";
import { Vector3 } from "../src/compat/math.js";

it("uses the directional shadow settings when positioning and copying a sun light", () => {
  const sun = new SunLight(0xff0000, 3);
  const reference = new DirectionalLight(0xff0000, 3);
  const copy = new SunLight();
  try {
    for (const light of [sun, reference]) {
      light.position.set(0, 0, 10);
      light.shadow.mapSize.set(256, 128);
      light.shadow.camera.near = 1;
      light.shadow.updateMatrices(light);
    }
    expect(sun.shadow.isDirectionalLightShadow).toBe(true);
    expect(sun.shadow.getCamera().position.toArray()).toEqual([0, 0, 10]);
    expect(sun.shadow.getFrustum().containsPoint(new Vector3())).toBe(true);
    expect(sun.shadow.getMatrix().toArray()).toEqual(
      reference.shadow.matrix.toArray(),
    );
    expect(sun.native.shadow.mapSize).toBe(256);
    sun.angularDiameter = 0.015;
    copy.copy(sun);
    expect(copy.angularDiameter).toBe(0.015);
    expect(copy.shadow.mapSize.toArray()).toEqual([256, 128]);
    expect(copy.shadow.getCamera().near).toBe(1);
    expect(copy.shadow).not.toBe(sun.shadow);
    expect(copy.target).not.toBe(sun.target);
  } finally {
    copy.dispose();
    reference.dispose();
    sun.dispose();
  }
});
