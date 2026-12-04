import { Matrix4 } from "@fourjs/math";
import { expect, it } from "vitest";
import { wideLineGeometry, type WideLineOptions } from "../src/wide-lines.js";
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

function perspectiveOpts(
  overrides: Partial<WideLineOptions> = {},
): WideLineOptions {
  return {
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
    ...overrides,
  };
}

it("round endcaps add triangles beyond a butt stroke on a simple segment", () => {
  const points = [
    { x: -0.5, y: 0, z: -2 },
    { x: 0.5, y: 0, z: -2 },
  ];
  const opts = perspectiveOpts();
  const butt = wideLineGeometry(points, { ...opts, cap: "butt" });
  const round = wideLineGeometry(points, { ...opts, cap: "round" });
  const def = wideLineGeometry(points, opts);
  expect(round.vertexCount).toBeGreaterThan(butt.vertexCount);
  expect(round.positions.length).toBeGreaterThan(butt.positions.length);
  expect(def.vertexCount).toBe(round.vertexCount);
});

it("round caps skip interior polyline joints, clipped ends, and still tessellate pairs", () => {
  const opts = perspectiveOpts({ cap: "round" as const });
  const segment = [
    { x: -0.5, y: 0, z: -2 },
    { x: 0.5, y: 0, z: -2 },
  ];
  const two = wideLineGeometry(segment, opts);
  const three = wideLineGeometry(
    [segment[0], { x: 0, y: 0, z: -2 }, segment[1]],
    opts,
  );
  expect(three.vertexCount - two.vertexCount).toBe(6);

  const pairs = wideLineGeometry(
    [
      { x: -0.8, y: 0, z: -2 },
      { x: -0.3, y: 0, z: -2 },
      { x: 0.3, y: 0, z: -2 },
      { x: 0.8, y: 0, z: -2 },
    ],
    { ...opts, segments: true },
  );
  expect(pairs.vertexCount).toBe(two.vertexCount * 2);

  const clipOpts = perspectiveOpts({
    cap: "round",
    clipFromLocal: new Matrix4().setPerspective(
      Math.PI / 2,
      1,
      1,
      10,
      "negative-one-to-one",
    ),
  });
  const bothClipped = wideLineGeometry(
    [
      { x: -1, y: 0, z: 1 },
      { x: 2, y: 1, z: -12 },
    ],
    clipOpts,
  );
  const bothClippedButt = wideLineGeometry(
    [
      { x: -1, y: 0, z: 1 },
      { x: 2, y: 1, z: -12 },
    ],
    { ...clipOpts, cap: "butt" },
  );
  expect(bothClippedButt.vertexCount).toBe(6);
  expect(bothClipped.vertexCount).toBe(bothClippedButt.vertexCount);

  const farClipped = wideLineGeometry(
    [
      { x: -0.5, y: 0, z: -2 },
      { x: 0.5, y: 0, z: -20 },
    ],
    clipOpts,
  );
  const farClippedButt = wideLineGeometry(
    [
      { x: -0.5, y: 0, z: -2 },
      { x: 0.5, y: 0, z: -20 },
    ],
    { ...clipOpts, cap: "butt" },
  );
  expect(farClippedButt.vertexCount).toBe(6);
  expect(farClipped.vertexCount).toBeGreaterThan(farClippedButt.vertexCount);
  expect(farClipped.vertexCount).toBeLessThan(two.vertexCount);

  const withUvs = wideLineGeometry(segment, {
    ...opts,
    pathUvs: true,
    cap: "round",
  });
  expect(withUvs.vertexCount).toBe(two.vertexCount);
  expect(withUvs.uvs?.length).toBeGreaterThan(0);

  expect(
    wideLineGeometry(
      [
        { x: 0, y: 0, z: -2 },
        { x: 0, y: 0, z: -5 },
      ],
      opts,
    ).vertexCount,
  ).toBe(0);

  const flipped = perspectiveOpts({
    cap: "round" as const,
    clipFromLocal: new Matrix4()
      .makeScale(-1, 1, 1)
      .multiply(
        new Matrix4().setPerspective(
          Math.PI / 2,
          1,
          0.1,
          10,
          "negative-one-to-one",
        ),
      ),
  });
  const mirrored = wideLineGeometry(segment, flipped);
  expect(mirrored.vertexCount).toBe(two.vertexCount);

  const infinite = new Matrix4();
  infinite.elements[0] = Infinity;
  expect(() =>
    wideLineGeometry(segment, perspectiveOpts({ clipFromLocal: infinite })),
  ).toThrow(/invertible/);
  expect(() =>
    wideLineGeometry(
      segment,
      perspectiveOpts({ clipFromLocal: new Matrix4().makeScale(0, 1, 1) }),
    ),
  ).toThrow(/invertible/);

  const collinear = wideLineGeometry(
    [
      { x: -0.5, y: 0, z: -2 },
      { x: 0, y: 0, z: -2 },
      { x: 0.5, y: 0, z: -2 },
    ],
    { ...opts, miterLimit: 1 },
  );
  expect(collinear.vertexCount).toBe(three.vertexCount);

  const left = wideLineGeometry(
    [
      { x: -0.5, y: 0, z: -2 },
      { x: 0, y: 0, z: -2 },
      { x: 0, y: 0.5, z: -2 },
    ],
    { ...opts, miterLimit: 1 },
  );
  const right = wideLineGeometry(
    [
      { x: -0.5, y: 0, z: -2 },
      { x: 0, y: 0, z: -2 },
      { x: 0, y: -0.5, z: -2 },
    ],
    { ...opts, miterLimit: 1 },
  );
  expect(left.vertexCount).toBeGreaterThan(three.vertexCount);
  expect(right.vertexCount).toBe(left.vertexCount);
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
