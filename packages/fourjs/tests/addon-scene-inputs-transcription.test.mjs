import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Challenger source probe for the #1409e-0 scene-input harness.
 *
 * Two claims in that packet's write-up can only be falsified by reading files,
 * not by running a renderer, so they are checked here:
 *
 * 1. the oracle's `packNormalToRGB` / `unpackRGBToNormal` and its window-depth
 *    closed form are transcriptions of what r187 actually runs — pinned against
 *    the installed `three` source, so a future three.js revision (or a typo in
 *    the transcription) fails here rather than quietly moving the oracle;
 * 2. the packet left `docs/R187-SHADER-ADDONS.md`, the shared scope test and
 *    the parity ledger alone, and the harness page keeps the module graph the
 *    #1486 guard requires (no `three/src` import beside `three/tsl` /
 *    `three/webgpu`).
 */

const read = (rel) =>
  readFileSync(new URL("../../../" + rel, import.meta.url), "utf8");

describe("the oracle's arithmetic is the arithmetic r187 runs", () => {
  it("packing.glsl.js still defines packNormalToRGB and unpackRGBToNormal the transcribed way", () => {
    const chunk = read(
      "node_modules/three/src/renderers/shaders/ShaderChunk/packing.glsl.js",
    );
    expect(chunk, "packNormalToRGB is still defined").toMatch(
      /vec3\s+packNormalToRGB\s*\(/,
    );
    expect(
      /vec3\s+packNormalToRGB[\s\S]*?return\s+normalize\s*\(\s*normal\s*\)\s*\*\s*0\.5\s*\+\s*0\.5\s*;/.test(
        chunk,
      ),
      "packNormalToRGB is still normalize(normal) * 0.5 + 0.5",
    ).toBe(true);
    expect(
      /vec3\s+unpackRGBToNormal[\s\S]*?return\s+2\.0\s*\*\s*rgb(?:\.xyz)?\s*-\s*1\.0\s*;/.test(
        chunk,
      ),
      "unpackRGBToNormal is still 2.0 * rgb - 1.0",
    ).toBe(true);
  });

  it("packing.glsl.js still derives perspective window depth the way the oracle's closed form does", () => {
    const chunk = read(
      "node_modules/three/src/renderers/shaders/ShaderChunk/packing.glsl.js",
    );
    // The oracle's windowDepth is the algebraic inverse of
    // viewZToPerspectiveDepth for viewZ = -distance; pin the shader side.
    expect(
      /float\s+viewZToPerspectiveDepth[\s\S]*?return\s*\(\s*\(\s*near\s*\+\s*viewZ\s*\)\s*\*\s*far\s*\)\s*\/\s*\(\s*\(\s*far\s*-\s*near\s*\)\s*\*\s*viewZ\s*\)/.test(
        chunk,
      ),
      "viewZToPerspectiveDepth is still ((near + viewZ) * far) / ((far - near) * viewZ)",
    ).toBe(true);
  });

  it("GTAOShadergetDepth still reads .r and getViewNormal still unpacks for the default NORMAL_VECTOR_TYPE", () => {
    const source = read(
      "node_modules/three/examples/jsm/shaders/GTAOShader.js",
    );
    // The harness's tDepth is window depth in .r, and its tNormal is packed.
    expect(source, "NORMAL_VECTOR_TYPE defaults to 1").toMatch(
      /NORMAL_VECTOR_TYPE\s*:\s*1/,
    );
    expect(
      /float\s+getDepth\s*\([^)]*\)\s*\{[\s\S]*?textureLod\s*\(\s*tDepth\s*,[\s\S]*?\)\s*\.r\s*;/.test(
        source,
      ),
      "getDepth still returns textureLod(tDepth, uv, 0.0).r",
    ).toBe(true);
    expect(
      /NORMAL_VECTOR_TYPE\s*==\s*1[\s\S]*?unpackRGBToNormal\s*\(\s*textureLod\s*\(\s*tNormal/.test(
        source,
      ),
      "getViewNormal for type 1 still unpacks the sampled normal",
    ).toBe(true);
  });

  it("BokehShader's default DEPTH_PACKING is still 1, which is the packing the harness does not write", () => {
    const source = read(
      "node_modules/three/examples/jsm/shaders/BokehShader.js",
    );
    // The harness's DEPTH_PACKING = 0 note exists because this default is 1.
    expect(source, "the module default is still DEPTH_PACKING = 1").toMatch(
      /['"]DEPTH_PACKING['"]\s*:\s*1/,
    );
    expect(
      /#if\s+DEPTH_PACKING\s*==\s*1[\s\S]*?unpackRGBAToDepth/.test(source),
      "packing 1 still routes through unpackRGBAToDepth",
    ).toBe(true);
  });

  it("r187 RenderTarget still allocates a depth buffer by default", () => {
    // The r187 half of the harness relies on the reference target depth-testing
    // the sphere against the box, and it never opts out of the default.
    const source = read("node_modules/three/src/core/RenderTarget.js");
    expect(source, "depthBuffer defaults to true").toMatch(
      /depthBuffer\s*:\s*true/,
    );
  });
});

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
