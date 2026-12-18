import { fileURLToPath } from "node:url";
import { test, expect } from "@playwright/test";
import { build } from "vite";
import { serveFixture } from "./fixture-server.js";
export function registerBabylonRenderTest() {
  test("Babylon camera, linear texture labels and glTF point attenuation", async ({
    page,
  }, info) => {
    test.setTimeout(90000);
    const result = await build({
      logLevel: "error",
      build: {
        write: false,
        minify: false,
        target: "es2022",
        lib: {
          entry: fileURLToPath(
            new URL("babylon-render-page.mjs", import.meta.url),
          ),
          formats: ["iife"],
          name: "probe",
        },
      },
    });
    const output = Array.isArray(result) ? result[0] : result;
    if (!("output" in output)) throw Error("missing bundle");
    const server = await serveFixture(output.output[0].code);
    try {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(server.url);
      const frames = await page.evaluate(
        (gpu) => Reflect.get(window, "babylonRender")(gpu),
        info.project.name === "webgpu",
      );
      expect(errors).toEqual([]);
      for (const key of ["view", "projection"]) {
        expect(frames.reference[key]).toHaveLength(16);
        for (let i = 0; i < 16; i++)
          expect(
            Math.abs(frames.reference[key][i] - frames.native[key][i]),
            key + "[" + i + "]",
          ).toBeLessThan(1e-6);
      }
      for (const key of [
        "emission",
        "exposed",
        "lit",
        "packed",
        "ao",
        "normal",
        "inverted",
      ]) {
        expect(frames.reference[key]).toHaveLength(4);
        for (let i = 0; i < 4; i++) {
          const pixel = frames.reference[key][i];
          expect(pixel).toHaveLength(4);
          for (let c = 0; c < 4; c++)
            expect(
              Math.abs(pixel[c] - frames.native[key][i][c]),
              key + " sample " + i + " channel " + c,
            ).toBeLessThanOrEqual(1);
        }
      }
      expect(frames.reference.emission[1]).toEqual([192, 128, 16, 255]);
      expect(frames.reference.emission[2]).toEqual([0, 0, 0, 255]);
      expect(frames.reference.exposed[0][1]).toBeCloseTo(26, 0);
      expect(frames.reference.lit[0][0]).toBeGreaterThan(95);
      expect(frames.reference.packed[1][0]).toBeLessThan(
        frames.reference.lit[1][0] - 5,
      );
      expect(frames.reference.ao[1][0]).toBeGreaterThan(
        frames.reference.ao[0][0] + 30,
      );
      expect(frames.reference.normal[3][0]).toBeGreaterThan(
        frames.reference.inverted[3][0] + 20,
      );
      expect(frames.reference.emission[0]).toEqual([32, 96, 180, 255]);
    } finally {
      await server.close();
    }
  });
}
