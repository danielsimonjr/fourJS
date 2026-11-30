import { it, expect } from "vitest";
import { AxesHelper, Color } from "three";
import { axesGeometry, setAxesColors } from "../src/index.js";

it("matches repeated r187 per-axis color updates without replacing the native streams", () => {
  const guide = axesGeometry(3),
    ref = new AxesHelper(3),
    colors = guide.colors;
  expect(guide.positions).toEqual(ref.geometry.attributes.position.array);
  for (const palette of [
    [
      [0.4, 0.8, 0.1],
      [0, 0.3, 0.9],
      [1, 0.7, 0.6],
    ],
    [
      [0.2, 0, 0.3],
      [0.5, 0.5, 0.5],
      [0.8, 0.1, 0.2],
    ],
  ]) {
    const version = guide.version;
    expect(setAxesColors(guide, ...palette)).toBe(guide);
    ref.setColors(...palette.map((rgb) => new Color(...rgb)));
    expect(colors.filter((_, i) => i % 4 !== 3)).toEqual(
      ref.geometry.attributes.color.array,
    );
    expect(guide.colors).toBe(colors);
    expect(guide.version).toBeGreaterThan(version);
  }
  const previous = colors.slice();
  expect(() =>
    setAxesColors(guide, [1, 1, 1], [0, Infinity, 0], [0, 0, 0]),
  ).toThrow();
  expect(colors).toEqual(previous);
  guide.dispose();
  ref.dispose();
});
