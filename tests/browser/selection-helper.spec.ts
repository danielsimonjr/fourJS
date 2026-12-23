import { fileURLToPath } from "node:url";
import { test, expect } from "@playwright/test";
import { build } from "vite";

test("drag marquee matches r187 and selects a projected node on an offset canvas", async ({
  page,
}) => {
  const bundle = await build({
    logLevel: "error",
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(
          new URL("./fixtures/selection-helper-page.ts", import.meta.url),
        ),
        formats: ["iife"],
        name: "selection",
      },
    },
  });
  const output = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!("output" in output)) throw Error("Missing selection fixture");
  await page.setContent("<body></body>");
  for (const chunk of output.output)
    if (chunk.type === "chunk")
      await page.addScriptTag({ content: chunk.code });
  await page.mouse.move(240, 170);
  await page.mouse.down();
  for (const [x, y] of [
    [230, 160],
    [260, 180],
    [170, 110],
  ]) {
    await page.mouse.move(x, y);
    const styles = await page.locator(".native").evaluateAll((nodes) =>
      nodes.map((node) => {
        const s = (node as HTMLElement).style;
        return [s.left, s.top, s.width, s.height, s.display, s.pointerEvents];
      }),
    );
    expect(styles).toHaveLength(1);
    expect(styles[0]).toEqual(
      await page.evaluate(() =>
        (
          window as unknown as { referenceMarquee(): string[] }
        ).referenceMarquee(),
      ),
    );
  }
  await page.mouse.up();
  await expect(page.locator("body")).toHaveAttribute("data-hits", "1");
  await expect(page.locator(".native")).toHaveCount(0);
  await page.mouse.move(110, 90);
  await page.mouse.down();
  await page.mouse.move(130, 105);
  await page.mouse.up();
  await expect(page.locator("body")).toHaveAttribute("data-hits", "0");
  await page.mouse.down();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.mouse.down();
  await expect(page.locator(".native")).toHaveCount(0);
  await page.mouse.up();
});
