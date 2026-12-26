import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

test("native text matches four HarfBuzz scripts and bidi font fallback in Chromium", async ({
  page,
}) => {
  const result = await build({
    logLevel: "error",
    build: {
      write: false,
      target: "es2022",
      lib: {
        entry: fileURLToPath(
          new URL("fixtures/native-shaping-page.ts", import.meta.url),
        ),
        formats: ["iife"],
        name: "nativeShapingProbe",
      },
    },
  });
  const output = Array.isArray(result) ? result[0] : result;
  if (!("output" in output)) throw new Error("Missing shaping fixture bundle");
  const script = output.output.find(
    (chunk) => chunk.type === "chunk" && chunk.isEntry,
  );
  if (script?.type !== "chunk") throw new Error("Missing shaping entry");
  // Serve only the probe and its two pinned fonts, with WebAssembly unavailable.
  const origin = "https://native-shaping.test";
  await page.route(origin + "/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><body></body>",
    }),
  );
  for (const name of ["NotoSans-Regular.ttf", "NotoSansArabic-Regular.ttf"]) {
    await page.route(origin + "/" + name, (route) =>
      route.fulfill({
        path: fileURLToPath(
          new URL("../fixtures/fonts/" + name, import.meta.url),
        ),
      }),
    );
  }
  await page.addInitScript(() => {
    Object.defineProperty(window, "WebAssembly", { value: undefined });
  });
  await page.goto(origin + "/");
  await page.addScriptTag({ content: script.code });
  // Recorded in packages/text/tests/harfbuzz-reference.test.ts. Each tuple
  // carries glyph, UTF-16 cluster, X/Y advances and X/Y positioning offsets.
  expect(await page.evaluate(() => window.probeNativeShaping())).toEqual({
    latin: [[1654, 0, 946, 0, 0, 0]],
    greek: [
      [376, 0, 623, 0, 0, 0],
      [382, 2, 613, 0, 0, 0],
    ],
    cyrillic: [
      [430, 0, 854, 0, 0, 0],
      [464, 1, 643, 0, 0, 0],
      [463, 2, 490, 0, 0, 0],
      [469, 3, 637, 0, 0, 0],
      [484, 4, 594, 0, 0, 0],
    ],
    arabic: [
      [102, 0, 269, 0, 0, 0],
      [609, 0, 0, 0, -35, -191],
      [1085, 2, 850, 0, 0, 0],
      [1228, 2, 0, 0, 301, -126],
      [771, 4, 562, 0, 0, 0],
      [609, 4, 0, 0, 139, 0],
    ],
    // Logical order, preserving the selected fallback font index.
    fallback: [
      [1083, 0, 1],
      [705, 1, 1],
      [770, 3, 1],
    ],
    visual: [0, 1, 5, 3, 2, 6, 7],
  });
});
