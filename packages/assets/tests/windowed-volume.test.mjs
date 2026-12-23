import { expect, it } from "vitest";
import { renderNrrdSlice } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches r187 grayscale and inclusive alpha thresholds on each file-axis plane", () => {
  const volume = {
    sizes: [2, 3, 2],
    data: new Float64Array([
      -10,
      -2,
      0,
      1,
      2,
      10,
      25,
      NaN,
      -Infinity,
      Infinity,
      0.25,
      0.5,
    ]),
  };
  for (const axis of [0, 1, 2]) {
    const [u, v] = [0, 1, 2].filter((k) => k !== axis);
    for (let index = 0; index < volume.sizes[axis]; index++) {
      const actual = renderNrrdSlice(volume, axis, index, [-2, 10], [0, 10]);
      const width = volume.sizes[u],
        height = volume.sizes[v];
      const pixels = recording(`axis ${axis} slice ${index}`);
      expect(actual).toEqual({ width, height, data: pixels });
    }
  }
  const extreme = [-Number.MAX_VALUE, Number.MAX_VALUE];
  expect(renderNrrdSlice(volume, 2, 0, extreme).data[8]).toBe(127);
  for (const window of [
    [0, 0],
    [Infinity, 2],
    [0, NaN],
  ])
    expect(() => renderNrrdSlice(volume, 2, 0, window)).toThrow();
  expect(() => renderNrrdSlice(volume, 2, 0, [0, 1], [1, 0])).toThrow();
});

it("places reflected and oblique slices in physical space and matches r187 plane extents", async () => {
  const { nrrdSlicePlane } = await import("../src/index.js");
  const volume = {
    sizes: [2, 3, 4],
    origin: [4, -5, 6],
    directions: [
      [-2, 0, 0],
      [0, 3, 4],
      [0, 0, 3],
    ],
  };
  // Width and height of the r187 planes across x, y and z.
  const planes = [
    [12, 15],
    [4, 12],
    [4, 15],
  ];
  for (const [axis, [planeWidth, planeHeight]] of planes.entries()) {
    const plane = nrrdSlicePlane(volume, axis, 1);
    // r187 swaps the two remaining axes in its x-facing display.
    expect([plane.planeWidth, plane.planeHeight]).toEqual(
      axis === 0 ? [planeHeight, planeWidth] : [planeWidth, planeHeight],
    );
    const remaining = [0, 1, 2].filter((i) => i !== axis);
    expect(plane.origin).toEqual(
      volume.origin.map((v, i) => v + volume.directions[axis][i]),
    );
    expect(plane.columnStep).toEqual(volume.directions[remaining[0]]);
    expect(plane.rowStep).toEqual(volume.directions[remaining[1]]);
  }
});
