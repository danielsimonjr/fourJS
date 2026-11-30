import { expect, it } from "vitest";
import { DataUtils } from "three";
import { getDFGLUT } from "three/src/renderers/shaders/DFGLUTData.js";
import { GGX_ENERGY_WORDS } from "../src/ggx-energy.js";

it("preserves all 256 r187 single-scattering energy samples to within one half UNORM8 step", () => {
  const words = GGX_ENERGY_WORDS.split(",").map((word) =>
    Number.parseInt(word.trim(), 16),
  );
  const data = getDFGLUT().image.data;
  expect(words).toHaveLength(64);
  for (let i = 0; i < 256; i++) {
    const actual = ((words[i >> 2] >>> (8 * (i % 4))) & 255) / 255;
    const expected =
      DataUtils.fromHalfFloat(data[2 * i]) +
      DataUtils.fromHalfFloat(data[2 * i + 1]);
    expect(Math.abs(actual - expected)).toBeLessThanOrEqual(0.5 / 255);
  }
});
