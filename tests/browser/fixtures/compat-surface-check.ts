import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Compare native depth bytes and encoded view normals on each GPU backend. */
export function registerSurfaceTest(gpu: boolean) {
  test("renders packed mesh depths and camera-space normals through live material changes", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-surface-page.mjs",
      "[data-compat-surface=ready]",
    );
    const frames = await page.evaluate(
      (enabled) =>
        (
          window as unknown as {
            compatSurfacePasses(gpu: boolean): Promise<number[][]>;
          }
        ).compatSurfacePasses(enabled),
      gpu,
    );
    const expected = [
      [191, 191, 191, 128],
      [64, 128, 0, 255],
      [64, 128, 128, 255],
      [64, 128, 128, 0],
      [255, 0, 0, 255],
      [223, 223, 223, 128],
      [191, 191, 191, 128],
      [128, 128, 255, 255],
      [238, 128, 191, 255],
      [218, 128, 218, 255],
      [128, 128, 255, 255],
      [218, 128, 218, 255],
    ];
    expect(frames).toHaveLength(expected.length);
    expected.forEach((sample, index) =>
      sample.forEach((value, channel) =>
        expect(
          Math.abs(value - frames[index][channel]),
          JSON.stringify(frames),
        ).toBeLessThanOrEqual(1),
      ),
    );
  });
}
