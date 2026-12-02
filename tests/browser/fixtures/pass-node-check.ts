import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

interface ColorRow {
  op: string;
  kind: "color";
  mismatches: number;
  span: number;
  offPalette: number;
  anchors: { near: number; far: number; clear: number };
}

interface DepthRow {
  op: string;
  kind: "depth";
  mismatches: number;
  span: number;
  unmatched: number;
}

interface ToonRow {
  op: string;
  kind: "toon";
  mismatches: number;
  span: number;
  baseNative: number;
  baseRef: number;
  rimNative: number;
  rimRef: number;
  clearNative: number;
  clearRef: number;
  leftoverNative: number;
  leftoverRef: number;
  centerDelta: number;
  centerMatchesBase: boolean;
  centerRefMatchesBase: boolean;
}

type PassRow = ColorRow | DepthRow | ToonRow;

/** Region counts on fourJS and r187 must be nonempty and within 12% (floor 48). */
function expectRegionPair(
  native: number,
  ref: number,
  label: string,
  row: ToonRow,
): void {
  const dump = `${label} ${JSON.stringify(row)}`;
  expect(native, dump).toBeGreaterThan(0);
  expect(ref, dump).toBeGreaterThan(0);
  const bound = Math.max(48, Math.ceil(0.12 * Math.max(native, ref)));
  expect(Math.abs(native - ref), dump).toBeLessThanOrEqual(bound);
}

/** Compares r187 PassNode and toon outline passes with the native passes on WebGL2 and WebGPU. */
export function registerPassNodeTest(): void {
  test("pass nodes match r187", async ({ page }, testInfo) => {
    await loadProbe(
      page,
      "shader-pass-node-page.mjs",
      "[data-pass-node=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            passNodeProbe(g: boolean): Promise<PassRow[]>;
          }
        ).passNodeProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    expect(rows.length).toBe(6);
    for (const name of [
      "PassNode",
      "depthPass",
      "pass",
      "passTexture",
      "ToonOutlinePassNode",
      "toonOutlinePass",
    ]) {
      expect(
        rows.some((row) => row.op === name),
        name,
      ).toBe(true);
    }
    for (const row of rows) {
      expect(row.span, JSON.stringify(row)).toBeGreaterThan(0);
      if (row.kind === "color") {
        expect(row.mismatches, JSON.stringify(row)).toBe(0);
        expect(row.offPalette, JSON.stringify(row)).toBe(0);
        expect(row.anchors.near, JSON.stringify(row)).toBeGreaterThan(0);
        expect(row.anchors.far, JSON.stringify(row)).toBeGreaterThan(0);
        expect(row.anchors.clear, JSON.stringify(row)).toBeGreaterThan(0);
      } else if (row.kind === "depth") {
        expect(row.mismatches, JSON.stringify(row)).toBe(0);
        expect(row.unmatched, JSON.stringify(row)).toBe(0);
      } else {
        expectRegionPair(row.baseNative, row.baseRef, "base", row);
        expectRegionPair(row.rimNative, row.rimRef, "rim", row);
        expectRegionPair(row.clearNative, row.clearRef, "clear", row);
        const leftoverBound = Math.max(
          48,
          Math.ceil(0.12 * Math.max(row.leftoverNative, row.leftoverRef, 1)),
        );
        expect(
          Math.abs(row.leftoverNative - row.leftoverRef),
          JSON.stringify(row),
        ).toBeLessThanOrEqual(leftoverBound);
        expect(row.leftoverNative, JSON.stringify(row)).toBeGreaterThanOrEqual(
          0,
        );
        expect(row.leftoverRef, JSON.stringify(row)).toBeGreaterThanOrEqual(0);
        expect(row.leftoverNative, JSON.stringify(row)).toBeLessThan(
          0.25 * 128 * 128,
        );
        expect(row.leftoverRef, JSON.stringify(row)).toBeLessThan(
          0.25 * 128 * 128,
        );
        expect(row.centerDelta, JSON.stringify(row)).toBeLessThanOrEqual(6);
        expect(row.centerMatchesBase, JSON.stringify(row)).toBe(true);
        expect(row.centerRefMatchesBase, JSON.stringify(row)).toBe(true);
      }
    }
    const thin = rows.find((row) => row.op === "ToonOutlinePassNode");
    const thick = rows.find((row) => row.op === "toonOutlinePass");
    expect(thin?.kind).toBe("toon");
    expect(thick?.kind).toBe("toon");
    if (thin?.kind === "toon" && thick?.kind === "toon") {
      expect(thick.rimNative, JSON.stringify({ thin, thick })).toBeGreaterThan(
        thin.rimNative,
      );
      expect(thick.rimRef, JSON.stringify({ thin, thick })).toBeGreaterThan(
        thin.rimRef,
      );
    }
  });
}
