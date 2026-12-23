import { expect, it } from "vitest";
import { ColorManagement } from "../src/color-management.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it.each([["linear"], ["srgb"]])(
  "uses the same %s transfer function as the r187 color space",
  (space) => {
    const r187 = recording.inOrder(`uses the same ${space}`);

    const native = new ColorManagement();
    expect(native.getTransfer(space)).toBe(r187("getTransfer"));
    for (const channel of [-0.03, 0.04045, 0.18, 1.25]) {
      const actual = native.colorSpaceToWorking([channel, 0, 0], space);
      const reference = r187("reference");
      expect(actual[0]).toBeCloseTo(reference.r, 6);
    }
  },
);
