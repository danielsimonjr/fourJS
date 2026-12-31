import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Read linear history, saved-frame and overlay texels on each native backend. */
export function registerHistory(gpu: boolean) {
  test("motion trails outlive the source, snapshots persist, and overlays preserve premultiplied RGBA", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-history-page.ts",
      "[data-compat-history=ready]",
    );
    const output = await page.evaluate(
      (active) => window.compatHistory(active),
      gpu,
    );
    const first = [1, 0.25, 0.0625, 1];
    expect(output).toEqual({
      initial: [0, 1, 0, 1],
      first,
      decay: [
        [0.5, 0.125, 0, 0.5],
        [0.25, 0.0625, 0, 0.25],
        [0.125, 0, 0, 0.125],
      ],
      saved: first,
      reset: [0, 0, 0, 0],
      blend: [0.5, 0.25, 0.28125, 0.875],
      clearedBlend: [0.625, 0.125, 0.28125, 0.75],
      replaced: [0, 1, 0, 1],
      resized: [0, 0, 0, 0],
      restored: true,
    });
  });
}
