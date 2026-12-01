import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "vite";
test("VRML97 reused indexed faces and colored polylines match the r187 WebGL render", async ({
  page,
}) => {
  const source = await readFile(
    new URL(
      "../../packages/assets/tests/fixtures/vrml/shared-shapes.wrl",
      import.meta.url,
    ),
    "utf8",
  );
  const result = await build({
    logLevel: "error",
    build: {
      write: false,
      target: "es2022",
      lib: {
        entry: fileURLToPath(
          new URL("fixtures/vrml-reference-page.ts", import.meta.url),
        ),
        formats: ["es"],
      },
    },
  });
  const output = Array.isArray(result) ? result[0] : result;
  if (!("output" in output)) throw new Error("Missing VRML fixture bundle.");
  const script = output.output
    .filter((c) => c.type === "chunk")
    .map((c) => c.code)
    .join("\n");
  await page.goto("/");
  await page.setContent("<body></body>");
  await page.addScriptTag({ type: "module", content: script });
  await page.waitForFunction(() => !!window.fourVrmlComparison);
  const counts = await page.evaluate(
    (source) => window.fourVrmlComparison!(source),
    source,
  );
  expect(counts.red).toBeGreaterThan(1000);
  expect(counts.green).toBeGreaterThan(20);
  expect(counts.disagree).toBeLessThanOrEqual(2);
  const lines = await readFile(
    new URL(
      "../../packages/assets/tests/fixtures/vrml/colored-lines.wrl",
      import.meta.url,
    ),
    "utf8",
  );
  const colors = await page.evaluate(
    (source) => window.fourVrmlComparison!(source),
    lines,
  );
  expect(colors.red).toBe(0);
  expect(colors.green).toBeGreaterThan(80);
  expect(colors.blue).toBeGreaterThan(55);
  expect(colors.disagree).toBeLessThanOrEqual(2);
  for (const [name, minRed, green] of [
    ["solids", 1500, 0],
    ["grid-points", 2000, 4],
    ["extruded-profile", 1000, 0],
    ["embedded-pixels", 2500, 2592],
  ] as const) {
    const world = await readFile(
      new URL(
        "../../packages/assets/tests/fixtures/vrml/" + name + ".wrl",
        import.meta.url,
      ),
      "utf8",
    );
    const result = await page.evaluate(
      (source) => window.fourVrmlComparison!(source),
      world,
    );
    expect(result.red).toBeGreaterThan(minRed);
    expect(result.green).toBe(green);
    expect(result.disagree).toBeLessThanOrEqual(2);
    await test.info().attach(name, {
      body: JSON.stringify(result),
      contentType: "application/json",
    });
  }
  const backdrop = await page.evaluate(() =>
    window.fourVrmlComparison!(
      `#VRML V2.0 utf8
    Shape { geometry IndexedFaceSet { coord Coordinate { point [-.8 -.8 0, .8 -.8 0, 0 .8 0] } coordIndex [0 1 2 -1] color Color {color [1 0 0, 1 0 0, 1 0 0]} } appearance Appearance {material Material {emissiveColor 1 0 0 diffuseColor 0 0 0}} }
    Background { skyColor [0 1 0] }`,
      20000,
    ),
  );
  expect(backdrop.red).toBeGreaterThan(2000);
  expect(backdrop.green).toBeGreaterThan(5000);
  expect(backdrop.disagree).toBeLessThanOrEqual(2);
  const hemispheres = await page.evaluate(() =>
    window.fourVrmlComparison!(
      `#VRML V2.0 utf8
    Background { skyColor [0 1 0] groundAngle [1.5] groundColor [1 0 0, 0 0 1] }`,
      20000,
    ),
  );
  expect(hemispheres.green).toBeGreaterThan(4000);
  expect(hemispheres.blue).toBeGreaterThan(4000);
  expect(hemispheres.disagree).toBeLessThanOrEqual(2);
  await test.info().attach("r187-pixel-comparison", {
    body: JSON.stringify({
      sharedShapes: counts,
      coloredLines: colors,
      backdrop,
      hemispheres,
    }),
    contentType: "application/json",
  });
});
