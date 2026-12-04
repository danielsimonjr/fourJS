import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as E from "../../../tests/browser/fixtures/addon-scene-trace-expected.mjs";
import * as I from "../../../tests/browser/fixtures/addon-scene-inputs-expected.mjs";
import * as R from "../../../tests/browser/fixtures/addon-scene-trace-reflective-expected.mjs";

/**
 * The #1409e-5 packet scope: r187 `SSRShader` and `FXAAShader` drawn over
 * the shared #1409e scene-input harness.
 *
 * Four claims are checked here, none of which needs a renderer:
 *
 * 1. this packet's module list is exactly the two trace modules — the page
 *    imports both by name from `three/addons/shaders/`, imports no other
 *    add-on shader module, and does not touch `SCENE_FAMILY` (the shared
 *    scope test and the add-on table stay #1409e-9's to edit);
 * 2. the page's wiring matches what the r187 sources demand: `MAX_STEP` set
 *    to the resolution diagonal (the module default 0 never marches),
 *    `SELECTIVE` on over the 1×1 white `tMetalness`, attenuation and Fresnel
 *    off so `op` is the raw uniform, the prefilled-destination convention
 *    for the write-only-on-hit module, and FXAA's resolution at the harness
 *    texel size;
 * 3. the oracle's transcriptions are the arithmetic the pinned r187 sources
 *    run — the `.x` depth read with no packing define, the perspective
 *    decode, the reflection vector, the perspective-correct march, the
 *    thickness band, the backface break, and FXAA's thresholds, edge steps
 *    and luma weights;
 * 4. the schedule's declared bounds hold over the analytic field: no SSR
 *    row writes anywhere (the measured scene fact the rows pin), the
 *    maxDistance pair's trace profiles differ (the march responds), the
 *    thickness pair's band arithmetic is minThickness-driven (the pair's
 *    documented inertness), and the FXAA ports' skip/blend classification
 *    and measured divergences are what the check asserts.
 */

const read = (rel) =>
  readFileSync(new URL("../../../" + rel, import.meta.url), "utf8");

/** The two modules this packet draws — and nothing else. */
const E5_MODULES = ["SSRShader", "FXAAShader"];

const page = read("tests/browser/fixtures/addon-scene-trace-page.mjs");
const expected = read("tests/browser/fixtures/addon-scene-trace-expected.mjs");
const check = read("tests/browser/fixtures/addon-scene-trace-check.ts");

describe("the #1409e-5 packet scope", () => {
  it("lists exactly the two trace modules and imports them by name", () => {
    expect(E5_MODULES).toEqual(["SSRShader", "FXAAShader"]);
    for (const module of E5_MODULES)
      expect(page.includes(module), `the page names ${module}`).toBe(true);
    const shaderImports = [
      ...page.matchAll(
        /import\s+\{[^}]*\}\s+from\s+"three\/addons\/shaders\/([^/]+)\.js"/g,
      ),
    ].map((match) => match[1]);
    expect(shaderImports.sort()).toEqual(["FXAAShader", "SSRShader"]);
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

  it("wires both Playwright projects to the same check", () => {
    const flat = read("tests/browser/addon-scene-trace.spec.ts");
    const webgpu = read("tests/browser/webgpu/addon-scene-trace.spec.ts");
    expect(flat).toContain("registerAddonSceneTraceTest");
    expect(webgpu).toContain("registerAddonSceneTraceTest");
  });
});

describe("the page wiring matches the r187 sources' demands", () => {
  it("sets MAX_STEP to the resolution diagonal and the comparison defines", () => {
    expect(page.includes("MAX_STEP: SSR_MAX_STEP")).toBe(true);
    expect(page.includes("DISTANCE_ATTENUATION: false")).toBe(true);
    expect(page.includes("FRESNEL: false")).toBe(true);
    expect(page.includes("SELECTIVE: true")).toBe(true);
    // PERSPECTIVE_CAMERA and INFINITE_THICK stay at the module defaults; the
    // page must not pretend to choose them.
    expect(page.includes("PERSPECTIVE_CAMERA:")).toBe(false);
    expect(page.includes("INFINITE_THICK:")).toBe(false);
  });

  it("binds the 1x1 white tMetalness and the harness depth inputs", () => {
    expect(page.includes("Uint8Array.of(255, 255, 255, 255)")).toBe(true);
    expect(page.includes("pass.uniforms.tDepth.value = textures.depth")).toBe(
      true,
    );
    expect(page.includes("pass.uniforms.tNormal.value = textures.normal")).toBe(
      true,
    );
    expect(
      page.includes("pass.uniforms.tMetalness.value = textures.metalness"),
    ).toBe(true);
    expect(page.includes("pass.uniforms.cameraNear.value = NEAR")).toBe(true);
    expect(page.includes("pass.uniforms.cameraFar.value = FAR")).toBe(true);
    expect(
      page.includes("pass.uniforms.resolution.value.set(SIZE, SIZE)"),
    ).toBe(true);
    expect(
      /pass\.uniforms\.cameraProjectionMatrix\.value\s*=\s*\n?\s*projectionCamera\.projectionMatrix;/.test(
        page,
      ),
    ).toBe(true);
    expect(
      /pass\.uniforms\.cameraInverseProjectionMatrix\.value\s*=\s*\n?\s*projectionCamera\.projectionMatrixInverse;/.test(
        page,
      ),
    ).toBe(true);
  });

  it("prefills the SSR destination and disables the auto-clear", () => {
    expect(page.includes("reference.autoClear = false")).toBe(true);
    expect(page.includes("prefill.render(reference)")).toBe(true);
    expect(page.includes("distanceFalloff: false")).toBe(true);
  });

  it("pins the FXAA resolution to the harness texel size", () => {
    expect(
      page.includes("pass.uniforms.resolution.value.set(1 / SIZE, 1 / SIZE)"),
    ).toBe(true);
  });
});

describe("the oracle transcribes the r187 sources it replays", () => {
  const ssrSource = read(
    "node_modules/three/examples/jsm/shaders/SSRShader.js",
  );
  const fxaaSource = read(
    "node_modules/three/examples/jsm/shaders/FXAAShader.js",
  );
  const packing = read(
    "node_modules/three/src/renderers/shaders/ShaderChunk/packing.glsl.js",
  );
  const effectPass = read("packages/render/src/effect-pass.ts");

  it("SSRShader.js still reads red-channel depth and marches the way the oracle replays", () => {
    // The module default MAX_STEP is 0 — a march that never runs; the page
    // must override it.
    expect(ssrSource).toMatch(/MAX_STEP:\s*0/);
    expect(ssrSource).toMatch(
      /float getDepth\( const in vec2 uv \) \{\s*return texture2D\( tDepth, uv \)\.x;\s*\}/,
    );
    expect(ssrSource).toMatch(
      /#ifdef PERSPECTIVE_CAMERA\s*return perspectiveDepthToViewZ\( depth, cameraNear, cameraFar \);/,
    );
    expect(ssrSource).toMatch(/if\(-viewZ>=cameraFar\) return;/);
    expect(ssrSource).toMatch(
      /vec3 viewIncidentDir=normalize\(viewPosition\);/,
    );
    expect(ssrSource).toMatch(
      /vec3 viewReflectDir=reflect\(viewIncidentDir,viewNormal\);/,
    );
    expect(ssrSource).toMatch(
      /float maxReflectRayLen=maxDistance\/dot\(-viewIncidentDir,viewNormal\);/,
    );
    expect(ssrSource).toMatch(
      /float recipVPZ=1\.\/viewPosition\.z;\s*float viewReflectRayZ=1\.\/\(recipVPZ\+s\*\(1\.\/d1viewPosition\.z-recipVPZ\)\);/,
    );
    expect(ssrSource).toMatch(/if\(viewReflectRayZ<=vZ\)\{/);
    expect(ssrSource).toMatch(
      /float away=pointToLineDistance\(vP,viewPosition,d1viewPosition\);/,
    );
    expect(ssrSource).toMatch(/minThickness\*=3\.;/);
    expect(ssrSource).toMatch(/hit=away<=tk;/);
    expect(ssrSource).toMatch(/if\(dot\(viewReflectDir,vN\)>=0\.\) break;/);
    expect(ssrSource).toMatch(
      /float distance=pointPlaneDistance\(vP,viewPosition,viewNormal\);/,
    );
    expect(ssrSource).toMatch(/if\(distance>maxDistance\) break;/);
    expect(ssrSource).toMatch(
      /float ratio=1\.[-]\(distance\/maxDistance\);\s*float attenuation=ratio\*ratio;/,
    );
    expect(ssrSource).toMatch(
      /float fresnelCoe=\(dot\(viewIncidentDir,viewReflectDir\)\+1\.\)\/2\.;/,
    );
    expect(ssrSource).toMatch(
      /gl_FragColor\.xyz=reflectColor\.xyz;\s*gl_FragColor\.a=op;/,
    );
    // The metalness gate the page's SELECTIVE define activates.
    expect(ssrSource).toMatch(
      /float metalness=texture2D\(tMetalness,vUv\)\.r;\s*if\(metalness==0\.\) return;/,
    );
  });

  it("FXAAShader.js still has exactly two uniforms and the transcribed constants", () => {
    const uniformsBlock = fxaaSource.match(
      /uniforms:\s*\{\s*'tDiffuse':\s*\{ value: null \},\s*'resolution':\s*\{ value: new Vector2\( 1 \/ 1024, 1 \/ 512 \) \}\s*\}/,
    );
    expect(
      uniformsBlock,
      "the uniforms are tDiffuse and resolution only",
    ).not.toBeNull();
    expect(fxaaSource).toMatch(/float _ContrastThreshold = 0\.0312;/);
    expect(fxaaSource).toMatch(/float _RelativeThreshold = 0\.063;/);
    expect(fxaaSource).toMatch(/float _SubpixelBlending = 1\.0;/);
    expect(fxaaSource).toMatch(
      /#define EDGE_STEP_COUNT 6\s*#define EDGE_GUESS 8\.0\s*#define EDGE_STEPS 1\.0, 1\.5, 2\.0, 2\.0, 2\.0, 4\.0/,
    );
    expect(fxaaSource).toMatch(
      /dot\( Sample\( tex2D, uv \)\.rgb, vec3\( 0\.3, 0\.59, 0\.11 \) \)/,
    );
    expect(fxaaSource).toMatch(
      /float threshold = max\( _ContrastThreshold, _RelativeThreshold \* l\.highest \);/,
    );
    expect(fxaaSource).toMatch(
      /float blendFactor = smoothstep\( 0\.0, 1\.0, f \);\s*return blendFactor \* blendFactor \* _SubpixelBlending;/,
    );
  });

  it("perspectiveDepthToViewZ is still the transcribed closed form", () => {
    expect(
      /#else\s*return \( near \* far \) \/ \( \( far - near \) \* depth - far \);/.test(
        packing,
      ),
      "the forward perspectiveDepthToViewZ branch is the transcribed closed form",
    ).toBe(true);
  });

  it("the fourJS fxaa effect is the algorithm the native port transcribes", () => {
    // `FxaaEffect` is the declared descriptor the packet compares against.
    expect(effectPass).toMatch(/export interface FxaaEffect/);
    expect(effectPass).toMatch(/variant\?: "standard" \| "r187"/);
    // The backends' fxaa bodies agree statement for statement; the native
    // port transcribes that shared algorithm, and the effect-pass citation
    // the packet asks for is the descriptor surface.
    const glEffect = read("packages/render-webgl/src/gl-effect.ts");
    expect(glEffect).toMatch(
      /const vec3 LUMA = vec3\(0\.2126, 0\.7152, 0\.0722\)/,
    );
    expect(glEffect).toMatch(
      /if \(high - low < max\(0\.0312, high \* 0\.125\)\) return center;/,
    );
    expect(glEffect).toMatch(
      /dir = clamp\(dir \/ \(min\(abs\(dir\.x\), abs\(dir\.y\)\) \+ reduce\), -8\.0, 8\.0\) \* pixel;/,
    );
  });
});

describe("the schedule's declared bounds hold over the analytic field", () => {
  const images = E.analyticImages();
  const settings = (row) => ({
    ...row.settings,
    opacity: E.SSR_OPACITY,
    maxStep: E.SSR_MAX_STEP,
    near: I.NEAR,
    far: I.FAR,
  });

  it("no harness SSR row writes anywhere, on either port", () => {
    for (const row of E.SSR_ROWS.filter(
      (entry) => entry.scene !== "reflective",
    )) {
      for (let by = 0; by < I.SIZE; by++)
        for (let bx = 0; bx < I.SIZE; bx++) {
          const r187 = E.ssrShaderExpected(images, settings(row), bx, by);
          expect(
            r187.written,
            `${row.id} r187 trace at ${String(bx)},${String(by)}`,
          ).toBe(false);
          const native = E.nativeSsrExpected(images, settings(row), bx, by);
          expect(
            native.written,
            `${row.id} native trace at ${String(bx)},${String(by)}`,
          ).toBe(false);
        }
    }
  });

  it("the maxDistance pair's trace profiles differ: the march responds", () => {
    const profile = (row) => {
      const reasons = {};
      for (let by = 0; by < I.SIZE; by++)
        for (let bx = 0; bx < I.SIZE; bx++) {
          const reason = E.ssrShaderExpected(
            images,
            settings(row),
            bx,
            by,
          ).reason;
          reasons[reason] = (reasons[reason] ?? 0) + 1;
        }
      return reasons;
    };
    const [near, far] = E.SSR_ROWS;
    const nearProfile = profile(near);
    const farProfile = profile(far);
    expect(farProfile["backface-break"] ?? 0).toBe(16);
    expect(nearProfile["backface-break"] ?? 0).toBe(0);
    expect(nearProfile).not.toEqual(farProfile);
  });

  it("the backface-break set is the box-top block and is structural", () => {
    const row = E.SSR_ROWS[1];
    const breaks = [];
    for (let by = 0; by < I.SIZE; by++)
      for (let bx = 0; bx < I.SIZE; bx++) {
        const traced = E.ssrShaderExpected(images, settings(row), bx, by);
        if (traced.reason === "backface-break")
          breaks.push({ bx, by, ...traced });
      }
    expect(
      breaks
        .map(({ bx, by }) => `${String(bx)},${String(by)}`)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual(
      [12, 13, 14, 15, 16, 17, 18, 19]
        .flatMap((bx) => [15, 16].map((by) => `${String(bx)},${String(by)}`))
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    );
    for (const traced of breaks) {
      // The break fired on the far-plane samples' zero normal: the facing dot
      // is exactly 0, not a tolerance decision.
      expect(traced.facingHit, "the break's facing dot is exactly 0").toBe(0);
      // And the band that admitted the sample was minThickness-driven: the
      // per-texel minThickness dominates both scheduled thickness values,
      // which is why the thickness pair cannot move this scene.
      expect(
        traced.minThickness,
        "minThickness dominates the band",
      ).toBeGreaterThan(0.3);
      expect(traced.band).toBe(traced.minThickness);
    }
  });

  it("the reflective maxDistance pair changes the landed hit count", () => {
    const images = R.reflectiveImages();
    const writes = (row) => {
      let count = 0;
      for (let by = 0; by < I.SIZE; by++)
        for (let bx = 0; bx < I.SIZE; bx++)
          if (E.ssrShaderExpected(images, settings(row), bx, by).written)
            count += 1;
      return count;
    };
    const near = E.SSR_ROWS.find(
      (row) => row.id === "ssr-reflective-maxdistance-near",
    );
    const far = E.SSR_ROWS.find(
      (row) => row.id === "ssr-reflective-maxdistance-far",
    );
    expect(writes(near)).toBe(4);
    expect(writes(far)).toBe(13);
  });

  it("the thickness pair's profiles are identical — the documented inertness", () => {
    const [, , tight, loose] = E.SSR_ROWS;
    const profile = (row) => {
      const reasons = {};
      for (let by = 0; by < I.SIZE; by++)
        for (let bx = 0; bx < I.SIZE; bx++) {
          const traced = E.ssrShaderExpected(images, settings(row), bx, by);
          const key = `${traced.reason}:${String(traced.steps)}`;
          reasons[key] = (reasons[key] ?? 0) + 1;
        }
      return reasons;
    };
    expect(profile(tight)).toEqual(profile(loose));
  });

  it("each row pair differs in exactly the setting it names", () => {
    const byUniform = new Map();
    for (const row of E.SSR_ROWS.filter(
      (entry) => entry.scene !== "reflective",
    )) {
      const key = `SSRShader.${row.uniform}`;
      byUniform.set(key, [...(byUniform.get(key) ?? []), row]);
    }
    expect(
      [...byUniform.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual(["SSRShader.maxDistance", "SSRShader.thickness"]);
    for (const [, rows] of byUniform) {
      expect(rows.length, `${rows[0].uniform} has a pair`).toBe(2);
      const [a, b] = rows;
      const differing = Object.keys(a.settings).filter(
        (key) => a.settings[key] !== b.settings[key],
      );
      expect(differing, `${a.id} vs ${b.id}`).toEqual([a.uniform]);
    }
  });

  it("the FXAA r187 variant matches the shader port on the harness", () => {
    const skipStates = E.FXAA_TEXELS.map((texel) => ({
      name: texel.name,
      r187: E.fxaaShaderExpected(images, texel.bx, texel.by),
      native: E.fxaaNativeExpected(images, texel.bx, texel.by),
    }));
    for (const { name, r187, native } of skipStates) {
      const flat = ["background", "box-front", "sphere"].includes(name);
      expect(r187.skip, `${name} r187 classification`).toBe(flat);
      expect(native.skip, `${name} native classification`).toBe(flat);
      if (flat) {
        // Both ports return the input texel exactly at flat interiors.
        const offset =
          4 *
          (E.FXAA_TEXELS.find((t) => t.name === name).by * I.SIZE +
            E.FXAA_TEXELS.find((t) => t.name === name).bx);
        for (let c = 0; c < 3; c++) {
          expect(r187.pixel[c]).toBe(images.colour[offset + c]);
          expect(native.pixel[c]).toBe(images.colour[offset + c]);
        }
      } else {
        const delta = Math.max(
          Math.abs(r187.pixel[0] - native.pixel[0]),
          Math.abs(r187.pixel[1] - native.pixel[1]),
          Math.abs(r187.pixel[2] - native.pixel[2]),
        );
        expect(
          delta,
          `${name} the r187 variant matches the shader port`,
        ).toBeLessThan(1e-6);
      }
    }
    const worst = Math.max(
      ...skipStates.map(({ r187, native }) =>
        Math.max(
          Math.abs(r187.pixel[0] - native.pixel[0]),
          Math.abs(r187.pixel[1] - native.pixel[1]),
          Math.abs(r187.pixel[2] - native.pixel[2]),
        ),
      ),
    );
    expect(worst).toBeLessThan(1e-6);
    const sphereEdge = skipStates.find(
      ({ name }) => name === "sphere-lower-left",
    );
    expect(
      sphereEdge.r187.neighbourhood.contrast,
      "the edge texel's luma neighbourhood has real contrast",
    ).toBeGreaterThan(0.5);
  });

  it("every sampled texel is off the clear colour and the rows vary", () => {
    for (const row of E.TRACE_ROWS.filter(
      (entry) => entry.scene !== "reflective",
    )) {
      const texels = row.module === "SSRShader" ? E.SSR_TEXELS : E.FXAA_TEXELS;
      const values = texels
        .filter((texel) => texel.name !== "background")
        .map((texel) => {
          const traced =
            row.module === "SSRShader"
              ? E.ssrShaderExpected(images, settings(row), texel.bx, texel.by)
              : E.fxaaShaderExpected(images, texel.bx, texel.by);
          return traced.pixel.slice(0, 3);
        });
      for (const value of values)
        expect(
          value.some((c, i) => Math.abs(c - I.CLEAR[i]) > 1 / 255),
          `${row.id} off the clear colour`,
        ).toBe(true);
      expect(
        new Set(values.map((value) => value.map((c) => c.toFixed(6)).join()))
          .size,
        `${row.id} varies across texels`,
      ).toBeGreaterThan(1);
    }
  });

  it("every row samples oracle-proved gates or declared trace texels", () => {
    const proved = new Set(
      [...I.GATES, ...I.OCCLUSION_GATES].map(({ name }) => name),
    );
    for (const texel of [...E.SSR_TEXELS, ...E.FXAA_TEXELS])
      expect(
        proved.has(texel.name) ||
          texel.name === "box-top-right" ||
          texel.name === "box-upper-left" ||
          texel.name === "sphere-lower-left",
        `${texel.name} is an oracle gate or a declared trace texel`,
      ).toBe(true);
  });
});
