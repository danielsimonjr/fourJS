import { describe, expect, it } from "vitest";
import manifest from "../package.json" with { type: "json" };
import { threeAliases } from "../src/compat/aliases.js";

const unavailableRoutes = [
  "AfterImageNode.js",
  "BilateralBlurNode.js",
  "BloomNode.js",
  "ChromaticAberrationNode.js",
  "DenoiseNode.js",
  "DepthOfFieldNode.js",
  "DotScreenNode.js",
  "FXAANode.js",
  "FilmNode.js",
  "GaussianBlurNode.js",
  "Lut3DNode.js",
  "OutlineNode.js",
  "PixelationPassNode.js",
  "RGBShiftNode.js",
  "SharpenNode.js",
  "SobelOperatorNode.js",
];

describe("unavailable TSL display routes", () => {
  const aliases = threeAliases();

  it.each(unavailableRoutes)("omits %s from public imports", (route) => {
    expect(Object.hasOwn(aliases, `three/addons/tsl/display/${route}`)).toBe(
      false,
    );
    expect(
      Object.hasOwn(manifest.exports, `./compat/addons/tsl/display/${route}`),
    ).toBe(false);
  });
});
