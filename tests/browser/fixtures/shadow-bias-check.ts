import { expect, test } from "@playwright/test";
import { EDGE_MARGIN, TARGET_SIZE } from "./shadow-bias-expected.mjs";
import { loadProbe } from "./cube-background-check.js";

interface ShadowBiasRow {
  name: string;
  kind: string;
  bias: number;
  normalBias: number;
  edges: number[];
  actual: number[][];
  reference: number[][];
  expected: number[];
  scaled: number[];
  reversed: { reference: number[][] } | null;
}

/**
 * The rows each probe renders, restated here rather than imported: the fixture
 * and its oracle are `.mjs` modules that `tests`' `tsconfig` does not
 * typecheck, and restating the ordered lists is what makes a fixture that
 * silently drops a row fail.
 */
const PROBE_ROWS: Record<string, string[]> = {
  single: [
    "dir-bias-zero",
    "dir-bias-negative",
    "dir-bias-positive",
    "dir-normal-bias",
    "dir-bias-positive-reversed",
  ],
  atlas: [
    "dir-atlas-bias-zero",
    "dir-atlas-bias-positive",
    "spot-bias-zero",
    "spot-bias-negative",
    "spot-bias-positive",
    "spot-normal-bias",
  ],
  point: [
    "point-bias-zero",
    "point-bias-negative",
    "point-bias-positive",
    "point-normal-bias",
  ],
};

const PROBES = ["single", "atlas", "point"] as const;

/**
 * Compares r187's shadow-bias arithmetic with the native receiver chunks on
 * whichever Playwright project loads the probe — `chromium` runs fourJS's
 * WebGL2 backend, `webgpu` the WebGPU one; both build the r187 side on the
 * node `ShadowNode`/`PointShadowNode` pipeline. r187's per-fragment compare is
 * crisp and is held to the CPU oracle at every sample. The native receiver's
 * tile tap filter has a partial-valued transition band around a shadow edge,
 * so the fourJS equality asserts skip samples within `EDGE_MARGIN` of a CPU
 * mask edge; the band itself is an explicit non-goal.
 *
 * Every nonzero-bias row also carries the old fourJS reading's prediction
 * (bias scaled by the clip range in view space and subtracted from the
 * receiver). The check requires that prediction to differ from the raw-addend
 * oracle outside the transition band, so a fourJS that still scales or
 * subtracts fails the row instead of passing silently.
 */
export function registerShadowBiasTest(): void {
  test("shadow bias and normalBias follow r187's raw addend", async ({
    page,
  }, testInfo) => {
    await loadProbe(page, "shadow-bias-page.mjs", "[data-shadow-bias=ready]");
    const gpu = testInfo.project.name === "webgpu";
    const xOf = (index: number): number =>
      ((index + 0.5) / TARGET_SIZE) * 2 - 1;

    for (const probe of PROBES) {
      const rows = await page.evaluate(
        ({ kind, gpu }) =>
          (
            window as unknown as {
              shadowBiasProbe(
                kind: string,
                gpu: boolean,
              ): Promise<ShadowBiasRow[]>;
            }
          ).shadowBiasProbe(kind, gpu),
        { kind: probe, gpu },
      );
      expect(rows.map((row) => row.name)).toEqual([...PROBE_ROWS[probe]]);

      const byName = new Map(rows.map((row) => [row.name, row]));
      const zeroRow = (kind: string): number[] => {
        const found = rows.find(
          (row) => row.kind === kind && row.bias === 0 && row.normalBias === 0,
        );
        if (!found) throw new Error(`missing bias-zero row for ${kind}`);
        return found.expected;
      };

      for (const row of rows) {
        const at = (index: number): string =>
          JSON.stringify(`${probe}/${row.name}[${index}]`);
        const inBand = (index: number): boolean =>
          row.edges.some((edge) => Math.abs(xOf(index) - edge) < EDGE_MARGIN);

        for (let index = 0; index < TARGET_SIZE; index += 1) {
          // The padding channels distinguish every row from a cleared target
          // even where the compare result is an exact zero.
          for (const side of [row.actual[index], row.reference[index]]) {
            expect(side[1], at(index)).toBe(0.5);
            expect(side[2], at(index)).toBe(0.25);
            expect(side[3], at(index)).toBe(1);
          }
          // r187's compare is crisp: it equals the CPU oracle everywhere,
          // including inside the transition band.
          expect(row.reference[index][0], `${at(index)} r187 equals CPU`).toBe(
            row.expected[index],
          );
        }

        let shadowed = 0;
        let lit = 0;
        let compared = 0;
        for (let index = 0; index < TARGET_SIZE; index += 1) {
          if (inBand(index)) continue;
          expect(row.actual[index][0], `${at(index)} fourJS equals CPU`).toBe(
            row.expected[index],
          );
          expect(row.actual[index][0], `${at(index)} fourJS equals r187`).toBe(
            row.reference[index][0],
          );
          compared += 1;
          if (row.expected[index] === 0) shadowed += 1;
          else lit += 1;
        }
        expect(
          shadowed,
          `${probe}/${row.name} covers the shadowed outcome`,
        ).toBeGreaterThan(0);
        expect(
          lit,
          `${probe}/${row.name} covers the lit outcome`,
        ).toBeGreaterThan(0);
        expect(
          compared,
          `${probe}/${row.name} compares engine pixels outside the transition band`,
        ).toBeGreaterThanOrEqual(TARGET_SIZE / 2);

        if (row.bias !== 0) {
          const discriminating = row.expected.filter(
            (value, index) => !inBand(index) && value !== row.scaled[index],
          ).length;
          expect(
            discriminating,
            `${probe}/${row.name} the scaled reading predicts a different mask`,
          ).toBeGreaterThan(0);
        }
        if (row.normalBias !== 0) {
          const zero = zeroRow(row.kind);
          const moved = row.expected.some(
            (value, index) => value !== zero[index],
          );
          expect(
            moved,
            `${probe}/${row.name} the normal bias moves the mask`,
          ).toBe(true);
        }
        if (row.reversed) {
          for (let index = 0; index < TARGET_SIZE; index += 1) {
            expect(
              row.reversed.reference[index][0],
              `${at(index)} the reversed reference equals CPU`,
            ).toBe(row.expected[index]);
          }
          const forward = byName.get(
            probe === "single" ? "dir-bias-positive" : "",
          );
          if (forward) {
            for (let index = 0; index < TARGET_SIZE; index += 1) {
              expect(
                row.reversed.reference[index][0],
                `${at(index)} reversed equals the forward edge`,
              ).toBe(forward.reference[index][0]);
            }
          }
        }
      }
    }
  });
}
