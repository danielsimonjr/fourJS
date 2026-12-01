import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";
import { framedTds } from "../../packages/assets/tests/tds-fixture.js";

test("renders 3DS opacity maps and framed wire/solid primitives through WebGL", async ({
  page,
}) => {
  const built = await build({
    logLevel: "error",
    build: {
      write: false,
      target: "es2022",
      lib: {
        entry: fileURLToPath(new URL("fixtures/tds-page.ts", import.meta.url)),
        formats: ["es"],
      },
    },
  });
  const output = Array.isArray(built) ? built[0] : built;
  if (!("output" in output)) throw new Error("Missing 3DS scene fixture");
  await page.setContent("<body></body>");
  for (const item of output.output)
    if (item.type === "chunk")
      await page.addScriptTag({ type: "module", content: item.code });
  await page.waitForFunction(() => typeof window.renderTds === "function");
  const solid = Buffer.from(framedTds(false)).toString("base64"),
    wire = Buffer.from(framedTds(true)).toString("base64");
  const draw = (file: string, alpha: number) =>
    page.evaluate(({ file, alpha }) => window.renderTds(file, alpha), {
      file,
      alpha,
    });
  expect(await draw(solid, 0)).toBe(0);
  const opaque = await draw(solid, 255);
  expect(opaque).toBeGreaterThan(400);
  const edges = await draw(wire, 255);
  expect(edges).toBeGreaterThan(60);
  expect(edges).toBeLessThan(opaque / 2);
});
