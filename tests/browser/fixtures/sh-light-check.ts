import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Verifies diffuse probe lighting on the selected native GPU backend. */
export function registerSHLightTest(): void {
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
