import { expect, it, vi } from "vitest";
import * as three from "three";
import {
  Quaternion,
  Vector2,
  Vector3,
  Vector4,
  sampleVectorComponents,
  sampleUnitDirection,
  sampleRotation,
} from "../src/index.js";

// Step through all 257 grid values before repeating.
function sequence(start: number) {
  let index = start;
  return { nextFloat01: () => ((index += 37) % 257) / 257 };
}

it("reproduces r187 direction and orientation samples from an explicit stream", () => {
  const rng = sequence(123),
    reference = sequence(123);
  const random = vi
    .spyOn(Math, "random")
    .mockImplementation(() => reference.nextFloat01());
  try {
    const dir = new Vector3(),
      q = new Quaternion();
    for (let i = 0; i < 64; i++) {
      expect(sampleUnitDirection(rng, dir)).toBe(dir);
      expect(dir.toArray()).toEqual(
        new three.Vector3().randomDirection().toArray(),
      );
      expect(sampleRotation(rng, q)).toBe(q);
      expect(q.toArray()).toEqual(new three.Quaternion().random().toArray());
    }
  } finally {
    random.mockRestore();
  }
});
it("fills two, three or four components without replacing the supplied vector", () => {
  const rng = sequence(42),
    reference = sequence(42);
  for (const out of [new Vector2(), new Vector3(), new Vector4()]) {
    expect(sampleVectorComponents(rng, out)).toBe(out);
    expect(out.toArray()).toEqual(
      out.toArray().map(() => reference.nextFloat01()),
    );
  }
  const pole = { nextFloat01: () => 0 };
  expect(sampleUnitDirection(pole).y).toBe(-1);
  expect(sampleRotation(pole).length()).toBe(1);
});
