import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Half-float representable channels, so the decode is exact. */
const TOLERANCE = 1e-3;

/**
 * One row from the code-wrapper probe: both engines' pixels, one entry per
 * column, and the independent CPU value for the same input.
 */
export interface CodeWrapperRow {
  /** `Fn` for a function row, `time` for a clock row. */
  readonly kind: string;
  /** The r187 export this row compares, plus which column or frame it draws. */
  readonly name: string;
  readonly actual: readonly (readonly number[])[];
  readonly reference: readonly (readonly number[])[];
  /** The independent CPU value for the same input. */
  readonly expected: readonly (readonly number[])[];
  /** The fourJS-side error a refused call produced; a healthy row is `null`. */
  readonly error?: string | null;
}

/** The r187 names this probe credits: `Fn` once, then the measured `time` rows. */
const NAMES = [
  "Fn",
  "Fn array parameters",
  "Fn layout object",
  "Fn layout string",
  "Fn default omitted",
  "Fn default supplied",
  "Fn named arguments",
  "Fn layout default omitted",
  "Fn layout wrong input type",
  "Fn layout extra argument",
  "time frame 0",
  "time frame 1",
  "time frame 2",
  "time frame 3",
  "time frozen",
  "time two renders",
];

/**
 * Compares the r187 `Fn` factory and `time` uniform with the fourJS helpers on
 * whichever Playwright project loads the page. The `webgpu` project passes
 * `true`, so the same rows run against that backend.
 *
 * A `Fn` row is checked three ways: fourJS and r187 agree lane for lane, both
 * reproduce the CPU value, and every colour lane is off the page's clear
 * colour on both sides. The last check is what stops a row that failed to draw
 * from "matching" a background.
 *
 * A `time` row has already been checked by `toEqual` against r187, so it also
 * has to differ from the previous measured frame: a frozen uniform is the
 * failure this row exists to catch.
 */
export function registerShaderCodeWrappersTest(): void {
  test("Fn and time match r187 on both backends", async ({ page }, info) => {
    await loadProbe(
      page,
      "shader-code-wrappers-page.mjs",
      "[data-shader-code-wrappers=ready]",
    );
    const gpu = info.project.name === "webgpu";
    const { rows, clear } = await page.evaluate(
      (backend) =>
        (
          window as unknown as {
            shaderCodeWrappersProbe(isWebgpu: boolean): Promise<{
              rows: CodeWrapperRow[];
              clear: number[];
              kinds: string[];
            }>;
          }
        ).shaderCodeWrappersProbe(backend),
      gpu,
    );
    expect(rows.map((row) => row.name)).toEqual(NAMES);
    for (const row of rows.filter((entry) => entry.kind === "Fn")) {
      expect(row.error, `${row.name} builds`).toBeNull();
      expect(row.actual.length, row.name).toBe(3);
      expect(row.reference.length, row.name).toBe(3);
      expect(row.expected.length, row.name).toBe(3);
      for (const [column, actual] of row.actual.entries()) {
        const reference = row.reference[column];
        const expected = row.expected[column];
        const label = `${row.name}[${String(column)}]`;
        expect(actual.length, label).toBe(4);
        expect(reference.length, label).toBe(4);
        for (const [lane, value] of expected.entries()) {
          expect(
            Math.abs(actual[lane] - value),
            `${label} fourJS`,
          ).toBeLessThanOrEqual(TOLERANCE);
          expect(
            Math.abs(reference[lane] - value),
            `${label} r187`,
          ).toBeLessThanOrEqual(TOLERANCE);
          if (lane === 3) continue;
          expect(
            Math.abs(actual[lane] - clear[lane]),
            `${label} fourJS off clear`,
          ).toBeGreaterThan(TOLERANCE);
          expect(
            Math.abs(reference[lane] - clear[lane]),
            `${label} r187 off clear`,
          ).toBeGreaterThan(TOLERANCE);
        }
        expect(actual, label).toEqual(reference);
      }
    }
    const timeRows = rows.filter((row) => row.kind === "time");
    // Six rows: four advancing frames, the frozen repeat, and the frame that
    // rendered twice. Each one has to reproduce the CPU schedule in lane 0 as
    // well as r187's own value, and each advancing row has to differ from the
    // one before it — a frozen uniform is the failure these rows exist to
    // catch. The frozen row repeats by design and is skipped below.
    for (const [index, row] of timeRows.entries()) {
      expect(row.actual.length, row.name).toBe(1);
      expect(row.reference.length, row.name).toBe(1);
      expect(row.expected.length, row.name).toBe(1);
      expect(row.actual[0], row.name).toEqual(row.reference[0]);
      // The clock value is exact in float16, so both engines reproduce the CPU
      // schedule lane for lane rather than within a tolerance.
      expect(row.actual[0], `${row.name} fourJS`).toEqual(row.expected[0]);
      expect(row.reference[0], `${row.name} r187`).toEqual(row.expected[0]);
      if (row.name !== "time frozen") {
        expect(row.actual[0][0], `${row.name} moves`).toBeGreaterThan(
          index === 0 ? 0 : timeRows[index - 1].actual[0][0],
        );
      }
    }
    const frozenIndex = timeRows.findIndex((row) => row.name === "time frozen");
    const frozen = timeRows[frozenIndex];
    const lastMeasured = timeRows[frozenIndex - 1];
    expect(frozen.actual[0], "frozen clock repeats").toEqual(
      lastMeasured.actual[0],
    );
  });
}
