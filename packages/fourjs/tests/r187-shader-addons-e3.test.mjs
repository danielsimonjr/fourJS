import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { AO_ROWS } from "../../../tests/browser/fixtures/addon-scene-ao-expected.mjs";
import { onBothBackends, recordedRows } from "./recorded-rows.mjs";

/**
 * Per-packet scope audit for #1409e-3, in the shape the plan prescribes for
 * the scene-input packets: this packet owns exactly `GTAOShader` and
 * `SAOShader`, draws them on the shared #1409e scene-input harness through
 * the new `addon-scene-ao-page.mjs`, and touches neither the seventeen-row
 * shared table (`docs/R187-SHADER-ADDONS.md`, owned by #1409e-9) nor the
 * shared scope test's `SCENE_FAMILY` list.
 *
 * These checks read fixture sources, not a renderer.
 */

const read = (rel) =>
  readFileSync(new URL("../../../" + rel, import.meta.url), "utf8");

/** The two modules this packet compares. */
const MODULES = ["GTAOShader", "SAOShader"];

it("compares exactly the packet's two modules", () => {
  expect(MODULES).toEqual(["GTAOShader", "SAOShader"]);
});

it("draws both modules on the shared scene-input harness", () => {
  const page = read("tests/browser/fixtures/addon-scene-ao-page.mjs");
  for (const name of MODULES) expect(page, `${name} is driven`).toContain(name);
  // The page reuses the #1409e-0 harness rather than forking the scene.
  expect(page).toContain("createAddonSceneInputs");
  // The page replays the r187 values recorded for every scheduled row.
  expect(new Set(AO_ROWS.map((row) => row.module))).toEqual(new Set(MODULES));
  recordedRows(
    "addon-scene-ao-page",
    onBothBackends(AO_ROWS.map((row) => row.id)),
  );
  expect(page).not.toMatch(/from "three\/src\//);
  // Deterministic: no wall clock, no random noise source.
  expect(page).not.toMatch(/\bMath\.random\b|\bDate\.now\b/);
  // The packet does not speak for the shared table or its family list.
  expect(page).not.toContain("SCENE_FAMILY");
  expect(page).not.toContain("R187-SHADER-ADDONS");
});

it("runs the page under both Playwright projects", () => {
  const chromium = read("tests/browser/addon-scene-ao.spec.ts");
  const webgpu = read("tests/browser/webgpu/addon-scene-ao.spec.ts");
  expect(chromium).toContain("registerAddonSceneAoTest");
  expect(webgpu).toContain("registerAddonSceneAoTest");
  const check = read("tests/browser/fixtures/addon-scene-ao-check.ts");
  expect(check).toContain("addon-scene-ao-page.mjs");
  expect(check).toContain("addonSceneAoProbe");
});

it("keeps the oracle renderer-free and fixed-noise", () => {
  const expected = read("tests/browser/fixtures/addon-scene-ao-expected.mjs");
  for (const name of MODULES)
    expect(expected, `${name} transcribed`).toContain(name);
  expect(expected).not.toMatch(/from "three|from "@fourjs/);
  expect(expected).not.toMatch(/\bMath\.random\b|\bDate\.now\b/);
  // The rotation noise is the transcribed r187 magic square, not a random tile.
  expect(expected).toContain("generateMagicSquareNoise");
  expect(expected).toContain("saoHash32");
});
