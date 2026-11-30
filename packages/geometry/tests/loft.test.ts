import { expect, it } from "vitest";
import { loftGeometry } from "../src/index.js";
const section = (z: number) =>
  [
    [0, 0],
    [3, 0],
    [3, 1],
    [1, 1],
    [1, 3],
    [0, 3],
  ].map(([x, y]) => ({ x, y, z }));
it("caps concave sections without filling the notch and preserves smooth wrapped normals", () => {
  const g = loftGeometry([section(0), section(1), section(3)], {
    capStart: true,
    capEnd: true,
  });
  expect(g.vertexCount).toBe(33);
  expect(g.drawCount).toBe(96);
  expect(g.uvs![14]).toBeCloseTo(1 / 3);
  expect(g.uvs![3]).toBeCloseTo(0.25);
  expect(g.normals!.slice(0, 3)).toEqual(g.normals!.slice(18, 21));
  for (const [start, sign] of [
    [72, -1],
    [84, 1],
  ]) {
    let area = 0;
    for (let i = start; i < start + 12; i += 3) {
      const [a, b, c] = Array.from(g.indices!.subarray(i, i + 3), (v) =>
        g.positions.subarray(v * 3, v * 3 + 3),
      );
      const cross =
        (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      expect(cross * sign).toBeGreaterThan(0);
      area += Math.abs(cross) / 2;
    }
    expect(area).toBeCloseTo(5);
  }
});
it("builds open ribbons, including coincident-section UV fallbacks", () => {
  const strip = section(0).slice(0, 2),
    g = loftGeometry([strip, strip], { closed: false });
  expect(Array.from(g.uvs!)).toEqual([0, 0, 0, 1, 1, 0, 1, 1]);
  expect(Array.from(g.indices!)).toEqual([0, 1, 2, 1, 3, 2]);
  const p = { x: 0, y: 0, z: 0 };
  expect(
    loftGeometry(
      [
        [p, p],
        [p, p],
      ],
      { closed: false },
    ).uvs,
  ).toEqual(g.uvs);
  expect(() =>
    loftGeometry([strip, strip], { closed: false, capEnd: true }),
  ).toThrow();
  expect(() => loftGeometry([section(0), strip])).toThrow();
  expect(() =>
    loftGeometry(
      [
        [p, p, p],
        [p, p, p],
      ],
      { capStart: true },
    ),
  ).toThrow();
  expect(() => loftGeometry([section(0), section(Infinity)])).toThrow();
});
