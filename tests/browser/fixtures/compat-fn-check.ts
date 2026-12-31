import { expect, test } from "@playwright/test";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { loadProbe } from "./cube-background-check.js";

/** Check all recorded r187 Fn rows and nested overload selection with a live uniform. */
export function registerFn(gpu: boolean) {
  test("reuses typed Fn expressions across inputs and matches r187 pixels", async ({
    page,
  }) => {
    await loadProbe(page, "compat-fn-page.ts", "[data-fn=ready]");
    const actual = await page.evaluate(
      (enabled) => window.drawFunctions(enabled),
      gpu,
    );
    const capture = recorded(
      new URL("shader-code-wrappers-page.mjs", import.meta.url).href,
    )<{ fn: number[][][] }>(gpu ? "webgpu" : "webgl");
    const expected = [
      ...capture.fn,
      [0.2, 0.45, 0.8].map((x) => [x * 3 + 0.25, x, 0.5, 0.25]),
      [0.2, 0.45, 0.8].map((x) => [x * 2, x, 0.5, 0.25]),
    ];
    expect(actual).toHaveLength(expected.length);
    expected.forEach((row, i) =>
      row.forEach((column, j) =>
        column.forEach((value, k) => {
          expect(
            Math.abs(actual[i][j][k] - value),
            "row " + i + ", column " + j + ", lane " + k,
          ).toBeLessThanOrEqual(0.002);
        }),
      ),
    );
  });
}
