import { test, expect } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Check real lighting, dynamic uniforms and normal encoding on both renderers. */
export function registerNodeSurfaces(gpu: boolean) {
  test("shades typed mesh node materials under a hemisphere and a punctual light", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-node-surface-page.ts",
      "[data-node-surfaces=ready]",
    );
    const pixels = await page.evaluate(
      (active) => window.probeNodeSurfaces(active),
      gpu,
    );
    const summary = JSON.stringify(pixels);
    function matches(actual: number[], r: number, g: number, b: number) {
      [r, g, b].forEach((v, i) =>
        expect(Math.abs(actual[i] - v), summary).toBeLessThanOrEqual(2),
      );
    }
    matches(pixels.sky, 64, 32, 128);
    matches(pixels.dim, 96, 32, 64);
    // Normal incidence with light intensity π/2 gives half of the Lambert
    // albedo and a GGX highlight of F0 / (8 * roughness^4).
    matches(pixels.dielectric, 65, 33, 17);
    matches(pixels.brushed, 16, 8, 4);
    matches(pixels.polished, 255, 128, 64);
    matches(pixels.uncoated, 0, 0, 0);
    matches(pixels.clearcoat, 25, 25, 25);
    expect(pixels.specular[0], summary).toBeGreaterThan(10);
    matches(pixels.specular, pixels.specular[0], 0, 0);
    expect(pixels.band[1], summary).toBeGreaterThan(40);
    matches(pixels.band, 0, pixels.band[1], 0);
    matches(pixels.translucent, 100, 50, 0);
    matches(pixels.packed, 55, 55, 255);
    // A plane z = 0.75x has unit normal (-0.6, 0, 0.8), then packed
    // sRGB (0.2, 0.5, 0.9) is decoded into the linear byte target.
    matches(pixels.tilted, 8, 55, 201);
    matches(pixels.matcap, 128, 0, 0);
    matches(pixels.override, 0, 0, 255);
    matches(pixels.outside, 0, 0, 0);
  });
}
