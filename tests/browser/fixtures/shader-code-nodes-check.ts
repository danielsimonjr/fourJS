import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Half-float representable channels, so the decode is exact. */
const TOLERANCE = 1e-3;

/**
 * One row from the code-node probe: the fourJS pixels, the r187 pixels and the
 * independent CPU value, one entry per column.
 */
export interface CodeNodeRow {
  readonly name: string;
  readonly actual: readonly (readonly number[])[];
  readonly reference: readonly (readonly number[])[];
  readonly expected: readonly (readonly number[])[];
}

/** The r187 names this probe credits, one per row. */
const NAMES = [
  "ExpressionNode",
  "expression",
  "FunctionNode",
  "call",
  "FunctionCallNode",
  "CodeNode",
  "code",
];

/**
 * Compares each r187 code-node export with the fourJS helper on whichever
 * Playwright project loads the page. The `webgpu` project passes `true`, so the
 * page compiles the WGSL spelling there and the GLSL spelling under `chromium`.
 *
 * Every row is checked three ways: both renderers agree with each other, both
 * agree with the CPU value, and every column is off the page's clear colour on
 * both sides. The last check is what stops a row that failed to draw from
 * "matching" a black background.
 */
export function registerShaderCodeNodesTest(): void {
  test("code node exports match r187 on both backends", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-code-nodes-page.mjs",
      "[data-shader-code-nodes=ready]",
    );
    const gpu = info.project.name === "webgpu";
    const { rows, clear } = await page.evaluate(
      (backend) =>
        (
          window as unknown as {
            shaderCodeNodesProbe(isWebgpu: boolean): Promise<{
              rows: CodeNodeRow[];
              clear: number[];
            }>;
          }
        ).shaderCodeNodesProbe(backend),
      gpu,
    );
    expect(rows.map((row) => row.name)).toEqual(NAMES);
    for (const row of rows) {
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
          // Both renderers must reproduce the CPU value.
          expect(
            Math.abs(actual[lane] - value),
            `${label} fourJS`,
          ).toBeLessThanOrEqual(TOLERANCE);
          expect(
            Math.abs(reference[lane] - value),
            `${label} r187`,
          ).toBeLessThanOrEqual(TOLERANCE);
          // ...and be off the clear colour, so a skipped draw cannot pass. Alpha
          // is 1 on both the rows and the clear colour, so only colour lanes are
          // meaningful here.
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
        // Exact match between fourJS and r187 after the CPU check.
        expect(actual, label).toEqual(reference);
      }
    }
  });
}
