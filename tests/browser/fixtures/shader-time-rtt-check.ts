import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

interface Row {
  kind: string;
  /** Clock rows: which uniform the row reads. */
  channel?: string;
  /** Clock rows: zero-based measured update. */
  update?: number;
  /** RTT rows: which RTT case the row samples. */
  op?: string;
  actual: number[];
  reference: number[];
  expected: number[];
}

const CLOCK_CHANNELS = ["deltaTime", "frameId"];
const RTT_OPS = [
  "constant",
  "size 2x1",
  "size 1x2",
  "autoUpdate kept",
  "autoUpdate live before change",
  "autoUpdate kept after change",
  "autoUpdate live",
];

/**
 * Compares the r187 `deltaTime`, `frameId` and `RTTNode` rows on whichever
 * Playwright project loads the probe. The `webgpu` project passes `true` so the
 * page uses WebGPU.
 */
export function registerShaderTimeRttTest(): void {
  test("delta time, frame id and RTT nodes match r187", async ({
    page,
  }, testInfo) => {
    await loadProbe(
      page,
      "shader-time-rtt-page.mjs",
      "[data-shader-time-rtt=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shaderTimeRttProbe(g: boolean): Promise<Row[]>;
          }
        ).shaderTimeRttProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    expect(rows.length).toBeGreaterThan(0);
    const clockRows = rows.filter((row) => row.kind === "clock");
    const rttRows = rows.filter((row) => row.kind === "rtt");
    // Steady phase: two measured frames. Uneven phase: two more, whose deltas
    // differ so a pinned `deltaTime` cannot satisfy them.
    for (const channel of CLOCK_CHANNELS) {
      const updates = clockRows
        .filter((row) => row.channel === channel)
        .map((row) => row.update);
      expect(updates, channel).toEqual([0, 1, 2, 3]);
    }
    const ops = new Set(rttRows.map((row) => row.op));
    for (const op of RTT_OPS) {
      expect(ops.has(op), op).toBe(true);
    }
    for (const row of rows) {
      const unit =
        2 **
        Math.max(
          -24,
          Math.floor(Math.log2(Math.max(...row.expected.map(Math.abs)) || 1)) -
            10,
        );
      for (const side of [row.actual, row.reference]) {
        expect(side.length, JSON.stringify(row)).toBe(row.expected.length);
        for (let c = 0; c < row.expected.length; c += 1) {
          expect(
            Math.abs(side[c] - row.expected[c]),
            JSON.stringify(row),
          ).toBeLessThanOrEqual(unit * 0.75);
        }
      }
      expect(row.actual, JSON.stringify(row)).toEqual(row.reference);
    }
  });
}
