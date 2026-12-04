import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Per-packet scope audit for #1409e-6.
 *
 * This packet owns exactly `HalftoneShader` and `VelocityShader`, draws them on
 * the shared #1409e scene-input harness through the new
 * `addon-scene-motion-page.mjs`, and touches neither the seventeen-row shared
 * table (`docs/R187-SHADER-ADDONS.md`, owned by #1409e-9) nor the shared scope
 * test's `SCENE_FAMILY` list.
 *
 * These checks read fixture sources, not a renderer.
 */

const read = (rel) =>
  readFileSync(new URL("../../../" + rel, import.meta.url), "utf8");

/** The two modules this packet owns — and nothing else. */
const MODULES = ["HalftoneShader", "VelocityShader"];

const page = read("tests/browser/fixtures/addon-scene-motion-page.mjs");
const expected = read("tests/browser/fixtures/addon-scene-motion-expected.mjs");
const check = read("tests/browser/fixtures/addon-scene-motion-check.ts");

describe("#1409e-6 page scope", () => {
  it("draws both modules this packet owns", () => {
    expect(MODULES).toEqual(["HalftoneShader", "VelocityShader"]);
    for (const name of MODULES)
      expect(page, `${name} is drawn by the page`).toContain(name);
  });

  it("imports both modules from the r187 addons directory", () => {
    expect(page, "HalftoneShader is imported from three/addons").toMatch(
      /import\s*\{\s*HalftoneShader\s*\}\s*from\s*"three\/addons\/shaders\/HalftoneShader\.js"/,
    );
    expect(page, "VelocityShader is imported from three/addons").toMatch(
      /import\s*\{\s*VelocityShader\s*\}\s*from\s*"three\/addons\/shaders\/VelocityShader\.js"/,
    );
  });

  it("samples the shared harness rather than rebuilding the scene", () => {
    expect(page, "the page imports the #1409e-0 harness").toMatch(
      /import\s*\{\s*createAddonSceneInputs\s*\}\s*from\s*"\.\/addon-scene-inputs-page\.mjs"/,
    );
    expect(
      /new\s+PerspectiveCamera/.test(page),
      "the page does not build its own harness camera",
    ).toBe(false);
    expect(/lookAt\s*\(/.test(page), "the page does not call lookAt").toBe(
      false,
    );
  });

  it("imports no three/src module beside three or three/addons", () => {
    expect(
      /from\s+"three\/src\//.test(page),
      "the page does not import three/src (#1486's guard)",
    ).toBe(false);
  });

  it("uses no wall clock and no random source", () => {
    for (const source of [page, expected])
      expect(
        /Date\.now|Math\.random|performance\.now/.test(source),
        "no clock or random source",
      ).toBe(false);
  });

  it("leaves the shared table and scope test to #1409e-9", () => {
    for (const source of [page, expected, check]) {
      expect(
        source.includes("SCENE_FAMILY"),
        "this packet does not define SCENE_FAMILY",
      ).toBe(false);
    }
    expect(page, "the page does not name the shared table").not.toContain(
      "R187-SHADER-ADDONS",
    );
  });
});

describe("#1409e-6 oracle scope", () => {
  it("imports no renderer and no fourJS package", () => {
    const imports = [...expected.matchAll(/from\s+"([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(imports, "the oracle imports exactly one module").toEqual([
      "./addon-scene-inputs-expected.mjs",
    ]);
    expect(
      /from\s+"(?:@fourjs\/|three)/.test(expected),
      "no renderer or package import",
    ).toBe(false);
  });

  it("exports the two row schedules and the two ports", () => {
    for (const name of [
      "HALFTONE_ROWS",
      "VELOCITY_ROWS",
      "TEXELS",
      "halftoneExpected",
      "halftoneFootprint",
      "halftoneUniformFootprint",
      "velocityDelta",
      "velocityPacked",
      "velocityNative",
      "packDepthToRG",
      "HALFTONE_EXACT_MEASURED",
      "HALFTONE_SCATTER_DELTA",
      "VELOCITY_PACKED_MEASURED",
    ])
      expect(expected, `${name} is exported`).toMatch(
        new RegExp(`export (const|function) ${name}\\b`),
      );
  });

  it("ports the module's float32 rand, not a widened stand-in", () => {
    // The plan requires the second Halftone row to port
    // `fract(sin(dot(seed, vec2(12.9898, 78.233))) * 43758.5453)` in float32.
    expect(expected, "the hash constants are the module's").toContain(
      "12.9898",
    );
    expect(expected).toContain("78.233");
    expect(expected).toContain("43758.5453");
    expect(expected, "the hash computes float32 via Math.fround").toContain(
      "Math.fround",
    );
  });

  it("states that Velocity is not a screen filter and names its uniforms", () => {
    for (const uniform of [
      "modelMatrixPrev",
      "currentProjectionViewMatrix",
      "previousProjectionViewMatrix",
    ])
      expect(expected, `${uniform} is the module's`).toContain(uniform);
    expect(
      expected,
      "the oracle says the velocity stage is a vertex stage",
    ).toMatch(/vertex/);
  });

  it("packs the delta the way the module's fragment does", () => {
    // `vel = (ndcCurrent - ndcPrevious) * 0.5; vel = vel * 0.5 + 0.5;`
    expect(expected, "the fragment's two halvings are ported").toContain(
      "* 0.25 + 0.5",
    );
    expect(expected, "packDepthToRG's low byte is fract(v * 256)").toContain(
      "* 256",
    );
  });
});

describe("#1409e-6 check scope", () => {
  it("registers one test and covers both modules", () => {
    expect(
      check.match(/^export function registerAddonSceneMotionTest/m),
      "one exported registration",
    ).not.toBeNull();
    expect(check.match(/\btest\(/g)?.length, "exactly one browser test").toBe(
      1,
    );
    for (const name of MODULES)
      expect(check, `${name} has rows in the check`).toContain(name);
    for (const uniform of ["radius", "rotateR", "scatter"])
      expect(check, `${uniform} has a row pair`).toContain(uniform);
  });

  it("runs the page under both Playwright projects", () => {
    const chromium = read("tests/browser/addon-scene-motion.spec.ts");
    const webgpu = read("tests/browser/webgpu/addon-scene-motion.spec.ts");
    expect(chromium).toContain("registerAddonSceneMotionTest");
    expect(webgpu).toContain("registerAddonSceneMotionTest");
    expect(chromium, "the chromium spec does not skip").not.toMatch(
      /test\.skip|test\.fixme/,
    );
    expect(check, "the check does not skip").not.toMatch(
      /test\.skip|test\.fixme/,
    );
  });
});
