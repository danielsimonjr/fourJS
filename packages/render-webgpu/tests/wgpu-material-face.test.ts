import { expect, it } from "vitest";

import { wgpuPrimitive } from "../src/wgpu-material-face.js";

it("preserves the authored triangle side under either winding for color, IDs and shadows", () => {
  const topology = "triangle-list";
  expect(wgpuPrimitive(topology)).toEqual({ topology });
  for (const [face, frontFace, cullMode] of [
    [1, "ccw", "back"],
    [2, "ccw", "front"],
    [3, "cw", "none"],
    [4, "cw", "back"],
    [5, "cw", "front"],
  ] as const) {
    expect(wgpuPrimitive(topology, face)).toEqual({
      topology,
      frontFace,
      cullMode,
    });
    expect(wgpuPrimitive("line-list", face)).toEqual({ topology: "line-list" });
    expect(wgpuPrimitive("point-list", face)).toEqual({
      topology: "point-list",
    });
  }
});
