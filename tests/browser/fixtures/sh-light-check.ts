import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Verifies diffuse probe lighting on the selected native GPU backend. */
export function registerSHLightTest(): void {
  test("baked irradiance uses authored UVs and adds dynamic light", async ({
    page,
  }, info) => {
    await loadProbe(page, "light-map-page.ts", "[data-baked='ready']");
    const pixels = await page.evaluate(
      (b) => window.fourBakedLightMap(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    // Baked irradiance times diffuse albedo / pi, with occlusion applied before the direct lamp.
    const expected = [
      [81, 0, 0],
      [0, 81, 0],
      [0, 41, 0],
      [0, 20, 0],
      [0, 20, 64],
      [0, 0, 64],
      [28, 0, 0],
      [0, 0, 0],
      [128, 64, 255],
    ];
    expect(pixels).toHaveLength(expected.length);
    for (const [i, pixel] of pixels.entries())
      for (let c = 0; c < 3; c++)
        expect(
          Math.abs(pixel[c] - expected[i][c]),
          JSON.stringify(pixels),
        ).toBeLessThanOrEqual(2);
  });
  test("probe grid interpolates surface irradiance and selects transformed volumes", async ({
    page,
  }, info) => {
    await loadProbe(page, "probe-grid-page.ts", "[data-grid-probe='ready']");
    const pixels = await page.evaluate(
      (b) => window.fourGridProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    if (info.project.name !== "webgpu") {
      const minimumSamplerPixels = await page.evaluate(() =>
        window.fourGridProbe!("webgl", true),
      );
      expect(minimumSamplerPixels).toEqual(pixels);
    }
    const ramp = [
      [255, 0, 0],
      [143, 112, 0],
      [16, 239, 0],
    ];
    const expected = [
      ...ramp,
      ...ramp,
      [0, 0, 128],
      [0, 0, 128],
      [0, 0, 128],
      [0, 0, 255],
      [0, 112, 143],
      [0, 239, 16],
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    for (const [i, pixel] of pixels.entries())
      for (let c = 0; c < 3; c++)
        expect(
          Math.abs(pixel[c] - expected[i][c]),
          JSON.stringify(pixels),
        ).toBeLessThanOrEqual(2);
  });
  test("spherical harmonics probes render oriented diffuse light", async ({
    page,
  }, info) => {
    await loadProbe(page, "sh-light-page.ts", "[data-sh-probe='ready']");
    const samples = await page.evaluate(
      (backend) => window.fourSHProbe!(backend as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    expect(samples[0]).toEqual([0, 0, 0]);
    expect(samples[1]).toEqual([255, 0, 0]);
    expect(samples[2][0]).toBe(0);
    expect(Math.abs(samples[2][1] - 128)).toBeLessThanOrEqual(1);
    expect(samples[2][2]).toBe(0);
    expect(samples[3]).toEqual([0, 0, 0]);
    expect(samples[4]).toEqual([0, 0, 0]);
    expect(samples[5]).toEqual([0, 0, 0]);
    expect(Math.abs(samples[6][0] - 128)).toBeLessThanOrEqual(1);
    expect(samples[6].slice(1)).toEqual([0, 0]);
  });
}
