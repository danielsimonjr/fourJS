import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Source checks for the #1409e-0 scene-input harness.
 *
 * The oracle transcribes four pieces of r187, read from three 0.187.0:
 *
 * - packing.glsl.js: `packNormalToRGB` returns `normalize( normal ) * 0.5 + 0.5`,
 *   `unpackRGBToNormal` returns `2.0 * rgb.xyz - 1.0`, and
 *   `viewZToPerspectiveDepth` returns
 *   `( ( near + viewZ ) * far ) / ( ( far - near ) * viewZ )`.
 * - GTAOShader.js: `NORMAL_VECTOR_TYPE` defaults to 1, which unpacks the sampled
 *   normal, and `getDepth` reads `.r` of `tDepth`.
 * - BokehShader.js: `DEPTH_PACKING` defaults to 1 and unpacks RGBA depth. The
 *   harness writes the other packing, so it sets 0.
 * - RenderTarget.js: `depthBuffer` defaults to true.
 *
 * The packet also left `docs/R187-SHADER-ADDONS.md`, the shared scope test and
 * the parity ledger alone. The checks below read files for that claim.
 */

const read = (rel) =>
  readFileSync(new URL("../../../" + rel, import.meta.url), "utf8");

describe("the packet kept its scope", () => {
  it("imports no three/src beside three/tsl or three/webgpu", () => {
    for (const fixture of [
      "addon-scene-inputs-page.mjs",
      "addon-scene-inputs-expected.mjs",
    ]) {
      const source = read(`tests/browser/fixtures/${fixture}`);
      // A mention inside a comment is fine; an import statement is not.
      const imports = source
        .split("\n")
        .filter((line) => /^\s*(?:import|export)\b/.test(line))
        .join("\n");
      expect(imports, `${fixture} imports no three/src`).not.toMatch(
        /three\/src\//,
      );
    }
  });

  it("the oracle imports nothing at all, so it cannot drift with a renderer", () => {
    const source = read(
      "tests/browser/fixtures/addon-scene-inputs-expected.mjs",
    );
    const statements = source
      .split("\n")
      .filter((line) =>
        /^\s*(?:import|export\s+\{[^}]*\}\s*from)\b/.test(line),
      );
    expect(statements, "the oracle has no import statements").toEqual([]);
  });

  it("does not credit a scene-simulation module it does not draw", () => {
    // #1409e-0 adds a harness, not a comparison row. The seventeen deferred
    // modules must still point at their own fixtures, and none of them may
    // start citing the harness page.
    const table = read("docs/R187-SHADER-ADDONS.md");
    expect(table, "no row cites the scene-input harness").not.toContain(
      "addon-scene-inputs",
    );
    // ...and the harness page must not *import* one of the deferred modules,
    // which would let a later packet claim the harness drew it. A prose
    // mention is fine — the DEPTH_PACKING note has to name `BokehShader` —
    // so look at the import statements only.
    const page = read("tests/browser/fixtures/addon-scene-inputs-page.mjs");
    const imported = page
      .split("\n")
      .filter((line) => /^\s*import\b/.test(line) || /^\s*from\s+"/.test(line))
      .join("\n");
    for (const name of [
      "BokehShader",
      "GTAOShader",
      "SMAAShader",
      "SSAOShader",
      "VolumeShader",
      "WaterRefractionShader",
      "VelocityShader",
      "PoissonDenoiseShader",
    ])
      expect(imported, `the harness does not import ${name}`).not.toContain(
        name,
      );
  });

  it("exports createAddonSceneInputs for later packets and keeps the depth-copy target flat", () => {
    const page = read("tests/browser/fixtures/addon-scene-inputs-page.mjs");
    expect(page).toMatch(/export async function createAddonSceneInputs/);
    expect(page).toMatch(/format:\s*"rgba16float",\s*depth:\s*false/);
    expect(page, "the oracle file is the scene contract").toContain(
      "addon-scene-inputs-expected.mjs",
    );
  });

  it("the harness page and specs are wired into both Playwright projects", () => {
    // A spec under tests/browser alone does not run in `webgpu`; the packet's
    // own trap list says so. Check the two spec files exist and register the
    // same test body.
    const chromium = read("tests/browser/addon-scene-inputs.spec.ts");
    const webgpu = read("tests/browser/webgpu/addon-scene-inputs.spec.ts");
    expect(chromium).toContain("registerAddonSceneInputsTest");
    expect(webgpu).toContain("registerAddonSceneInputsTest");
    expect(chromium, "the chromium spec does not skip").not.toMatch(
      /test\.skip|test\.fixme/,
    );
    expect(
      read("tests/browser/fixtures/addon-scene-inputs-check.ts"),
      "the check does not skip",
    ).not.toMatch(/test\.skip|test\.fixme/);
    expect(
      read("playwright.config.ts"),
      "the chromium project still ignores webgpu/**",
    ).toContain('testIgnore: "webgpu/**"');
  });
});
