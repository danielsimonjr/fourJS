import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Per-packet scope audit for #1409e-7.
 *
 * This packet owns exactly `SubsurfaceScatteringShader` and `ToonShader`,
 * draws them on the shared #1409e scene-input harness's sphere through the new
 * `addon-scene-lit-page.mjs`, and touches neither the seventeen-row shared
 * table (`docs/R187-SHADER-ADDONS.md`, owned by #1409e-9) nor the shared scope
 * test's `SCENE_FAMILY` list.
 *
 * These checks read fixture sources, not a renderer.
 */

const read = (rel) =>
  readFileSync(new URL("../../../" + rel, import.meta.url), "utf8");

/** The two modules this packet owns — and nothing else. */
const MODULES = ["SubsurfaceScatteringShader", "ToonShader"];

/** The `ToonShader.js` styles this packet does not draw: everything beside the two-band style. */
const UNDRAWN_TOON_STYLES = [
  "ToonShader1",
  "ToonShaderHatching",
  "ToonShaderDotted",
];

const page = read("tests/browser/fixtures/addon-scene-lit-page.mjs");
const expected = read("tests/browser/fixtures/addon-scene-lit-expected.mjs");
const check = read("tests/browser/fixtures/addon-scene-lit-check.ts");

// The oracle module imports no renderer, so the pins below can call it in
//-process. Top-level await is fine here; the describe bodies stay synchronous.
const oracle =
  await import("../../../tests/browser/fixtures/addon-scene-lit-expected.mjs");

describe("#1409e-7 page scope", () => {
  it("draws both modules this packet owns", () => {
    expect(MODULES).toEqual(["SubsurfaceScatteringShader", "ToonShader"]);
    for (const name of MODULES)
      expect(page, `${name} is drawn by the page`).toContain(name);
  });

  it("imports both modules from the r187 addons directory", () => {
    expect(
      page,
      "SubsurfaceScatteringShader is imported from three/addons",
    ).toMatch(
      /import\s*\{\s*SubsurfaceScatteringShader\s*\}\s*from\s*"three\/addons\/shaders\/SubsurfaceScatteringShader\.js"/,
    );
    expect(page, "ToonShader2 is imported from three/addons").toMatch(
      /import\s*\{\s*ToonShader2\s*\}\s*from\s*"three\/addons\/shaders\/ToonShader\.js"/,
    );
  });

  it("draws the two-band style only and names the styles it did not draw", () => {
    expect(page, "the two-band style is what the page draws").toContain(
      "ToonShader2",
    );
    for (const style of UNDRAWN_TOON_STYLES)
      expect(
        page.includes(style) ||
          expected.includes(style) ||
          check.includes(style),
        `${style} is named only as not drawn`,
      ).toBe(false);
    expect(
      expected,
      "the oracle states the packet draws the two-band style",
    ).toMatch(/two-band/);
  });

  it("samples the shared harness rather than rebuilding the scene", () => {
    expect(page, "the page imports the #1409e-0 harness").toMatch(
      /import\s*\{\s*createAddonSceneInputs\s*\}\s*from\s*"\.\/addon-scene-inputs-page\.mjs"/,
    );
    expect(
      /new\s+PerspectiveCamera/.test(page),
      "the page does not build its own harness camera",
    ).toBe(false);
    const looks = page.match(/\blookAt\(/g) ?? [];
    expect(looks.length, "the only lookAt call is the light's aim").toBe(1);
    expect(page, "the light is what is aimed").toMatch(/light\.lookAt\(/);
    expect(page, "the camera is never re-aimed").not.toMatch(
      /camera\.lookAt\(/,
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

describe("#1409e-7 oracle scope", () => {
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
      "SUBSURFACE_ROWS",
      "TOON_ROWS",
      "LIT_TEXELS",
      "subsurfaceExpected",
      "subsurfaceTerms",
      "toonExpected",
      "litExpected",
      "sphereFrame",
      "SUBSURFACE_MEASURED",
      "TOON_MEASURED",
      "LIT_ENGINE_MEASURED",
    ])
      expect(expected, `${name} is exported`).toMatch(
        new RegExp(`export (const|function) ${name}\\b`),
      );
  });

  it("ports the module's merged uniforms, not a shortcut", () => {
    // The Phong merge: BRDF_Lambert's reciprocal pi, F_Schlick's optimized
    // constants, G = 0.25 and D's (shininess * 0.5 + 1) normalization.
    expect(expected, "the lambert reciprocal pi is ported").toContain(
      "/ Math.PI",
    );
    expect(expected, "F_Schlick's optimized constants are ported").toContain(
      "5.55473",
    );
    expect(expected).toContain("6.98316");
    expect(expected, "D_BlinnPhong's normalization is ported").toContain(
      "0.5 + 1",
    );
    expect(expected, "the implicit geometry term is ported").toContain("0.25");
    // RE_Direct_Scattering: the seven thickness uniforms by name.
    for (const uniform of [
      "thicknessMap",
      "thicknessColor",
      "thicknessDistortion",
      "thicknessAmbient",
      "thicknessAttenuation",
      "thicknessPower",
      "thicknessScale",
    ])
      expect(expected, `${uniform} is the module's`).toContain(uniform);
  });

  it("ports the two-band thresholds on the un-normalized light position", () => {
    expect(
      expected,
      "band one multiplies below the length-1 threshold",
    ).toMatch(/weighted\(light\) < 1/);
    expect(
      expected,
      "band two multiplies below the length-0.5 threshold",
    ).toMatch(/weighted\(camera\) < 0\.5/);
    expect(expected, "the camera weight clamps at the module's 0.4").toMatch(
      /Math\.max\(n\[2\], 0\.4\)/,
    );
    expect(
      expected,
      "the light dot clamps below at zero like the module's max",
    ).toMatch(/Math\.max\(dot\(n, u\.dirLightPos\), 0\)/);
  });
});

describe("#1409e-7 check scope", () => {
  it("registers one test and covers both modules", () => {
    expect(
      check.match(/^export function registerAddonSceneLitTest/m),
      "one exported registration",
    ).not.toBeNull();
    expect(check.match(/\btest\(/g)?.length, "exactly one browser test").toBe(
      1,
    );
    for (const name of MODULES)
      expect(check, `${name} has rows in the check`).toContain(name);
    expect(check, "thicknessPower has a row pair").toContain("thicknessPower");
    expect(check, "uDirLightPos has a row pair").toContain("uDirLightPos");
  });

  it("runs the page under both Playwright projects", () => {
    const chromium = read("tests/browser/addon-scene-lit.spec.ts");
    const webgpu = read("tests/browser/webgpu/addon-scene-lit.spec.ts");
    expect(chromium).toContain("registerAddonSceneLitTest");
    expect(webgpu).toContain("registerAddonSceneLitTest");
    expect(chromium, "the chromium spec does not skip").not.toMatch(
      /test\.skip|test\.fixme/,
    );
    expect(check, "the check does not skip").not.toMatch(
      /test\.skip|test\.fixme/,
    );
  });
});

describe("#1409e-7 oracle arithmetic (pinned, renderer-free)", () => {
  // The browser rows hold each engine to the CPU port within measured terms;
  // these pins hold the PORT to exact float64 arithmetic so an oracle edit
  // cannot drift under its own measured term. Every pinned configuration is
  // one whose closed form this file's header documents.

  const frame = (normal, viewDir) => ({ normal, viewDir });

  it("predicts the scattering-only backlit fragment in closed form", () => {
    // n = v = (0,0,1), L = (0.6, 0, -0.8): dotNL = -0.8 saturates to 0, so the
    // Phong terms vanish; scatteringHalf = normalize((0.6, 0, -0.7)) has
    // z = -0.7/sqrt(0.85), the lobe input is 0.7/sqrt(0.85), and with the
    // authored thickness configuration the fragment is
    // (scatteringDot + 0) * tint * attenuation with scatteringDot =
    // (0.7/sqrt(0.85))^power * 10.
    const u = {
      ...oracle.SUBSURFACE_UNIFORMS,
      thicknessPower: 2,
      lightDirection: [0.6, 0, -0.8],
    };
    const out = oracle.subsurfaceExpected(frame([0, 0, 1], [0, 0, 1]), u);
    const lobe = 0.7 / Math.sqrt(0.85);
    const scatteringDot = lobe * lobe * 10;
    const expectedChannels = [0.9, 0.5, 0.35].map(
      (t) => scatteringDot * t * u.thicknessAttenuation,
    );
    for (let channel = 0; channel < 3; channel++)
      expect(
        Math.abs(out[channel] - expectedChannels[channel]),
        `scattering-only channel ${String(channel)}`,
      ).toBeLessThan(1e-12);
    expect(out[3]).toBe(1);
    const terms = oracle.subsurfaceTerms(frame([0, 0, 1], [0, 0, 1]), u);
    expect(terms.dotNL).toBe(0);
    expect(Math.abs(terms.scatteringInput - lobe)).toBeLessThan(1e-12);
  });

  it("predicts the lit Phong fragment in closed form", () => {
    // n = v = (0,0,1), L = (0.8, 0, 0.6): dotNL = 0.6, the scattering lobe
    // input saturates to 0 (the half vector points toward the camera), so the
    // fragment is the Phong diffuse plus the Blinn-Phong specular alone.
    const u = {
      ...oracle.SUBSURFACE_UNIFORMS,
      thicknessPower: 2,
      lightDirection: [0.8, 0, 0.6],
    };
    const out = oracle.subsurfaceExpected(frame([0, 0, 1], [0, 0, 1]), u);
    const dotNL = 0.6;
    const irradiance = dotNL; // light colour is 1
    const diffuse = u.diffuse.map((c) => (irradiance * c) / Math.PI);
    const halfDir = [0.4472135954999579, 0, 0.8944271909999159];
    const dotNH = halfDir[2];
    const dotVH = halfDir[2];
    const fresnel = 2 ** ((-5.55473 * dotVH - 6.98316) * dotVH);
    const D =
      ((u.shininess * 0.5 + 1) / Math.PI) * Math.pow(dotNH, u.shininess);
    for (let channel = 0; channel < 3; channel++) {
      const F = u.specular[channel] * (1 - fresnel) + fresnel;
      const specular = irradiance * (F * 0.25 * D);
      expect(
        Math.abs(out[channel] - (diffuse[channel] + specular)),
        `lit Phong channel ${String(channel)}`,
      ).toBeLessThan(1e-12);
    }
  });

  it("applies the toon bands on the un-normalized light position", () => {
    const u = { ...oracle.TOON_UNIFORMS, dirLightPos: [0, 0, 2] };
    // n = (0,0,1): light = 2, camera = 1; both band lengths clear their
    // thresholds, so the fragment is the base colour.
    expect(oracle.toonExpected(frame([0, 0, 1], [0, 0, 1]), u)).toEqual([
      ...oracle.TOON_UNIFORMS.baseColor,
      1,
    ]);
    // uDirLightPos (0, 0, 0.5): light = 0.5, the band-one length is
    // sqrt(3) * (ambient + 0.6 * 0.5) < 1, so band one multiplies; camera = 1
    // keeps band two off.
    const dim = { ...u, dirLightPos: [0, 0, 0.5] };
    expect(oracle.toonExpected(frame([0, 0, 1], [0, 0, 1]), dim)).toEqual(
      oracle.TOON_UNIFORMS.baseColor
        .map((c) => c * oracle.TOON_UNIFORMS.lineColor1[0])
        .concat(1),
    );
    // The camera clamp: n = (0.916515138991168, 0, 0.4) is unit with n_z at
    // the module's 0.4 clamp, so camera = 0.4; with the authored light colour
    // the band-two length is sqrt(3) * (ambient + 0.6 * 0.4) < 0.5, and the
    // light dot 0.2 keeps band one on, so both bands multiply.
    const clamped = { ...u, dirLightPos: [0, 0, 0.5] };
    expect(
      oracle.toonExpected(
        frame([0.916515138991168, 0, 0.4], [0, 0, 1]),
        clamped,
      ),
    ).toEqual(
      oracle.TOON_UNIFORMS.baseColor
        .map((c, i) => c * oracle.TOON_UNIFORMS.lineColor1[i])
        .map((c, i) => c * oracle.TOON_UNIFORMS.lineColor2[i])
        .concat(1),
    );
    // The band-one threshold sits at dot = (1/sqrt(3) - ambient) / lightColor
    // with the authored colours: a weight just above it keeps band one off,
    // one just below turns it on (camera = 1 keeps band two off in both).
    const threshold =
      (1 / Math.sqrt(3) - oracle.TOON_UNIFORMS.ambientColor) /
      oracle.TOON_UNIFORMS.lightColor;
    const above = { ...u, dirLightPos: [0, 0, threshold + 1e-6] };
    expect(
      oracle.toonExpected(frame([0, 0, 1], [0, 0, 1]), above)[0],
    ).toBeCloseTo(oracle.TOON_UNIFORMS.baseColor[0], 12);
    const below = { ...u, dirLightPos: [0, 0, threshold - 1e-6] };
    expect(
      oracle.toonExpected(frame([0, 0, 1], [0, 0, 1]), below)[0],
    ).toBeCloseTo(
      oracle.TOON_UNIFORMS.baseColor[0] * oracle.TOON_UNIFORMS.lineColor1[0],
      12,
    );
  });

  it("frames the sphere gate with the harness oracle's own normal", () => {
    const gate = oracle.sphereFrame(23, 14);
    expect(gate).not.toBeNull();
    const packed = oracle.sceneTexel(23, 14).normal;
    // The plane-point frame trails the analytic ray normal by the tessellation
    // sagitta window (~1e-4); the pin is the basis agreement, not the value.
    for (let channel = 0; channel < 3; channel++)
      expect(
        Math.abs(gate.normal[channel] - (2 * packed[channel] - 1)),
        `frame channel ${String(channel)}`,
      ).toBeLessThan(1e-3);
  });
});
