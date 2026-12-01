import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
export function registerGradingInspectorTest() {
  test("ordered color grading stages and live LUT updates match the r187 inspector", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "inspector-grading-page.mjs",
      "[data-grade-inspector='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            inspectGradeProbe(gpu: boolean): Promise<
              {
                max: number;
                pixel: number[];
                oracle: number[];
                stable: boolean;
              }[]
            >;
          }
        ).inspectGradeProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(12);
    for (const r of rows) {
      expect(r.max, JSON.stringify(rows)).toBeLessThan(0.000001);
      expect(r.stable).toBe(true);
      expect(
        Math.max(...r.pixel.map((v, i) => Math.abs(v - r.oracle[i]))),
        JSON.stringify(r),
      ).toBeLessThanOrEqual(1);
    }
    for (const group of [rows.slice(0, 6), rows.slice(6)])
      expect(new Set(group.map((r) => r.pixel.join(","))).size).toBe(6);
  });
}
