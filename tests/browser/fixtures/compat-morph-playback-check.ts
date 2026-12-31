import { test, expect } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Compare native morph slots and a larger CPU pose cache on a real render target. */
export function registerMorphPlayback(gpu: boolean) {
  test("plays weight tracks on two and six targets, then restores the rest pose", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-morph-playback-page.ts",
      "[data-morphs=ready]",
    );
    const frames = await page.evaluate(
      (active) => window.renderMorphs(active),
      gpu,
    );
    const expected = [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
      [0, 255, 0],
    ];
    expect(frames).toEqual([...expected, ...expected]);
  });
}
