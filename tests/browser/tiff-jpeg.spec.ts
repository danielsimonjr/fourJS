import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

test("Chromium decodes a shared-table TIFF JPEG strip", async ({ page }) => {
  const buildResult = await build({
    logLevel: "error",
    build: {
      write: false,
      target: "es2022",
      lib: {
        entry: fileURLToPath(
          new URL("fixtures/tiff-jpeg-page.ts", import.meta.url),
        ),
        formats: ["es"],
      },
    },
  });
  const output = Array.isArray(buildResult) ? buildResult[0] : buildResult;
  if (!("output" in output)) throw Error("Missing TIFF fixture bundle.");
  await page.setContent("<body></body>");
  for (const item of output.output)
    if (item.type === "chunk")
      await page.addScriptTag({ type: "module", content: item.code });
  await page.waitForFunction(() => typeof window.readJpegTiff === "function");
  const bytes = Array.from(
    await readFile(
      new URL(
        "../../packages/assets/tests/fixtures/tiff/jpeg.tif",
        import.meta.url,
      ),
    ),
  );
  const samples = await page.evaluate(
    (bytes) => window.readJpegTiff(bytes),
    bytes,
  );
  const expected = [
    [3, 0, 7],
    [58, 131, 102],
    [39, 75, 111],
  ];
  for (let i = 0; i < 3; i++)
    for (let c = 0; c < 3; c++)
      expect(Math.abs(samples[i][c] - expected[i][c])).toBeLessThanOrEqual(2);
});
