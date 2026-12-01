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
  const frames = JSON.parse(
    (await page.locator("body").getAttribute("data-ownership"))!,
  );
  expect(frames[0].hits).toEqual(["p", "a", "b"]);
  expect(frames[1].hits).toEqual(["a", "b", "p"]);
  expect(frames[2].hosts).toEqual(["panels", "panels", "labels"]);
  expect(frames[3].hosts).toEqual(["labels", "labels", "labels"]);
  expect(frames[4]).toEqual(frames[3]);
  expect(frames[5]).toEqual(frames[3]);
  expect(
    Number((await page.locator("body").getAttribute("data-delta")) ?? NaN),
  ).toBeLessThan(0.02);
});

test("live DOM projection and textured pointer and XR hits match r187", async ({
  page,
}) => {
  const bundle = await build({
    logLevel: "error",
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(
          new URL("./fixtures/mesh-interactions-page.mjs", import.meta.url),
        ),
        formats: ["iife"],
        name: "meshInteractions",
      },
    },
  });
  const output = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!("output" in output)) throw Error("Missing mesh interaction fixture");
  await page.setContent("<body></body>");
  for (const chunk of output.output)
    if (chunk.type === "chunk")
      await page.addScriptTag({ content: chunk.code });

  expect(
    Number(await page.locator("body").getAttribute("data-delta")),
  ).toBeLessThan(1e-5);
  await page.mouse.click(140, 100);
  await expect(page.locator("body")).toHaveAttribute("data-clicked", "yes");
  await page.mouse.click(155, 85);
  const [native, reference] = await page.evaluate(() =>
    (
      window as unknown as { runHits(): [string, number, number][][] }
    ).runHits(),
  );
  expect(native.map(([type]) => type)).toEqual([
    "pointermove",
    "mousemove",
    "pointerdown",
    "mousedown",
    "pointerup",
    "mouseup",
    "click",
    "mousemove",
    "mousedown",
    "mouseup",
    "click",
  ]);
  expect(reference).toHaveLength(native.length);
  for (let i = 0; i < native.length; i++) {
    expect(native[i][0]).toBe(reference[i][0]);
    expect(native[i][1]).toBeCloseTo(reference[i][1]);
    expect(native[i][2]).toBeCloseTo(reference[i][2]);
  }
});
