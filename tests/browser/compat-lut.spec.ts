import { expect, test } from "@playwright/test";
import { loadProbe } from "./fixtures/cube-background-check.js";

test("the Lut add-on paints a scalar legend in descending order", async ({
  page,
}) => {
  await loadProbe(page, "compat-lut-page.mjs", "#legend");
  const result = await page
    .locator("canvas#legend")
    .evaluate((el: HTMLCanvasElement) => [
      el.width,
      el.height,
      ...el.getContext("2d")!.getImageData(0, 0, 1, 4).data,
    ]);
  expect(result).toEqual([
    1, 4, 0, 191, 0, 255, 0, 128, 0, 255, 0, 64, 0, 255, 0, 0, 0, 255,
  ]);
});
