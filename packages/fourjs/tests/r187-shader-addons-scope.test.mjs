import {
  REST_B_ROWS,
  SCENE_MODULES,
} from "../../../tests/browser/fixtures/addon-rest-b-expected.mjs";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { onBothBackends, recordedRows } from "./recorded-rows.mjs";

const reference = recorded(import.meta.url);

/**
 * Scope audit of the per-uniform claim in
 * [R187-SHADER-ADDONS.md](../../../docs/R187-SHADER-ADDONS.md).
 *
 * The #1409 packet splits the 52 r187 shader modules into four families, and
 * each family's PR may only credit its own modules with a per-uniform pixel
 * comparison. A family PR that quietly widened the claim — marking a module
 * done on the strength of another family's fixture, or linking a module to a
 * page that does not draw it — would inflate the evidence without any browser
 * test noticing, because the browser test only runs the pages that exist.
 *
 * These checks read the document and the fixture sources, not a renderer:
 *
 * 1. every module in the blur family (#1409b) has exactly one row, and its
 *    regression cell points at `addon-blur-page.mjs`;
 * 2. no module outside the blur family points at `addon-blur-page.mjs`, so the
 *    blur page is not standing in for a module it does not draw;
 * 1b. same for the colour family (#1409c) and `addon-color-page.mjs`;
 * 1c. same for the screen-space family (#1409d-a) and `addon-rest-a-page.mjs`;
 * 3. each credited page really names its module, so a row cannot cite a page
 *    that never draws the shader;
 * 4. the row count is still 52, matching the modules shipped in r187, so
 *    a row cannot be added or dropped by accident.
 */

const read = (rel) =>
  readFileSync(new URL("../../../" + rel, import.meta.url), "utf8");

const doc = read("docs/R187-SHADER-ADDONS.md");
const rows = doc.split("\n").filter((line) => line.startsWith("| ["));

/** The blur family this packet owns. */
const BLUR_FAMILY = [
  "HorizontalBlurShader",
  "VerticalBlurShader",
  "HorizontalTiltShiftShader",
  "VerticalTiltShiftShader",
  "ConvolutionShader",
];

/** The colour family this packet owns. */
const COLOR_FAMILY = [
  "BrightnessContrastShader",
  "HueSaturationShader",
  "ColorCorrectionShader",
  "ColorifyShader",
  "ExposureShader",
];

/** The screen-space family #1409d-a owns. */
const REST_A_FAMILY = [
  "BleachBypassShader",
  "BlendShader",
  "CopyShader",
  "KaleidoShader",
  "LuminosityHighPassShader",
  "MirrorShader",
  "RGBShiftShader",
  "SepiaShader",
  "UnpackDepthRGBAShader",
  "VignetteShader",
];

/** The screen-space and output family #1409d-b owns. */
const REST_B_FAMILY = [
  "FocusShader",
  "FreiChenShader",
  "SobelOperatorShader",
  "NormalMapShader",
  "TriangleBlurShader",
  "ACESFilmicToneMappingShader",
  "OutputShader",
];

/**
 * Shared harness comparisons by module.
 */
const SCENE_FAMILY = {
  BokehShader: "dof",
  DepthLimitedBlurShader: "dof",
  BokehShader2: "dof2",
  DOFMipMapShader: "dof2",
  GTAOShader: "ao",
  SAOShader: "ao",
  SSAOShader: "ssao",
  PoissonDenoiseShader: "ssao",
  SSRShader: "trace",
  FXAAShader: "trace",
  HalftoneShader: "motion",
  VelocityShader: "motion",
  SubsurfaceScatteringShader: "lit",
  ToonShader: "lit",
  VolumeShader: "volume",
  WaterRefractionShader: "volume",
  SMAAShader: "smaa",
};

/** `[Module](url) ... | Regression cell |` -> `{ name, regression }`. */
function parseRow(line) {
  const name = /^\| \[(\w+)\]/.exec(line)?.[1];
  const cells = line.split("|");
  const regression = cells[cells.length - 2] ?? "";
  return { name, regression };
}

const parsed = rows.map(parseRow).filter((row) => row.name !== undefined);

it("gives every blur-family module exactly one row pointing at the blur page", () => {
  for (const name of BLUR_FAMILY) {
    const matching = parsed.filter((row) => row.name === name);
    expect(matching.length, `${name} has exactly one row`).toBe(1);
    expect(
      matching[0].regression,
      `${name} cites the blur-family comparison`,
    ).toContain("addon-blur-page.mjs");
  }
});

it("does not let the blur page stand in for any other module", () => {
  const blur = new Set(BLUR_FAMILY);
  const outsiders = parsed.filter(
    (row) =>
      !blur.has(row.name) && row.regression.includes("addon-blur-page.mjs"),
  );
  expect(
    outsiders.map((row) => row.name),
    "only the blur family points at addon-blur-page.mjs",
  ).toEqual([]);
});

it("gives every colour-family module exactly one row pointing at the colour page", () => {
  for (const name of COLOR_FAMILY) {
    const matching = parsed.filter((row) => row.name === name);
    expect(matching.length, `${name} has exactly one row`).toBe(1);
    expect(
      matching[0].regression,
      `${name} cites the colour-family comparison`,
    ).toContain("addon-color-page.mjs");
  }
});

it("does not let the colour page stand in for any other module", () => {
  const colour = new Set(COLOR_FAMILY);
  const outsiders = parsed.filter(
    (row) =>
      !colour.has(row.name) && row.regression.includes("addon-color-page.mjs"),
  );
  expect(
    outsiders.map((row) => row.name),
    "only the colour family points at addon-color-page.mjs",
  ).toEqual([]);
});

it("has a credited blur page that names each blur module it is cited for", () => {
  const pages = new Map();
  for (const name of BLUR_FAMILY) {
    const row = parsed.find((candidate) => candidate.name === name);
    const page = /addon-blur-page\.mjs/.exec(row.regression)?.[0];
    expect(page, `${name} cites a page`).toBeTruthy();
    pages.set(name, read("tests/browser/fixtures/" + page));
  }
  for (const [name, source] of pages) {
    expect(source, `${name} is drawn by the page`).toContain(name);
    expect(source, `${name} is compared with recorded r187 texels`).toContain(
      "./recorded/addon-blur-page.json",
    );
  }
});

it("has a credited colour page that names each colour module it is cited for", () => {
  const pages = new Map();
  for (const name of COLOR_FAMILY) {
    const row = parsed.find((candidate) => candidate.name === name);
    const page = /addon-color-page\.mjs/.exec(row.regression)?.[0];
    expect(page, `${name} cites a page`).toBeTruthy();
    pages.set(name, read("tests/browser/fixtures/" + page));
  }
  for (const [name, source] of pages)
    expect(source, `${name} is imported by the page`).toContain(name);
});

it("gives every screen-space module exactly one row pointing at the rest-a page", () => {
  for (const name of REST_A_FAMILY) {
    const matching = parsed.filter((row) => row.name === name);
    expect(matching.length, `${name} has exactly one row`).toBe(1);
    expect(
      matching[0].regression,
      `${name} cites the screen-space comparison`,
    ).toContain("addon-rest-a-page.mjs");
  }
});

it("does not let the rest-a page stand in for any other module", () => {
  const restA = new Set(REST_A_FAMILY);
  const outsiders = parsed.filter(
    (row) =>
      !restA.has(row.name) && row.regression.includes("addon-rest-a-page.mjs"),
  );
  expect(
    outsiders.map((row) => row.name),
    "only the screen-space family points at addon-rest-a-page.mjs",
  ).toEqual([]);
});

it("has a credited rest-a page that names each screen-space module it is cited for", () => {
  const pages = new Map();
  for (const name of REST_A_FAMILY) {
    const row = parsed.find((candidate) => candidate.name === name);
    const page = /addon-rest-a-page\.mjs/.exec(row.regression)?.[0];
    expect(page, `${name} cites a page`).toBeTruthy();
    pages.set(name, read("tests/browser/fixtures/" + page));
  }
  for (const [name, source] of pages) {
    expect(source, `${name} is drawn by the page`).toContain(name);
    expect(source, `${name} is compared with recorded r187 texels`).toContain(
      "./recorded/addon-rest-a-page.json",
    );
  }
});

it("gives every rest-b module exactly one row pointing at the rest-b page", () => {
  for (const name of REST_B_FAMILY) {
    const matching = parsed.filter((row) => row.name === name);
    expect(matching.length, `${name} has exactly one row`).toBe(1);
    expect(
      matching[0].regression,
      `${name} cites the rest-b comparison`,
    ).toContain("addon-rest-b-page.mjs");
  }
});

it("does not let the rest-b page stand in for any other module", () => {
  const restB = new Set(REST_B_FAMILY);
  const outsiders = parsed.filter(
    (row) =>
      !restB.has(row.name) && row.regression.includes("addon-rest-b-page.mjs"),
  );
  expect(
    outsiders.map((row) => row.name),
    "only the rest-b family points at addon-rest-b-page.mjs",
  ).toEqual([]);
});

it("links each scene module to its comparison page", () => {
  expect(Object.keys(SCENE_FAMILY)).toHaveLength(17);
  expect(SCENE_MODULES).toHaveLength(17);
  for (const [name, family] of Object.entries(SCENE_FAMILY)) {
    const fixture =
      "tests/browser/fixtures/addon-scene-" + family + "-page.mjs";
    expect(
      SCENE_MODULES.find((row) => row.module === name)?.fixture,
      name,
    ).toBe(fixture);
    const matching = parsed.filter((row) => row.name === name);
    expect(matching, name).toHaveLength(1);
    expect(matching[0].regression.trim(), name).toBe(
      "[scene " + family + "](../" + fixture + ")",
    );
    const page = read(fixture);
    expect(page, name).toContain(name);
    expect(page, name).toContain("createAddonSceneInputs");
  }
});

it("has a credited rest-b page that replays each module it is cited for", () => {
  for (const name of REST_B_FAMILY) {
    // The page draws this schedule and replays one recorded r187 row for each.
    const scheduled = REST_B_ROWS.filter((row) => row.module === name);
    expect(scheduled.length, `${name} has rows`).toBeGreaterThan(1);
    recordedRows(
      "addon-rest-b-page",
      onBothBackends(scheduled.map((row) => row.id)),
    );
  }
});

it("still covers every shader module in the r187 package", () => {
  // The table lists the 52 modules shipped in three 0.187.0 and nothing else.
  const modules = reference("shader modules");
  expect(modules).toHaveLength(52);
  expect(new Set(parsed.map((row) => row.name))).toEqual(new Set(modules));
  expect(parsed).toHaveLength(52);
});

it("documents NormalMapShader.scale as unread in the r187 source", () => {
  // The r187 module declares `scale`, but its fragment shader reads only
  // `height` and `resolution`, so no row is drawn for it.
  const line = doc
    .split("\n")
    .find((candidate) => candidate.startsWith("| [NormalMapShader]"));
  expect(line, "NormalMapShader has a table row").toBeDefined();
  expect(line, "the table documents the unread scale uniform").toContain(
    "scale",
  );
});

it("accounts for every export of the multi-export shader modules", () => {
  const extraPages =
    // The helpers page replays one group of r187 values for each module name.
    read("tests/browser/fixtures/recorded/addon-scene-helpers-page.json") +
    read("tests/browser/fixtures/toon-styles-page.ts");
  const generators = read(
    "packages/fourjs/tests/r187-shader-addons-helpers.test.mjs",
  );
  const modules = reference("multi-export shader modules");
  for (const [name, family] of Object.entries(SCENE_FAMILY)) {
    if (!(name in modules)) continue;
    const source =
      read("tests/browser/fixtures/addon-scene-" + family + "-page.mjs") +
      extraPages;
    for (const { name: key, shader } of modules[name]) {
      const evidence = shader ? source : generators;
      expect(evidence, name + "." + key).toMatch(
        new RegExp("\\b" + key + "\\b"),
      );
    }
  }
});
