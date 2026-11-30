import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Verifies diffuse probe lighting on the selected native GPU backend. */
export function registerSHLightTest(): void {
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
