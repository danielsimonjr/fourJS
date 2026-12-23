import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

test("compares floating-point gain-map JPEG recovery with r187 and libultrahdr", async ({
  page,
}) => {
  const output = await build({
    logLevel: "error",
    build: {
      write: false,
      target: "es2022",
      lib: {
        entry: fileURLToPath(
          new URL("fixtures/ultra-hdr-float-page.ts", import.meta.url),
        ),
        formats: ["es"],
      },
    },
  });
  const result = Array.isArray(output) ? output[0] : output;
  if (!("output" in result)) throw new Error("Missing Ultra HDR fixture");
  await page.goto("/");
  for (const chunk of result.output)
    if (chunk.type === "chunk")
      await page.addScriptTag({ type: "module", content: chunk.code });
  await page.waitForFunction(
    () => typeof window.compareUltraHdrFloat === "function",
  );
  const file = await readFile(
    new URL(
      "../../packages/assets/tests/fixtures/ultrahdr/patches.jpg",
      import.meta.url,
    ),
  );
  const authored = await page.evaluate(
    (bytes) => window.compareUltraHdrFloat(bytes, "authored"),
    Array.from(file),
  );
  expect(authored.length).toBe(2048);
  expect(authored.referenceLength).toBe(authored.length);
  // r187 recovers gain in code-value space and chooses a display boost from the metadata.
  // The native output instead reconstructs full authored headroom in linear light.
  expect(authored.max).toBeLessThan(0.17);
  const libultrahdr = [
    [3.79492, 2.08789, 1.0166],
    [1.50195, 0.39575, 0.10516],
    [0.30054, 0.1377, 0.08533],
    [0.02499, 0.02499, 0.02499],
  ];
  for (const [i, rgb] of libultrahdr.entries())
    for (const [c, expected] of rgb.entries()) {
      expect(Math.abs(authored.patches[i][c] - expected)).toBeLessThan(0.025);
    }
  const neutral = Buffer.from(file);
  // Preserve segment lengths and MPF offsets while selecting XMP and setting both log gains to zero.
  for (let i = 0; i < neutral.length - 5; i++)
    if (neutral[i] === 255 && neutral[i + 1] === 226 && neutral[i + 4] === 117)
      neutral[i + 1] = 239;
  for (const label of ["GainMapMin", "GainMapMax"]) {
    const key = "hdrgm:" + label + '="',
      start = neutral.indexOf(key) + key.length,
      end = neutral.indexOf('"', start);
    neutral.fill(0x30, start, end);
  }
  const shared = await page.evaluate(
    (bytes) => window.compareUltraHdrFloat(bytes, "neutral"),
    Array.from(neutral),
  );

  expect(shared.length).toBe(32 * 16 * 4);
  expect(shared.referenceLength).toBe(shared.length);
  expect(shared.max).toBeLessThan(0.005);
});
