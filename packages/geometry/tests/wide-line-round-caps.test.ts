import { Matrix4 } from "@fourjs/math";
import { expect, it } from "vitest";
import { wideLineGeometry } from "../src/wide-lines.js";
import {
  BAND_HALF,
  CENTER_ROW,
  LINE_PIXEL_WIDTH,
  WIDTH,
  bandCovered,
  capTexels,
  referenceCovered,
} from "../../../tests/browser/fixtures/node-wide-line-expected.mjs";

function bandRowCount(pixelWidth: number): number {
  let rows = 0;
  for (let by = 0; by < 32; by++)
    if (bandCovered(WIDTH / 2, by + 0.5, pixelWidth)) rows++;
  return rows;
}

it("exclusive half-width bands keep odd line widths inside the closed-form model", () => {
  expect(LINE_PIXEL_WIDTH % 2).toBe(0);
  for (let width = 1; width <= 8; width++)
    expect(bandRowCount(width), `width ${width}`).toBe(width);
  expect(BAND_HALF).toBe(LINE_PIXEL_WIDTH / 2);
  expect(Number.isInteger(CENTER_ROW - BAND_HALF)).toBe(true);
  expect(Number.isInteger(CENTER_ROW + BAND_HALF)).toBe(true);
});

it("round endcaps add triangles beyond a butt stroke on a simple segment", () => {
  const points = [
    { x: -0.5, y: 0, z: -2 },
    { x: 0.5, y: 0, z: -2 },
  ];
  const opts = {
    clipFromLocal: new Matrix4().setPerspective(
      Math.PI / 2,
      1,
      0.1,
      10,
      "negative-one-to-one",
    ),
    viewportWidth: 64,
    viewportHeight: 64,
    width: 4,
  };
  const butt = wideLineGeometry(points, { ...opts, cap: "butt" });
  const round = wideLineGeometry(points, { ...opts, cap: "round" });
  const def = wideLineGeometry(points, opts);
  expect(round.vertexCount).toBeGreaterThan(butt.vertexCount);
  expect(round.positions.length).toBeGreaterThan(butt.positions.length);
  expect(def.vertexCount).toBe(round.vertexCount);
});

it("cap texels sit outside the butt band but inside the stadium", () => {
  const caps = capTexels();
  expect(caps.length).toBeGreaterThan(0);
  const perEnd = caps.filter(([bx]) => bx < WIDTH / 2).length;
  expect(perEnd).toBe(caps.length / 2);
  for (const [bx, by] of caps) {
    const px = bx + 0.5,
      py = by + 0.5;
    expect(bandCovered(px, py)).toBe(false);
    expect(referenceCovered(px, py)).toBe(true);
  }
});
