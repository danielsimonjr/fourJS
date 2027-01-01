import { describe, expect, it } from "vitest";
import manifest from "../package.json" with { type: "json" };
import { threeAliases } from "../src/compat/aliases.js";

const unavailableRoutes = [
  "AnaglyphPassNode.js",
  "FSR1Node.js",
  "GTAONode.js",
  "GodraysNode.js",
  "LensflareNode.js",
  "OITPassNode.js",
  "ParallaxBarrierPassNode.js",
  "RecurrentDenoiseNode.js",
  "RetroPassNode.js",
  "SMAANode.js",
  "SSAAPassNode.js",
  "SSAONode.js",
  "SSGINode.js",
  "SSRNode.js",
  "SSSNode.js",
  "StereoCompositePassNode.js",
  "StereoPassNode.js",
  "TAAUNode.js",
  "TRAANode.js",
  "TemporalReprojectNode.js",
  "TransitionNode.js",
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
