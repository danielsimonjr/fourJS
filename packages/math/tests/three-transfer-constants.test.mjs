import { expect, it } from "vitest";
import * as T from "three";
import { ColorManagement } from "../src/color-management.js";
it.each([
  ["linear", T.LinearSRGBColorSpace, T.LinearTransfer],
  ["srgb", T.SRGBColorSpace, T.SRGBTransfer],
])(
  "uses the same %s transfer function as the r187 color space",
  (space, upstream, transfer) => {
    const native = new ColorManagement();
    expect(T.ColorManagement.getTransfer(upstream)).toBe(transfer);
    expect(native.getTransfer(space)).toBe(transfer);
    for (const channel of [-0.03, 0.04045, 0.18, 1.25]) {
      const actual = native.colorSpaceToWorking([channel, 0, 0], space);
      const reference = T.ColorManagement.colorSpaceToWorking(
        new T.Color(channel, 0, 0),
        upstream,
      );
      expect(actual[0]).toBeCloseTo(reference.r, 6);
    }
  },
);
