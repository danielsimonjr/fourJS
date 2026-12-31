import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

test("borrows a live WebGL vertex stream for the current compatibility draw only", async ({
  page,
}) => {
  const bundle = await build({
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      target: "es2022",
      lib: {
        entry: fileURLToPath(
          new URL("./fixtures/compat-gl-buffer-page.ts", import.meta.url),
        ),
        name: "compatGlBuffer",
        formats: ["iife"],
      },
    },
  });
  const result = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!("output" in result)) throw Error("Missing borrowed attribute fixture.");
  await page.setContent("<body></body>");
  for (const chunk of result.output)
    if (chunk.type === "chunk")
      await page.addScriptTag({ content: chunk.code });
  const green = [0, 255, 0, 255],
    blue = [0, 0, 255, 255];
  expect(await page.evaluate(() => window.compatWebglBuffer())).toEqual({
    green,
    blue,
    detached: [0, 0, 0, 255],
    red: [255, 0, 0, 255],
    short: true,
    restored: true,
    deleted: true,
    foreign: true,
    recovered: blue,
    cpu: green,
    retained: true,
    error: 0,
  });
});
