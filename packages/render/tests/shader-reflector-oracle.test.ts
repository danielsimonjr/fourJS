/**
 * Guards on the reflector probe's CPU oracle (`shader-reflector-expected.mjs`).
 *
 * The oracle is the only independent value the browser comparison has: both
 * engines are checked against it, so an oracle that accepts a scene with no
 * reflection in it turns the fixture into "two renderers agree with each
 * other about something". These checks pass scene copies as overrides; the
 * frozen production exports stay the scene the browser fixture draws.
 */
import { describe, expect, it } from "vitest";
import {
  CLEAR_COLOR,
  GROUND,
  GROUND_COLOR,
  MIRROR,
  OUTPUT,
  SPHERE,
  SPHERE_COLOR,
  reflectorExpectedRows,
} from "../../../tests/browser/fixtures/shader-reflector-expected.mjs";

describe("reflector probe oracle", () => {
  it("keeps the production scene objects frozen", () => {
    expect(Object.isFrozen(SPHERE)).toBe(true);
    expect(Object.isFrozen(SPHERE.center)).toBe(true);
    expect(Object.isFrozen(GROUND)).toBe(true);
    expect(Object.isFrozen(MIRROR)).toBe(true);
    expect(() => {
      (SPHERE as { radius: number }).radius = 0;
    }).toThrow();
  });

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
    expect(() =>
      reflectorExpectedRows({
        sphere: { center: [6, SPHERE.center[1], 4], radius: SPHERE.radius },
      }),
    ).toThrow(/clearances/);
  });

  it("refuses a sphere far above the mirror's field of view", () => {
    expect(() =>
      reflectorExpectedRows({
        sphere: { center: [SPHERE.center[0], 40, SPHERE.center[2]] },
      }),
    ).toThrow(/clearances/);
  });

  it("refuses a zero-radius sphere, which reflects nothing", () => {
    expect(() => reflectorExpectedRows({ sphere: { radius: 0 } })).toThrow(
      /clearances/,
    );
  });

  it("refuses when the mirror quad is too small to keep a texel off its edges", () => {
    expect(() =>
      reflectorExpectedRows({ mirror: { width: 0.2, depth: 0.2 } }),
    ).toThrow(/clearances/);
  });

  it("refuses when the ground quad leaves no visible texel", () => {
    expect(() =>
      reflectorExpectedRows({ ground: { width: 0.1, depth: 0.1 } }),
    ).toThrow(/clearances/);
  });

  it("moves the compared texel when the sphere moves sideways", () => {
    // The whole point of the probe: the reflection row follows the mirrored
    // sphere. A row pinned to a constant column would be a hard-coded answer.
    const before = reflectorExpectedRows().reflection.texel;
    const after = reflectorExpectedRows({
      sphere: { center: [-1.1, SPHERE.center[1], SPHERE.center[2]] },
    }).reflection.texel;
    expect(after).not.toEqual(before);
  });

  it("puts the sphere off the mirror's own axis, so a horizontal flip is visible", () => {
    // A sphere at x = 0 makes the whole picture bilaterally symmetric and the
    // probe blind to the sampler's U axis; a sampler that inverted that axis
    // would then draw the same image. The scene must stay asymmetric.
    expect(SPHERE.center[0]).not.toBe(0);
  });

  it("leaves the frozen production scene unchanged after override probes", () => {
    expect(() =>
      reflectorExpectedRows({
        sphere: { center: [6, 1, 4], radius: 0 },
        ground: { width: 0.1, depth: 0.1 },
        mirror: { width: 0.2, depth: 0.2 },
      }),
    ).toThrow(/clearances/);
    expect([...SPHERE.center]).toEqual([-0.5, 1, 0]);
    expect(SPHERE.radius).toBe(0.9);
    expect(GROUND.width).toBe(16);
    expect(MIRROR.width).toBe(3);
  });
});
