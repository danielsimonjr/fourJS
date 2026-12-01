import { expect, test } from "@playwright/test";
import { loadProbe } from "./fixtures/cube-background-check.js";

test("ASCII scanline glyphs, colors and opacity match r187 in Chromium", async ({
  page,
}) => {
  await loadProbe(page, "ascii-scanline-page.mjs", "[data-ascii=ready]");
  const pairs = await page.evaluate(() =>
    (
      window as unknown as { compareAscii: () => Promise<string[][][][]> }
    ).compareAscii(),
  );
  for (const [native, reference] of pairs) {
    expect(native).toHaveLength(9);
    expect(native).toEqual(reference);
  }
});

test("ASCII display size and glyph positions match all r187 spacing presets", async ({
  page,
}) => {
  await loadProbe(page, "ascii-scanline-page.mjs", "[data-ascii=ready]");
  const pairs = await page.evaluate(() =>
    (
      window as unknown as {
        compareAsciiLayout(): Promise<(string | number)[][][]>;
      }
    ).compareAsciiLayout(),
  );
  expect(pairs).toHaveLength(18);
  for (const [native, reference] of pairs) expect(native).toEqual(reference);
});
