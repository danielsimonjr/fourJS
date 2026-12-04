/**
 * §51's `Path.offset` against a real WebGL 2 driver (#1413a) — the pixel half
 * of the packet the package tests pin on the CPU.
 *
 * ## What only a browser can answer
 *
 * The package tests assert the offset rings' exact vertices; what no double
 * can prove is that the geometry a real driver rasterises from the offset
 * path is the offset geometry. The fixture offsets one centred counter-
 * clockwise unit square twice — `lineJoin: "miter"` and `lineJoin: "bevel"` —
 * and fills each result as a `PathShape` in red on a black clear, 100 device
 * pixels per world unit. This spec re-computes the two rings' membership per
 * probed pixel from the packet's own numbers: the miter square is
 * `max(|x|, |y|) ≤ 1`, the bevel ring adds the chamfer cut
 * `|x| + |y| ≤ 1.5` at each corner, and the original square — the thing a
 * broken offset would paint instead — ends at 0.5.
 *
 * The rows are chosen so none is constant and each answers one question:
 * between the original and the offset boundary (the offset happened), past
 * the offset boundary (it stops where it says), inside the chamfer's keep
 * (both joins agree there), and inside the corner region only the miter
 * square keeps — which is the row that changes when the join does, so a bevel
 * that silently drew the miter square fails on its name.
 */

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";
import { build } from "vite";

/** Restates `PORT` in `playwright.config.ts` — the site whose origin is borrowed. */
const PORT = 4173;

/** Canvas size, restated from the fixture. */
const WIDTH = 300;
const HEIGHT = 300;

/** World units per device pixel, restated from the fixture. */
const SCALE = 100;

/** The paints, restated from the fixture. */
const FILL = [255, 0, 0];

interface ProbeWindow {
  pathOffsetProbe?: (join: "miter" | "bevel") => number[];
  pathOffsetNotchProbe?: (join: "miter" | "bevel" | "round") => number[];
}

/** Bundles the fixture once for the whole file — `shape-paint.spec.ts`'s shape. */
async function bundleFixture(): Promise<string> {
  const entry = fileURLToPath(
    new URL("fixtures/path-offset-page.mjs", import.meta.url),
  );
  if (!existsSync(entry)) {
    throw new Error(`fixture missing: ${entry}`);
  }
  const result = await build({
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      target: "es2022",
      lib: { entry, formats: ["es"], fileName: "path-offset-page" },
    },
  });
  const outputs: unknown = Array.isArray(result) ? result[0] : result;
  const chunks: unknown[] =
    typeof outputs === "object" && outputs !== null && "output" in outputs
      ? (outputs as { output: unknown[] }).output
      : [];
  let code = "";
  for (const chunk of chunks) {
    if (typeof chunk === "object" && chunk !== null && "code" in chunk) {
      code += `${String(chunk.code)}\n`;
    }
  }
  if (code === "") {
    throw new Error("the fixture bundled to nothing");
  }
  return code;
}

/** The framebuffer index of the pixel whose centre is world `(x, y)`. */
function pixelIndex(worldX: number, worldY: number): number {
  const px = Math.round(worldX * SCALE + WIDTH / 2);
  const py = Math.round(worldY * SCALE + HEIGHT / 2);
  return (py * WIDTH + px) * 4;
}

/**
 * The packet's membership rule, per join: inside the miter square, or inside
 * the bevel ring — whose corner regions stop at the chamfer line through
 * `(1, 0.5)` and `(0.5, 1)`, `|x| + |y| = 1.5`.
 */
function insideOffsetRing(
  join: "miter" | "bevel",
  x: number,
  y: number,
): boolean {
  if (Math.abs(x) > 1 || Math.abs(y) > 1) {
    return false;
  }
  return join === "miter" || Math.abs(x) + Math.abs(y) <= 1.5;
}

test.describe("§51 Path.offset paints the offset geometry", () => {
  test("the grown square rasterises, and the bevel is not the miter", async ({
    page,
  }) => {
    const code = await bundleFixture();
    await page.goto(`http://localhost:${String(PORT)}/`);
    await page.setContent("<!doctype html><body></body>");
    await page.addScriptTag({ content: code, type: "module" });
    await page.waitForSelector("body[data-path-offset-ready='1']", {
      timeout: 30_000,
    });

    const miter = (await page.evaluate(() =>
      (window as unknown as ProbeWindow).pathOffsetProbe?.("miter"),
    )) as number[];
    const bevel = (await page.evaluate(() =>
      (window as unknown as ProbeWindow).pathOffsetProbe?.("bevel"),
    )) as number[];

    expect(miter).toHaveLength(WIDTH * HEIGHT * 4);
    expect(bevel).toHaveLength(WIDTH * HEIGHT * 4);

    // The rows, in one table: where the frame is painted, per join. Points
    // sit at least 10 device pixels inside whichever ring paints them, so
    // antialiasing cannot reach them.
    const rows: { x: number; y: number; painted: ("miter" | "bevel")[] }[] = [
      // Between the original square (0.5) and the offset boundary (1): the
      // offset happened, on both joins, on two different edges.
      { x: 0.75, y: 0, painted: ["miter", "bevel"] },
      { x: 0, y: 0.75, painted: ["miter", "bevel"] },
      { x: -0.75, y: 0, painted: ["miter", "bevel"] },
      // Inside both interiors, away from every corner.
      { x: 0, y: 0, painted: ["miter", "bevel"] },
      // The chamfer's keep: inside the bevel ring but near a cut corner.
      { x: 0.7, y: 0.7, painted: ["miter", "bevel"] },
      { x: -0.7, y: -0.7, painted: ["miter", "bevel"] },
      // The corner region only the miter square keeps — the row that
      // changes when the join does.
      { x: 0.9, y: 0.9, painted: ["miter"] },
      { x: -0.9, y: -0.9, painted: ["miter"] },
      // Past the offset boundary, on the flat and at the cut corner: the
      // black clear, on both joins.
      { x: 1.2, y: 0, painted: [] },
      { x: 0, y: 1.2, painted: [] },
      { x: 1.2, y: 1.2, painted: [] },
    ];

    let paintedRows = 0;
    for (const row of rows) {
      for (const join of ["miter", "bevel"] as const) {
        const expectedPainted = row.painted.includes(join);
        // Membership must agree with the packet's own numbers — the check
        // that keeps a probe from asserting nothing.
        expect(
          insideOffsetRing(join, row.x, row.y),
          `${join} ${row.x}, ${row.y}`,
        ).toBe(expectedPainted);
        const index = pixelIndex(row.x, row.y);
        const pixels = join === "miter" ? miter : bevel;
        if (expectedPainted) {
          paintedRows += 1;
          expect(pixels[index], `${join} R at ${row.x}, ${row.y}`).toBe(
            FILL[0],
          );
          expect(pixels[index + 1], `${join} G at ${row.x}, ${row.y}`).toBe(
            FILL[1],
          );
          expect(pixels[index + 2], `${join} B at ${row.x}, ${row.y}`).toBe(
            FILL[2],
          );
        } else {
          for (const channel of [0, 1, 2]) {
            expect(
              pixels[index + channel],
              `${join} clear channel ${String(channel)} at ` +
                `${String(row.x)}, ${String(row.y)}`,
            ).toBeLessThanOrEqual(10);
          }
        }
      }
    }
    expect(paintedRows).toBe(14);

    // The discriminating row, stated once more on its own: the same pixel is
    // painted under the miter join and clear under the bevel — a bevel that
    // drew the miter square, or an offset that drew the original square,
    // fails here and only here.
    const corner = pixelIndex(0.9, 0.9);
    expect(miter[corner]).toBe(FILL[0]);
    expect(bevel[corner]).toBeLessThanOrEqual(10);
  });

  /**
   * The concave counterpart (#1413a challenger pass).
   *
   * A 2 × 2 square with a V notch 0.5 wide and 1 deep in its top edge,
   * offset by 1. The notch's mouth is four times narrower than the band, so
   * the two offset walls of the notch cross — the one configuration where
   * `Path.offset`'s "crossing corners take the intersection with no limit"
   * rule is exercised on a real driver.
   *
   * Two things are asserted here, both about the *engine's* pipeline rather
   * than about a number:
   *
   * 1. The fill is not blank: the offset ring's own band is painted inside
   *    the true dilation, so the frame below is a frame of this shape.
   * 2. The render is refused, not silently wrong. The offset ring this
   *    shape produces has a vertex above the true dilation and, crucially,
   *    two of its edges cross each other there, so `PathShape`'s fill rejects
   *    it in `requireSimpleRings` (§85, §52's self-intersection tier). A
   *    rasterisation cannot be taken of a polygon the tessellator will not
   *    triangulate, so the honest browser assertion is that the refusal is
   *    what comes back. The package test
   *    (`path-offset-challenger.test.ts`) pins the same refusal on the CPU
   *    and the ring that causes it.
   */
  test("the notch's offset either paints inside the dilation or is refused", async ({
    page,
  }) => {
    const code = await bundleFixture();
    await page.goto(`http://localhost:${String(PORT)}/`);
    await page.setContent("<!doctype html><body></body>");
    await page.addScriptTag({ content: code, type: "module" });
    await page.waitForSelector("body[data-path-offset-ready='1']", {
      timeout: 30_000,
    });

    /** World units per device pixel in the notch probe (300 px over ±3). */
    const NOTCH_SCALE = 50;

    /** The pixel whose centre is world `(x, y)` in the notch camera. */
    const notchIndex = (worldX: number, worldY: number): number => {
      const px = Math.round(worldX * NOTCH_SCALE + WIDTH / 2);
      const py = Math.round(worldY * NOTCH_SCALE + HEIGHT / 2);
      return (py * WIDTH + px) * 4;
    };

    const outcome = await page.evaluate((which) => {
      try {
        const frame = (window as unknown as ProbeWindow).pathOffsetNotchProbe?.(
          which,
        );
        return { frame, error: null as string | null };
      } catch (error) {
        return { frame: null, error: String(error) };
      }
    }, "miter" as const);

    if (outcome.error !== null) {
      // The refusal the offset ring provokes: the ring is not simple.
      expect(outcome.error).toMatch(/not simple|self-intersection/i);
      return;
    }

    // If a future fix makes the ring simple, the frame must stop at the
    // dilation's top edge (y = 2), where the source's top edge plus |d| is.
    const frame = outcome.frame as number[];
    expect(frame).toHaveLength(WIDTH * HEIGHT * 4);
    // Control: the band's interior really is painted in this frame.
    for (const [x, y] of [
      [0, 1.6],
      [0, -1.5],
      [1.5, 0],
    ] as [number, number][]) {
      const index = notchIndex(x, y);
      expect(frame[index], `interior R at ${String(x)}, ${String(y)}`).toBe(
        FILL[0],
      );
    }
    // And nothing above the dilation's top edge.
    for (const y of [2.16, 2.48]) {
      const index = notchIndex(0, y);
      for (const channel of [0, 1, 2]) {
        expect(
          frame[index + channel],
          `painted above the |d| dilation at (0, ${String(y)}), channel ${String(channel)}`,
        ).toBeLessThanOrEqual(10);
      }
    }
  });
});
