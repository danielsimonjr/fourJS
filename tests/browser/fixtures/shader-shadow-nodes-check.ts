import { expect, test } from "@playwright/test";
import { EDGE_MARGIN } from "./shader-shadow-nodes-expected.mjs";
import { loadProbe } from "./cube-background-check.js";

interface ShadowNodeRow {
  name: string;
  kind: string;
  edges: number[];
  actual: number[][];
  reference: number[][];
  expected: number[];
}

/** The quad's world x at a sampled pixel center of the one-row target. */
function sampleX(index: number): number {
  return ((index + 0.5) / 8) * 2 - 1;
}

/** Whether the sample sits inside the engine tap-filter transition band. */
function inTransitionBand(row: ShadowNodeRow, index: number): boolean {
  const x = sampleX(index);
  return row.edges.some((edge) => Math.abs(x - edge) < EDGE_MARGIN);
}

/**
 * Compares the r187 shadow-node constructors with the native fourJS mirror on
 * whichever Playwright project loads the probe. The `webgpu` project passes
 * `true` so the page uses WebGPU. r187's per-fragment compare is crisp and is
 * held to the CPU oracle at every sample. The engine's punctual and
 * directional visibility applies its own tile tap filter, whose transition
 * band around a shadow edge is partial-valued and slightly displaced, so the
 * fourJS equality asserts skip samples within `EDGE_MARGIN` of a CPU mask
 * edge; the band itself is an explicit non-goal of these rows.
 */
export function registerShadowNodesTest(): void {
  test("shadow node constructors match r187", async ({ page }, testInfo) => {
    await loadProbe(
      page,
      "shader-shadow-nodes-page.mjs",
      "[data-shadow-nodes=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shadowNodesProbe(g: boolean): Promise<ShadowNodeRow[]>;
          }
        ).shadowNodesProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    const names = new Set(rows.map((row) => row.name));
    for (const name of [
      "shadow-default",
      "shadow-explicit-record",
      "shadow-displaced-lookup",
      "point-default",
      "point-moved",
      "point-off-axis",
    ])
      expect(names.has(name), name).toBe(true);
    for (const row of rows)
      expect(
        row.edges.length,
        `${row.name} has a predicted edge`,
      ).toBeGreaterThan(0);

    const byName = new Map(rows.map((row) => [row.name, row]));
    const defaultRow = byName.get("shadow-default")!;
    // Passing the light's own shadow record explicitly must behave exactly as
    // the default call; the displaced lookup must move the mask.
    const explicitRow = byName.get("shadow-explicit-record")!;
    expect(
      explicitRow.expected,
      "the explicit record matches the default",
    ).toEqual(defaultRow.expected);
    const displacedRow = byName.get("shadow-displaced-lookup")!;
    expect(
      displacedRow.expected.some(
        (value, index) => value !== defaultRow.expected[index],
      ),
      "the displaced lookup moves the mask",
    ).toBe(true);
    const pointDefault = byName.get("point-default")!;
    const pointMoved = byName.get("point-moved")!;
    expect(
      pointMoved.expected.some(
        (value, index) => value !== pointDefault.expected[index],
      ),
      "moving the point light moves the mask",
    ).toBe(true);
    const pointOffAxis = byName.get("point-off-axis")!;
    expect(
      pointOffAxis.expected.some(
        (value, index) => value !== pointDefault.expected[index],
      ),
      "the off-axis point light moves the mask",
    ).toBe(true);
    expect(new Set(pointOffAxis.expected)).toEqual(new Set([0, 1]));

    for (const row of rows) {
      let shadowed = 0;
      let lit = 0;
      let compared = 0;
      for (let index = 0; index < row.expected.length; index += 1) {
        const sample = JSON.stringify(`${row.name}[${index}]`);
        // The padding channels distinguish every row from a cleared target
        // even where the compare result is an exact zero.
        for (const side of [row.actual[index], row.reference[index]]) {
          expect(side[1], sample).toBe(0.5);
          expect(side[2], sample).toBe(0.25);
          expect(side[3], sample).toBe(1);
        }
        // r187's compare is crisp: it equals the CPU oracle everywhere,
        // including inside the transition band.
        expect(row.reference[index][0], `${row.name} r187 equals CPU`).toBe(
          row.expected[index],
        );
        if (inTransitionBand(row, index)) continue;
        expect(row.actual[index][0], `${row.name} fourJS equals CPU`).toBe(
          row.expected[index],
        );
        expect(row.actual[index][0], `${row.name} fourJS equals r187`).toBe(
          row.reference[index][0],
        );
        compared += 1;
        if (row.expected[index] === 0) shadowed += 1;
        else lit += 1;
      }
      expect(
        shadowed,
        `${row.name} covers the shadowed outcome`,
      ).toBeGreaterThan(0);
      expect(lit, `${row.name} covers the lit outcome`).toBeGreaterThan(0);
      // A row whose every sample fell inside the edge band would pass both
      // coverage asserts above from the CPU mask alone while the engine was
      // never actually compared. Require the engine equality to have run on at
      // least half the row.
      expect(
        compared,
        `${row.name} compares engine pixels outside the transition band`,
      ).toBeGreaterThanOrEqual(row.expected.length / 2);
    }
  });
}
