/**
 * §78's loader against a real WebGL 2 driver (A-19's closing packet,
 * 2026-08-29) — the pixel half of the glTF tier.
 *
 * ## What only a browser can answer
 *
 * The unit and integration suites prove the parse, the assembly, and the
 * recorded draw. What no double can prove is that the **committed fixture
 * files** — bytes on disk, loaded through the injected `FetchLike`, decoded
 * by explicit little-endian arithmetic, assembled into a `StandardMaterial`
 * mesh — rasterise as the picture their author meant on the same
 * ANGLE/SwiftShader stack as every other gate here.
 *
 * ## Why there is no golden
 *
 * The `chromium` project's rule (§92): every assertion is a threshold
 * measurement, never a pixel match. The fixture is an emissive orange unit
 * quad at node translation (0.5, 0.25): orange must fill the quad's own
 * world rectangle and be absent from an equal rectangle beside it — a blank
 * canvas, a missing buffer, an unapplied node transform, and a dropped
 * material each fail at least one of the two counts.
 */

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";
import { build } from "vite";
import { loadProbe } from "./fixtures/cube-background-check.js";

/** Restates `PORT` in `playwright.config.ts` — the site whose origin is borrowed. */
const PORT = 4173;

/** Canvas size, restated from the fixture (a gate checks a page from outside). */
const WIDTH = 320;
const HEIGHT = 240;

/** The scene's world extents, restated from the fixture. */
const VIEW_WIDTH = 8;
const VIEW_HEIGHT = 6;

/** Device pixels per world unit, both axes (320/8 = 240/6 = 40). */
const SCALE = WIDTH / VIEW_WIDTH;

function pixelX(worldX: number): number {
  return Math.round((worldX + VIEW_WIDTH / 2) * SCALE);
}

function pixelY(worldY: number): number {
  return Math.round((worldY + VIEW_HEIGHT / 2) * SCALE);
}

/**
 * The two probe rectangles, in world units. The quad is a unit square whose
 * node sits at (0.5, 0.25), so it covers x ∈ [0, 1] × y ∈ [−0.25, 0.75];
 * IN sits 0.15 inside every edge, OUT is the same-size rectangle two units
 * to the left, which nothing in the scene reaches.
 */
const IN = { x0: 0.15, x1: 0.85, y0: -0.1, y1: 0.6 };
const OUT = { x0: -1.85, x1: -1.15, y0: -0.1, y1: 0.6 };

interface Probe {
  readonly pixels: number[];
  readonly drawCalls: number;
}

/** Bundles the fixture once for the whole file — `clipping.spec.ts`'s shape. */
async function bundleFixture(): Promise<string> {
  const entry = fileURLToPath(
    new URL("fixtures/gltf-page.ts", import.meta.url),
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
      lib: { entry, formats: ["es"], fileName: "gltf-page" },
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

/** The committed fixture files, base64, read on the Node side. */
function fixtureFiles(): Record<string, string> {
  const directory = fileURLToPath(
    new URL("../fixtures/gltf/", import.meta.url),
  );
  const files: Record<string, string> = {};
  for (const name of ["quad.gltf", "quad.bin"]) {
    files[name] = readFileSync(`${directory}${name}`).toString("base64");
  }
  return files;
}

/** Whether a pixel is the fixture's emissive orange rather than the clear. */
function isOrange(pixels: readonly number[], index: number): boolean {
  return pixels[index] > 120 && pixels[index + 2] < 120;
}

/** Orange pixels inside a world-space rectangle. */
function orangeIn(
  pixels: readonly number[],
  rect: { x0: number; x1: number; y0: number; y1: number },
): number {
  let count = 0;
  for (let y = pixelY(rect.y0); y < pixelY(rect.y1); y += 1) {
    for (let x = pixelX(rect.x0); x < pixelX(rect.x1); x += 1) {
      if (isOrange(pixels, (y * WIDTH + x) * 4)) {
        count += 1;
      }
    }
  }
  return count;
}

/** A probe rectangle's own area, in device pixels. */
function areaOf(rect: {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}): number {
  return (
    (pixelX(rect.x1) - pixelX(rect.x0)) * (pixelY(rect.y1) - pixelY(rect.y0))
  );
}

test.describe("§78: the committed glTF fixture renders on a real driver", () => {
  test("quad.gltf + quad.bin load, assemble, and draw where authored", async ({
    page,
  }) => {
    const code = await bundleFixture();
    // The first site's server supplies an `http:` origin; the page itself is
    // replaced, so nothing of that example is under test here.
    await page.goto(`http://localhost:${String(PORT)}/`);
    await page.setContent("<!doctype html><body></body>");
    await page.addScriptTag({ content: code, type: "module" });
    await page.waitForSelector("body[data-gltf-ready='1']", {
      timeout: 30_000,
    });

    const probe = (await page.evaluate(
      (files) => window.fourGltfProbe?.(files),
      fixtureFiles(),
    )) as Probe;

    expect(probe.drawCalls).toBe(1);
    expect(probe.pixels).toHaveLength(WIDTH * HEIGHT * 4);

    const inside = orangeIn(probe.pixels, IN);
    const outside = orangeIn(probe.pixels, OUT);
    console.log(
      `gltf: quad region ${String(inside)} of ${String(areaOf(IN))} orange ` +
        `pixels; empty region ${String(outside)} of ${String(areaOf(OUT))}`,
    );

    // The loaded quad fills its own rectangle and nothing else's — a missing
    // buffer, transform, or material fails at least one count.
    expect(inside).toBeGreaterThan(areaOf(IN) * 0.9);
    expect(outside).toBeLessThan(areaOf(OUT) * 0.02);
  });
});

for (const [extension, suffix] of [
  ["EXT_texture_webp", "webp"],
  ["EXT_texture_avif", "avif"],
] as const) {
  test(
    extension + " emissive image samples green on a native WebGL quad",
    async ({ page }) => {
      const files = fixtureFiles();
      const doc = JSON.parse(
        Buffer.from(files["quad.gltf"], "base64").toString("utf8"),
      );
      doc.images = [{ uri: "green." + suffix }];
      doc.textures = [{ extensions: { [extension]: { source: 0 } } }];
      doc.extensionsRequired = [extension];
      doc.extensionsUsed = [extension];
      doc.materials[0].emissiveFactor = [1, 1, 1];
      doc.materials[0].emissiveTexture = { index: 0 };
      files["quad.gltf"] = Buffer.from(JSON.stringify(doc)).toString("base64");
      files["green." + suffix] = readFileSync(
        new URL("../fixtures/gltf/raster/green." + suffix, import.meta.url),
      ).toString("base64");
      await page.goto("http://localhost:" + String(PORT) + "/");
      await page.setContent("<body></body>");
      await page.addScriptTag({
        type: "module",
        content: await bundleFixture(),
      });
      await page.waitForSelector("body[data-gltf-ready='1']");
      const sample = await page.evaluate(async (files) => {
        const result = await window.fourGltfProbe!(files);
        // (0.5, 0.25) projects to the interior at (180, 130).
        const offset = (130 * 320 + 180) * 4;
        return result.pixels.slice(offset, offset + 3);
      }, files);
      expect(sample[1]).toBeGreaterThan(220);
      expect(Math.max(sample[0], sample[2])).toBeLessThan(30);
    },
  );
}

test("matches r187 asynchronous material and texture hooks on shared mesh resources", async ({
  page,
}) => {
  await loadProbe(
    page,
    "gltf-extension-writers.mjs",
    "[data-resource-hooks='ready']",
  );
  const { expected, actual } = JSON.parse(
    await page.locator("body").innerText(),
  ) as { expected: unknown; actual: unknown };
  expect(expected).toMatchObject({
    calls: ["material", "mesh", "texture"],
    refs: [0, 0],
    used: ["VENDOR_mesh", "VENDOR_pixels", "VENDOR_surface"],
  });
  expect(actual).toEqual(expected);
});

test("matches r187's embedded image dimensions and colors at the glTF texture size limit", async ({
  page,
}) => {
  await loadProbe(
    page,
    "gltf-image-size.mjs",
    "[data-gltf-image-size='ready']",
  );
  const { expected, actual, converted, convertedReference } = JSON.parse(
    await page.locator("body").innerText(),
  ) as {
    expected: unknown;
    actual: unknown;
    converted: unknown;
    convertedReference: unknown;
  };
  expect(expected).toMatchObject({ width: 4, height: 2 });
  expect(actual).toEqual(expected);
  const row = [255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255, 255];
  expect(convertedReference).toEqual({
    calls: [[true, 4]],
    image: { width: 4, height: 4, pixels: [...row, ...row, ...row, ...row] },
    offset: [0.25, 0],
    scale: [2, 1],
    rotation: 0,
    sampler: [9728, 9728, 10497, 33648],
  });
  expect(converted).toEqual(convertedReference);
});

test("matches r187 USDZ texture transforms and compressed archive pixels", async ({
  page,
}) => {
  await loadProbe(page, "usdz-quick-look.mjs", "[data-quick-look='ready']");
  const {
    expected,
    actual,
    compressed,
    referenceCompressed,
    calls,
    referenceCalls,
    disposed,
  } = JSON.parse(await page.locator("body").innerText()) as {
    expected: number[][];
    actual: number[][];
    compressed: unknown;
    referenceCompressed: unknown;
    calls: unknown;
    referenceCalls: unknown;
    disposed: boolean[];
  };
  const blue = [0, 0, 255, 255],
    red = [255, 0, 0, 255];
  expect(referenceCompressed).toEqual({
    imageCount: 1,
    width: 2,
    height: 4,
    pixels: [
      ...blue,
      ...blue,
      ...blue,
      ...blue,
      ...red,
      ...red,
      ...red,
      ...red,
    ],
    transform: [2, 1, 0, 0.25, -0.25],
    sampling: ["sRGB", "repeat", "mirror"],
  });
  expect(compressed).toEqual(referenceCompressed);
  expect(referenceCalls).toEqual([true]);
  expect(calls).toEqual([[true, 4]]);
  expect(disposed).toEqual([false, false, false]);
  expect(expected).toHaveLength(4);
  expect(expected[0]).not.toEqual(expected[1]);
  actual.forEach((transform, i) =>
    transform.forEach((v, j) => expect(v).toBeCloseTo(expected[i][j], 5)),
  );
});
