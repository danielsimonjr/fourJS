import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";
test("loads image sources, refreshes texture pixels and routes offline audio", async ({
  page,
}) => {
  const result = await build({
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      target: "es2022",
      lib: {
        entry: fileURLToPath(
          new URL("fixtures/compat-media-page.ts", import.meta.url),
        ),
        formats: ["es"],
      },
    },
  });
  const output = Array.isArray(result) ? result[0] : result;
  if (!("output" in output)) throw new Error("Missing media fixture");
  await page.goto("http://localhost:4173/");
  await page.addScriptTag({
    type: "module",
    content: output.output
      .filter((chunk) => chunk.type === "chunk")
      .map((chunk) => chunk.code)
      .join("\n"),
  });
  await page.waitForFunction(
    () => typeof window.compatibilityMedia?.sampleMaps === "function",
  );
  const maps = await page.evaluate(() =>
    window.compatibilityMedia.sampleMaps(),
  );
  expect(maps.slice(0, 4)).toEqual(Array(4).fill([255, 0, 0, 255]));
  expect(maps.length).toBeGreaterThanOrEqual(5);
  for (const pixel of maps.slice(4)) expect(pixel).toEqual([0, 255, 0, 255]);
  const audio = await page.evaluate(() => window.compatibilityMedia.mix());
  expect(audio.defaultPanningModel).toBe("HRTF");
  expect(audio.bins).toBe(128);
  expect(audio.samples).toEqual([0.25, 0.25]);
  expect(audio.x).toBeCloseTo(1);
});
