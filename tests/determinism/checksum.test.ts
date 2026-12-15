import { expect, it } from "vitest";
import { CHECKSUM_SEED, appendChecksumFloat } from "@fourjs/core";
import { hashFloats } from "@fourjs/diagnostics";
import { SoftBody, SoftBodySystem } from "@fourjs/physics-soft";

it("matches diagnostics and core in soft-body track and field order", () => {
  const system = new SoftBodySystem();
  const rope = { kind: "rope", length: 1, segments: 2 } as const;
  const a = system.track(new SoftBody(rope)).solver;
  const b = system.track(new SoftBody(rope)).solver;
  a.positions.set([4294.967297, -5e-7, 0, 1, 2, 3]);
  a.previous.set([4, 5, 6, 7, 8, 9]);
  a.velocities.set([-2, -3, -4, -5, -6, -7]);
  b.positions.set([-4294.967297, 5e-7, -0, 10, 11, 12]);
  b.previous.set([13, 14, 15, 16, 17, 18]);
  b.velocities.set([-8, -9, -10, -11, -12, -13]);
  const values = [
    ...a.positions,
    ...a.previous,
    ...a.velocities,
    ...b.positions,
    ...b.previous,
    ...b.velocities,
  ];
  const expected = hashFloats(values);
  expect(values.reduce(appendChecksumFloat, CHECKSUM_SEED)).toBe(expected);
  expect(system.checksum()).toBe(expected);
  expect(system.checksum()).toBe(expected);
});
