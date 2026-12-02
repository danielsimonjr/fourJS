/**
 * Guards on the reflector probe's CPU oracle (`shader-reflector-expected.mjs`).
 *
 * The oracle is the only independent value the browser comparison has: both
 * engines are checked against it, so an oracle that accepts a scene with no
 * reflection in it turns the fixture into "two renderers agree with each
 * other about something". These checks mutate the exported scene constants and
 * require the oracle to refuse, which is what its clearance sentences promise.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  CLEAR_COLOR,
  GROUND as GROUND_EXPORT,
  GROUND_COLOR,
  MIRROR as MIRROR_EXPORT,
  OUTPUT,
  SPHERE as SPHERE_EXPORT,
  SPHERE_COLOR,
  reflectorExpectedRows,
} from "../../../tests/browser/fixtures/shader-reflector-expected.mjs";

/** Same module objects as the browser probe; widened only for test mutation. */
const SPHERE = SPHERE_EXPORT as { center: number[]; radius: number };
const GROUND = GROUND_EXPORT as {
  center: number[];
  width: number;
  depth: number;
};
const MIRROR = MIRROR_EXPORT as {
  center: number[];
  width: number;
  depth: number;
};

const baseline = {
  sphere: { ...SPHERE, center: [...SPHERE.center] },
  ground: { ...GROUND, center: [...GROUND.center] },
  mirror: { ...MIRROR, center: [...MIRROR.center] },
};

function restore(): void {
  Object.assign(SPHERE, {
    center: [...baseline.sphere.center],
    radius: baseline.sphere.radius,
  });
  Object.assign(GROUND, {
    center: [...baseline.ground.center],
    width: baseline.ground.width,
    depth: baseline.ground.depth,
  });
  Object.assign(MIRROR, {
    center: [...baseline.mirror.center],
    width: baseline.mirror.width,
    depth: baseline.mirror.depth,
  });
}

afterEach(restore);

describe("reflector probe oracle", () => {
  it("names two distinct texels inside the output whose colours differ", () => {
    const rows = reflectorExpectedRows();
    expect(Object.keys(rows).sort()).toEqual(["ground", "reflection"]);
    for (const [kind, row] of Object.entries(rows)) {
      expect(row.texel[0], `${kind} column`).toBeGreaterThanOrEqual(0);
      expect(row.texel[0], `${kind} column`).toBeLessThan(OUTPUT.width);
      expect(row.texel[1], `${kind} row`).toBeGreaterThanOrEqual(0);
      expect(row.texel[1], `${kind} row`).toBeLessThan(OUTPUT.height);
    }
    expect(rows.reflection.texel).not.toEqual(rows.ground.texel);
    expect(rows.reflection.expected).toEqual(SPHERE_COLOR);
    expect(rows.ground.expected).toEqual(GROUND_COLOR);
    // Every channel of each expectation differs from the clear colour, so a row
    // cannot be satisfied by an empty framebuffer.
    for (const row of Object.values(rows))
      for (const channel of [0, 1, 2])
        expect(row.expected[channel]).not.toBe(CLEAR_COLOR[channel]);
  });

  it("refuses a sphere that never reaches the mirror", () => {
    SPHERE.center[0] = 6;
    SPHERE.center[2] = 4;
    expect(() => reflectorExpectedRows()).toThrow(/clearances/);
  });

  it("refuses a sphere far above the mirror's field of view", () => {
    SPHERE.center[1] = 40;
    expect(() => reflectorExpectedRows()).toThrow(/clearances/);
  });

  it("refuses a zero-radius sphere, which reflects nothing", () => {
    SPHERE.radius = 0;
    expect(() => reflectorExpectedRows()).toThrow(/clearances/);
  });

  it("refuses when the mirror quad is too small to keep a texel off its edges", () => {
    MIRROR.width = 0.2;
    MIRROR.depth = 0.2;
    expect(() => reflectorExpectedRows()).toThrow(/clearances/);
  });

  it("refuses when the ground quad leaves no visible texel", () => {
    GROUND.width = 0.1;
    GROUND.depth = 0.1;
    expect(() => reflectorExpectedRows()).toThrow(/clearances/);
  });

  it("moves the compared texel when the sphere moves sideways", () => {
    // The whole point of the probe: the reflection row follows the mirrored
    // sphere. A row pinned to a constant column would be a hard-coded answer.
    const before = reflectorExpectedRows().reflection.texel;
    SPHERE.center[0] = -1.1;
    const after = reflectorExpectedRows().reflection.texel;
    expect(after).not.toEqual(before);
  });

  it("puts the sphere off the mirror's own axis, so a horizontal flip is visible", () => {
    // A sphere at x = 0 makes the whole picture bilaterally symmetric and the
    // probe blind to the sampler's U axis; a sampler that inverted that axis
    // would then draw the same image. The scene must stay asymmetric.
    expect(SPHERE.center[0]).not.toBe(0);
  });
});
