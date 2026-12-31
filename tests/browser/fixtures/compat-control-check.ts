import { expect, test } from "@playwright/test";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { loadProbe } from "./cube-background-check.js";

/** Exercise the public functions against frozen r187 rows and integer and live predicate cases. */
export function registerControl(gpu: boolean) {
  test("matches r187 If, Switch and Stack pixels while retaining nested assignments and 32-bit labels", async ({
    page,
  }) => {
    await loadProbe(page, "compat-control-page.ts", "[data-control=ready]");
    const frames = await page.evaluate(
      (enabled) => window.drawControl(enabled),
      gpu,
    );
    const rows = recorded(
      new URL("shader-control-flow-page.mjs", import.meta.url).href,
    )<Record<string, number[][]>>(gpu ? "webgpu" : "webgl");
    const red = [255, 0, 0, 255],
      green = [0, 255, 0, 255],
      blue = [0, 0, 255, 255],
      yellow = [255, 255, 0, 255];
    const expected = [
      rows.If[0],
      rows.Switch[0],
      rows.Stack[0],
      [red, green, red, blue].flat(),
      [red, yellow, green, blue].flat(),
      [red, green, green, blue].flat(),
    ];
    expect(frames).toHaveLength(expected.length);
    frames.forEach((pixels, index) => {
      expect(pixels).toHaveLength(16);
      pixels.forEach((value, i) =>
        expect(
          Math.abs(value - expected[index][i]),
          "row " + index + ", channel " + i,
        ).toBeLessThanOrEqual(1),
      );
    });
  });
}
