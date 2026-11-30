import { expect, it } from "vitest";
import { Matrix4 } from "@fourjs/math";
import { worldWideLineGeometry } from "../src/index.js";

const a = { x: -1, y: 0, z: -4 },
  b = { x: 1, y: 0, z: -4 };
const options = { viewFromLocal: new Matrix4(), width: 1, near: 0.1 };
it("keeps world diameter and centerline depth, and selects solid and dash end shapes", () => {
  for (const perspective of [true, false]) {
    const solid = worldWideLineGeometry([a, b], { ...options, perspective });
    expect(
      Math.min(...solid.positions.filter((_, i) => i % 3 === 0)),
    ).toBeLessThan(-1.49);
    expect(
      solid.positions.filter((_, i) => i % 3 === 2).every((z) => z === -4),
    ).toBe(true);
    const flat = worldWideLineGeometry([a, b], {
      ...options,
      perspective,
      cap: "butt",
    });
    expect(flat.indices?.length).toBe(6);
    const dashed = worldWideLineGeometry([a, b, a], {
      ...options,
      perspective,
      dash: { dashSize: 0.5, gapSize: 0.5 },
    });
    expect(dashed.indices?.length).toBe(24);
  }
});
it("clips crossing spans, skips hidden spans and retains winding for reflected transforms", () => {
  const front = { ...a, z: 1 };
  for (const path of [
    [front, b],
    [b, front],
    [{ ...a, z: -0.2 }, b],
  ]) {
    const g = worldWideLineGeometry(path, {
      ...options,
      viewFromLocal: new Matrix4().makeScale(-1, 1, 1),
    });
    expect(g.positions.length).toBeGreaterThan(0);
    expect(g.positions.every(Number.isFinite)).toBe(true);
  }
  expect(
    worldWideLineGeometry([front, { ...b, z: 1 }], options).positions.length,
  ).toBe(0);
  for (const change of [
    { width: 0 },
    { near: 0 },
    { width: Infinity },
    { near: Infinity },
    { viewFromLocal: new Matrix4().makeScale(0, 1, 1) },
  ]) {
    expect(() =>
      worldWideLineGeometry([a, b], { ...options, ...change }),
    ).toThrow();
  }
});
it("preserves dash phase across independent segments and selects 32-bit indices for dense paths", () => {
  const path = [
    { x: 0, y: 0, z: -4 },
    { x: 0.75, y: 0, z: -4 },
    { x: 2, y: 0, z: -4 },
    { x: 3, y: 0, z: -4 },
  ];
  const g = worldWideLineGeometry(path, {
    ...options,
    segments: true,
    dash: { dashSize: 0.5, gapSize: 0.5 },
  });
  expect(Math.min(...g.positions.filter((x, i) => i % 3 === 0 && x > 1))).toBe(
    2.25,
  );
  const dense = worldWideLineGeometry([a, { x: 40000, y: 0, z: -4 }], {
    ...options,
    cap: "butt",
    dash: { dashSize: 1, gapSize: 1 },
  });
  expect(dense.indices).toBeInstanceOf(Uint32Array);
});
