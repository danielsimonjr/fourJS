import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

test("scene positions pan a real Web Audio source to the left and right", async ({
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
          new URL("fixtures/spatial-audio-page.ts", import.meta.url),
        ),
        formats: ["es"],
      },
    },
  });
  const output = Array.isArray(result) ? result[0] : result;
  if (!("output" in output)) throw new Error("Missing spatial audio fixture");
  await page.goto("http://localhost:4173/");
  await page.addScriptTag({
    type: "module",
    content: output.output
      .filter((chunk) => chunk.type === "chunk")
      .map((chunk) => chunk.code)
      .join("\n"),
  });
  await page.waitForFunction(
    () => typeof window.spatialAudioSides === "function",
  );
  const [left, right] = await page.evaluate(() => window.spatialAudioSides());
  expect(left[0]).toBeGreaterThan(1);
  expect(left[1]).toBeLessThan(left[0] * 0.001);
  expect(right[1]).toBeGreaterThan(1);
  expect(right[0]).toBeLessThan(right[1] * 0.001);
});
