import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { zip } from "../../../packages/assets/tests/model-zip.js";
import { build } from "vite";

export function registerThreeMfRendering(backend: "webgl" | "webgpu"): void {
  let code = "";
  test.beforeAll(async () => {
    const bundle = await build({
      logLevel: "error",
      build: {
        write: false,
        minify: false,
        target: "es2022",
        lib: {
          entry: fileURLToPath(new URL("./three-mf-page.ts", import.meta.url)),
          formats: ["es"],
          fileName: "three-mf",
        },
      },
    });
    for (const result of Array.isArray(bundle) ? bundle : [bundle])
      if ("output" in result)
        for (const entry of result.output)
          if (entry.type === "chunk") code += entry.code;
  });
  test(
    "renders the 3MF Consortium vertex-color pyramid through " + backend,
    async ({ page }) => {
      const file = readFileSync(
        new URL(
          "../../../packages/assets/tests/fixtures/3mf/pyramid_vertexcolor.3mf",
          import.meta.url,
        ),
      ).toString("base64");
      await page.goto("/");
      await page.addScriptTag({ type: "module", content: code });
      await page.waitForFunction(
        () => typeof window.fourThreeMfProbe === "function",
      );
      const result = await page.evaluate(
        ([archive, api]) => window.fourThreeMfProbe!(archive, api),
        [file, backend] as const,
      );
      expect(result.nativeCorners).toHaveLength(12);
      expect(result.referenceCorners).toHaveLength(12);
      result.nativeCorners.forEach((corner, i) =>
        corner.forEach((value, j) =>
          expect(value).toBeCloseTo(result.referenceCorners[i][j], 6),
        ),
      );
      expect(result.drawn).toBeGreaterThan(550);
      expect(Math.min(...result.dominant)).toBeGreaterThan(12);
    },
  );
  test(
    "renders authored 3MF metallic display properties through " + backend,
    async ({ page }) => {
      const model = readFileSync(
        new URL(
          "../../../packages/assets/tests/fixtures/3mf/metallic-display.model",
          import.meta.url,
        ),
      );
      const file = zip([
        [
          "_rels/.rels",
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
        ],
        ["3D/3dmodel.model", model],
      ]).toString("base64");
      await page.goto("/");
      await page.addScriptTag({ type: "module", content: code });
      await page.waitForFunction(
        () => typeof window.fourThreeMfMetallic === "function",
      );
      const result = await page.evaluate(
        ([archive, api]) => window.fourThreeMfMetallic(archive, api),
        [file, backend] as const,
      );
      expect(result.native).toEqual(result.oracle);
      expect(result.native).toEqual([
        [0, 0.8],
        [1, 0.25],
      ]);
      const metal = result.ambient[0] < result.ambient[1] ? 0 : 1;
      expect(result.ambient[metal]).toBeLessThan(5);
      expect(result.ambient[1 - metal]).toBeGreaterThan(180);
      expect(result.polished[metal]).toBeGreaterThan(result.rough[metal] + 20);
      expect(result.polished[1 - metal]).toBe(result.rough[1 - metal]);
    },
  );
  if (backend === "webgl")
    test("matches r187 printable placements across multiple 3MF package parts", async ({
      page,
    }) => {
      const child = readFileSync(
        new URL(
          "../../../packages/assets/tests/fixtures/3mf/metallic-display.model",
          import.meta.url,
        ),
      );
      const root =
        '<model unit="meter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p"><resources><object id="7"><components><component objectid="1" p:path="/3D/parts/body.model" transform="1 0 0 0 1 0 0 0 1 2 3 4"/></components></object></resources><build><item objectid="7" transform="1 0 0 0 1 0 0 0 1 5 0 0"/></build></model>';
      const rel = (name: string) =>
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="' +
        name +
        '" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';
      const file = zip([
        ["_rels/.rels", rel("/3D/root.model")],
        ["3D/root.model", root],
        ["3D/_rels/root.model.rels", rel("/3D/parts/body.model")],
        ["3D/parts/body.model", child],
      ]).toString("base64");
      await page.goto("/");
      await page.addScriptTag({ type: "module", content: code });
      await page.waitForFunction(
        () => typeof window.fourThreeMfParts === "function",
      );
      const result = await page.evaluate(
        (archive) => window.fourThreeMfParts(archive),
        file,
      );
      expect(result.native).toEqual([[7, 3, 4]]);
      // r187 creates one drawable per base material in this two-material mesh.
      expect(result.placements).toEqual([result.native[0], result.native[0]]);
    });
}
