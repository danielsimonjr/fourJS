import { expect, test } from "@playwright/test";
import { loadProbe } from "../fixtures/cube-background-check.js";

interface StorageSwatch {
  type: string;
  phase: string;
  actual: number[];
  reference: number[];
  expected: number[];
}

test("preserves integer words in GPU storage reads, reductions and searches like r187", async ({
  page,
}) => {
  await loadProbe(
    page,
    "integer-storage-page.mjs",
    "[data-integer-storage='ready']",
  );
  const rows = await page.evaluate(() =>
    (
      window as unknown as { probeIntegerStorage(): Promise<StorageSwatch[]> }
    ).probeIntegerStorage(),
  );
  expect(rows).toHaveLength(32);
  for (const { type, phase, actual, reference, expected } of rows) {
    expect(reference, type + " r187 " + phase).toEqual(expected);
    expect(actual, type + " native " + phase).toEqual(expected);
  }
});
