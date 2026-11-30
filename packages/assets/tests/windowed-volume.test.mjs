import { VolumeSlice } from "three/addons/misc/VolumeSlice.js";
import { expect, it } from "vitest";
import { renderNrrdSlice } from "../src/index.js";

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
      const pixels = new Uint8ClampedArray(width * height * 4);
      VolumeSlice.prototype.repaint.call({
        iLength: width,
        jLength: height,
        sliceAccess(col, row) {
          const coords = [0, 0, 0];
          coords[axis] = index;
          coords[u] = col;
          coords[v] = row;
          return coords[0] + 2 * (coords[1] + 3 * coords[2]);
        },
        volume: {
          ...volume,
          windowLow: -2,
          windowHigh: 10,
          lowerThreshold: 0,
          upperThreshold: 10,
        },
        ctxBuffer: {
          getImageData: () => ({ data: pixels }),
          putImageData() {},
        },
        ctx: { drawImage() {} },
        canvas: { width, height },
        mesh: { material: { map: {} } },
      });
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
