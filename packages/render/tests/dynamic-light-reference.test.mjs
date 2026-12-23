import { expect, it } from "vitest";
import { Scene, PointLight, SpotLight } from "@fourjs/scene";
import { createSceneLights, collectSceneLights } from "../src/lights.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("updates point and spot counts and radiometry like recorded r187 DynamicLighting with stable storage", () => {
  const scene = new Scene(),
    packed = createSceneLights(),
    original = packed.punctualPositions;
  const npoint = new PointLight({
      color: [0.5, 0.25, 1],
      intensity: 2,
      range: 6,
      decay: 1.5,
    }),
    nspot = new SpotLight({
      intensity: 3,
      range: 4,
      decay: 2,
      outerConeAngle: 0.8,
      innerConeAngle: 0.4,
    });
  scene.add(npoint);
  scene.add(nspot);
  for (const frame of [0, 1, 2, 3]) {
    npoint.position.set(frame, frame + 1, -3);
    nspot.intensity = 3 + frame;
    if (frame === 1) scene.remove(npoint);
    if (frame === 2) scene.remove(nspot);
    if (frame === 3) scene.add(npoint);
    const batches = reference(`frame ${frame}`);
    collectSceneLights(scene, packed);
    expect(packed.punctualPositions).toBe(original);
    expect(packed.punctualCount).toBe(batches.length);
    for (const [i, batch] of batches.entries()) {
      expect(Array.from(original.subarray(i * 3, i * 3 + 3))).toEqual(
        batch.position,
      );
      expect(packed.punctualParams[i * 4]).toBe(batch.cutoff);
      expect(
        Array.from(packed.punctualColors.subarray(i * 3, i * 3 + 3)),
      ).toEqual(batch.color);
      expect(packed.punctualFalloff[i] - 1).toBe(batch.decay);
      if (batch.cone) {
        const [outer, inner] = batch.cone;
        expect(packed.punctualParams[i * 4 + 1]).toBeCloseTo(outer, 6);
        expect(packed.punctualParams[i * 4 + 2]).toBeCloseTo(
          1 / (inner - outer),
          6,
        );
      }
    }
  }
});
