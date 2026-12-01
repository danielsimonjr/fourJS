import { test, expect } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Exercise both raster implementations against r187 and a separate CPU cellular search. */
export function registerMaterialXWorleyTest(): void {
  test("MaterialX Worley distance channels and winning cells agree with r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "materialx-worley-page.mjs",
      "[data-materialx-worley=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            materialXWorleyProbe(gpu: boolean): Promise<
              {
                name: string;
                dimension: number;
                expected: number[];
                reference: number[];
                actual: number[];
              }[]
            >;
          }
        ).materialXWorleyProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(86);
    expect(
      new Set(rows.filter((r) => r.dimension === 0).map((r) => r.name)).size,
    ).toBe(6);
    for (const row of rows)
      for (const [i, expected] of row.expected.entries()) {
        const unit =
          2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(expected))) - 10);
        for (const channel of [row.actual[i], row.reference[i]])
          expect(
            Math.abs(channel - expected),
            JSON.stringify(row),
          ).toBeLessThanOrEqual(unit * 0.55);
        expect(
          Math.abs(row.actual[i] - row.reference[i]),
          JSON.stringify(row),
        ).toBeLessThanOrEqual(unit);
      }
  });
}
