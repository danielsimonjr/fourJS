import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

test("HTML labels, panels and sprites match r187 camera projection in Chromium", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const bundle = await build({
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(
          new URL("./fixtures/css-overlay-page.ts", import.meta.url),
        ),
        formats: ["iife"],
        name: "cssOverlay",
      },
    },
  });
  const result = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!("output" in result)) throw Error("Missing CSS overlay fixture");
  await page.setContent("<body></body>");
  for (const chunk of result.output)
    if (chunk.type === "chunk")
      await page.addScriptTag({ content: chunk.code });
  expect(errors).toEqual([]);
  expect(
    Number((await page.locator("body").getAttribute("data-delta")) ?? NaN),
  ).toBeLessThan(0.02);
});
