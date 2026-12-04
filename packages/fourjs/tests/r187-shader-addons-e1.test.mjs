import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as O from "../../tests/browser/fixtures/addon-scene-dof-expected.mjs";
import * as E from "../../tests/browser/fixtures/addon-scene-inputs-expected.mjs";

/**
 * The #1409e-1 packet scope: r187 `BokehShader` and `DepthLimitedBlurShader`
 * drawn per uniform over the shared #1409e scene-input harness.
 *
 * Three claims are checked here, none of which needs a renderer:
 *
 * 1. this packet's module list is exactly the two DOF modules — the page
 *    imports both by name from `three/addons/shaders/`, imports no other
 *    add-on shader module, and does not touch `SCENE_FAMILY` (the shared
 *    scope test and the add-on table stay #1409e-9's to edit);
 * 2. the oracle's transcriptions are the arithmetic the pinned r187 sources
 *    run — the defocus equation, the `.x` depth read the `DEPTH_PACKING = 0`
 *    override selects, the 41-tap ring constants, the gaussian weights, the
 *    per-side break and the far-plane discard;
 * 3. the schedule's declared bounds hold: the engines' stored depth is the
 *    oracle's `halfRound` (every texel's analytic depth is far from a
 *    half-float midpoint), the depth-limited cutoffs sit far from every
 *    measurable tap delta, the bokeh taps stay inside the target, and the
 *    row pairs differ in exactly the uniform each names.
 */

const read = (rel) =>
  readFileSync(new URL("../../../" + rel, import.meta.url), "utf8");

/** The two modules this packet draws — and nothing else. */
const E1_MODULES = ["BokehShader", "DepthLimitedBlurShader"];

const page = read("tests/browser/fixtures/addon-scene-dof-page.mjs");
const expected = read("tests/browser/fixtures/addon-scene-dof-expected.mjs");
const check = read("tests/browser/fixtures/addon-scene-dof-check.ts");

describe("the #1409e-1 packet scope", () => {
  it("lists exactly the two DOF modules and imports them by name", () => {
    expect(E1_MODULES).toEqual(["BokehShader", "DepthLimitedBlurShader"]);
    for (const module of E1_MODULES)
      expect(page.includes(module), `the page names ${module}`).toBe(true);
    const shaderImports = [
      ...page.matchAll(
        /import\s+\{[^}]*\}\s+from\s+"three\/addons\/shaders\/([^/]+)\.js"/g,
      ),
    ].map((match) => match[1]);
    expect(shaderImports.sort()).toEqual([
      "BokehShader",
      "DepthLimitedBlurShader",
    ]);
  });

  it("does not touch SCENE_FAMILY or the shared scope test", () => {
    // The per-packet scope file stays separate from the shared scope audit
    // #1409e-9 owns; the page must not read the module table either.
    for (const source of [page, expected, check]) {
      expect(source.includes("SCENE_FAMILY")).toBe(false);
      expect(source.includes("SCENE_MODULES")).toBe(false);
      expect(source.includes("r187-shader-addons-scope")).toBe(false);
    }
    expect(page.includes("addon-rest-b-expected")).toBe(false);
  });

  it("keeps the #1486 module graph: no three/src import in the page", () => {
    expect(page.includes("three/src")).toBe(false);
  });

  it("overrides DEPTH_PACKING to 0 on both passes and pins the harness camera", () => {
    expect([...page.matchAll(/DEPTH_PACKING: 0/g)].length).toBe(2);
    expect(page.includes("pass.uniforms.nearClip.value = NEAR")).toBe(true);
    expect(page.includes("pass.uniforms.farClip.value = FAR")).toBe(true);
    expect(page.includes("pass.uniforms.size.value.set(SIZE, SIZE)")).toBe(
      true,
    );
    expect(page.includes("pass.uniforms.cameraNear.value = NEAR")).toBe(true);
    expect(page.includes("pass.uniforms.cameraFar.value = FAR")).toBe(true);
  });

  it("wires both Playwright projects to the same check", () => {
    const flat = read("tests/browser/addon-scene-dof.spec.ts");
    const webgpu = read("tests/browser/webgpu/addon-scene-dof.spec.ts");
    expect(flat).toContain("registerAddonSceneDofTest");
    expect(webgpu).toContain("registerAddonSceneDofTest");
  });
});

describe("the oracle transcribes the r187 sources it replays", () => {
  const bokehSource = read(
    "node_modules/three/examples/jsm/shaders/BokehShader.js",
  );
  const blurSource = read(
    "node_modules/three/examples/jsm/shaders/DepthLimitedBlurShader.js",
  );
  const packing = read(
    "node_modules/three/src/renderers/shaders/ShaderChunk/packing.glsl.js",
  );

  it("BokehShader.js still defocuses and samples the way the oracle replays", () => {
    // The module default is RGBA-packed depth; the page must override it.
    expect(bokehSource).toMatch(/'DEPTH_PACKING':\s*1/);
    expect(bokehSource).toMatch(
      /#else\s*return texture2D\( tDepth, screenPosition \)\.x;/,
    );
    expect(bokehSource).toMatch(/float factor = \( focus \+ viewZ \);/);
    expect(bokehSource).toMatch(
      /clamp\( factor \* aperture, -maxblur, maxblur \)/,
    );
    expect(bokehSource).toMatch(/vec2 aspectcorrect = vec2\( 1\.0, aspect \)/);
    expect(bokehSource).toMatch(/gl_FragColor = col \/ 41\.0;/);
    expect(bokehSource).toMatch(/gl_FragColor\.a = 1\.0;/);
    // The oracle's tap constants are the shader's own ring literals.
    for (const tap of [
      "vec2(  0.0,   0.4  )",
      "vec2(  0.15,  0.37 )",
      "vec2(  0.29,  0.29 )",
      "vec2( -0.37,  0.15 )",
      "vec2(  0.40,  0.0  )",
      "vec2(  0.37, -0.15 )",
      "vec2( -0.15, -0.37 )",
      "vec2(  0.0,  -0.4  )",
    ])
      expect(bokehSource.includes(tap), `the shader still lists ${tap}`).toBe(
        true,
      );
  });

  it("DepthLimitedBlurShader.js still breaks and discards the way the oracle replays", () => {
    expect(blurSource).toMatch(/'KERNEL_RADIUS':\s*4/);
    expect(blurSource).toMatch(/'DEPTH_PACKING':\s*1/);
    expect(blurSource).toMatch(
      /if\( depth >= \( 1\.0 - EPSILON \) \) \{\s*discard;/,
    );
    expect(blurSource).toMatch(
      /abs\( viewZ - centerViewZ \) > depthCutoff \) rBreak = true;/,
    );
    expect(blurSource).toMatch(
      /abs\( viewZ - centerViewZ \) > depthCutoff \) lBreak = true;/,
    );
    expect(blurSource).toMatch(
      /uniform float sampleWeights\[ KERNEL_RADIUS \+ 1 \];/,
    );
    expect(blurSource).toMatch(
      /uniform vec2 sampleUvOffsets\[ KERNEL_RADIUS \+ 1 \];/,
    );
    expect(blurSource).toMatch(
      /Math\.exp\( - \( x \* x \) \/ \( 2\.0 \* \( stdDev \* stdDev \) \) \) \/\s*\( Math\.sqrt\( 2\.0 \* Math\.PI \) \* stdDev \)/,
    );
  });

  it("perspectiveDepthToViewZ is still the transcribed closed form", () => {
    // The chunk guards a reversed-depth branch; the forward branch (no
    // USE_REVERSED_DEPTH_BUFFER, the harness's convention) is the closed
    // form the oracle transcribes.
    expect(
      /#else\s*return \( near \* far \) \/ \( \( far - near \) \* depth - far \);/.test(
        packing,
      ),
      "the forward perspectiveDepthToViewZ branch is the transcribed closed form",
    ).toBe(true);
  });
});

describe("the schedule's declared bounds hold", () => {
  const {
    CLEAR,
    FAR,
    GATES,
    NEAR,
    OCCLUSION_GATES,
    SILHOUETTES,
    SIZE,
    halfFloatUnit,
    sceneTexel,
  } = E;

  it("every texel's analytic depth is far from a half-float midpoint", () => {
    // The engines store half(24-bit depth); the oracle defocuses from
    // halfRound(analytic). These agree bit-for-bit unless the analytic depth
    // sits within the 24-bit quantum (~6e-8) of a half-float midpoint. The
    // margin below is sixty times that quantum, so the premise holds with
    // room to spare — and if a future harness edit moves a texel onto a
    // midpoint, this fails before the browsers can disagree.
    let worst = Infinity;
    for (let by = 0; by < SIZE; by++)
      for (let bx = 0; bx < SIZE; bx++) {
        const depth = sceneTexel(bx, by).depth;
        if (depth >= 1) continue;
        const step = halfFloatUnit(depth);
        const midpoint = (Math.floor(depth / step) + 0.5) * step;
        worst = Math.min(worst, Math.abs(depth - midpoint));
      }
    expect(worst, "half-midpoint margin").toBeGreaterThan(1e-6);
  });

  it("the depth-limited cutoffs sit far from every measurable tap delta", () => {
    const viewZ = (depth) => O.perspectiveDepthToViewZ(depth, NEAR, FAR);
    const deltas = new Set();
    for (const gate of O.DOF_TEXELS) {
      const centre = -viewZ(O.halfRound(sceneTexel(gate.bx, gate.by).depth));
      for (const offset of O.DLB_OFFSETS)
        for (const sign of [1, -1]) {
          const tap = -viewZ(
            O.halfRound(
              sceneTexel(gate.bx + sign * offset[0], gate.by + sign * offset[1])
                .depth,
            ),
          );
          deltas.add(Math.abs(tap - centre));
        }
    }
    for (const cutoff of O.DLB_CUTOFFS) {
      const margin = Math.min(
        ...[...deltas].map((delta) => Math.abs(delta - cutoff)),
      );
      expect(
        margin,
        `cutoff ${String(cutoff)} margin to every tap delta`,
      ).toBeGreaterThan(0.03);
    }
    // The cutoffs really do split the measurable deltas: neither cutoff is
    // degenerate (breaking nothing, or everything but the background).
    const finite = [...deltas].filter((delta) => delta < FAR);
    for (const cutoff of O.DLB_CUTOFFS) {
      expect(finite.some((delta) => delta > cutoff)).toBe(true);
      expect(finite.some((delta) => delta <= cutoff)).toBe(true);
    }
  });

  it("every tap support clears the silhouette ties", () => {
    // Both engines rasterize a silhouette tie by their own tie-break —
    // measured once at the box's top corners — so the oracle's taps must
    // sample only texels whose colour field the centre-ray rule pins.
    for (const row of O.BOKEH_ROWS)
      expect(
        O.bokehTapMargin({ ...row.settings, nearClip: NEAR, farClip: FAR }),
        `${row.id} tap margin`,
      ).toBeGreaterThanOrEqual(0.05);
    for (const row of O.DLB_ROWS)
      expect(
        O.depthLimitedBlurTapMargin(row.settings),
        `${row.id} tap margin`,
      ).toBeGreaterThanOrEqual(0.05);
  });

  it("every bokeh tap stays inside the target's texel range", () => {
    for (const row of O.BOKEH_ROWS)
      for (const gate of O.DOF_TEXELS) {
        const dofblur = O.bokehDefocus(gate.bx, gate.by, {
          ...row.settings,
          nearClip: NEAR,
          farClip: FAR,
        });
        const reach = 0.4 * dofblur * SIZE;
        const x = ((gate.bx + 0.5) / SIZE) * SIZE - 0.5;
        const y = ((gate.by + 0.5) / SIZE) * SIZE - 0.5;
        expect(
          x - reach,
          `${row.id} leftmost tap support at ${gate.name}`,
        ).toBeGreaterThanOrEqual(0);
        expect(
          x + reach,
          `${row.id} rightmost tap support at ${gate.name}`,
        ).toBeLessThanOrEqual(SIZE - 1);
        expect(
          y - reach,
          `${row.id} topmost tap support at ${gate.name}`,
        ).toBeGreaterThanOrEqual(0);
        expect(
          y + reach,
          `${row.id} bottommost tap support at ${gate.name}`,
        ).toBeLessThanOrEqual(SIZE - 1);
      }
  });

  it("each row pair differs in exactly the uniform it names", () => {
    const byUniform = new Map();
    for (const row of O.DOF_ROWS) {
      const key = `${row.module}.${row.uniform}`;
      byUniform.set(key, [...(byUniform.get(key) ?? []), row]);
    }
    expect(
      [...byUniform.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual([
      "BokehShader.aperture",
      "BokehShader.focus",
      "BokehShader.maxblur",
      "DepthLimitedBlurShader.depthCutoff",
      "DepthLimitedBlurShader.sampleWeights",
    ]);
    const variedSettings = {
      focus: ["focus"],
      aperture: ["aperture"],
      maxblur: ["maxblur"],
      sampleWeights: ["stdDev", "weights"],
      depthCutoff: ["cutoff"],
    };
    for (const [, rows] of byUniform) {
      expect(rows.length, `${rows[0].uniform} has a pair`).toBe(2);
      const [a, b] = rows;
      const differing = Object.keys(a.settings).filter(
        (key) =>
          JSON.stringify(a.settings[key]) !== JSON.stringify(b.settings[key]),
      );
      expect(
        differing,
        `${a.id} vs ${b.id} differ only in the named uniform`,
      ).toEqual(variedSettings[a.uniform]);
    }
  });

  it("every row samples oracle-proved gates, not silhouettes", () => {
    const proved = new Set(
      [...GATES, ...OCCLUSION_GATES].map(({ name }) => name),
    );
    const silhouettes = SILHOUETTES.map(({ name }) => name);
    for (const texel of O.DOF_TEXELS) {
      expect(proved.has(texel.name), `${texel.name} is an oracle gate`).toBe(
        true,
      );
      expect(silhouettes.includes(texel.name)).toBe(false);
    }
  });

  it("every row's oracle is off the clear colour and moves with its uniform", () => {
    for (const row of O.DOF_ROWS) {
      const values = O.DOF_TEXELS.map((gate) =>
        O.dofExpected(gate.bx, gate.by, row),
      );
      for (const value of values)
        expect(
          value.slice(0, 3).some((c, i) => Math.abs(c - CLEAR[i]) > 1 / 255),
          `${row.id} off the clear colour`,
        ).toBe(true);
      expect(
        new Set(values.map((value) => value.slice(0, 3).join())).size,
        `${row.id} varies across texels`,
      ).toBeGreaterThan(1);
    }
    const byUniform = new Map();
    for (const row of O.DOF_ROWS) {
      const key = `${row.module}.${row.uniform}`;
      byUniform.set(key, [...(byUniform.get(key) ?? []), row]);
    }
    for (const [, rows] of byUniform) {
      const [a, b] = rows;
      const moved = O.DOF_TEXELS.some((gate) => {
        const first = O.dofExpected(gate.bx, gate.by, a);
        const second = O.dofExpected(gate.bx, gate.by, b);
        return [0, 1, 2].some((c) => Math.abs(first[c] - second[c]) > 1e-4);
      });
      expect(moved, `${a.id} and ${b.id} move the picture`).toBe(true);
    }
  });
});
