import { SCENE_MODULES } from "../../../tests/browser/fixtures/addon-rest-b-expected.mjs";
import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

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
 *    whose source never imports the shader;
 * 4. the row count is still 52, matching the modules in the pinned package, so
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
  for (const [name, source] of pages)
    expect(source, `${name} is imported by the page`).toContain(name);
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
  for (const [name, source] of pages)
    expect(source, `${name} is imported by the page`).toContain(name);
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

it("has a credited rest-b page that names each module it is cited for", () => {
  const page = read("tests/browser/fixtures/addon-rest-b-page.mjs");
  for (const name of REST_B_FAMILY) {
    // `OutputShader` and `ACESFilmicToneMappingShader` are driven through
    // three's `OutputPass` and `ACESFilmicToneMappingShader` passes; the rest
    // are imported by name from the addons directory.
    const imported = name === "OutputShader" ? "OutputPass" : name;
    expect(page, `${name} is imported by the page`).toContain(imported);
  }
});

it("still covers every shader module in the pinned r187 package", () => {
  const installed = readdirSync(
    new URL(
      "../../../node_modules/three/examples/jsm/shaders",
      import.meta.url,
    ),
  ).filter((file) => file.endsWith(".js"));
  // The table lists the 52 modules of the pinned package and nothing else.
  expect(installed.length).toBe(52);
  expect(parsed.length).toBe(52);
  const names = new Set(parsed.map((row) => row.name));
  for (const file of installed)
    expect(names.has(file.replace(/\.js$/, "")), `${file} has a row`).toBe(
      true,
    );
});

it("documents NormalMapShader.scale as unread against the pinned r187 source", () => {
  // The rest-b table says `NormalMapShader.scale` is declared by the module
  // but never read by the r187 fragment, so no row is drawn for it. Pin that
  // against the installed source: if a three.js revision started reading
  // `scale` (or stopped declaring it), the documented "unread" note — and the
  // decision not to draw a row that would be constant by construction — has
  // to be revisited, and this fails until it is.
  const source = read(
    "node_modules/three/examples/jsm/shaders/NormalMapShader.js",
  );
  const fragment = /fragmentShader:[^`]*`([^`]*)`/.exec(source)?.[1] ?? "";
  expect(fragment, "the fragment source was found").not.toBe("");
  expect(fragment, "the r187 fragment reads height").toContain("height");
  expect(fragment, "the r187 fragment reads resolution").toContain(
    "resolution",
  );
  expect(
    /\bscale\b/.test(fragment),
    "the r187 fragment never reads scale",
  ).toBe(false);
  expect(source, "the module still declares the scale uniform").toContain(
    "'scale'",
  );
  const line = doc
    .split("\n")
    .find((candidate) => candidate.startsWith("| [NormalMapShader]"));
  expect(line, "NormalMapShader has a table row").toBeDefined();
  expect(line, "the table documents the unread scale uniform").toContain(
    "scale",
  );
});

it("accounts for every export of the multi-export shader modules", async () => {
  const extraPages =
    read("tests/browser/fixtures/addon-scene-helpers-page.mjs") +
    read("tests/browser/fixtures/toon-styles-page.ts");
  const generators = read(
    "packages/fourjs/tests/r187-shader-addons-helpers.test.mjs",
  );
  for (const [name, family] of Object.entries(SCENE_FAMILY)) {
    const module = await import("three/addons/shaders/" + name + ".js");
    if (Object.keys(module).length < 2) continue;
    const source =
      read("tests/browser/fixtures/addon-scene-" + family + "-page.mjs") +
      extraPages;
    for (const key of Object.keys(module)) {
      const evidence = module[key]?.fragmentShader ? source : generators;
      expect(evidence, name + "." + key).toMatch(
        new RegExp("\\b" + key + "\\b"),
      );
    }
  }
});
