/**
 * §51's fill rules on a **crossing** contour against a real WebGL 2 driver
 * (#1413b) — the pixel half of the packet the package test pins on the CPU.
 *
 * ## What only a browser can answer
 *
 * The package test asserts the pentagram's areas and the bowtie's lobes on the
 * CPU. What a double cannot show is that the geometry a real driver rasterises
 * carries the **centre pentagon as a hole under even-odd** and fills it under
 * nonzero. The page fills one pentagram, drawn as a single self-crossing
 * contour, in red on a black clear at 100 device pixels per unit.
 *
 * The rows are chosen so none is constant and each answers one question:
 *
 * - the centre pixel `(0, 0)` — painted under nonzero, clear under even-odd,
 *   which is the one picture that separates the rules on one contour;
 * - a point in a star tip `(0, 0.85)` — painted under **both**, because the
 *   points wind once;
 * - a point in the gap between two tips `(0.6, 0.55)` — clear under **both**,
 *   because it is outside the star entirely.
 *
 * The bowtie's probe is the plan's correcting fixture: both lobes `(0.5, 0.8)`
 * and `(0.5, 0.2)` are painted under **both** rules — the plan's original
 * "empty under even-odd" sentence is geometrically wrong — and the concave
 * waists `(0.2, 0.5)` and `(0.8, 0.5)` beside the crossing are clear under
 * both.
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

/** The paint, restated from the fixture. */
const FILL = [255, 0, 0];

interface ProbeWindow {
  pathBowtieProbe?: (rule: "nonzero" | "even-odd") => number[];
  pathBowtieLobeProbe?: (rule: "nonzero" | "even-odd") => number[];
}

/** Bundles the fixture once for the whole file — `path-offset.spec.ts`'s shape. */
async function bundleFixture(): Promise<string> {
  const entry = fileURLToPath(
    new URL("fixtures/path-bowtie-page.mjs", import.meta.url),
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
      lib: { entry, formats: ["es"], fileName: "path-bowtie-page" },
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

/** Asserts a pixel is painted in the fill, or is the black clear. */
function expectPixel(
  pixels: readonly number[],
  x: number,
  y: number,
  painted: boolean,
  label: string,
): void {
  const index = pixelIndex(x, y);
  if (painted) {
    expect(pixels[index], `${label} R at ${x}, ${y}`).toBe(FILL[0]);
    expect(pixels[index + 1], `${label} G at ${x}, ${y}`).toBe(FILL[1]);
    expect(pixels[index + 2], `${label} B at ${x}, ${y}`).toBe(FILL[2]);
  } else {
    for (const channel of [0, 1, 2]) {
      expect(
        pixels[index + channel],
        `${label} clear channel ${String(channel)} at ${x}, ${y}`,
      ).toBeLessThanOrEqual(10);
    }
  }
}

test.describe("§51 fill rules paint a crossing contour", () => {
  test("the pentagram's centre is filled under nonzero and clear under even-odd", async ({
    page,
  }) => {
    const code = await bundleFixture();
    await page.goto(`http://localhost:${String(PORT)}/`);
    await page.setContent("<!doctype html><body></body>");
    await page.addScriptTag({ content: code, type: "module" });
    await page.waitForSelector("body[data-path-bowtie-ready='1']", {
      timeout: 30_000,
    });

    const nonzero = (await page.evaluate(() =>
      (window as unknown as ProbeWindow).pathBowtieProbe?.("nonzero"),
    )) as number[];
    const evenOdd = (await page.evaluate(() =>
      (window as unknown as ProbeWindow).pathBowtieProbe?.("even-odd"),
    )) as number[];

    expect(nonzero).toHaveLength(WIDTH * HEIGHT * 4);
    expect(evenOdd).toHaveLength(WIDTH * HEIGHT * 4);

    // The discriminating row: the centre pentagon, painted by nonzero and cut
    // out by even-odd. Only a real fill-rule implementation gets both.
    expectPixel(nonzero, 0, 0, true, "nonzero centre");
    expectPixel(evenOdd, 0, 0, false, "even-odd centre");
    // A star tip is painted by both: its winding is 1, which both rules accept.
    expectPixel(nonzero, 0, 0.85, true, "nonzero tip");
    expectPixel(evenOdd, 0, 0.85, true, "even-odd tip");
    // Outside the star, both clear.
    expectPixel(nonzero, 0.6, 0.55, false, "nonzero gap");
    expectPixel(evenOdd, 0.6, 0.55, false, "even-odd gap");
  });

  test("the bowtie's two lobes are painted under either rule", async ({
    page,
  }) => {
    const code = await bundleFixture();
    await page.goto(`http://localhost:${String(PORT)}/`);
    await page.setContent("<!doctype html><body></body>");
    await page.addScriptTag({ content: code, type: "module" });
    await page.waitForSelector("body[data-path-bowtie-ready='1']", {
      timeout: 30_000,
    });

    const frames: Record<"nonzero" | "even-odd", number[]> = {
      nonzero: (await page.evaluate(() =>
        (window as unknown as ProbeWindow).pathBowtieLobeProbe?.("nonzero"),
      )) as number[],
      "even-odd": (await page.evaluate(() =>
        (window as unknown as ProbeWindow).pathBowtieLobeProbe?.("even-odd"),
      )) as number[],
    };

    for (const rule of ["nonzero", "even-odd"] as const) {
      const frame = frames[rule];
      expect(frame).toHaveLength(WIDTH * HEIGHT * 4);
      // Both lobes — the plan's wrong sentence says the even-odd one is empty.
      expectPixel(frame, 0.5, 0.8, true, `${rule} upper lobe`);
      expectPixel(frame, 0.5, 0.2, true, `${rule} lower lobe`);
      // The concave waists beside the crossing, outside the fill under both.
      expectPixel(frame, 0.2, 0.5, false, `${rule} left waist`);
      expectPixel(frame, 0.8, 0.5, false, `${rule} right waist`);
    }
  });
});
