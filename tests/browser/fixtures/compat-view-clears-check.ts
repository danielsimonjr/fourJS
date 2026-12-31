import { expect, test, type Page } from "@playwright/test";
import { canvasTest } from "./compat-canvas-check.js";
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

  const name =
    "keeps canvas projection, scissored clears and mesh clips independent at double resolution";
  const check = async (page: Page) => {
    await loadProbe(
      page,
      "compat-view-clears-page.mjs",
      "[data-compat-views=ready]",
    );
    const red = [255, 0, 0],
      green = [0, 255, 0],
      blue = [0, 0, 255],
      white = [255, 255, 255],
      yellow = [255, 255, 0],
      pink = [255, 0, 255];
    for (const linear of [false, true]) {
      const regions = await page.evaluate(
        ([useGpu, raw]) =>
          (
            window as unknown as {
              compatCanvasRegions(
                gpu: boolean,
                linear: boolean,
              ): Promise<number[][][]>;
            }
          ).compatCanvasRegions(useGpu, raw),
        [gpu, linear] as const,
      );
      const gray = Array<number>(3).fill(linear ? 64 : 137);
      const eyes = [gray, gray, white, gray, gray, white, white, white, white];
      expect(regions).toEqual([
        [red, green, blue, blue, green, red, red, green, red],
        [red, green, blue, yellow, green, red, red, green, red],
        [pink, pink, white, white, pink, pink, white, pink, pink],
        [
          pink,
          pink,
          [0, 0, linear ? 64 : 137],
          white,
          pink,
          pink,
          white,
          pink,
          pink,
        ],
        eyes,
        eyes,
      ]);
    }
  };
  if (gpu) canvasTest(name, check);
  else test(name, async ({ page }) => check(page));
}
