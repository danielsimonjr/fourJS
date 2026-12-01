import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

type Sample = {
  name: string;
  phase: number;
  channel: number;
  x: number;
  actual: number[];
  expected: number[];
};

/** Compare fixed and per-object instance transforms, colors, and velocity with r187. */
export function registerInstancingPropertiesTest(): void {
  test("instance shader transforms, color and motion match r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-instancing-page.mjs",
      "[data-instancing-ready='yes']",
    );
    const gpu = info.project.name === "webgpu";
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            instancingProbe(gpu: boolean): Promise<Sample[]>;
          }
        ).instancingProbe(gpu),
      gpu,
    );
    expect(rows).toHaveLength(gpu ? 5120 : 4096);
    expect(
      rows
        .filter((row) =>
          row.actual.some((value, i) => value !== row.expected[i]),
        )
        .slice(0, 3),
    ).toEqual([]);
    const secondObject = rows.filter(
      (row) => row.name === "object" && row.channel === 0 && row.x >= 32,
    );
    for (const phase of [0, 2, 3]) {
      expect(
        secondObject.some((row) => row.phase === phase && row.actual[3] !== 0),
      ).toBe(phase !== 2);
    }
    const whites = rows.filter(
      (row) => row.name === "white" && row.channel === 0 && row.actual[3] !== 0,
    );
    expect(whites.length).toBeGreaterThan(0);
    expect(
      whites.every((row) => row.actual.every((value) => value === 255)),
    ).toBe(true);
    expect(
      rows.some(
        (row) =>
          row.channel === 3 &&
          row.phase === 1 &&
          row.actual[3] !== 0 &&
          (row.actual[0] !== 117 || row.actual[1] !== 117),
      ),
    ).toBe(true);
  });
}
