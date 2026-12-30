import { test, expect } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Check the rendered line streams before and after a source edit. */
export function registerInspection(gpu: boolean) {
  test("renders and clears vertex and spatial guides", async ({ page }) => {
    await loadProbe(page, "compat-inspection-page.ts", "[data-inspection]");
    const { before, after } = await page.evaluate(
      (active) => window.inspectLines(active),
      gpu,
    );
    expect(before.red).toBeGreaterThan(10);
    expect(before.cyan).toBeGreaterThan(10);
    expect(before.yellow).toBeGreaterThan(40);
    expect(after).toEqual({ red: 0, cyan: 0, yellow: 0 });
  });
}
