import { expect, test } from "@playwright/test";
import { loadProbe } from "../fixtures/cube-background-check.js";

interface MatrixRow {
  name: string;
  kind: string;
  itemSize: number;
  count: number;
  form: string;
  instanced: boolean;
  phase: string;
  byteLength?: number;
  requiredBytes?: number;
  version?: number;
  expected: number[];
  actual?: number[];
  reference?: number[];
  referenceStride?: number;
  typeClass?: string;
  nativeArrayType?: string;
  widensTo?: string;
  error?: string;
  referenceError?: string;
}

/**
 * #1398b's credited fixture holds four rows: itemSize 1 and 2, count 2–4, the
 * two 32-bit integer classes, one workgroup of size 1. This matrix is the
 * adversarial half — every itemSize, the narrow integer classes, a count that
 * crosses a 64-invocation workgroup, and the re-upload path — so an
 * implementation that only handles the credited shapes cannot pass it.
 */
test("round-trips every storage-attribute itemSize and typeClass on WebGPU like r187", async ({
  page,
}) => {
  await loadProbe(
    page,
    "storage-attribute-matrix-page.mjs",
    "[data-storage-attribute-matrix='ready']",
  );
  const rows = await page.evaluate(() =>
    (
      window as unknown as {
        storageAttributeMatrixProbe(): Promise<MatrixRow[]>;
      }
    ).storageAttributeMatrixProbe(),
  );

  const label = (row: MatrixRow) =>
    `${row.name} (${row.phase}${row.typeClass ? `, ${row.typeClass}` : ""})`;

  // Every row must have run on both engines: an exception on either side is
  // the failure, not a skip.
  for (const row of rows) {
    expect(row.error, label(row) + " fourJS threw").toBeUndefined();
    expect(row.referenceError, label(row) + " r187 threw").toBeUndefined();
  }

  const engineRows = rows.filter((row) => row.phase === "kernel write");
  const editRows = rows.filter((row) => row.phase === "CPU re-upload");
  expect(engineRows).toHaveLength(17);
  expect(editRows).toHaveLength(13);

  for (const row of engineRows) {
    const at = label(row);
    if (row.kind === "narrow") {
      // r187 widens a narrow class to 32-bit words on upload because WGSL has
      // no 8- or 16-bit storage element type, so the readback is one word per
      // element whatever the packed array's width.
      expect(row.widensTo, at + " recorded widening").toBeTruthy();
      expect(row.reference, at + " r187 matches the oracle").toEqual(
        row.expected,
      );
      expect(row.actual, at + " fourJS readback length").toHaveLength(
        row.expected.length,
      );
      expect(row.actual, at + " fourJS matches the oracle").toEqual(
        row.expected,
      );
      continue;
    }

    const words = row.count * row.itemSize;
    // r187 pads a vec3 storage element to a 16-byte stride, so its readback is
    // count × 4 words with the fourth lane zero; the fixture unpads it and
    // records the stride rather than hiding it.
    if (row.itemSize === 3)
      expect(row.referenceStride, at + " vec3 pad").toBe(4);
    else expect(row.referenceStride, at + " r187 stride").toBe(row.itemSize);
    expect(row.expected, at + " oracle length").toHaveLength(words);
    expect(row.reference, at + " r187 length").toHaveLength(words);
    expect(row.actual, at + " fourJS length").toHaveLength(words);
    expect(row.reference, at + " r187 vs oracle").toEqual(row.expected);
    expect(row.actual, at + " fourJS vs oracle").toEqual(row.expected);
    // The allocation must match the WGSL storage layout the kernel indexes:
    // count × itemSize words, except vec3, whose stride is four words.
    expect(row.byteLength, at + " allocation bytes").toBe(row.requiredBytes);
    // The element index is the last lane of every element, so a lane-order or
    // itemSize mistake cannot pass on equal lengths alone.
    expect(new Set(row.expected).size, at + " non-constant").toBeGreaterThan(1);
  }

  for (const row of editRows) {
    const at = label(row);
    expect(row.version, at + " bumped version").toBe(1);
    expect(row.actual, at + " fourJS vs oracle").toEqual(row.expected);
    expect(row.expected.length, at + " oracle length").toBe(
      row.count * row.itemSize,
    );
  }

  // The 100-element row is one dispatch of two 64-invocation workgroups; it
  // exists so a kernel that only ever dispatches a single workgroup fails here
  // and nowhere else.
  const boundary = engineRows.find((row) => row.name === "float x1 count 100");
  expect(boundary?.count).toBe(100);
  expect(boundary?.actual).toEqual(boundary?.expected);
});
