import { expect, it } from "vitest";
import { SunLight, PerspectiveCamera, Scene } from "@fourjs/scene";
import {
  collectSceneLights,
  createSceneLights,
  computeCascadeSplits,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches the recorded r187 camera-dependent sunlight split depths and atlas dimensions", () => {
  const scene = new Scene();
  const sun = new SunLight({ castShadow: true });
  scene.add(sun);
  sun.position.set(3, 6, 2);
  for (const [near, far] of [
    [0.1, 100],
    [3, 700],
    [15, 60],
  ]) {
    const camera = new PerspectiveCamera({
      near,
      far,
      aspect: 1.5,
      fieldOfView: Math.PI / 3,
    });
    camera.updateProjectionMatrix();
    const expected = reference(`sunlight from ${near} to ${far}`);
    const lights = collectSceneLights(
      scene,
      createSceneLights(),
      undefined,
      camera,
    );
    expect(lights.shadowCascadeCount).toBe(expected.splits.length);
    expect([lights.shadowAtlasWidth, lights.shadowAtlasHeight]).toEqual(
      expected.atlas,
    );
    for (let i = 0; i < lights.shadowCascadeCount; i++) {
      expect(lights.shadowCascadeSplits[i]).toBeCloseTo(expected.splits[i], 4);
    }
  }
});

it.each([
  ["uniform", 0],
  ["logarithmic", 1],
  ["practical", 0.5],
])(
  "tracks recorded r187 CSM %s splits when the camera and shadow range change",
  (mode, lambda) => {
    const splits = new Float32Array(4);
    for (const [near, far] of [
      [1, 120],
      [0.5, 50],
      [5, 500],
    ]) {
      const end = Math.min(far, 100);
      computeCascadeSplits(near, end, 3, lambda, splits);
      const breaks = reference(`${mode} from ${near} to ${far}`);
      expect(breaks).toHaveLength(3);
      breaks.forEach((fraction, i) =>
        expect(splits[i]).toBeCloseTo(fraction * end, 4),
      );
    }
  },
);
