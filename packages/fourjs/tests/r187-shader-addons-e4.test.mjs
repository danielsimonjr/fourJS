import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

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
  // The r187 side imports the modules from the addons directory only; the
  // #1486 guard rejects three/src beside three/tsl or three/webgpu.
  expect(page).toContain('from "three/addons/shaders/SSAOShader.js"');
  expect(page).toContain('from "three/addons/shaders/PoissonDenoiseShader.js"');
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

it("applies the Poisson measured delta only where the gather crosses a silhouette", () => {
  // The relaxed 4.883e-4 bound exists for mixed-surface footprints, where the
  // two backends' bilinear lerp of the packed view normal can disagree. A
  // single-surface footprint must stay on `engineTolerance` — if the measured
  // delta were applied there, a sub-tolerance backend drift at a
  // single-surface gate would pass unexamined. Pin the check's bound choice
  // to its condition rather than trusting the comment above it.
  const check = read("tests/browser/fixtures/addon-scene-ssao-check.ts");
  expect(check).toMatch(
    /row\.module === "PoissonDenoiseShader" &&\s*!singleSurfaceFootprint\(texel\.bx, texel\.by\)\s*\?\s*POISSON_MEASURED_DELTA/,
  );
  // ...and the oracle must keep exposing the per-texel classifier the gate
  // reads, so the bound cannot silently widen to every texel.
  const expected = read("tests/browser/fixtures/addon-scene-ssao-expected.mjs");
  expect(expected).toContain("export function singleSurfaceFootprint");
});
