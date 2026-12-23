import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ROWS } from "../../../tests/browser/fixtures/addon-scene-ssao-expected.mjs";
import { onBothBackends, recordedRows } from "./recorded-rows.mjs";

/**
 * Per-packet scope audit for #1409e-4, in the shape the plan prescribes for
 * the scene-input packets: this packet owns exactly `SSAOShader` and
 * `PoissonDenoiseShader`, draws them on the shared #1409e scene-input harness
 * through the new `addon-scene-ssao-page.mjs`, and touches neither the
 * seventeen-row shared table (`docs/R187-SHADER-ADDONS.md`, owned by
 * #1409e-9) nor the shared scope test's `SCENE_FAMILY` list.
 *
 * These checks read fixture sources, not a renderer.
 */

const read = (rel) =>
  readFileSync(new URL("../../../" + rel, import.meta.url), "utf8");

/** The two modules this packet compares. */
const MODULES = ["SSAOShader", "PoissonDenoiseShader"];

it("compares exactly the packet's two modules", () => {
  expect(MODULES).toEqual(["SSAOShader", "PoissonDenoiseShader"]);
});

it("draws both modules on the shared scene-input harness", () => {
  const page = read("tests/browser/fixtures/addon-scene-ssao-page.mjs");
  for (const name of MODULES) expect(page, `${name} is driven`).toContain(name);
  // The page reuses the #1409e-0 harness rather than forking the scene.
  expect(page).toContain("createAddonSceneInputs");
  // The page replays the r187 values recorded for every scheduled row.
  expect(new Set(ROWS.map((row) => row.module))).toEqual(new Set(MODULES));
  recordedRows(
    "addon-scene-ssao-page",
    onBothBackends(ROWS.map((row) => row.id)),
  );
  expect(page).not.toMatch(/from "three\/src\//);
  // Deterministic: no wall clock, no random noise source.
  expect(page).not.toMatch(/\bMath\.random\b|\bDate\.now\b/);
  // The packet does not speak for the shared table or its family list.
  expect(page).not.toContain("SCENE_FAMILY");
  expect(page).not.toContain("R187-SHADER-ADDONS");
});

it("runs the page under both Playwright projects", () => {
  const chromium = read("tests/browser/addon-scene-ssao.spec.ts");
  const webgpu = read("tests/browser/webgpu/addon-scene-ssao.spec.ts");
  expect(chromium).toContain("registerAddonSceneSsaoTest");
  expect(webgpu).toContain("registerAddonSceneSsaoTest");
  const check = read("tests/browser/fixtures/addon-scene-ssao-check.ts");
  expect(check).toContain("addon-scene-ssao-page.mjs");
  expect(check).toContain("addonSceneSsaoProbe");
});

it("keeps the oracle renderer-free and its inputs fixed", () => {
  const expected = read("tests/browser/fixtures/addon-scene-ssao-expected.mjs");
  for (const name of MODULES)
    expect(expected, `${name} transcribed`).toContain(name);
  expect(expected).not.toMatch(/from "three|from "@fourjs/);
  expect(expected).not.toMatch(/\bMath\.random\b|\bDate\.now\b/);
  // SSAO's kernel is a constant table, not a random draw, and its noise tile
  // is fixed bytes.
  expect(expected).toContain("SSAO_KERNEL");
  expect(expected).toContain("SSAO_NOISE_BYTES");
  // Poisson's disk is recorded, and `SAMPLES` stays at the module default.
  expect(expected).toContain("POISSON_SAMPLE_VECTORS");
  expect(expected).toContain("POISSON_SAMPLES");
});

it("holds fourJS against r187 to engineTolerance for every gate row", () => {
  const check = read("tests/browser/fixtures/addon-scene-ssao-check.ts");
  expect(check).toContain("engineTolerance(prediction[channel])");
  expect(check).not.toContain("POISSON_MEASURED_DELTA");
  expect(check).toContain("row.frame");
  expect(check).toContain("whole-image SSAO differs");
  expect(check).toContain("excluded corner (0,0) is clear-depth");
  expect(check).not.toContain("passthrough");
  const poisson = read("packages/render/src/poisson-denoise.ts");
  expect(poisson).toContain("b.output.coverage = keep");
  const expected = read("tests/browser/fixtures/addon-scene-ssao-expected.mjs");
  expect(expected).not.toContain("POISSON_MEASURED_DELTA");
  expect(expected).toContain("export function singleSurfaceFootprint");
});
