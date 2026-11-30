import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

const samples = [
  0.125, 0.5, 2, 1, 1, 0.75, 0.375, 1, 4, 0.25, 0.5, 1, 0.5, 2, 1, 0.5,
];
/** Registers JPEG XL readbacks for the selected browser project. */
export function registerJxlTest(backend: "webgl" | "webgpu"): void {
  test("preserves JPEG XL HDR range and alpha through available decoders and native GPU textures", async ({
    page,
  }) => {
    const output = await build({
      logLevel: "error",
      build: {
        write: false,
        target: "es2022",
        lib: {
          entry: fileURLToPath(new URL("jxl-page.ts", import.meta.url)),
          name: "jxlProbe",
          formats: ["iife"],
        },
      },
    });
    const bundle = Array.isArray(output) ? output[0] : output;
    if (!("output" in bundle))
      throw new Error("Missing JPEG XL fixture bundle.");
    const bytes = [
      ...readFileSync(
        new URL(
          "../../../packages/assets/tests/fixtures/jxl/linear-rgba.jxl",
          import.meta.url,
        ),
      ),
    ];
    await page.goto("http://localhost:4173/");
    await page.addScriptTag({ content: bundle.output[0].code });
    for (const mode of ["auto", "portable"] as const)
      expect(
        await page.evaluate(([b, m]) => window.probeJxl(b, m), [
          bytes,
          mode,
        ] as const),
      ).toEqual(samples);
    const native = await page.evaluate(async (b) => {
      try {
        return await window.probeJxl(b, "native");
      } catch (error) {
        return String(error);
      }
    }, bytes);
    if (process.env.FOUR_JXL_REQUIRE_NATIVE === "1")
      expect(native).toEqual(samples);
    if (typeof native === "string")
      expect(native).toContain(
        "Native JPEG XL with linear float16 HDR Canvas2D is unavailable",
      );
    else expect(native).toEqual(samples);
    for (const transfer of ["pq", "hlg"]) {
      const hdr = [
        ...readFileSync(
          new URL(
            "../../../packages/assets/tests/fixtures/jxl/rec2020-" +
              transfer +
              ".jxl",
            import.meta.url,
          ),
        ),
      ];
      const portable = await page.evaluate(
        (b) => window.probeJxl(b, "portable"),
        hdr,
      );
      const actual = await page.evaluate(
        (b) => window.probeJxl(b, "auto"),
        hdr,
      );
      expect(portable[0]).toBeCloseTo(
        (transfer === "pq" ? 10000 : 1000) / 203,
        1,
      );
      // Platform color management and transfer precision can vary at half-float boundaries.
      actual.forEach((v, i) =>
        expect(Math.abs(v - portable[i])).toBeLessThan(
          Math.max(0.001, Math.abs(portable[i]) * 0.01),
        ),
      );
    }
    const stored = await page.evaluate(
      ([b, r]) => window.probeJxl(b, "auto", r),
      [bytes, backend] as const,
    );
    expect(stored).toEqual(samples);
  });
}
