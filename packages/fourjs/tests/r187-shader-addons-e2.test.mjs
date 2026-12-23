import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BOKEH2_ROWS,
  DOF_ROWS,
} from "../../../tests/browser/fixtures/addon-scene-dof2-expected.mjs";
import { onBothBackends, recordedRows } from "./recorded-rows.mjs";

/**
 * Scope audit of the #1409e-2 depth-of-field packet.
 *
 * This packet compares exactly two r187 modules — `BokehShader2` and
 * `DOFMipMapShader` — on the shared scene-input harness of #1409e-0. The
 * checks here read the packet's own page and oracle sources, not a renderer:
 *
 * 1. the packet's page names both modules, and both only;
 * 2. the page samples the shared harness rather than rebuilding the scene;
 * 3. the oracle imports no renderer and no fourJS package, so its numbers are
 *    an independent opinion;
 * 4. the packet leaves the seventeen-module `SCENE_FAMILY` list and the shared
 *    add-on table to #1409e-9, as the plan says only that packet may touch
 *    them.
 */

const read = (rel) =>
  readFileSync(new URL("../../../" + rel, import.meta.url), "utf8");

/** The two modules this packet owns. */
const MODULES = ["BokehShader2", "DOFMipMapShader"];

const pageSource = read("tests/browser/fixtures/addon-scene-dof2-page.mjs");
const expectedSource = read(
  "tests/browser/fixtures/addon-scene-dof2-expected.mjs",
);
const checkSource = read("tests/browser/fixtures/addon-scene-dof2-check.ts");

/** The other fifteen scene-simulation modules this packet must not claim. */
const OTHER_SCENE_MODULES = [
  "BokehShader",
  "DepthLimitedBlurShader",
  "FXAAShader",
  "GTAOShader",
  "HalftoneShader",
  "PoissonDenoiseShader",
  "SAOShader",
  "SMAAShader",
  "SSAOShader",
  "SSRShader",
  "SubsurfaceScatteringShader",
  "ToonShader",
  "VelocityShader",
  "VolumeShader",
  "WaterRefractionShader",
];

describe("#1409e-2 page scope", () => {
  it("draws both modules this packet owns", () => {
    for (const name of MODULES)
      expect(pageSource, `${name} is drawn by the page`).toContain(name);
  });

  it("replays the r187 rows of both modules", () => {
    const rows = [...BOKEH2_ROWS, ...DOF_ROWS];
    expect(new Set(rows.map((row) => row.module))).toEqual(new Set(MODULES));
    recordedRows(
      "addon-scene-dof2-page",
      onBothBackends(rows.map((row) => row.id)),
    );
  });

  it("imports no other scene-simulation module", () => {
    // Only import bindings count: the page's prose may *mention* the v1
    // `BokehShader` to contrast its packed depth default, and may name the
    // modules it does not draw. A real second import would change the pixels.
    for (const name of OTHER_SCENE_MODULES)
      expect(
        // The alias this packet uses for `BokehShader2`, and no `2` sibling.
        new RegExp(
          `import[^;]*\\bas\\s+${name}\\b|import[^;]*\\{\\s*${name}\\s*\\}`,
        ).test(pageSource),
        `${name} is not imported by this packet's page`,
      ).toBe(false);
  });

  it("samples the shared harness rather than rebuilding the scene", () => {
    expect(pageSource, "the page imports the #1409e-0 harness").toMatch(
      /import\s*\{\s*createAddonSceneInputs\s*\}\s*from\s*"\.\/addon-scene-inputs-page\.mjs"/,
    );
    // The harness owns the camera; the page may only build a fullscreen view.
    expect(
      /new\s+PerspectiveCamera/.test(pageSource),
      "the page does not build its own camera",
    ).toBe(false);
    expect(
      /lookAt\s*\(/.test(pageSource),
      "the page does not call lookAt",
    ).toBe(false);
  });

  it("imports no three/src module beside three or three/addons", () => {
    expect(
      /from\s+"three\/src\//.test(pageSource),
      "the page does not import three/src (#1486's guard)",
    ).toBe(false);
  });

  it("uses no wall clock and no random source", () => {
    for (const source of [pageSource, expectedSource])
      expect(
        /Date\.now|Math\.random|performance\.now/.test(source),
        "no clock or random source",
      ).toBe(false);
  });
});

describe("#1409e-2 oracle scope", () => {
  it("imports no renderer and no fourJS package", () => {
    const imports = [...expectedSource.matchAll(/from\s+"([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(imports, "the oracle imports exactly one module").toEqual([
      "./addon-scene-inputs-expected.mjs",
    ]);
    expect(
      /@fourjs\/|three\/|from\s+"three"/.test(expectedSource),
      "no renderer or package import",
    ).toBe(false);
  });

  it("exports the ten-row schedule and the two per-module oracles", () => {
    for (const name of [
      "BOKEH2_ROWS",
      "DOF_ROWS",
      "TEXELS",
      "bokeh2Expected",
      "dofExpected",
      "dofTolerance",
      "MIP_FILTER_LEVEL_DEVIATION",
    ])
      expect(expectedSource, `${name} is exported`).toMatch(
        new RegExp(`export (const|function) ${name}\\b`),
      );
  });

  it("records that BokehShader2's depth read is unpacked", () => {
    // The one thing this packet must not get wrong: `BokehShader2` has no
    // `DEPTH_PACKING` define and reads `.x`, unlike the v1 `BokehShader`.
    expect(
      expectedSource,
      "the oracle records the unpacked depth read",
    ).toContain("DEPTH_PACKING");
    expect(
      /texture2D\( tDepth, vUv\.xy \)\.x/.test(expectedSource),
      "the oracle quotes the module's own depth read",
    ).toBe(true);
  });

  it("states that the dither path is not claimed", () => {
    expect(
      expectedSource,
      "the oracle says the dither path is not claimed",
    ).toContain("dithering");
    expect(expectedSource, "the 1x1 noise texel is pinned").toContain(
      "BOKEH2_NOISE_TEXEL",
    );
  });
});

describe("#1409e-2 check scope", () => {
  it("registers one test and reads both modules' rows", () => {
    expect(
      checkSource.match(/^export function registerAddonSceneDof2Test/m),
      "one exported registration",
    ).not.toBeNull();
    expect(
      checkSource.match(/\btest\(/g)?.length,
      "exactly one browser test",
    ).toBe(1);
    for (const uniform of ["focalDepth", "fstop", "maxblur", "focus"])
      expect(checkSource, `${uniform} has rows`).toContain(uniform);
  });
});

describe("#1409e-2 ledger scope", () => {
  it("leaves the shared add-on table and scope test to #1409e-9", () => {
    // Only a check that these files exist still: the packet's sources never
    // mention them, which is what keeps `SCENE_FAMILY` untouched.
    const addOnTable = read("docs/R187-SHADER-ADDONS.md");
    expect(addOnTable, "the add-on table still lists BokehShader2").toContain(
      "BokehShader2",
    );
    const scopeTest = read(
      "packages/fourjs/tests/r187-shader-addons-scope.test.mjs",
    );
    expect(scopeTest, "the scope test still owns SCENE_FAMILY").toContain(
      "SCENE_FAMILY",
    );
    expect(
      pageSource.includes("SCENE_FAMILY"),
      "this packet's page does not define SCENE_FAMILY",
    ).toBe(false);
  });
});
