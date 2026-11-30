import { expect, it } from "vitest";
import { createMipDepthOfFieldEffect } from "../src/mip-depth-of-field.js";
import { Texture } from "../src/texture.js";
it("retains the borrowed texture, camera-independent depth and implicit bias", () => {
  const color = new Texture({ width: 1, height: 1 });
  try {
    const red = createMipDepthOfFieldEffect(color),
      attachment = createMipDepthOfFieldEffect(color, 0.25, 2, true);
    expect(red.textures?.mipColor).toBe(color);
    expect(red.uniforms).toEqual({ focus: 1, maxBlur: 1 });
    expect(red.graph).toBe(createMipDepthOfFieldEffect(color).graph);
    expect(attachment.graph).toBe(
      createMipDepthOfFieldEffect(color, 1, 1, true).graph,
    );
    expect(attachment.sourceDepth).toBe(true);
    expect(red.sourceDepth).toBe(false);
    expect(
      red.graph.nodes.some(
        (n) =>
          n.kind === "texture" && n.name === "mipColor" && n.bias !== undefined,
      ),
    ).toBe(true);
    for (const [focus, blur] of [
      [NaN, 1],
      [1, Infinity],
    ])
      expect(() => createMipDepthOfFieldEffect(color, focus, blur)).toThrow(
        RangeError,
      );
  } finally {
    color.dispose();
  }
});
it("rejects cube inputs", () => {
  const cube = new Texture({
    dimension: "cube",
    width: 1,
    height: 1,
    depth: 6,
  });
  try {
    expect(() => createMipDepthOfFieldEffect(cube)).toThrow(RangeError);
  } finally {
    cube.dispose();
  }
});
