import { test, expect } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Probe real line coverage, billboard transforms, projected particles and shadow compositing. */
export function registerNodePrimitives(gpu: boolean) {
  test("draws animated node materials on lines, points, sprites and shadow receivers", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-node-primitives-page.ts",
      "[data-node-primitives=ready]",
    );
    const frame = await page.evaluate(
      (active) => window.probeNodePrimitives(active),
      gpu,
    );
    const summary = JSON.stringify(frame);
    const green = [0, 255, 0],
      black = [0, 0, 0],
      white = [255, 255, 255];
    expect(frame.first, summary).toEqual([green, black, green, black]);
    expect(frame.shifted, summary).toEqual([black, green, black, green]);
    expect(frame.solid, summary).toEqual(Array(4).fill([255, 0, 0]));
    expect(frame.sizes, summary).toEqual([
      [12, 30, 8, 4],
      [40, 28, 16, 8],
    ]);
    expect(frame.moved, summary).toEqual([
      [10, 45, 12, 6],
      [40, 44, 16, 8],
    ]);
    expect(frame.far, summary).toEqual([
      [20, 28, 8, 8],
      [36, 28, 8, 8],
    ]);
    expect(frame.near, summary).toEqual([
      [8, 24, 16, 16],
      [40, 24, 16, 16],
    ]);
    expect(frame.fixed, summary).toEqual([
      [12, 28, 8, 8],
      [44, 28, 8, 8],
    ]);
    // The center is in object space. Scale 0.5 moves it 0.125 world
    // units (four pixels) to the right of the target's midpoint.
    expect(frame.straight, summary).toEqual([28, 28, 16, 8]);
    expect(frame.turned, summary).toEqual([32, 24, 8, 16]);
    expect(frame.anchored, summary).toEqual([28, 32, 8, 16]);
    expect(frame.half[0][0], summary).toBe(255);
    for (const channel of frame.half[0].slice(1))
      expect(Math.abs(channel - 128), summary).toBeLessThanOrEqual(1);
    expect(frame.half[1], summary).toEqual(white);
    expect(frame.full, summary).toEqual([[255, 0, 0], white]);
    expect(frame.off, summary).toEqual([white, white]);
  });
}
