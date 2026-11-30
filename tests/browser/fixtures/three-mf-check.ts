import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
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
}
