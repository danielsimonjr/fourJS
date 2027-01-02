import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { threeAliases } from "../src/compat/aliases.js";
import * as taaUtils from "../src/compat/addons/tsl/utils/TAAUtils.js";

describe("TSL add-on availability", () => {
  it("produces the centered Halton jitter sequence", () => {
    const offsets = taaUtils.computeHaltonOffsets(4);
    const expected = [
      [0, -1 / 6],
      [-1 / 4, 1 / 6],
      [1 / 4, -7 / 18],
      [-3 / 8, -1 / 18],
    ];
    expect(offsets).toHaveLength(expected.length);
    offsets.forEach(([x, y], index) => {
      expect(x).toBeCloseTo(expected[index][0], 14);
      expect(y).toBeCloseTo(expected[index][1], 14);
    });
    expect(taaUtils.computeHaltonOffsets()).toHaveLength(16);
  });

  it("exports only the supported helper from TAAUtils", () => {
    expect(Object.keys(taaUtils)).toEqual(["computeHaltonOffsets"]);
    const aliases = threeAliases();
    expect(aliases["three/addons/tsl/utils/TAAUtils.js"]).toBeDefined();
  });

  it("does not register the unavailable module routes", () => {
    const aliases = threeAliases();
    const manifest = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    );
    for (const route of [
      "math/Bayer.js",
      "math/curlNoise.js",
      "math/voronoiNoise.js",
      "utils/GroundedSkybox.js",
      "utils/RNoise.js",
      "utils/Raymarching.js",
      "utils/SoftParticles.js",
      "utils/SpecularHelpers.js",
      "shadows/TileShadowNode.js",
      "shadows/TileShadowNodeHelper.js",
      "WebGLNodesHandler.js",
    ]) {
      expect(aliases[`three/addons/tsl/${route}`]).toBeUndefined();
      expect(manifest.exports[`./compat/addons/tsl/${route}`]).toBeUndefined();
    }
  });
});

it("returns no offsets for a zero count and rejects an unbounded count", () => {
  expect(taaUtils.computeHaltonOffsets(0)).toEqual([]);
  expect(() => taaUtils.computeHaltonOffsets(Infinity)).toThrow(/finite/);
});
