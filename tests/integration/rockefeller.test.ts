import { Group, resolveWorldTransforms } from "fourJS/scene";
import { Mesh } from "fourJS/render";
import { buildSkaters } from "../../examples/rockefeller/skaters.js";

import { expect, it } from "vitest";
import {
  generateSpruce,
  crystalStar,
} from "../../examples/rockefeller/spruce.js";

it("places more than 50,000 lights in the branches of a 76-foot spruce", () => {
  const { bulbs, branches } = generateSpruce();
  expect(bulbs.length / 3).toBeGreaterThan(50000);
  let radius = 0,
    tip = 0;
  const sectors = new Set<number>();
  for (let i = 0; i < bulbs.length; i += 3) {
    const x = bulbs[i],
      y = bulbs[i + 1],
      z = bulbs[i + 2];
    radius = Math.max(radius, Math.hypot(x, z));
    tip = Math.max(tip, y);
    sectors.add(Math.floor((Math.atan2(x, z) * 4) / Math.PI));
  }
  expect(sectors.size).toBe(8);
  expect(radius).toBeGreaterThan(7);
  expect(radius).toBeLessThan(8.4);
  expect(tip).toBeGreaterThan(27);
  expect(tip).toBeLessThan(28.5);
  expect(branches.positions.every(Number.isFinite)).toBe(true);
  expect(branches.vertexCount).toBeGreaterThan(40000);
  branches.dispose();
});
it("builds a solid 70-spike star from triangular crystal facets", () => {
  const star = crystalStar();
  expect(star.vertexCount).toBe(70 * 6 * 3);
  expect(star.positions.every(Number.isFinite)).toBe(true);
  star.dispose();
});
it("keeps the skaters apart and a blade on the ice through each stride", () => {
  const root = new Group();
  const move = buildSkaters(root);
  const skaters = root.children.filter((node) => node instanceof Mesh);
  expect(skaters).toHaveLength(18);
  let edge = Infinity,
    spacing = Infinity;
  for (let frame = 0; frame < 180; frame++) {
    move(frame / 5);
    for (const [i, skater] of skaters.entries()) {
      const p = skater.position;
      edge = Math.min(edge, 18.5 - Math.abs(p.x), 9 - Math.abs(p.z - 18));
      for (let j = 0; j < i; j++)
        spacing = Math.min(spacing, p.distanceTo(skaters[j].position));
    }
  }
  expect(spacing).toBeGreaterThan(1.6);
  expect(edge).toBeGreaterThan(2);
  for (let frame = 0; frame < 24; frame++) {
    move(frame / 10);
    resolveWorldTransforms(root);
    const pose = skaters[0].updateCpuGeometry(
      undefined,
      undefined,
      true,
    ).positions;
    let bottom = Infinity;
    for (let v = 1; v < pose.length; v += 3) bottom = Math.min(bottom, pose[v]);
    expect(bottom).toBeCloseTo(0, 4);
  }
});
