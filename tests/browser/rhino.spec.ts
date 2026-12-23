import { build } from "vite";
import { fileURLToPath } from "node:url";
import { test, expect } from "@playwright/test";
import { createRhinoLoader } from "../../packages/assets/src/rhino.js";
import { rhinoFixture } from "../../packages/assets/tests/rhino-fixture.js";

test("matches r187 text dot canvas pixels, billboard size and model and block placements", async ({
  page,
}) => {
  const asset = createRhinoLoader().parse(rhinoFixture("scene_text"));
  await page.goto("about:blank");
  const output = await build({
    logLevel: "error",
    build: {
      write: false,
      target: "es2022",
      lib: {
        entry: fileURLToPath(
          new URL("fixtures/rhino-text-dot-page.ts", import.meta.url),
        ),
        formats: ["iife"],
        name: "RhinoLabels",
      },
    },
  });
  const bundle = Array.isArray(output) ? output[0] : output;
  if (!("output" in bundle)) throw Error("Missing Rhino text fixture");
  for (const item of bundle.output)
    if (item.type === "chunk") await page.addScriptTag({ content: item.code });
  type Fixture = typeof import("./fixtures/rhino-text-dot-page.js");
  const drawn = await page.evaluate(() =>
    (globalThis as unknown as Fixture).drawR187TextDot({
      text: "North 23",
      fontHeight: 18,
      fontFace: "monospace",
      drawColor: { r: 24, g: 86, b: 138, a: 128 },
    }),
  );
  const result = await page.evaluate(
    ({ objects, definitions, layers }) =>
      (globalThis as unknown as Fixture).inspectRhinoLabels(
        objects,
        definitions,
        layers,
      ),
    {
      objects: [...asset.objects],
      definitions: [...asset.definitions!],
      layers: asset.layers,
    },
  );
  expect(result.unique).toBe(2);
  expect(result.rejected).toBe(true);
  expect(result.disposed).toBe(true);
  expect(result.labels).toHaveLength(3);
  // World positions of the sprites that the r187 3DMLoader placed.
  expect(
    result.labels
      .map(({ name, origin }) => ({ name, origin }))
      .sort((a, b) => a.origin[0] - b.origin[0]),
  ).toEqual([
    { name: "Block label", origin: [-1, 4, 4] },
    { name: "Model label", origin: [1, 2, 3] },
    { name: "Block label", origin: [4, 4, 7] },
  ]);
  for (const {
    facing,
    name: _name,
    origin: _origin,
    ...label
  } of result.labels) {
    expect(facing[0]).toBeCloseTo(1);
    expect(facing[2]).toBeCloseTo(0);
    expect(label.pixels.slice(0, 4)).toEqual([24, 86, 138, 255]);
    expect(
      label.pixels.some(
        (r, i, p) =>
          i % 4 === 0 && r === 255 && p[i + 1] === 255 && p[i + 2] === 255,
      ),
    ).toBe(true);
    expect(label).toEqual(drawn);
  }
});
