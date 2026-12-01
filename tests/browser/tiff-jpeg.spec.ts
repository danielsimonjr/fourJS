import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

let code = "";
test.beforeAll(async () => {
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
  for (const item of output.output)
    if (item.type === "chunk") code += item.code;
});
test.beforeEach(async ({ page }) => {
  await page.setContent("<body></body>");
  await page.addScriptTag({ type: "module", content: code });
  await page.waitForFunction(() => typeof window.readJpegTiff === "function");
});
test("Chromium decodes a shared-table TIFF JPEG strip", async ({ page }) => {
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

test("Chromium reconstructs TIFF 6.0 JPEG scans with all sample bytes preserved", async ({
  page,
}) => {
  const dir = new URL(
    "../../packages/assets/tests/fixtures/tiff/",
    import.meta.url,
  );
  const full = await readFile(new URL("old-jpeg-full.tif", dir));
  const end = full.indexOf(Buffer.from([0xff, 0xd9]), 8);
  expect(end).toBeGreaterThan(8);
  const jpeg = Array.from(full.subarray(8, end + 2));
  for (const name of ["full", "tables", "header"]) {
    const file = Array.from(
      await readFile(new URL("old-jpeg-" + name + ".tif", dir)),
    );
    const result = await page.evaluate(
      ({ file, jpeg }) => window.compareTiffJpeg(file, jpeg),
      { file, jpeg },
    );
    expect(result).toEqual({
      width: 16,
      height: name === "header" ? 16 : 8,
      different: 0,
    });
  }
});
