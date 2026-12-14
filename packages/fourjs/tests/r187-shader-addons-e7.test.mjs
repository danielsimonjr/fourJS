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
      "SPHERE_PLANE_ANALYTIC_NORMAL_MAX",
      "SPHERE_PLANE_ANALYTIC_FRAGMENT_MAX",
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
      (t) =>
        (scatteringDot + oracle.SUBSURFACE_UNIFORMS.thicknessAmbient) *
        t *
        u.thicknessAttenuation,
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
    // fragment is Phong plus the authored thicknessAmbient scattering floor.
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
      const ambientScatter =
        oracle.SUBSURFACE_UNIFORMS.thicknessAmbient *
        u.thicknessColor[channel] *
        u.thicknessAttenuation;
      expect(
        Math.abs(out[channel] - (diffuse[channel] + specular + ambientScatter)),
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

// ---------------------------------------------------------------------------
// Challenger review of the packet's claims (no implementation edits).
// ---------------------------------------------------------------------------

const r187Subsurface = read(
  "node_modules/three/examples/jsm/shaders/SubsurfaceScatteringShader.js",
);
const r187Toon = read("node_modules/three/examples/jsm/shaders/ToonShader.js");
const r187Lights = read(
  "node_modules/three/src/renderers/webgl/WebGLLights.js",
);
const fourSubsurface = read("packages/materials/src/subsurface-material.ts");
const fourToon = read("packages/materials/src/toon-shader-material.ts");
const selfSource = read("packages/fourjs/tests/r187-shader-addons-e7.test.mjs");
const addonsDoc = read("docs/R187-SHADER-ADDONS.md");
const scopeTest = read(
  "packages/fourjs/tests/r187-shader-addons-scope.test.mjs",
);
const score = read("docs/parity-score.json");
const harnessPage = read("tests/browser/fixtures/addon-scene-inputs-page.mjs");
const harnessExpected = read(
  "tests/browser/fixtures/addon-scene-inputs-expected.mjs",
);

const channelDelta = (a, b) =>
  Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

const sphereSamples = oracle.LIT_TEXELS.filter((t) => t.name !== "background");

describe("#1409e-7 challenger: oracle independence", () => {
  it("the CPU port is not imported from fourJS, three, or a renderer", () => {
    expect(expected).not.toMatch(/from\s+"@fourjs\//);
    expect(expected).not.toMatch(/from\s+"three/);
    expect(expected).not.toMatch(/readPixels|WebGLRenderer|GPUDevice/);
  });

  it("the port's scattering term is the pinned module, not fourJS's graph", () => {
    expect(r187Subsurface).toContain(
      "pow(saturate(dot(geometryViewDir, -scatteringHalf)), thicknessPower) * thicknessScale",
    );
    expect(expected).toContain("thicknessPower");
    expect(expected).toContain("thicknessScale");
    expect(fourSubsurface).toContain(
      'g.light("directionalDirection").negate()',
    );
    expect(expected, "the port does not call fourJS light slots").not.toContain(
      "directionalDirection",
    );
  });

  it("the shared table and scope test credit the lit page independently of the score and harness", () => {
    expect(page).not.toContain("R187-SHADER-ADDONS");
    expect(expected).not.toContain("SCENE_FAMILY");
    expect(check).not.toContain("SCENE_FAMILY");
    expect(addonsDoc.match(/addon-scene-lit-page/g)).toHaveLength(2);
    expect(scopeTest).toContain('ToonShader: "lit"');
    expect(score).not.toContain("SubsurfaceScatteringShader");
    expect(harnessPage).not.toContain("thicknessPower");
    expect(harnessExpected).not.toContain("ToonShader2");
  });

  it("the comparison page does not import three/src", () => {
    expect(page).not.toMatch(/from\s+"three\/src\//);
    expect(expected).not.toMatch(/from\s+"three\/src\//);
    expect(check).not.toMatch(/from\s+"three\/src\//);
  });
});

describe("#1409e-7 challenger: measured bounds", () => {
  it("the documented constants are the claimed measurements rounded up one digit", () => {
    // PR / expected file: worst subsurface 2.036e-4 → 2.1e-4.
    // Toon: the bound is the binary16 store residual of authored 0.8, not a
    // rounded-up measurement (that residual is exactly 1.953125e-4).
    expect(oracle.SUBSURFACE_MEASURED).toBe(2.1e-4);
    expect(oracle.TOON_MEASURED).toBe(Math.abs(0.8 - 0.7998046875));
    expect(0.7998046875).toBe((1 + 614 / 1024) * 0.5);
    // 0.8 is a repeating binary fraction, so |0.8 − f16(0.8)| is 1.953125e-4
    // plus a ~4.4e-17 float64 remainder — that remainder is why the gate is
    // the subtraction, not the 1.953125e-4 decimal.
    expect(oracle.TOON_MEASURED - 1.953125e-4).toBeGreaterThan(0);
    expect(oracle.TOON_MEASURED - 1.953125e-4).toBeLessThan(1e-16);
    expect(oracle.SUBSURFACE_MEASURED - 2.036e-4).toBeGreaterThan(0);
    expect(oracle.SUBSURFACE_MEASURED - 2.036e-4).toBeLessThan(1e-5);
    expect(oracle.TOON_MEASURED).toBeGreaterThan(1.1e-4);
    expect(oracle.halfUnit(0.8)).toBe(2 ** -11);
    expect(oracle.TOON_MEASURED / oracle.halfUnit(0.8)).toBeCloseTo(0.4, 12);
  });

  it("four half-float write units sit well above that round-up slack", () => {
    const sample = oracle.subsurfaceExpected(oracle.sphereFrame(23, 13), {
      ...oracle.SUBSURFACE_UNIFORMS,
      thicknessPower: 2,
      lightDirection: oracle.LIGHT_VIEW,
    });
    const fourHalves = 4 * oracle.halfUnit(sample[0]);
    const slack = oracle.SUBSURFACE_MEASURED - 2.036e-4;
    expect(
      fourHalves,
      "the extra ulps dominate the 6e-6 round-up",
    ).toBeGreaterThan(10 * slack);
    expect(oracle.subsurfaceTolerance(sample[0])).toBe(
      oracle.SUBSURFACE_MEASURED + fourHalves,
    );
  });
});

describe("#1409e-7 challenger: thicknessPower 2 vs 4", () => {
  it("the pair moves every sampled sphere texel off the other row and off clear", () => {
    for (const texel of sphereSamples) {
      const a = oracle.litExpected(
        oracle.SUBSURFACE_ROWS[0],
        texel.bx,
        texel.by,
      );
      const b = oracle.litExpected(
        oracle.SUBSURFACE_ROWS[1],
        texel.bx,
        texel.by,
      );
      const pair = channelDelta(a, b);
      const offClear = Math.min(
        channelDelta(a, oracle.ROW_CLEAR),
        channelDelta(b, oracle.ROW_CLEAR),
      );
      expect(pair, `${texel.name} power 2 vs 4`).toBeGreaterThan(0.15);
      expect(offClear, `${texel.name} vs clear`).toBeGreaterThan(0.14);
    }
  });
});

describe("#1409e-7 challenger: remaining thickness uniforms", () => {
  const frame = oracle.sphereFrame(23, 13);
  const baseU = {
    ...oracle.SUBSURFACE_UNIFORMS,
    thicknessPower: 2,
    lightDirection: oracle.LIGHT_VIEW,
  };
  const base = oracle.subsurfaceExpected(frame, baseU);
  const bound = oracle.subsurfaceTolerance(base[0]);

  it("a wrong thicknessDistortion / Attenuation / Scale / Color misses the bound", () => {
    const mutants = [
      ["thicknessDistortion", 0],
      ["thicknessDistortion", 0.5],
      ["thicknessAttenuation", 0],
      ["thicknessAttenuation", 1],
      ["thicknessScale", 1],
      ["thicknessScale", 20],
      ["thicknessColor", [1, 1, 1]],
      ["thicknessMapValue", 0],
    ];
    for (const [name, value] of mutants) {
      const out = oracle.subsurfaceExpected(frame, { ...baseU, [name]: value });
      expect(
        channelDelta(out, base),
        `${name} = ${String(value)} vs authored`,
      ).toBeGreaterThan(bound);
    }
  });

  it("a non-zero thicknessAmbient would also miss the bound", () => {
    const out = oracle.subsurfaceExpected(frame, {
      ...baseU,
      thicknessAmbient: 0.1,
    });
    expect(channelDelta(out, base)).toBeGreaterThan(bound);
  });

  it("the authored thicknessAmbient is live — dropping the add cannot hide", () => {
    // RE_Direct_Scattering: (scatteringDot + thicknessAmbient) * thickness.
    // The drawn rows author a non-zero thicknessAmbient, so omitting the add
    // must miss the port bound on every row configuration.
    const scatteringOnly = oracle.subsurfaceExpected(frame, {
      ...baseU,
      thicknessAmbient: 0,
    });
    expect(
      channelDelta(scatteringOnly, base),
      "authored ambient must move the fragment off the zero-ambient port",
    ).toBeGreaterThan(bound);
  });
});

describe("#1409e-7 challenger: toon bands and undrawn styles", () => {
  it("this packet scope test names ToonShader1, ToonShaderHatching, ToonShaderDotted", () => {
    expect(UNDRAWN_TOON_STYLES).toEqual([
      "ToonShader1",
      "ToonShaderHatching",
      "ToonShaderDotted",
    ]);
    for (const style of UNDRAWN_TOON_STYLES) {
      expect(selfSource, `${style} is named here`).toContain(style);
      expect(r187Toon, `${style} exists in the pinned module`).toContain(
        `const ${style}`,
      );
      expect(page, `${style} is not imported as a drawn material`).not.toMatch(
        new RegExp(`import\\s*\\{[^}]*\\b${style}\\b`),
      );
    }
  });

  it("ToonShader2 uses uDirLightPos un-normalized, matching the port", () => {
    expect(r187Toon).toContain(
      "float light = max( dot( normalize( vNormal ), uDirLightPos ), 0.0);",
    );
    expect(r187Toon).not.toContain("normalize( uDirLightPos )");
    expect(fourToon).toContain(".max(0)");
    expect(expected).toMatch(/Math\.max\(dot\(n, u\.dirLightPos\), 0\)/);
  });

  it("both bands fire at both authored uDirLightPos values", () => {
    const weighted = (u, weight) =>
      Math.hypot(
        ...[0, 1, 2].map(() => u.ambientColor + u.lightColor * weight),
      );
    for (const row of oracle.TOON_ROWS) {
      const u = {
        ...oracle.TOON_UNIFORMS,
        dirLightPos: row.settings.dirLightPos,
      };
      const band1 = [];
      const band2 = [];
      for (const texel of sphereSamples) {
        const n = oracle.sphereFrame(texel.bx, texel.by).normal;
        const light = Math.max(
          n[0] * u.dirLightPos[0] +
            n[1] * u.dirLightPos[1] +
            n[2] * u.dirLightPos[2],
          0,
        );
        const camera = Math.max(n[2], 0.4);
        if (weighted(u, light) < 1) band1.push(texel.name);
        if (weighted(u, camera) < 0.5) band2.push(texel.name);
      }
      expect(band1.length, `${row.id} band one`).toBeGreaterThan(0);
      expect(band2.length, `${row.id} band two`).toBeGreaterThan(0);
      expect(band2.sort(), "band two is the three grazing-view texels").toEqual(
        ["sphere-lit", "sphere-lower-left", "sphere-upper-right"].sort(),
      );
    }
  });

  it("the soft uDirLightPos row actually observes the un-normalized magnitude", () => {
    // TOON_LIGHT_POS_SOFT is in front of the disc ([0.5, 0.15, 1.75], every
    // sampled max(dot, 0) > 0). normalize() would drop |L| ≈ 1.826 and pull
    // every sampled weight below the band-one cut, so the row is not a
    // saturate-to-zero stand-in for the un-normalized vector.
    const row = oracle.TOON_ROWS[0];
    const raw = row.settings.dirLightPos;
    const length = Math.hypot(...raw);
    const normalized = raw.map((c) => c / length);
    let maxDelta = 0;
    for (const texel of sphereSamples) {
      const frame = oracle.sphereFrame(texel.bx, texel.by);
      maxDelta = Math.max(
        maxDelta,
        channelDelta(
          oracle.toonExpected(frame, {
            ...oracle.TOON_UNIFORMS,
            dirLightPos: raw,
          }),
          oracle.toonExpected(frame, {
            ...oracle.TOON_UNIFORMS,
            dirLightPos: normalized,
          }),
        ),
      );
    }
    expect(
      maxDelta,
      "soft-row light magnitude must move a sampled texel",
    ).toBeGreaterThan(oracle.toonTolerance(oracle.TOON_UNIFORMS.baseColor[0]));
  });
});

describe("#1409e-7 challenger: tessellation oracle and exclusion mask", () => {
  const SIZE = 32;
  const sampled = new Set(
    sphereSamples.map((t) => `${String(t.bx)},${String(t.by)}`),
  );

  const census = (() => {
    let sphereKind = 0;
    let excludedSphere = 0;
    let maxPlaneVsAnalytic = 0;
    let frames = 0;
    for (let by = 0; by < SIZE; by++)
      for (let bx = 0; bx < SIZE; bx++) {
        const kind = oracle.sceneTexel(bx, by).kind;
        const frame = oracle.sphereFrame(bx, by);
        if (frame) frames++;
        if (kind !== "sphere") continue;
        sphereKind++;
        if (!sampled.has(`${String(bx)},${String(by)}`)) excludedSphere++;
        const analytic = oracle.sceneTexel(bx, by).normal.map((c) => 2 * c - 1);
        const err = Math.hypot(
          frame.normal[0] - analytic[0],
          frame.normal[1] - analytic[1],
          frame.normal[2] - analytic[2],
        );
        if (err > maxPlaneVsAnalytic) maxPlaneVsAnalytic = err;
      }
    return { sphereKind, excludedSphere, maxPlaneVsAnalytic, frames };
  })();

  it("records how many sphere texels the sample list drops", () => {
    expect(census.sphereKind).toBe(34);
    expect(sampled.size).toBe(8);
    expect(census.excludedSphere).toBe(26);
    expect(census.frames).toBeGreaterThan(census.sphereKind);
  });

  it("the plane-vs-analytic normal gap stays below the subsurface bound", () => {
    // Measured worst ‖n_plane − n_analytic‖ is ~3.165e-4 on sphere-kind texels,
    // not ~0.023. The 26-of-34 exclusion trims pixels where the depth-minimum
    // triangle is ambiguous, not a gap large enough to bust SUBSURFACE_MEASURED.
    expect(oracle.SPHERE_PLANE_ANALYTIC_NORMAL_MAX).toBe(3.2e-4);
    expect(
      census.maxPlaneVsAnalytic,
      `max plane-vs-analytic ${census.maxPlaneVsAnalytic.toExponential(3)}`,
    ).toBeLessThanOrEqual(oracle.SPHERE_PLANE_ANALYTIC_NORMAL_MAX);
    expect(census.maxPlaneVsAnalytic).toBeGreaterThan(1e-4);
    expect(census.maxPlaneVsAnalytic).toBeLessThan(1e-3);
    expect(oracle.SPHERE_PLANE_ANALYTIC_NORMAL_MAX).toBeLessThan(1e-3);
  });

  it("the plane-point port differs from the analytic radial at sampled texels", () => {
    const u = {
      ...oracle.SUBSURFACE_UNIFORMS,
      thicknessPower: 2,
      lightDirection: oracle.LIGHT_VIEW,
    };
    let maxDelta = 0;
    for (const texel of sphereSamples) {
      const frame = oracle.sphereFrame(texel.bx, texel.by);
      const packed = oracle.sceneTexel(texel.bx, texel.by).normal;
      const analytic = {
        normal: packed.map((c) => 2 * c - 1),
        viewDir: frame.viewDir,
      };
      maxDelta = Math.max(
        maxDelta,
        channelDelta(
          oracle.subsurfaceExpected(frame, u),
          oracle.subsurfaceExpected(analytic, u),
        ),
      );
    }
    expect(
      maxDelta,
      "the analytic swap must move a channel at the pins",
    ).toBeGreaterThan(1e-6);
    expect(maxDelta).toBeLessThanOrEqual(
      oracle.SPHERE_PLANE_ANALYTIC_FRAGMENT_MAX,
    );
    expect(maxDelta).toBeLessThan(oracle.SUBSURFACE_MEASURED);
  });

  it("sphereFrame evaluates the tessellation plane point, not the analytic radial", () => {
    expect(expected).toMatch(/function planePoint\(/);
    expect(expected).toMatch(/planePoint\(bx, by\)/);
    expect(
      oracle.SPHERE_PLANE_ANALYTIC_FRAGMENT_MAX,
      "documented fragment gap is below the pipeline bound",
    ).toBeLessThan(oracle.SUBSURFACE_MEASURED);
  });
});

describe("#1409e-7 challenger: directional light convention", () => {
  it("r187 packs direction as light world position minus target", () => {
    expect(r187Lights).toContain(
      "uniforms.direction.setFromMatrixPosition( light.matrixWorld )",
    );
    expect(r187Lights).toContain(
      "vector3.setFromMatrixPosition( light.target.matrixWorld )",
    );
    expect(r187Lights).toContain("uniforms.direction.sub( vector3 )");
  });

  it("fourJS negates world −Z travel so the shader sees the toward-light vector", () => {
    expect(fourSubsurface).toContain(
      'g.light("directionalDirection").negate()',
    );
    expect(page).toMatch(/light\.lookAt\(/);
    expect(page).toContain("LIGHT_POSITION");
  });

  it("the port's LIGHT_VIEW is the toward-light axis both engines aim from the origin", () => {
    for (let i = 0; i < 3; i++)
      expect(oracle.LIGHT_POSITION[i]).toBeCloseTo(
        5 * oracle.LIGHT_WORLD[i],
        12,
      );
    const flipped = oracle.subsurfaceExpected(oracle.sphereFrame(23, 13), {
      ...oracle.SUBSURFACE_UNIFORMS,
      thicknessPower: 2,
      lightDirection: oracle.LIGHT_VIEW.map((c) => -c),
    });
    const base = oracle.subsurfaceExpected(oracle.sphereFrame(23, 13), {
      ...oracle.SUBSURFACE_UNIFORMS,
      thicknessPower: 2,
      lightDirection: oracle.LIGHT_VIEW,
    });
    expect(channelDelta(flipped, base)).toBeGreaterThan(
      oracle.subsurfaceTolerance(base[0]),
    );
  });

  it("the r187 directional light is aimed at the same origin the fourJS light lookAt uses", () => {
    // fourJS: light.lookAt(0,0,0). r187: no lookAt / target write — the
    // default DirectionalLight target is an Object3D at the origin, which
    // makes lightPos − target equal LIGHT_POSITION. The page must not leave
    // that implicit if the convention is part of the comparison contract.
    expect(
      /refLight\.(lookAt|target)/.test(page),
      "r187 light aim must be explicit if fourJS lookAt is",
    ).toBe(true);
  });
});
