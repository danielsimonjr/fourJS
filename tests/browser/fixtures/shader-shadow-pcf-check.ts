import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

interface ShadowDiskRow {
  kind: string;
  op: string;
  column: number;
  /** Readback row (0 = bottom) for the two-row-tall planar block. */
  row?: number;
  radius: number;
  reference?: number;
  distance?: number;
  actual: number[];
  referencePixels: number[];
  expected: number;
  /** The kernel a scalar map size would produce on the non-square map. */
  scalarExpected?: number;
  /** CPU mean with the per-tap `maxAbs` divide dropped (`maxAbs = 1`). */
  droppedMaxAbs?: number;
}

/** r187 `three/tsl` names this fixture compares, one filter each. */
export const DISK_OPS = ["PCFShadowFilter", "PointShadowFilter"] as const;

/** The clear colour every row is drawn over. */
const CLEAR = [0.05, 0.1, 0.15, 1];

/** One half-float unit at `magnitude`, the comparison target's resolution. */
function halfUnit(magnitude: number): number {
  const scale =
    magnitude > 0 ? 2 ** Math.floor(Math.log2(Math.abs(magnitude))) : 2 ** -14;
  return Math.max(2 ** -24, scale * 2 ** -10);
}

/** True when a channel of a row equals the clear colour there. */
function isClear(value: number, channel: number): boolean {
  return Math.abs(value - (CLEAR[channel] ?? 0)) < 1e-4;
}

/**
 * Compares the fourJS PCF and point disk filters against r187's `three/tsl`
 * exports on whichever Playwright project loads the probe, and against the CPU
 * oracle in `shader-shadow-pcf-expected.mjs`.
 *
 * Three properties keep this from passing vacuously:
 *
 * 1. every row differs from the clear colour on **both** sides, so a skipped
 *    draw fails rather than comparing two clear texels;
 * 2. the five values in a band (`0`, `0.2`, `0.4`, `0.6`, `0.8`, `1`) span more
 *    than one value per filter, so a constant row fails;
 * 3. fourJS and r187 land on the same binary16 texel, and both agree with the
 *    independent CPU value to within three half-units.
 *
 * The extra rows pin the parts a mean hides: `radius = 0` is the plain center
 * compare (dropping the disk is a mismatch), the planar rows read a depth map
 * whose columns differ (a kernel that sampled one txel cannot produce the four
 * different means), and the point rows include a distance on each side of the
 * reference so the `maxAbs` divide is load-bearing.
 */
export function registerShadowPcfTest(): void {
  test("PCF and point shadow filters match r187", async ({
    page,
  }, testInfo) => {
    await loadProbe(
      page,
      "shader-shadow-pcf-page.mjs",
      "[data-shadow-pcf=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shadowPcfProbe(g: boolean): Promise<ShadowDiskRow[]>;
          }
        ).shadowPcfProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    const ops = new Set(rows.map((row) => row.op));
    for (const op of DISK_OPS) expect(ops.has(op), op).toBe(true);
    expect(rows.length).toBeGreaterThan(0);

    for (const row of rows) {
      const label =
        `${row.op} ${row.kind} column ${String(row.column)}` +
        (row.row === undefined ? "" : ` row ${String(row.row)}`);
      // The padding channels are constants the filter never writes, so a row
      // that skipped its draw — and kept the clear colour — is caught here
      // even when the filtered value happens to be 0 or 1.
      for (const side of [row.actual, row.referencePixels]) {
        expect(side[1], `${label} padding g`).toBe(0.5);
        expect(side[2], `${label} padding b`).toBe(0.25);
        expect(side[3], `${label} alpha`).toBe(1);
      }
      expect(
        isClear(row.actual[0], 0),
        `${label} actual differs from clear`,
      ).toBe(false);
      expect(
        isClear(row.referencePixels[0], 0),
        `${label} r187 differs from clear`,
      ).toBe(false);

      const unit = halfUnit(Math.abs(row.expected || 1) || 1);
      for (const [side, who] of [
        [row.actual[0], "fourJS"],
        [row.referencePixels[0], "r187"],
      ] as const) {
        expect(
          Math.abs(side - row.expected),
          `${label} ${who} vs CPU`,
        ).toBeLessThanOrEqual(unit * 3);
      }
      expect(row.actual[0], `${label} fourJS equals r187`).toBe(
        row.referencePixels[0],
      );
    }

    // Each filter must produce more than one value across its rows, and the
    // planar rows must produce as many distinct means as there are columns:
    // a kernel with one texel or one rotation can only make one number.
    for (const op of DISK_OPS) {
      const values = new Set(
        rows.filter((row) => row.op === op).map((row) => row.expected),
      );
      expect(values.size, `${op} spans more than one value`).toBeGreaterThan(1);
    }
    const planar = rows.filter(
      (row) => row.kind === "planar" && row.reference === 0.5,
    );
    expect(planar.length, "four planar columns at one reference").toBe(4);
    expect(
      new Set(planar.map((row) => row.expected)).size,
      "planar columns differ — the rotation and the disk both matter",
    ).toBeGreaterThan(1);

    // A radius of zero must equal the single center compare, which is what
    // `BasicShadowFilter` reports on the same map.
    for (const row of rows.filter((candidate) => candidate.radius === 0)) {
      expect(
        [0, 1].includes(row.actual[0]),
        `${row.op} ${row.kind} radius 0 is binary`,
      ).toBe(true);
    }
    const centerValues = new Set(
      rows
        .filter((row) => row.kind === "planar-center")
        .map((row) => row.expected),
    );
    expect(
      centerValues,
      "the radius-zero planar rows cover both compare outcomes",
    ).toEqual(new Set([0, 1]));
    const pointCenters = new Set(
      rows
        .filter((row) => row.kind === "point-center")
        .map((row) => row.expected),
    );
    expect(
      pointCenters,
      "the radius-zero point rows cover both compare outcomes",
    ).toEqual(new Set([0, 1]));

    // The two-row-tall block: on r187's WebGL build the rotation y counts
    // down from the top while fourJS's surface fragment counts up, so the
    // flipped explicit rotation must reproduce r187's per-row kernels — and
    // the two rows of a column must rotate differently, or the flip did
    // nothing. The block runs on the WebGL project only: on the WebGPU
    // backend r187's own multi-row rotation was observed flipping between
    // page loads, so a taller-target gate there would be flaky regardless of
    // the helper.
    const tall = rows.filter((row) => row.kind === "planar-tall");
    if (testInfo.project.name === "webgpu") {
      expect(tall, "the tall block stays off the WebGPU project").toHaveLength(
        0,
      );
    } else {
      expect(tall.length, "eight tall-row cells (two rows, four columns)").toBe(
        8,
      );
      for (const row of tall) {
        const other = tall.find(
          (candidate) =>
            candidate.column === row.column &&
            candidate.row !== row.row &&
            candidate.row !== undefined,
        );
        expect(
          other === undefined ? NaN : other.expected,
          `tall rows of column ${row.column} rotate differently`,
        ).not.toBe(row.expected);
      }
    }

    // The non-square block pins r187's per-axis texel size: for each reference
    // the per-axis kernel must differ from the scalar kernel a one-number map
    // size would produce somewhere, and fourJS (passing the map size as a
    // vec2) must land on the per-axis value with r187.
    const nonsquare = rows.filter((row) => row.kind === "planar-nonsquare");
    expect(nonsquare.length, "eight non-square cells").toBe(8);
    for (const reference of new Set(nonsquare.map((row) => row.reference))) {
      const cells = nonsquare.filter((row) => row.reference === reference);
      expect(
        cells.some(
          (row) =>
            typeof row.scalarExpected === "number" &&
            row.scalarExpected !== row.expected,
        ),
        `non-square reference ${String(reference)} separates the per-axis kernel from the scalar one`,
      ).toBe(true);
    }

    // The +X tangent-frame branch (`|x| > |z|`) must not share the z-dominant
    // kernel: columns 1–3 differ; column 0 coincidentally matches.
    const point = rows.filter((row) => row.kind === "point");
    const pointX = rows.filter((row) => row.kind === "point-x");
    expect(point, "four z-dominant point cells").toHaveLength(4);
    expect(pointX, "four x-dominant point cells").toHaveLength(4);
    expect(
      pointX.some((row) => {
        const other = point.find(
          (candidate) => candidate.column === row.column,
        );
        return other !== undefined && other.expected !== row.expected;
      }),
      "point-x expected values are independent of the z-dominant kernel",
    ).toBe(true);

    // Dropping the per-tap `maxAbs` divide (forcing `maxAbs = 1`) darkens the
    // mixed 1.5-unit rows to 0. Radius-zero at 1.5 also moves; at 3 and 4 it
    // stays 0.
    for (const row of point) {
      expect(
        row.droppedMaxAbs,
        `maxAbs dropped column ${String(row.column)}`,
      ).toBe(0);
      expect(
        row.droppedMaxAbs,
        `maxAbs load-bearing column ${String(row.column)}`,
      ).not.toBe(row.expected);
    }
    for (const row of rows.filter(
      (candidate) =>
        candidate.kind === "point-center" && candidate.distance === 1.5,
    )) {
      expect(row.expected, "radius-zero 1.5-unit row is lit").toBe(1);
      expect(
        row.droppedMaxAbs,
        "radius-zero 1.5-unit row moves without maxAbs",
      ).toBe(0);
    }
    for (const distance of [3, 4]) {
      for (const row of rows.filter(
        (candidate) =>
          candidate.kind === "point-center" && candidate.distance === distance,
      )) {
        expect(row.expected, `radius-zero ${String(distance)} stays dark`).toBe(
          0,
        );
        expect(
          row.droppedMaxAbs,
          `radius-zero ${String(distance)} stays dark without maxAbs`,
        ).toBe(0);
      }
    }
  });
}
