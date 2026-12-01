import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
type Row = {
  name: string;
  phase: number;
  channel: number;
  x: number;
  actual: number[];
  expected: number[];
};

export function registerSkinningPropertiesTest(): void {
  test("skinned shader inputs and motion agree with r187 and compute preserves vertex order", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-skinning-page.mjs",
      "[data-skinning-ready='yes']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as { skinningProbe(gpu: boolean): Promise<Row[]> }
        ).skinningProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(176);
    for (const { name, phase, channel, x, actual, expected } of rows) {
      const description = [name, phase, channel, x].join("/");
      if (name === "compute") {
        for (let i = 0; i < 3; i++)
          expect(Math.abs(actual[i] - expected[i]), description).toBeLessThan(
            2e-6,
          );
      } else expect(actual, description).toEqual(expected);
    }
    const motion = rows.filter(
      (row) => row.name === "velocity" && row.x === 16,
    );
    expect(motion[0].actual).toEqual([122, 122, 61, 255]);
    expect(motion[1].actual).not.toEqual(motion[0].actual);
    const positions = rows.filter(
      (row) => row.name === "compute" && row.phase === 3,
    );
    expect(new Set(positions.map((row) => row.expected.join())).size).toBe(4);
  });
}
