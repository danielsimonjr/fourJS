import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Exercise native target clears and the pixel ratio seen by a real screen effect. */
export function registerViewClearsTest(gpu: boolean) {
  test("clears inset camera margins once and preserves fractional screen DPR", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-view-clears-page.mjs",
      "[data-compat-views=ready]",
    );
    const { frames, sizes } = await page.evaluate(
      (useGpu) =>
        (
          window as unknown as {
            compatViewClears(
              gpu: boolean,
            ): Promise<{ frames: number[][][]; sizes: number[][] }>;
          }
        ).compatViewClears(useGpu),
      gpu,
    );
    const red = [255, 0, 0],
      green = [0, 255, 0],
      blue = [0, 0, 255],
      white = [255, 255, 255],
      yellow = [255, 255, 0],
      magenta = [255, 0, 255];
    expect(frames).toEqual([
      [red, red, red, red, red],
      [green, blue, green, white, green],
      [green, blue, green, yellow, green],
      [magenta, magenta, magenta, yellow, magenta],
    ]);
    expect(sizes.map((size) => size.slice(0, 2))).toEqual([
      [25, 16],
      [34, 22],
    ]);
    expect(Math.abs(sizes[0][2] - 96)).toBeLessThanOrEqual(1);
    expect(Math.abs(sizes[1][2] - 128)).toBeLessThanOrEqual(1);
  });
}
