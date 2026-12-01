import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";
import { framedTds } from "../../packages/assets/tests/tds-fixture.js";

let code = "";
test.beforeAll(async () => {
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
  for (const item of output.output)
    if (item.type === "chunk") code += item.code;
});
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.addScriptTag({ type: "module", content: code });
  await page.waitForFunction(() => typeof window.renderTds === "function");
});
test("renders 3DS opacity maps and framed wire/solid primitives through WebGL", async ({
  page,
}) => {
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

test("loads external 3DS maps relative to a resource directory and matches every r187 RGBA sample", async ({
  page,
}) => {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAGElEQVR4nAXBAQEAAAjDIG7/zhNE0k3CAz7tBf5/xlWuAAAAAElFTkSuQmCC",
    "base64",
  );
  await page.route("**/models/images/*.png", (route) =>
    route.fulfill({ contentType: "image/png", body: png }),
  );
  const file = Buffer.from(framedTds(false)).toString("base64");
  const results = await page.evaluate(
    (data) => window.compareExternalTds(data),
    file,
  );
  expect(results.map((r) => r.source)).toEqual([
    "diffuse.png",
    "specular.png",
    "bump.png",
    "alpha.png",
  ]);
  for (const result of results) {
    expect(result.reference).toEqual([
      0, 0, 255, 255, 255, 255, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255,
    ]);
    expect(result.native).toEqual(result.reference);
  }
});
