import { it, expect } from "vitest";
import {
  pmremLodToRoughness,
  float16Words,
  decodeFloat16,
} from "@fourjs/render";
import { createPanoramaPmrem } from "../src/panorama-pmrem.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it(
  "matches the WebGL equirectangular face and roughness schedule, retaining HDR energy in native levels",
  { timeout: 120000 },
  () => {
    const width = 16,
      height = 8;
    const data = Float32Array.from(
      { length: 4 * width * height },
      (_, i) => [2, 0.25, 0.5, 1][i % 4],
    );
    // Submissions of r187 WebGL PMREMGenerator.fromEquirectangular for this
    // panorama: six cube faces, then six faces for each roughness level.
    const { size, mips, cubeWidths, draws } = reference("schedule");
    const native = createPanoramaPmrem({ width, height, data });
    expect(native.size).toBe(size);
    expect(native.maxLod + 1).toBe(mips.length);
    expect(cubeWidths).toEqual(Array(6).fill(native.size));
    expect(draws).toHaveLength(6 * (native.maxLod + 1));
    for (const draw of draws) {
      const edge = mips[draw.mip];
      expect(native.levels[draw.mip]).toHaveLength(6 * edge * edge * 8);
      expect(draw.roughness).toBeCloseTo(
        pmremLodToRoughness(draw.mip, native.maxLod),
        12,
      );
      const words = float16Words(native.levels[draw.mip]);
      // A constant environment is unchanged by normalized GGX convolution.
      for (let c = 0; c < 3; c++)
        expect(
          decodeFloat16(words[draw.face * edge * edge * 4 + c]),
        ).toBeCloseTo(data[c], 3);
    }
  },
);
