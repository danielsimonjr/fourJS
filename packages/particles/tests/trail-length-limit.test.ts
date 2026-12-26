/**
 * A trail ring has an upper length limit. The store keeps each slot's sample
 * count in one byte, so a ring longer than 255 would wrap the count to zero
 * and drop the slot's history each time it filled.
 */
import { describe, expect, it } from "vitest";

import { ParticleEmitter } from "../src/emitter.js";
import {
  MAXIMUM_TRAIL_LENGTH,
  ParticleTrailStore,
  resolveTrailOptions,
} from "../src/trail.js";

describe("particle trail length limit", () => {
  it("keeps a full history at the limit", () => {
    const store = new ParticleTrailStore(1, MAXIMUM_TRAIL_LENGTH);
    for (let i = 0; i < MAXIMUM_TRAIL_LENGTH + 10; i += 1) {
      store.pushSample(0, i, 0, 0, 0);
    }
    expect(store.getSampleCount(0)).toBe(MAXIMUM_TRAIL_LENGTH);
    const out = { x: 0, y: 0, z: 0 };
    store.readSample(0, 0, out);
    expect(out.x).toBe(10);
    store.readSample(0, MAXIMUM_TRAIL_LENGTH - 1, out);
    expect(out.x).toBe(MAXIMUM_TRAIL_LENGTH + 9);
  });

  it.each(["cpu", "gpu"] as const)(
    "accepts exactly 255 samples for a %s emitter",
    (simulation) => {
      const make = (length: number) =>
        new ParticleEmitter({ maxParticles: 2, simulation, trail: { length } });
      const emitter = make(255);
      expect(emitter.hasTrail).toBe(true);
      if (simulation === "cpu") expect(emitter.trailStore?.length).toBe(255);
      else expect(emitter.trailStore).toBeUndefined();
      expect(() => make(256)).toThrow(RangeError);
    },
  );

  it("refuses a ring longer than the limit", () => {
    expect(() => new ParticleTrailStore(1, MAXIMUM_TRAIL_LENGTH + 1)).toThrow(
      /length must be at most 255/,
    );
    expect(() => new ParticleTrailStore(4, 1e9)).toThrow(RangeError);
    expect(() =>
      resolveTrailOptions({ length: MAXIMUM_TRAIL_LENGTH + 1 }),
    ).toThrow(/trail\.length must be at most 255/);
    expect(
      () =>
        new ParticleEmitter({
          maxParticles: 4,
          trail: { length: 70_000 },
        }),
    ).toThrow(RangeError);
  });
});
