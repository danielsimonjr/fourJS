import { expect, test } from "@playwright/test";
import { loadProbe } from "../fixtures/cube-background-check.js";

interface StorageAttributeRow {
  kind: string;
  instanced: boolean;
  form: string;
  phase: string;
  count: number;
  itemSize: number;
  actual: number[];
  reference: number[];
  expected: number[];
}

test("round-trips float and int storage attributes on WebGPU like r187", async ({
  page,
}) => {
  await loadProbe(
    page,
    "storage-attribute-page.mjs",
    "[data-storage-attribute='ready']",
  );
  const rows = await page.evaluate(() =>
    (
      window as unknown as {
        storageAttributeProbe(): Promise<StorageAttributeRow[]>;
      }
    ).storageAttributeProbe(),
  );

  // Both classes, both numeric kinds and both constructor forms, each in both
  // directions (kernel write, then CPU re-upload followed by the same kernel).
  // A row's two phases run back to back.
  const shapes = rows.map((row) => [row.kind, row.instanced, row.form]);
  expect(shapes).toEqual([
    ["float", false, "count"],
    ["float", false, "count"],
    ["int", false, "typed"],
    ["int", false, "typed"],
    ["float", true, "count"],
    ["float", true, "count"],
    ["int", true, "typed"],
    ["int", true, "typed"],
  ]);
  expect(rows.filter((row) => row.phase === "kernel write")).toHaveLength(4);
  expect(rows.filter((row) => row.phase === "CPU re-upload")).toHaveLength(4);

  for (const row of rows) {
    const words = row.count * row.itemSize;
    // Word counts distinguish the rows: an itemSize or count mistake cannot
    // hide behind a same-length comparison.
    expect(row.actual, JSON.stringify(row)).toHaveLength(words);
    expect(row.reference, JSON.stringify(row)).toHaveLength(words);
    expect(row.expected, JSON.stringify(row)).toHaveLength(words);
    // Exact equality: the float rows stay on dyadic rationals and the int
    // rows stay inside the i32 range, so both kernels have one right answer.
    expect(row.reference, JSON.stringify(row)).toEqual(row.expected);
    expect(row.actual, JSON.stringify(row)).toEqual(row.expected);
    // Non-constant rows: element i carries the element index, so a row of
    // identical words (or all zeros from a skipped dispatch) cannot pass.
    expect(new Set(row.expected).size).toBeGreaterThan(1);
  }
});
