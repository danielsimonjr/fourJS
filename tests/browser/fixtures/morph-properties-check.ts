import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

interface Row {
  name: string;
  phase: number;
  channel: number;
  x: number;
  actual: number[];
  expected: number[];
}

export function registerMorphPropertiesTest(): void {
  test("morph positions, normals and colors match r187 across shared meshes and instances", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-morph-page.mjs", "[data-morph-ready='yes']");
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            morphProbe(gpu: boolean): Promise<Row[]>;
          }
        ).morphProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(480);
    for (const { name, phase, channel, x, actual, expected } of rows)
      expect(actual, [name, phase, channel, x].join("/")).toEqual(expected);
    for (const name of new Set(rows.map((r) => r.name))) {
      const poses = rows.filter((r) => r.name === name && r.x === 16);
      for (const channel of [0, 1, 2]) {
        const colors = poses.filter((r) => r.channel === channel);
        expect(
          new Set(colors.map((r) => r.expected.join())).size,
        ).toBeGreaterThan(2);
      }
      const silhouette = rows.filter(
        (r) => r.name === name && r.x === 25 && r.channel === 0,
      );
      expect(silhouette.map((r) => r.expected[3])).toContain(0);
      expect(silhouette.some((r) => r.expected[3] > 0)).toBe(true);
    }
  });
}
