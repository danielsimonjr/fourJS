import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { build } from "vite";

async function loadProbe(
  page: Page,
  fixture: string,
  selector: string,
): Promise<void> {
  const result = await build({
    logLevel: "error",
    build: {
      write: false,
      target: "es2022",
      lib: {
        entry: fileURLToPath(new URL(fixture, import.meta.url)),
        formats: ["es"],
      },
    },
  });
  const output = Array.isArray(result) ? result[0] : result;
  if (!("output" in output)) throw new Error("Missing cube fixture bundle");
  await page.goto("http://localhost:4173/");
  await page.setContent("<!doctype html><body></body>");
  await page.addScriptTag({
    type: "module",
    content: output.output
      .filter((c) => c.type === "chunk")
      .map((c) => c.code)
      .join("\n"),
  });
  await page.waitForSelector(selector, {
    state: "attached",
  });
}

/** Checks the actual pixels produced by each GPU backend's cube-map pass. */
export function registerCubeBackgroundTest(): void {
  test("cube backgrounds follow each camera's direction behind foreground geometry", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "cube-background-page.ts",
      "[data-cube-probe='ready']",
    );
    const samples = await page.evaluate(
      (backend) =>
        window.fourCubeBackgroundProbe!(backend as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    const blue = [0, 0, 255, 255],
      red = [255, 0, 0, 255],
      white = [255, 255, 255, 255],
      black = [0, 0, 0, 255];
    expect(samples).toEqual([
      blue,
      white,
      red,
      blue,
      blue,
      red,
      black,
      black,
      black,
    ]);
  });
  test("cube radiance lights diffuse and reflective standard materials independently of the background", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "environment-light-page.ts",
      "[data-environment-probe='ready']",
    );
    const samples = await page.evaluate(
      (backend) => window.fourEnvironmentProbe!(backend as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    expect(samples[0]).toEqual([0, 255, 0]);
    expect(samples[1]).toEqual([255, 0, 0]);
    expect(samples[2]).toEqual(samples[0]);
    const rough = samples[3];
    const diffuse = samples[5];
    for (const lit of [rough, diffuse]) {
      expect(lit[0]).toBeGreaterThan(50);
      expect(lit[2]).toBeGreaterThan(40);
      expect(lit[1]).toBe(0);
    }
    expect(samples[6]).toEqual([0, 0, 0]);
    for (const c of [0, 2])
      expect(Math.abs(samples[7][c] * 2 - diffuse[c])).toBeLessThanOrEqual(2);
    expect(samples[9]).toEqual([0, 0, 0]);
  });
  test("spherical harmonics probes render oriented diffuse light", async ({
    page,
  }, info) => {
    await loadProbe(page, "sh-light-page.ts", "[data-sh-probe='ready']");
    const samples = await page.evaluate(
      (backend) => window.fourSHProbe!(backend as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    expect(samples[0]).toEqual([0, 0, 0]);
    expect(samples[1]).toEqual([255, 0, 0]);
    expect(samples[2][0]).toBe(0);
    expect(Math.abs(samples[2][1] - 128)).toBeLessThanOrEqual(1);
    expect(samples[2][2]).toBe(0);
    expect(samples[3]).toEqual([0, 0, 0]);
    expect(samples[4]).toEqual([0, 0, 0]);
    expect(samples[5]).toEqual([0, 0, 0]);
    expect(Math.abs(samples[6][0] - 128)).toBeLessThanOrEqual(1);
    expect(samples[6].slice(1)).toEqual([0, 0]);
  });
}
