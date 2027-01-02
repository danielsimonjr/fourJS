import { checkOfflineTslModule } from "./offline-tsl-check.js";
import {
  referenceBlendBurn,
  referenceBlendColor,
  referenceBlendDodge,
  referenceBlendOverlay,
  referenceBlendScreen,
  referenceShaderCdl,
  referenceShaderGrayscale,
  referenceShaderHue,
  referenceShaderPosterize,
  referenceShaderSaturation,
  referenceShaderVibrance,
} from "@fourjs/materials";
import { execFileSync } from "node:child_process";
import type { ShaderGraph } from "@fourjs/materials";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { build } from "vite";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { serveFixture } from "./fixture-server.js";
import { navigatePrebuiltProbe } from "./prebuilt-probe-navigation.mjs";

/** WGSL that r187's GLSL transpiler produced from the .glsl fixtures. */
const r187 = recorded(import.meta.url);

/** Loads a native GPU fixture into a fresh browser page. */
export async function loadProbe(
  page: Page,
  fixture: string,
  selector: string,
): Promise<void> {
  if (
    process.env["FOURJS_BUILT_BROWSER_PROBES"] === "1" &&
    /-page\.(ts|mjs)$/.test(fixture)
  ) {
    await navigatePrebuiltProbe(
      page,
      "/__probes/" + fixture + ".html",
      selector,
    );
    return;
  }
  const result = await build({
    logLevel: "error",
    build: {
      write: false,
      target: "es2022",
      lib: {
        entry: fileURLToPath(new URL(fixture, import.meta.url)),
        formats: ["es"],
      },
    },
  });
  const output = Array.isArray(result) ? result[0] : result;
  if (!("output" in output)) throw new Error("Missing cube fixture bundle");
  const code = output.output
    .filter((chunk) => chunk.type === "chunk")
    .map((chunk) => chunk.code)
    .join("\n");
  const host = await serveFixture(code);
  try {
    await page.goto(host.url);
    await page.waitForSelector(selector, { state: "attached" });
  } finally {
    await host.close();
  }
}

/** Checks the actual pixels produced by each GPU backend's cube-map pass. */
export function registerCubeBackgroundTest(): void {
  test("per-object depth modes agree for color and picking", async ({
    page,
  }, info) => {
    await loadProbe(page, "depth-mode-page.ts", "[data-depth-mode=ready]");
    const near = [255, 0, 1],
      far = [0, 255, 2];
    expect(
      await page.evaluate(
        (gpu) => window.fourDepthMode(gpu),
        info.project.name.includes("webgpu"),
      ),
    ).toEqual([near, far, near, far, far, near]);
  });
  test("imports offline GLSL as TSL and matches native, handwritten and r187 transpiler pixels", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "offline-tsl-native-page.mjs",
      "[data-offline-tsl='ready']",
    );
    await checkOfflineTslModule(page, info.project.name.includes("webgpu"));
  });

  test("world-height fog matches r187 across camera depths and world heights", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-height-fog-page.mjs",
      "[data-height-fog='ready']",
    );
    const frames = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shaderFogFrames(gpu: boolean): Promise<
              {
                mode: string;
                depth: number;
                y: number;
                actual: number[];
                reference: number[];
              }[]
            >;
          }
        ).shaderFogFrames(gpu),
      info.project.name.includes("webgpu"),
    );
    expect(frames).toHaveLength(9);
    for (const { mode, depth, y, actual, reference } of frames) {
      const t = Math.max(0, Math.min(1, (depth - 1) / 4));
      for (let x = 0; x < 3; x++) {
        const below = Math.max(0, -(y + 2 * (x - 1)));
        const distance = 0.3 * depth * (mode === "height" ? below : 1);
        const factor =
          mode === "range"
            ? t * t * (3 - 2 * t)
            : -Math.expm1(-distance * distance);
        const expected = [
          0.1 + (0.9 - 0.1) * factor,
          0.25 + (0.75 - 0.25) * factor,
          0.7 + (0.1 - 0.7) * factor,
          0.6,
        ];
        for (const [ch, value] of expected.entries()) {
          const i = 4 * x + ch;
          expect(
            Math.abs(reference[i] - Math.round(value * 255)),
            JSON.stringify({ mode, depth, x, ch, actual, reference }),
          ).toBeLessThanOrEqual(1);
          expect(
            Math.abs(actual[i] - reference[i]),
            JSON.stringify({ mode, depth, x, ch, actual, reference }),
          ).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  test("group and drawable render orders match r187 across nested scopes, edits and reparenting", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "group-render-order-page.mjs",
      "[data-group-order='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            groupOrderFrames(
              gpu: boolean,
            ): Promise<{ actual: number[]; expected: number[] }[]>;
          }
        ).groupOrderFrames(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(6);
    // Alpha blending over black gives each overlaid plane a distinct channel weight.
    expect(rows.map((row) => row.expected.slice(0, 3))).toEqual([
      [128, 64, 32],
      [32, 128, 64],
      [64, 32, 128],
      [64, 32, 128],
      [128, 32, 64],
      [128, 0, 64],
    ]);
    for (const row of rows) expect(row.actual).toEqual(row.expected);
  });

  test("compiles shared texture samples through r187 defaultBuildStages for Node and TempNode", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shared-shader-samples-page.mjs",
      "[data-shared-shader-samples='ready']",
    );
    interface Usage {
      uses: number[];
      refs: number[];
      cached: boolean[];
      samples: number;
      referenceSamples: number;
    }
    const frames = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            sharedShaderSamples(gpu: boolean): Promise<
              {
                base: string;
                mode: string;
                stages: { vertex: Usage; fragment: Usage };
                defaultBuildStages: string[];
                build: {
                  phases: string[];
                  generatedUses: number[];
                  referenceInput: boolean;
                  nativeInput: boolean;
                }[];
                actual: number[];
                expected: number[];
              }[]
            >;
          }
        ).sharedShaderSamples(gpu),
      info.project.name === "webgpu",
    );
    const cases = [
      {
        mode: "shared",
        vertex: [0, 0],
        fragment: [2, 0],
        red: [0, 0, 248, 248],
        green: [32, 32, 200, 200],
      },
      {
        mode: "separate",
        vertex: [0, 0],
        fragment: [1, 1],
        red: [0, 0, 248, 248],
        green: [200, 200, 32, 32],
      },
      {
        mode: "interpolated",
        vertex: [1, 0],
        fragment: [1, 0],
        red: [31, 93, 155, 217],
        green: [32, 32, 200, 200],
      },
      {
        mode: "forward",
        vertex: [0, 0],
        fragment: [1, 0],
        red: [0, 0, 248, 248],
        green: [64, 64, 64, 64],
      },
      {
        mode: "mirrored",
        vertex: [0, 0],
        fragment: [0, 1],
        red: [248, 248, 0, 0],
        green: [64, 64, 64, 64],
      },
    ];
    expect(frames.map(({ base, mode }) => [base, mode])).toEqual(
      ["Node", "TempNode"].flatMap((base) =>
        cases.map(({ mode }) => [base, mode]),
      ),
    );
    for (const frame of frames) {
      const { base, mode, stages, actual, expected } = frame;
      const oracle = cases.find((c) => c.mode === mode)!;
      expect(frame.defaultBuildStages).toEqual([
        "setup",
        "analyze",
        "generate",
      ]);
      expect(frame.build).toHaveLength(2);
      for (const [i, record] of frame.build.entries()) {
        const used = oracle.vertex[i] + oracle.fragment[i] > 0;
        expect(record.phases).toEqual(used ? frame.defaultBuildStages : []);
        expect(record.referenceInput).toBe(used);
        expect(record.generatedUses).toEqual([
          oracle.vertex[i],
          oracle.fragment[i],
        ]);
        if (used) expect(record.nativeInput).toBe(true);
      }
      for (const stage of ["vertex", "fragment"] as const) {
        const uses = oracle[stage],
          samples = uses.filter((n) => n > 0).length;
        expect(stages[stage], base + " " + mode + " " + stage).toEqual({
          uses,
          refs: uses,
          cached: uses.map((n) => n > 1),
          samples,
          referenceSamples: samples,
        });
      }
      const { red, green } = oracle;
      expect(expected).toEqual(red.flatMap((r, i) => [r, green[i], 0, 255]));
      expect(actual).toEqual(expected);
    }
  });
  test("mesh normals and tangent frames match r187 for smooth, flat, back-facing and authored surfaces", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-transform-page.mjs",
      "[data-shader-transforms='ready']",
    );
    const frames = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            transformProbe(
              gpu: boolean,
              normals: true,
            ): Promise<
              {
                name: string;
                profile: string;
                actual: number[];
                expected: number[];
              }[]
            >;
          }
        ).transformProbe(gpu, true),
      info.project.name === "webgpu",
    );
    expect(frames).toHaveLength(107);
    for (const frame of frames) {
      expect(frame.actual, frame.profile + " " + frame.name).toEqual(
        frame.expected,
      );
      expect(frame.expected[3]).toBe(255);
    }
    const pixels = (name: string, profile: string) =>
      frames.find((f) => f.name === name && f.profile === profile)!.actual;
    expect(pixels("tangentGeometry", "authored")).not.toEqual(
      pixels("tangentGeometry", "smooth"),
    );
    expect(pixels("bitangentGeometry", "authored")).not.toEqual(
      pixels("bitangentGeometry", "smooth"),
    );
    expect(pixels("normalFlat", "smooth")).not.toEqual(
      pixels("normalViewGeometry", "smooth"),
    );
    expect(pixels("normalFlat", "flat")).toEqual(
      pixels("normalViewGeometry", "flat"),
    );
    expect(pixels("normalView", "back")).not.toEqual(
      pixels("normalViewGeometry", "back"),
    );
    expect(pixels("normalView", "authored")).not.toEqual(
      pixels("clearcoatNormalView", "authored"),
    );
    expect(pixels("normalLocal", "missing")).not.toEqual(
      pixels("normalLocal", "smooth"),
    );
  });

  test("object and model shader transforms match r187 for live poses and cameras", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-transform-page.mjs",
      "[data-shader-transforms='ready']",
    );
    const frames = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            transformProbe(gpu: boolean): Promise<
              {
                name: string;
                col: number;
                pose: number;
                actual: number[];
                expected: number[];
              }[]
            >;
          }
        ).transformProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const frame of frames) {
      expect(
        frame.actual,
        frame.name + " pose " + frame.pose + " column " + frame.col,
      ).toEqual(frame.expected);
      expect(frame.expected[0]).toBeGreaterThan(0);
    }
    expect(frames).toHaveLength(106);
    expect(new Set(frames.map((f) => f.name)).size).toBe(31);
    for (const pose of [0, 1]) {
      const values = Object.fromEntries(
        frames
          .filter((frame) => frame.pose === pose)
          .map((frame) => [frame.name, frame.actual]),
      );
      expect(values.positionLocal).not.toEqual(values.positionGeometry);
      if (pose === 0) {
        expect(values.positionPrevious).toEqual(values.positionGeometry);
        expect(values.positionViewDirection.slice(0, 4)).toEqual(
          values.positionViewDirection.slice(4),
        );
      } else {
        expect(values.positionPrevious).not.toEqual(values.positionGeometry);
        expect(values.positionViewDirection.slice(0, 4)).not.toEqual(
          values.positionViewDirection.slice(4),
        );
      }
      expect(values.clipSpace).toEqual(values.modelViewProjection);
      expect(values.overrideClip).not.toEqual(values.overrideProjected);
      expect(values.overrideView).not.toEqual(values.positionView);
    }
    for (const marker of [
      "modelPosition",
      "modelRadius",
      "objectDirection",
      "objectRadius",
    ]) {
      expect(
        new Set(
          frames
            .filter((f) => f.name === marker)
            .map((f) => f.actual.join(",")),
        ).size,
      ).toBe(2);
    }
  });
  test("tangent frames, parallax and anisotropic bent normals match r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-tangent-frame-page.mjs",
      "[data-tangent-frame='ready']",
    );
    const frames = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shaderTangentFrameProbe(
              gpu: boolean,
            ): Promise<
              { profile: string; mode: string; max: number; colors: number }[]
            >;
          }
        ).shaderTangentFrameProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(frames).toHaveLength(24);
    for (const frame of frames)
      expect(frame.max, frame.profile + " " + frame.mode).toBe(0);
    for (const frame of frames.filter(
      (f) =>
        f.mode === "bent" ||
        (f.mode === "direction" && f.profile === "ordinary"),
    ))
      expect(frame.colors).toBeGreaterThan(8);
  });
  test("imports independently rotated Three scene backgrounds and reflection lighting", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "three-scene-environment-page.ts",
      "[data-three-scene-environment='ready']",
    );
    const results = await page.evaluate(
      (gpu) => window.threeSceneEnvironment(gpu),
      info.project.name === "webgpu",
    );
    for (const result of [...results.cubes, results.flat, results.pano]) {
      for (let i = 0; i < 3; i++) {
        expect(
          Math.abs(result.sky[i] - result.refSky[i]),
          JSON.stringify(results),
        ).toBeLessThanOrEqual(2);
        expect(
          Math.abs(result.metal[i] - result.refMetal[i]),
          JSON.stringify(results),
        ).toBeLessThanOrEqual(15);
      }
    }
    for (const result of [...results.cubes, results.flat]) {
      expect(result.exportedSky).toEqual(result.refSky);
      expect(result.exportedMetal).toEqual(result.refMetal);
    }
    for (const [i, channel] of results.pano.exportedSky.entries()) {
      expect(Math.abs(channel - results.pano.refSky[i])).toBeLessThanOrEqual(2);
      expect(
        Math.abs(results.pano.exportedMetal[i] - results.pano.refMetal[i]),
      ).toBeLessThanOrEqual(15);
    }
    expect(new Set(results.cubes.map((r) => r.sky.join(","))).size).toBe(3);
    expect(new Set(results.cubes.map((r) => r.metal.join(","))).size).toBe(3);
  });
  test("reflector shader color and depth coverage match r187 across capture resizes", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-planar-capture-page.mjs",
      "[data-shader-planar='ready']",
    );
    const frames = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shaderPlanarCaptureProbe(gpu: boolean): Promise<
              {
                width: number;
                height: number;
                actual: number[];
                expected: number[];
              }[]
            >;
          }
        ).shaderPlanarCaptureProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(frames.map((f) => [f.width, f.height])).toEqual([
      [12, 12],
      [16, 16],
    ]);
    for (const frame of frames) {
      expect(frame.actual).toEqual(frame.expected);
      const colors = new Set<string>();
      for (let i = 0; i < frame.actual.length; i += 4)
        colors.add(frame.actual.slice(i, i + 3).join(","));
      expect([...colors].sort()).toEqual(["0,0,0", "0,255,255", "255,0,255"]);
    }
  });
  test("a moving directional caster shades native sunlit water on both backends", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "water-shadow-page.ts",
      "[data-water-shadow='ready']",
    );
    const result = await page.evaluate(
      (gpu) => window.waterShadow(gpu),
      info.project.name === "webgpu",
    );
    expect(result.left[0], JSON.stringify(result)).toBeLessThan(5);
    expect(result.right[1]).toBeLessThan(5);
    expect(result.left[1], JSON.stringify(result)).toBeGreaterThan(150);
    expect(result.right[0]).toBeGreaterThan(150);
    expect(result.disabled).toEqual(result.noLight);
    expect(Math.min(...result.disabled)).toBeGreaterThan(150);
  });

  test("animated water reflection and refraction follow r187 GPU colors", async ({
    page,
  }, info) => {
    await loadProbe(page, "water-page.ts", "[data-water='ready']");
    const results = await page.evaluate(
      (gpu) => window.waterProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const r of results) {
      expect(r.error, JSON.stringify(results)).toBeLessThanOrEqual(3);
      expect(r.phases[0]).not.toEqual(r.phases[1]);
    }
  });
  test("Poisson denoising preserves independent depth and normal edges against r187", async ({
    page,
  }, info) => {
    await loadProbe(page, "poisson-denoise-page.ts", "[data-poisson='ready']");
    for (const reversed of [false, true]) {
      const frames = await page.evaluate(
        ({ gpu, reversed }) => window.poissonProbe(gpu, reversed),
        { gpu: info.project.name === "webgpu", reversed },
      );
      for (const frame of frames) {
        expect(frame.max, JSON.stringify(frames)).toBeLessThanOrEqual(2);
        expect(Math.abs(frame.interior[0] - frame.interior[1])).toBeLessThan(
          20,
        );
      }
      expect(frames[0].edge).toBeGreaterThan(frames[1].edge + 10);
      expect(frames[0].edge).toBeGreaterThan(frames[2].edge + 10);
    }
  });
  test("RGB halftone screen shapes and blend modes follow the r187 pixel output", async ({
    page,
  }, info) => {
    await loadProbe(page, "rgb-halftone-page.ts", "[data-halftone='ready']");
    const results = await page.evaluate(
      (gpu) => window.rgbHalftoneProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const r of results) {
      expect(r.alpha).toBe(0);
      expect(r.max, JSON.stringify(results)).toBeLessThanOrEqual(1);
      if (r.name === "copy") expect(r.max).toBe(0);
      else expect(r.levels).toBeGreaterThan(8);
      if (r.name === "grey") expect(r.grey).toBe(0);
    }
  });
  test("SMAA edges, search weights and neighborhood pixels match r187 on diagonal and intersecting edges", async ({
    page,
  }, info) => {
    await loadProbe(page, "smaa-page.ts", "[data-smaa='ready']");
    const stages = await page.evaluate(
      (gpu) => window.smaaProbe(gpu ? "webgpu" : "webgl", 64, 32),
      info.project.name === "webgpu",
    );
    expect(stages[0].nonzero).toBeGreaterThan(100);
    expect(stages[1].nonzero).toBeGreaterThan(30);
    for (const stage of stages)
      expect(stage.maxError, JSON.stringify(stages)).toBeLessThanOrEqual(2);
    expect(stages[2].smoothed).toBeGreaterThan(40);
    const odd = await page.evaluate(
      (gpu) => window.smaaProbe(gpu ? "webgpu" : "webgl", 40, 28),
      info.project.name === "webgpu",
    );
    expect(odd[0].maxError).toBe(0);
    // The reference branches on nonzero residues of bilinear filtering at empty edge centers.
    // Native treats the binary edge center as a flag, eliminating those isolated ghost weights.
    expect(odd[1].changed, JSON.stringify(odd)).toBeLessThanOrEqual(16);
    expect(odd[2].changed, JSON.stringify(odd)).toBeLessThanOrEqual(16);
    expect(odd[2].smoothed).toBeGreaterThan(40);
  });
  test("GTAO horizons and scalable obscurance with depth-limited blur follow r187 GPU references", async ({
    page,
  }, info) => {
    await loadProbe(page, "gtao-page.ts", "[data-gtao='ready']");
    for (const perspective of [false, true]) {
      const [raw, denoised, ...sao] = await page.evaluate(
        (p) => window.gtaoReference(p),
        perspective,
      );
      for (const reverse of [false, true]) {
        const r = await page.evaluate(
          ([gpu, reverse, p]) =>
            window.gtaoNative(gpu ? "webgpu" : "webgl", reverse, p),
          [info.project.name === "webgpu", reverse, perspective] as const,
        );
        for (const [mode, stage] of r.sao.entries()) {
          // The sin hash amplifies small rasterizer UV differences into different raw spiral angles.
          const errors = stage.map((v, i) => Math.abs(v - sao[mode][i]));
          expect(
            Math.max(...errors),
            JSON.stringify({ sao, native: r.sao }),
          ).toBeLessThanOrEqual(mode === 0 ? 18 : 10);
          expect(
            errors.reduce((a, b) => a + b, 0) / errors.length,
          ).toBeLessThan(6);
        }
        expect(Math.min(...r.derived)).toBeLessThan(230);
        expect(Math.min(...r.sao[0])).toBeLessThan(230);
        expect(r.sao[1]).not.toEqual(r.sao[2]);
        expect(Math.min(...raw)).toBeLessThan(235);
        for (const [i, value] of r.raw.entries())
          expect(
            Math.abs(value - raw[i]),
            JSON.stringify({ r, raw, denoised }),
          ).toBeLessThanOrEqual(3);
        for (const [i, value] of r.denoised.entries())
          expect(
            Math.abs(value - denoised[i]),
            JSON.stringify({ r, raw, denoised }),
          ).toBeLessThanOrEqual(i === r.denoised.length - 1 ? 6 : 2);
        expect(Math.min(...r.thin)).toBeGreaterThanOrEqual(254);
        expect(r.rgb[0]).toBe(r.denoised[5]);
        expect(Math.abs(r.rgb[1] * 2 - r.rgb[0])).toBeLessThanOrEqual(2);
        expect(r.rgb[3]).toBe(255);
        expect(Math.min(...r.clipped)).toBe(255);
      }
    }
  });
  test("screen-space reflection traces off-plane geometry and rejects obscured or offscreen hits", async ({
    page,
  }, info) => {
    await loadProbe(page, "ssr-page.ts", "[data-ssr='ready']");
    for (const [reverse, perspective] of [
      [false, false],
      [true, false],
      [false, true],
      [true, true],
    ]) {
      const r = await page.evaluate(
        ([gpu, reversed, p]) =>
          window.ssrProbe(gpu ? "webgpu" : "webgl", reversed, p),
        [info.project.name === "webgpu", reverse, perspective] as const,
      );
      expect(r.raw).toEqual([255, 0, 0]);
      expect(r.hit).toEqual([0, 0, 255]);
      expect(r.short).toEqual(r.raw);
      expect(r.thin).toEqual(r.raw);
      expect(r.fade[2]).toBeGreaterThan(35);
      expect(r.fade[2]).toBeLessThan(180);
      expect(r.masked[2]).toBe(128);
      expect(r.near).toEqual([0, 255, 0]);
      expect(r.miss).toEqual(r.raw);
    }
  });
  test("authored light graphs match r187 projector masks, RGB cookies and IES profiles", async ({
    page,
  }, info) => {
    await loadProbe(page, "projector-page.mjs", "[data-projector=ready]");
    for (const [kind, cookie, circle, ies] of [
      ["projector", false, false, false],
      ["image", true, false, false],
      ["circle", true, true, false],
      ["IES", false, false, true],
    ] as const) {
      const frames = await page.evaluate(
        ([gpu, cookie, circle, ies]) =>
          (
            window as unknown as {
              projectorProbe(
                gpu: boolean,
                cookie: boolean,
                circle: boolean,
                authored: boolean,
                ies: boolean,
              ): Promise<{ native: number[]; reference: number[] }[]>;
            }
          ).projectorProbe(gpu, cookie, circle, true, ies),
        [info.project.name === "webgpu", cookie, circle, ies] as const,
      );
      expect(frames).toHaveLength(7);
      expect(frames[4].reference).not.toEqual(frames[3].reference);
      for (const [f, row] of frames.entries()) {
        expect(new Set(row.reference).size).toBeGreaterThan(2);
        for (const [i, value] of row.native.entries())
          expect(
            Math.abs(value - row.reference[i]),
            JSON.stringify({ kind, f, i, ...row }),
          ).toBeLessThanOrEqual(ies ? 1 : 0);
      }
    }
  });
  test("RGB spotlight slide projection matches r187 with sRGB and linear or nearest filtering", async ({
    page,
  }, info) => {
    await loadProbe(page, "projector-page.mjs", "[data-projector=ready]");
    for (const circular of [false, true]) {
      const frames = await page.evaluate(
        ([gpu, circle]) =>
          (
            window as unknown as {
              projectorProbe(
                gpu: boolean,
                cookie: boolean,
                circular: boolean,
              ): Promise<{ native: number[]; reference: number[] }[]>;
            }
          ).projectorProbe(gpu, true, circle),
        [info.project.name === "webgpu", circular] as const,
      );
      for (const frame of frames)
        for (let i = 0; i < frame.native.length; i++)
          expect(
            Math.abs(frame.native[i] - frame.reference[i]),
            JSON.stringify({ i, circular, ...frame }),
          ).toBeLessThanOrEqual(3);
      expect(new Set(frames[0].native).size).toBeGreaterThan(8);
      expect(frames[3].native).not.toEqual(frames[4].native);
      expect(frames[3].native).toEqual(frames[6].native);
    }
  });
  test("rectangular spotlight footprints match r187 ProjectorLight across lens aspects", async ({
    page,
  }, info) => {
    await loadProbe(page, "projector-page.mjs", "[data-projector=ready]");
    const frames = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            projectorProbe(
              gpu: boolean,
            ): Promise<{ native: number[]; reference: number[] }[]>;
          }
        ).projectorProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const frame of frames)
      for (let i = 0; i < frame.native.length; i++)
        expect(
          Math.abs(frame.native[i] - frame.reference[i]),
          JSON.stringify(frames),
        ).toBeLessThanOrEqual(3);
    expect(frames[1].native[2]).toBeGreaterThan(frames[2].native[2] + 30);
    expect(frames[3].native).not.toEqual(frames[4].native);
    expect(frames[3].native).toEqual(frames[6].native);
  });
  test("surface reflection and refraction follow perspective, orthographic and per-eye camera rays", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "camera-shader-page.mjs",
      "[data-camera-shader='ready']",
    );
    type Row = {
      mode: string;
      member: string;
      col: number;
      results: { actual: number[]; expected: number[] }[];
    };
    const { rows } = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            cameraShaderProbe(
              gpu: boolean,
              reverse: boolean,
              environment: boolean,
            ): Promise<{ rows: Row[] }>;
          }
        ).cameraShaderProbe(gpu, false, true),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(48);
    for (const row of rows)
      for (const { actual, expected } of row.results) {
        expect(expected[3]).toBe(255);
        expect(
          Math.max(...actual.map((v, i) => Math.abs(v - expected[i]))),
          JSON.stringify(row),
        ).toBeLessThanOrEqual(1);
      }
    const directions = (mode: string) =>
      rows
        .find(
          (row) =>
            row.mode === mode && row.member === "reflectView" && row.col === 0,
        )!
        .results.map((r) => r.actual.join(","));
    expect(new Set(directions("perspective")).size).toBe(3);
    expect(new Set(directions("orthographic")).size).toBe(1);
    const totalReflection = rows.filter(
      (row) =>
        row.mode === "orthographic" &&
        row.col === 1 &&
        row.member.startsWith("refract"),
    );
    expect(totalReflection).toHaveLength(2);
    for (const row of totalReflection)
      for (const result of row.results)
        expect(result.actual).toEqual([128, 128, 128, 255]);
  });
  test("camera shader accessors follow live projections, world transforms, and array camera views", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "camera-shader-page.mjs",
      "[data-camera-shader='ready']",
    );
    type Row = {
      mode: string;
      member: string;
      col: number;
      results: { actual: number[]; expected: number[] }[];
    };
    for (const reversed of [false, true]) {
      const result = await page.evaluate(
        ([gpu, reverse]) =>
          (
            window as unknown as {
              cameraShaderProbe(
                gpu: boolean,
                reverse: boolean,
              ): Promise<{
                rows: Row[];
                reversed: boolean;
                referenceReversed: boolean;
              }>;
            }
          ).cameraShaderProbe(gpu, reverse),
        [info.project.name === "webgpu", reversed] as const,
      );
      expect(result.reversed).toBe(result.referenceReversed);
      expect(result.rows).toHaveLength(110);
      for (const row of result.rows)
        for (const { actual, expected } of row.results) {
          expect(expected[0]).toBeGreaterThan(0);
          expect(
            Math.max(...actual.map((v, i) => Math.abs(v - expected[i]))),
            JSON.stringify(row),
          ).toBeLessThanOrEqual(1);
        }
      for (const member of ["planes", "viewport", "position"]) {
        const eyes = result.rows.find(
          (row) => row.mode === "array" && row.member === member,
        )!.results;
        expect(eyes[0].actual).not.toEqual(eyes[1].actual);
      }
      const projections = ["perspective", "moved", "orthographic", "array"].map(
        (mode) =>
          result.rows
            .filter((row) => row.mode === mode && row.member === "projection")
            .flatMap((row) => row.results[0].actual)
            .join(","),
      );
      expect(new Set(projections).size).toBeGreaterThan(2);
    }
  });
  test("matches r187 directRectArea for moving rectangular emitters alongside punctual lights and an unchanged inset material", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "surface-area-lighting-page.mjs",
      "[data-surface-area-lighting='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            surfaceAreaLightingProbe(gpu: boolean): Promise<
              {
                name: string;
                actual: number[];
                reference: number[];
                expected: number[];
              }[]
            >;
          }
        ).surfaceAreaLightingProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows.map((r) => r.name)).toEqual([
      "centered",
      "moved",
      "resized",
      "rotated",
      "edge-on",
      "zero-width",
      "disabled",
      "point",
      "spot",
      "mixed",
    ]);
    for (const row of rows) {
      expect(row.actual).toHaveLength(12);
      for (const [i, v] of row.actual.entries()) {
        expect(
          Math.abs(v - row.reference[i]),
          JSON.stringify(row),
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(v - row.expected[i]),
          JSON.stringify(row),
        ).toBeLessThanOrEqual(1);
      }
    }
  });
  test("authored positional decay and cutoff match r187 point and spot lights and the direct attenuation functions", async ({
    page,
  }, info) => {
    await loadProbe(page, "point-decay-page.mjs", "[data-point-decay='ready']");
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            pointDecayProbe(gpu: boolean): Promise<
              {
                kind: string;
                actual: number[];
                reference: number[];
                explicit: number[];
                expected: number[];
              }[]
            >;
          }
        ).pointDecayProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(28);
    for (const row of rows) {
      expect(row.actual, JSON.stringify(row)).toEqual(row.reference);
      expect(row.actual, JSON.stringify(row)).toEqual(row.explicit);
      expect(row.actual, JSON.stringify(row)).toEqual(row.expected);
    }
  });
  test("replaces direct, indirect and finish shading like an r187 LightingModel subclass", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "surface-lighting-model-page.mjs",
      "[data-surface-lighting-model='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            surfaceLightingModelProbe(gpu: boolean): Promise<
              {
                label: string;
                actual: number[];
                reference: number[];
                expected: number[];
              }[]
            >;
          }
        ).surfaceLightingModelProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows.map((r) => r.label)).toEqual([
      "key",
      "fill",
      "ambient",
      "all",
      "tilted",
      "finish",
      "dark",
    ]);
    for (const row of rows)
      for (const [i, value] of row.actual.entries()) {
        expect(
          Math.abs(value - row.reference[i]),
          JSON.stringify(row),
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(value - row.expected[i]),
          JSON.stringify(row),
        ).toBeLessThanOrEqual(1);
      }
  });
  for (const kind of ["directional", "spot", "point"] as const) {
    test(`authored shadows follow the selected r187 builtinShadowContext ${kind} light through repacking`, async ({
      page,
    }, info) => {
      await loadProbe(
        page,
        "selected-light-shadow-page.mjs",
        "[data-selected-light-shadow='ready']",
      );
      const rows = await page.evaluate(
        ([gpu, kind]) =>
          (
            window as unknown as {
              selectedLightShadowProbe(
                gpu: boolean,
                kind: string,
              ): Promise<
                {
                  mode: string;
                  slot: number;
                  actual: number[];
                  reference: number[];
                  expected: number[];
                }[]
              >;
            }
          ).selectedLightShadowProbe(gpu, kind),
        [info.project.name === "webgpu", kind] as const,
      );
      expect(rows.map((r) => r.mode)).toEqual([
        "primary",
        "secondary",
        "moved",
        "no-shadow",
        "receiver-off",
        "absent",
        "selected-view",
        "other-view",
        "restored",
      ]);
      expect(rows.map((r) => r.slot)).toEqual([
        kind === "directional" ? 0 : 1,
        2,
        2,
        -1,
        -1,
        -1,
        kind === "directional" ? 0 : 1,
        -1,
        kind === "directional" ? 0 : 1,
      ]);
      for (const row of rows) {
        for (const [i, n] of row.actual.entries()) {
          expect(
            Math.abs(n - row.reference[i]),
            JSON.stringify({ kind, ...row }),
          ).toBeLessThanOrEqual(1);
          expect(
            Math.abs(n - row.expected[i]),
            JSON.stringify({ kind, ...row }),
          ).toBeLessThanOrEqual(1);
        }
      }
    });
  }
  test("secondary directional shadows track occluders and preserve the primary light", async ({
    page,
  }, info) => {
    await loadProbe(page, "extra-sun-page.ts", "[data-extra-sun=ready]");
    const r = await page.evaluate(
      (gpu) => window.extraSunProbe(gpu ? "webgpu" : "webgl"),
      info.project.name === "webgpu",
    );
    await loadProbe(page, "two-csm-reference.mjs", "[data-two-csm=ready]");
    const reference = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            measureTwoCsm(gpu: boolean): Promise<number[][][]>;
          }
        ).measureTwoCsm(gpu),
      info.project.name === "webgpu",
    );
    for (const [frame, ours] of [
      r.first,
      r.moved,
      r.both,
      r.primaryOnly,
      r.partial,
      r.zero,
      r.baseline,
      r.frozen,
      r.refreshed,
      r.bothFrozen,
    ].entries()) {
      for (let side = 0; side < 2; side++)
        for (let ch = 0; ch < 3; ch++)
          expect(
            Math.abs(ours[side][ch] - reference[frame][side][ch]),
            JSON.stringify(reference),
          ).toBeLessThanOrEqual(2);
    }
    expect(r.consumed).toBe(true);
    expect(r.frozen).not.toEqual(r.refreshed);
    expect(r.refreshed).toEqual(r.bothFrozen);
    for (const [lit, half, blocked] of r.punctual) {
      expect(lit - blocked).toBeGreaterThan(30);
      expect(Math.abs(half - (lit + blocked) / 2)).toBeLessThanOrEqual(2);
    }
    for (const [selected, upstream] of [
      [r.secondaryNode, reference[1]],
      [r.primaryNode, reference[3]],
    ]) {
      for (let side = 0; side < 2; side++) {
        expect(selected[side].slice(0, 2)).toEqual(
          upstream[side].slice(0, 2).map((value) => (value === 0 ? 0 : 255)),
        );
      }
    }
    const red = [204, 0, 0],
      green = [0, 179, 0],
      yellow = [204, 179, 0],
      black = [0, 0, 0];
    for (const [actual, expected] of [
      [r.first, [red, yellow]],
      [r.moved, [yellow, red]],
      [r.both, [yellow, black]],
      [r.primaryOnly, [yellow, green]],
      [
        r.secondaryNode,
        [
          [255, 255, 255],
          [255, 0, 255],
        ],
      ],
      [
        r.primaryNode,
        [
          [255, 255, 255],
          [0, 255, 255],
        ],
      ],
      [
        r.node,
        [
          [255, 255, 255],
          [255, 255, 255],
        ],
      ],
    ]) {
      for (let side = 0; side < 2; side++)
        for (let ch = 0; ch < 3; ch++)
          expect(
            Math.abs(actual[side][ch] - expected[side][ch]),
            JSON.stringify(r),
          ).toBeLessThanOrEqual(2);
    }
  });
  test("directional node shadow follows a moving native occluder", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "node-directional-shadow-page.ts",
      "[data-node-directional-shadow='ready']",
    );
    const r = await page.evaluate(
      (gpu) => window.nodeDirectionalShadowProbe(gpu ? "webgpu" : "webgl"),
      info.project.name === "webgpu",
    );
    expect([r.first[2], r.first[13], r.moved[2], r.moved[13]]).toEqual([
      0, 255, 255, 0,
    ]);
    expect(r.disabled).toEqual(Array(16).fill(255));
    expect(r.spotOnly).toEqual(Array(16).fill(255));
  });
  test("shadow map viewer displays live atlas tiles at the requested viewport rectangle", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shadow-map-viewer-page.ts",
      "[data-shadow-viewer='ready']",
    );
    const r = await page.evaluate(
      (gpu) => window.shadowMapViewerProbe(gpu ? "webgpu" : "webgl"),
      info.project.name === "webgpu",
    );
    const counts = r.focused.map(({ native, upstream }) => {
      // Native atlas depth is linear, while r187 uses perspective depth.
      const mask = native.map((v) => v > 0);
      expect(mask).toEqual(upstream.map((v) => v > 0));
      return mask.filter(Boolean).length;
    });
    expect(counts[0]).toBeGreaterThan(counts[1]);
    expect(counts[1]).toBeGreaterThan(0);
    expect(r.faces.slice(0, 5)).toEqual([0, 0, 0, 0, 0]);
    expect(r.faces[5]).toBeGreaterThan(0);
    expect(r.ok && r.spotOk).toBe(true);
    expect(r.stale).toBe(false);
    expect(r.first.outside).toEqual([255, 0, 0, 255]);
    expect(r.first.second).toEqual([0, 0, 0, 255]);
    for (let i = 0; i < 256; i++) {
      const occupied = i % 16 < 8 && i >= 128;
      expect(
        Math.abs(r.first.tile[i] - (occupied ? 214 : 0)),
      ).toBeLessThanOrEqual(1);
      expect(Math.abs(r.first.tile[i] - r.reference[i])).toBeLessThanOrEqual(1);
      expect(
        Math.abs(r.next.tile[i] - (occupied ? 163 : 0)),
      ).toBeLessThanOrEqual(1);
    }
  });
  test("wide-line dash and gap sizes and named interpolated distance match r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "dashed-screen-lines-page.mjs",
      "[data-dash-line='ready']",
    );
    const frames = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            dashLineProbe(
              gpu: boolean,
              properties: boolean,
            ): Promise<
              {
                mismatches: number;
                ink: number;
                maxPhaseError: number;
                length: number[];
                gap: number[];
                phases: number;
              }[]
            >;
          }
        ).dashLineProbe(gpu, true),
      info.project.name === "webgpu",
    );
    expect(frames).toHaveLength(6);
    for (const [i, row] of frames.entries()) {
      expect(row.mismatches).toBe(0);
      expect(row.ink).toBeGreaterThan(40);
      expect(row.maxPhaseError).toBeLessThanOrEqual(1);
      expect(row.phases).toBeGreaterThan(8);
      expect(row.length).toEqual([Math.round([0.55, 0.33, 0.75][i % 3] * 255)]);
      expect(row.gap).toEqual([Math.round([0.31, 0.57, 0.26][i % 3] * 255)]);
    }
  });
  test("classic indirect lighting matches r187 builtinAOContext and builtinGIContext", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "indirect-lighting-context-page.mjs",
      "[data-indirect-lighting-context='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            indirectLightingContextProbe(gpu: boolean): Promise<
              {
                name: string;
                x: number;
                value: number;
                actual: number[];
                reference: number[];
                expected: number[];
              }[]
            >;
          }
        ).indirectLightingContextProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(24);
    for (const row of rows) {
      for (let i = 0; i < 4; i++) {
        expect(
          Math.abs(row.actual[i] - row.reference[i]),
          JSON.stringify(row),
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(row.actual[i] - row.expected[i]),
          JSON.stringify(row),
        ).toBeLessThanOrEqual(1);
      }
    }
  });
  test("Blinn–Phong highlights and named shininess match r187 at and above the exponent floor", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "classic-node-material-page.mjs",
      "[data-classic-node='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            classicNodeProbe(
              gpu: boolean,
              exponent: boolean,
            ): Promise<
              {
                authored: boolean;
                value: number;
                lit: number[];
                litReference: number[];
                term: number[];
                termReference: number[];
              }[]
            >;
          }
        ).classicNodeProbe(gpu, true),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(12);
    for (const r of rows) {
      expect(r.term, [r.authored, r.value].join(" ")).toEqual(r.termReference);
      expect(r.lit, [r.authored, r.value].join(" ")).toEqual(r.litReference);
      if (r.value <= 0.0001) expect(r.term[0]).toBe(102);
    }
    for (const mode of [false, true]) {
      const series = rows.filter((r) => r.authored === mode);
      expect(series[0].lit).toEqual(series[1].lit);
      expect(series[1].lit).toEqual(series[2].lit);
      expect(new Set(series.map((r) => r.lit.join())).size).toBeGreaterThan(2);
    }
  });
  test("screen-width dashes follow r187 Line2 and LineSegments2 after uniform changes", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "dashed-screen-lines-page.mjs",
      "[data-dash-line='ready']",
    );
    const frames = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            dashLineProbe(
              gpu: boolean,
            ): Promise<{ mismatches: number; ink: number }[]>;
          }
        ).dashLineProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(frames).toHaveLength(6);
    for (const frame of frames) {
      expect(frame.mismatches).toBe(0);
      expect(frame.ink).toBeGreaterThan(40);
    }
    for (const start of [0, 3]) {
      expect(
        new Set(frames.slice(start, start + 3).map((frame) => frame.ink)).size,
      ).toBe(3);
    }
  });
  test("spotlight wire footprint and live colors match the r187 helper", async ({
    page,
  }, info) => {
    await loadProbe(page, "spot-helper-page.mjs", "[data-spot-helper='ready']");
    const frames = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            spotHelperProbe: (gpu: boolean) => Promise<
              {
                actual: number;
                expected: number;
                overlap: number;
                wrongColor: number;
              }[]
            >;
          }
        ).spotHelperProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const frame of frames) {
      expect(frame.actual).toBeGreaterThan(50);
      expect(frame.expected).toBeGreaterThan(50);
      expect(frame.overlap, JSON.stringify(frames)).toBeGreaterThan(0.9);
      expect(frame.wrongColor).toBe(0);
    }
  });
  test("cascade inspection draws split planes, frustum lines and separate shadow bounds", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "cascade-helper-page.mjs",
      "[data-cascade-helper='ready']",
    );
    const [filled, lines, bounds, hidden] = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            cascadeHelperProbe: (gpu: boolean) => Promise<number[][]>;
          }
        ).cascadeHelperProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(filled[0]).toBeGreaterThan(lines[0] + 30);
    expect(lines[0]).toBeGreaterThan(30);
    expect(lines[1]).toBe(0);
    expect(bounds[1]).toBeGreaterThan(30);
    expect(hidden).toEqual([0, 0]);
  });
  test("directional cascade fades use the custom split distances", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "cascade-transition-page.ts",
      "[data-cascade-fade='ready']",
    );
    const r = await page.evaluate(
      (gpu) => window.cascadeFadeProbe(gpu ? "webgpu" : "webgl"),
      info.project.name === "webgpu",
    );
    expect(r.extraValues).toEqual(r.values);
    const expected = [0, 0, 0, 0, 40, 128, 215, 255, 255];
    expect(
      r.nearEdge.some((v, i) => Math.abs(v - r.farEdge[i]) > 40),
      JSON.stringify(r),
    ).toBe(true);
    for (let i = 0; i < 16; i++)
      expect(
        Math.abs(r.midpoint[i] - (r.nearEdge[i] + r.farEdge[i]) / 2),
      ).toBeLessThanOrEqual(1);
    await loadProbe(
      page,
      "sun-shadow-reference.mjs",
      "[data-sun-shadow-reference='ready']",
    );
    const reference = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            measureSunShadow: (
              gpu: boolean,
            ) => Promise<{ start: number; end: number; values: number[] }[]>;
          }
        ).measureSunShadow(gpu),
      info.project.name === "webgpu",
    );
    const [overlap, far] = r.solarRows;
    expect(overlap[0].some((v, x) => Math.abs(v - overlap[4][x]) > 40)).toBe(
      true,
    );
    for (let i = 0; i < 5; i++) {
      const t = reference[0].values[i] / 255;
      for (let x = 0; x < 16; x++)
        expect(
          Math.abs(
            overlap[i][x] - ((1 - t) * overlap[0][x] + t * overlap[4][x]),
          ),
          JSON.stringify(reference),
        ).toBeLessThanOrEqual(2);
      expect(
        Math.abs(far[i][8] - reference[1].values[i]),
        JSON.stringify(reference),
      ).toBeLessThanOrEqual(1);
    }
    await loadProbe(
      page,
      "csm-node-reference.mjs",
      "[data-csm-node-reference='ready']",
    );
    const csm = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            measureCsmNode(gpu: boolean): Promise<number[]>;
          }
        ).measureCsmNode(gpu),
      info.project.name === "webgpu",
    );
    expect(csm).toEqual([0, 0, 0, 255]);
    expect(r.hardNode).toEqual(csm);
    expect(r.nodeValues).toEqual(r.values);
    expect(r.hard).toBe(0);
    expect(r.movedSun).toBe(255);
    for (let i = 0; i < expected.length; i++)
      expect(
        Math.abs(r.values[i] - expected[i]),
        JSON.stringify(r),
      ).toBeLessThanOrEqual(1);
  });
  test("depth filtered ground reflections match r187 across height and Fresnel settings", async ({
    page,
  }, info) => {
    await loadProbe(page, "ssr-ground-page.mjs", "[data-ssr-ground='ready']");
    const rows = await page.evaluate(async (gpu) => {
      const probe = (
        window as unknown as {
          ssrGroundProbe: (
            gpu: boolean,
            reverse: boolean,
          ) => Promise<number[][]>;
        }
      ).ssrGroundProbe;
      return [...(await probe(gpu, false)), ...(await probe(gpu, true))];
    }, info.project.name === "webgpu");
    for (const [n, r] of rows)
      expect(Math.abs(n - r), JSON.stringify(rows)).toBeLessThanOrEqual(3);
    for (const [i, v] of [204, 115, 41, 51, 0, 51].entries())
      expect(
        Math.abs(rows[i][1] - v),
        JSON.stringify(rows),
      ).toBeLessThanOrEqual(3);
  });
  test("uploads the r187 VOX occupancy volume on every native slice", async ({
    page,
  }, info) => {
    await loadProbe(page, "vox-volume-page.mjs", "[data-vox-volume='ready']");
    const archive = readFileSync(
      new URL(
        "../../../packages/assets/tests/fixtures/vox/occupancy.vox",
        import.meta.url,
      ),
    ).toString("base64");
    const output = await page.evaluate(
      ([file, gpu]) =>
        (
          window as unknown as {
            voxVolume(
              file: string,
              gpu: boolean,
            ): Promise<{
              data: number[];
              compatibility: number[];
              reference: number[];
            }>;
          }
        ).voxVolume(file, gpu),
      [archive, info.project.name === "webgpu"] as const,
    );
    expect(output.data).toHaveLength(60);
    expect(output.data).toEqual(output.reference);
    expect(output.compatibility).toEqual(output.reference);
  });
  test("texture subregion copies match r187 across independent layers and mips", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "texture-region-copy-page.mjs",
      "[data-region-copy='ready']",
    );
    const output = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            textureRegionCopy(gpu: boolean): Promise<{
              compared: number;
              changed: number;
              maxError: number;
              regionalBytes: number;
              targetBytes: number;
            }>;
          }
        ).textureRegionCopy(gpu),
      info.project.name === "webgpu",
    );
    expect(output.targetBytes).toBe(452);
    expect(output.regionalBytes).toBeGreaterThan(800);
    expect(output.changed).toBe(17);
    expect(output.compared).toBeGreaterThan(3000);
    expect(output.maxError).toBe(0);
  });
  test("shader render textures match r187 caching, invalidation, resizing and conversion", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-render-texture-page.mjs",
      "[data-shader-rtt='ready']",
    );
    const frames = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shaderRenderTextureProbe(gpu: boolean): Promise<
              {
                actual: number[];
                expected: number[];
                width: number;
                height: number;
              }[]
            >;
          }
        ).shaderRenderTextureProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const frame of frames) expect(frame.actual).toEqual(frame.expected);
    expect(frames[0].actual).toEqual(frames[1].actual);
    expect(frames[2].actual).not.toEqual(frames[1].actual);
    expect(frames.map((f) => [f.width, f.height])).toEqual([
      [4, 1],
      [4, 1],
      [4, 1],
      [3, 1],
      [3, 1],
    ]);
  });
  test("synchronized texture kernels match r187 GPUComputationRenderer", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "texture-computation-page.mjs",
      "[data-compute-textures='ready']",
    );
    const result = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            computeTextures(gpu: boolean): Promise<{
              comparisons: number;
              copyCount: number;
              copyError: number;
              minimum: number;
              maximum: number;
              maxError: number;
            }>;
          }
        ).computeTextures(gpu),
      info.project.name === "webgpu",
    );
    expect(result.copyCount).toBe(88);
    expect(result.copyError).toBeLessThan(0.012);
    expect(result.comparisons).toBe(448);
    expect(result.minimum).toBeLessThan(-0.1);
    expect(result.maximum).toBeGreaterThan(1.5);
    expect(result.maxError).toBeLessThan(0.012);
  });
  test("depth-derived normals and background masks match r187 at depth discontinuities", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "depth-normal-page.mjs",
      "[data-depth-normal='ready']",
    );
    for (const reversed of [false, true]) {
      const result = await page.evaluate(
        ({ gpu, reversed }) =>
          (
            window as unknown as {
              depthNormalProbe(
                gpu: boolean,
                reversed: boolean,
              ): Promise<{
                max: number;
                edgeMax: number;
                classificationErrors: number;
                backgroundPixels: number;
                foregroundPixels: number;
                edgePixels: number;
                borderPixels: number;
                borderError: number;
                colors: number;
                reversed: boolean;
                referenceReversed: boolean;
              }>;
            }
          ).depthNormalProbe(gpu, reversed),
        { gpu: info.project.name === "webgpu", reversed },
      );
      expect(result.reversed).toBe(reversed);
      expect(result.referenceReversed).toBe(reversed);
      expect(result.classificationErrors).toBe(0);
      expect(result.backgroundPixels).toBeGreaterThan(100);
      expect(result.foregroundPixels).toBeGreaterThan(200);
      expect(result.borderPixels).toBe(14);
      expect(result.borderError).toBeLessThanOrEqual(2);
      expect(result.edgePixels).toBeGreaterThan(80);
      expect(result.colors).toBeGreaterThan(2);
      expect(result.max).toBeLessThanOrEqual(2);
      expect(result.edgeMax).toBeLessThanOrEqual(2);
    }
  });
  test("projected planar surfaces match r187 reflector and refractor samples", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "planar-surface-page.ts",
      "[data-planar-surface='ready']",
    );
    const values = await page.evaluate(
      (gpu) => window.planarSurfaceProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(values.map((v) => v.mode)).toEqual([
      "reflection",
      "refraction",
      "dudv",
    ]);
    expect(values[2].fullFrameError).toBeLessThan(0.35);
    expect(values[2].changedPixels).toBeGreaterThan(20);
    for (const v of values)
      expect(v.error, JSON.stringify(values)).toBeLessThanOrEqual(3);
    expect(values[0].centerColors[0]).not.toEqual(values[1].centerColors[0]);
  });
  test("progressive UV1 irradiance atlas and Standard receiver match r187 LightMapper", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "light-mapper-page.mjs",
      "[data-light-mapper='ready']",
    );
    const frames = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            lightMapperProbe: (gpu: boolean) => Promise<
              {
                error: number;
                shaded: number;
                max: number;
                samples: number;
                refSamples: number;
              }[]
            >;
          }
        ).lightMapperProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const f of frames) {
      expect(f.error, JSON.stringify(frames)).toBeLessThan(0.01);
      expect(f.shaded, JSON.stringify(frames)).toBeLessThanOrEqual(3);
      expect(f.max).toBeGreaterThan(1);
      expect(f.samples).toBe(f.refSamples);
    }
  });
  test("screen-space voxel irradiance and ambient visibility match r187 across temporal rotations", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "light-mapper-page.mjs",
      "[data-light-mapper='ready']",
    );
    for (const mode of ["screen", "screen-perspective"] as const) {
      const frames = await page.evaluate(
        ({ gpu, mode }) =>
          (
            window as unknown as {
              lightMapperProbe(
                gpu: boolean,
                mode: "screen" | "screen-perspective",
              ): Promise<
                {
                  error: number;
                  aoError: number;
                  compositeError: number;
                  max: number;
                  minAO: number;
                }[]
              >;
            }
          ).lightMapperProbe(gpu, mode),
        { gpu: info.project.name === "webgpu", mode },
      );
      expect(frames).toHaveLength(4);
      expect(frames[2].max).not.toBe(frames[3].max);
      for (const f of frames.slice(2)) {
        expect(f.minAO).toBe(1);
        expect(f.max).toBeGreaterThan(0.1);
      }
      expect(frames[0].max).not.toBe(frames[1].max);
      for (const f of frames) {
        expect(f.error).toBeLessThan(0.006);
        expect(f.aoError).toBeLessThan(0.005);
        expect(f.compositeError).toBeLessThanOrEqual(2);
      }
      for (const f of frames.slice(0, 2)) {
        expect(f.max).toBeGreaterThan(1);
        expect(f.minAO).toBeLessThan(0.5);
      }
    }
  });
  test("voxel cone irradiance bakes and lights a native receiver like r187 VXGI", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "light-mapper-page.mjs",
      "[data-light-mapper='ready']",
    );
    const frames = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            lightMapperProbe: (
              gpu: boolean,
              voxel: boolean,
            ) => Promise<
              {
                error: number;
                shaded: number;
                max: number;
                samples: number;
                refSamples: number;
              }[]
            >;
          }
        ).lightMapperProbe(gpu, true),
      info.project.name === "webgpu",
    );
    for (const f of frames) {
      expect(f.error, JSON.stringify(frames)).toBeLessThan(0.015);
      expect(f.shaded, JSON.stringify(frames)).toBeLessThanOrEqual(3);
      expect(f.max).toBeGreaterThan(0.4);
      expect(f.samples).toBe(f.refSamples);
    }
  });
  test("orthographic physical highlights use parallel view rays on Standard materials", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "clustered-lights-page.ts",
      "[data-clustered='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.clusteredLightingProbe(gpu, true, true),
      info.project.name === "webgpu",
    );
    for (const frame of frames)
      expect(frame.error, JSON.stringify(frames)).toBeLessThanOrEqual(4);
    expect(frames[0].lateGreen).toBeGreaterThan(40);
  });
  test("clustered standard shading matches r187 metallic roughness over moving and depth-separated lights", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "clustered-lights-page.ts",
      "[data-clustered='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.clusteredLightingProbe(gpu, true),
      info.project.name === "webgpu",
    );
    for (const frame of frames)
      expect(frame.error, JSON.stringify(frames)).toBeLessThanOrEqual(4);
    expect(frames[0].lateGreen).toBeGreaterThan(frames[1].lateGreen + 20);
    expect(frames[2].lateBlue).toBeGreaterThan(frames[0].lateBlue + 20);
  });
  test("clustered lighting matches r187 across depth slices and moving local lights", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "clustered-lights-page.ts",
      "[data-clustered='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.clusteredLightingProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const frame of frames)
      expect(frame.error, JSON.stringify(frame)).toBeLessThanOrEqual(2);
    expect(frames[0].lateGreen).toBeGreaterThan(frames[1].lateGreen + 20);
    expect(frames[2].lateBlue).toBeGreaterThan(frames[0].lateBlue + 20);
  });
  test("subsurface thickness scattering matches the r187 shader for front and back lights", async ({
    page,
  }, info) => {
    await loadProbe(page, "subsurface-page.ts", "[data-subsurface='ready']");
    const values = await page.evaluate(
      (gpu) => window.subsurfaceProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const v of values)
      expect(v.error, JSON.stringify(values)).toBeLessThanOrEqual(2);
    expect(values[0].samples[1][0]).toBeGreaterThan(
      values[0].samples[0][0] + 40,
    );
  });
  test("toon shader variants match r187 under tilted lighting and an offset viewport", async ({
    page,
  }, info) => {
    await loadProbe(page, "toon-styles-page.ts", "[data-toon-styles='ready']");
    const frames = await page.evaluate(
      (gpu) => window.toonStylesProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(frames).toHaveLength(12);
    for (const frame of frames) {
      expect(frame.compared).toBeGreaterThan(500);
      expect(frame.max, JSON.stringify(frame)).toBeLessThanOrEqual(1);
    }
    expect(frames.filter((f) => f.style === "hatching")[0].colors).toBe(5);
  });
  test("camera-facing mesh billboards match r187 under both camera projections", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "billboard-shader-page.mjs",
      "[data-billboard-shader='ready']",
    );
    const result = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            billboardProbe: (gpu: boolean) => Promise<
              {
                ortho: boolean;
                pixels: number;
                maskError: number;
                max: number;
                hash: number;
              }[]
            >;
          }
        ).billboardProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(result).toHaveLength(16);
    for (const ortho of [true, false])
      expect(
        new Set(result.filter((r) => r.ortho === ortho).map((r) => r.hash))
          .size,
      ).toBe(8);
    for (const row of result) {
      expect(row.pixels).toBeGreaterThan(50);
      expect(row.maskError).toBeLessThanOrEqual(2);
      expect(row.max).toBeLessThanOrEqual(2);
    }
  });
  test("toon lighting samples signed light angles and a mutable red-channel ramp without mesh UVs", async ({
    page,
  }, info) => {
    await loadProbe(page, "toon-page.ts", "[data-toon='ready']");
    const pixels = await page.evaluate(
      (gpu) => window.toonProbe(gpu ? "webgpu" : "webgl"),
      info.project.name === "webgpu",
    );
    for (const [i, expected] of [
      179, 179, 255, 255, 32, 192, 179, 64, 45, 64,
    ].entries())
      expect(
        Math.abs(pixels[i] - expected),
        pixels.join(","),
      ).toBeLessThanOrEqual(1);
  });
  test("GPU-written storage drives vertex displacement and fragment shading across r187 shader stages", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "computed-storage-page.ts",
      "[data-computed-storage='ready']",
    );
    if (info.project.name !== "webgpu") {
      expect(await page.evaluate(() => window.webglStageStorage())).toEqual({
        draws: 0,
        pixels: [255, 0, 0, 255, 255, 0, 0, 255],
      });
      return;
    }
    const { frames, stages } = await page.evaluate(() =>
      window.computedStorageProbe(false, false, false, undefined, true),
    );
    expect(stages).toEqual(["fragment", "vertex", "compute"]);
    const blank = [0, 0, 0, 255];
    for (const [phase, frame] of frames.entries()) {
      const color = (cell: number) => [
        Math.round((255 * cell) / 4),
        phase ? 191 : 64,
        Math.round(255 * (1 - cell / 4)),
        255,
      ];
      const expected = phase
        ? [blank, color(0), color(1), color(2)]
        : [color(1), color(2), color(3), blank];
      expect(frame.expected).toEqual(expected.flat());
      expect(frame.actual).toEqual(frame.expected);
    }
    expect(frames).toHaveLength(2);
  });
  test("compute storage drives fragment colors directly like r187 TSL", async ({
    page,
  }, info) => {
    test.skip(
      info.project.name !== "webgpu",
      "Requires GPU storage and compute pipelines.",
    );
    await loadProbe(
      page,
      "computed-storage-page.ts",
      "[data-computed-storage='ready']",
    );
    for (const triples of [false, true]) {
      const { initialized, frames, fallback, edited } = await page.evaluate(
        (triples) => window.computedStorageProbe(triples),
        triples,
      );
      expect(initialized?.actual).toEqual(initialized?.expected);
      expect(initialized?.actual[0]).toBe(16);
      for (const { actual, expected } of frames)
        expect(actual).toEqual(expected);
      expect(frames[0].actual[1]).toBe(64);
      expect(frames[1].actual[1]).toBe(191);
      expect(fallback).toEqual(Array(16).fill(255));
      if (triples)
        expect(edited).toEqual([
          255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 64, 128, 191, 255,
        ]);
    }
  });
  test("bare returns retain preceding writes and skip later writes per invocation", async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "webgpu", "Requires compute and storage.");
    const local = (path: string) =>
      fileURLToPath(new URL(path, import.meta.url));
    const graph = JSON.parse(
      execFileSync(
        process.execPath,
        [
          local("../../../tools/transpile-glsl.mjs"),
          local("./transpiler-bare-return.glsl"),
        ],
        { encoding: "utf8" },
      ),
    ) as ShaderGraph;
    await loadProbe(
      page,
      "computed-storage-page.ts",
      "[data-computed-storage='ready']",
    );
    const { frames } = await page.evaluate(
      (graph) => window.computedStorageProbe(false, false, false, graph),
      graph,
    );
    for (const { expected, actual, translated } of frames) {
      expect(actual).toEqual(expected);
      expect(translated).toEqual(expected);
    }
    expect(frames[0].expected).not.toEqual(frames[1].expected);
    expect(frames[1].expected.filter((_, i) => i % 4 === 0)).toEqual([
      0, 191, 191, 0,
    ]);
  });
  test("clamped uniform loop bounds agree with r187 and per-pixel CPU iteration", async ({
    page,
  }, info) => {
    const local = (name: string) =>
      fileURLToPath(new URL(name, import.meta.url));
    const input = local("./transpiler-capped-bound.glsl");
    const compile = (script: string) =>
      execFileSync(process.execPath, [local(script), input], {
        encoding: "utf8",
      });
    const gpu = info.project.name === "webgpu";
    const graph = JSON.parse(
      compile("../../../tools/transpile-glsl.mjs"),
    ) as ShaderGraph;
    const code = gpu
      ? r187<string>("capped bound WGSL")
      : readFileSync(input, "utf8");
    const first = code.indexOf(gpu ? "const MAX_TAPS" : "const int MAX_TAPS"),
      entryStart = code.indexOf(gpu ? "fn march(" : "vec4 march("),
      end = code.indexOf(gpu ? "fn shade(" : "vec4 shade(");
    expect(first).toBeGreaterThanOrEqual(0);
    expect(entryStart).toBeGreaterThan(first);
    expect(end).toBeGreaterThan(entryStart);
    const limits = [-3, 0, 0.5, 2, 4.25, 6, 15, 0.5];
    const cases = [
      {
        graph,
        helper: code.slice(first, entryStart),
        entry: code.slice(entryStart, end),
        limits,
      },
    ];
    await loadProbe(
      page,
      "shader-code-portion-page.mjs",
      "[data-shader-code-portion='ready']",
    );
    const frames = await page.evaluate(
      ([gpu, cases]) =>
        (
          window as unknown as {
            shaderCodePortionProbe(
              gpu: boolean,
              cases: {
                graph: ShaderGraph;
                helper: string;
                entry: string;
                limits: number[];
              }[],
            ): Promise<
              { actual: number[]; expected: number[]; emitted: boolean }[]
            >;
          }
        ).shaderCodePortionProbe(gpu, cases),
      [gpu, cases] as const,
    );
    expect(frames).toHaveLength(limits.length);
    for (const [index, frame] of frames.entries()) {
      const limit = limits[index];
      const expected = [0.125, 0.375, 0.625, 0.875].flatMap((u) => {
        let remaining = limit + u * 2,
          total = 0,
          down = 0,
          stride = 0;
        for (let i = 0; i < Math.min(remaining, 6); i++) {
          total++;
          remaining -= 0.5;
        }
        for (let j = 4; j >= Math.max(-2, limit - 2 + u); j -= 2) down++;
        for (let k = 0; k <= Math.min(4, limit) && k < u * 12; k += 2) {
          if (k !== 2) stride++;
        }
        return [total / 8, down / 4, stride / 2, 1].map((v) =>
          Math.round(255 * v),
        );
      });
      expect(frame.emitted).toBe(true);
      expect(frame.actual).toEqual(frame.expected);
      expect(frame.actual).toEqual(expected);
    }
  });
  test("renders offline GLSL helper portions against emitted r187 NodeCode", async ({
    page,
  }, info) => {
    const local = (name: string) =>
      fileURLToPath(new URL(name, import.meta.url));
    const source = readFileSync(
      local("./transpiler-code-portion.glsl"),
      "utf8",
    );
    const gpu = info.project.name === "webgpu";
    const gains = [1, 3];
    const cases = gains.map((gain) => {
      const input = info.outputPath("code-portion-" + gain + ".glsl");
      const code = source.replace("coords = 1", "coords = " + gain);
      writeFileSync(input, code);
      const compile = (script: string) =>
        execFileSync(process.execPath, [local(script), input], {
          encoding: "utf8",
        });
      const graph = JSON.parse(
        compile("../../../tools/transpile-glsl.mjs"),
      ) as ShaderGraph;
      const reference = gpu
        ? r187<string>(`code portion WGSL, gain ${gain}`)
        : code;
      const offset = reference.indexOf(gpu ? "fn shade(" : "vec4 shade(");
      expect(offset).toBeGreaterThan(0);
      return {
        graph,
        helper: reference.slice(0, offset),
        entry: reference.slice(offset),
      };
    });
    await loadProbe(
      page,
      "shader-code-portion-page.mjs",
      "[data-shader-code-portion='ready']",
    );
    const frames = await page.evaluate(
      ([gpu, cases]) =>
        (
          window as unknown as {
            shaderCodePortionProbe(
              gpu: boolean,
              cases: { graph: ShaderGraph; helper: string; entry: string }[],
            ): Promise<
              { actual: number[]; expected: number[]; emitted: boolean }[]
            >;
          }
        ).shaderCodePortionProbe(gpu, cases),
      [gpu, cases] as const,
    );
    for (const [i, frame] of frames.entries()) {
      const gain = gains[i];
      const expected = [0.125, 0.375, 0.625, 0.875].flatMap((x) =>
        [x, x * gain * 0.25, 1 - x * gain * 0.25, 1].map((v) =>
          Math.round(v * 255),
        ),
      );
      expect(frame.emitted).toBe(true);
      expect(frame.expected).toEqual(expected);
      expect(frame.actual).toEqual(frame.expected);
    }
    expect(frames).toHaveLength(2);
  });
  test("storage search breaks on the first matching element like r187 TSL", async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "webgpu", "Requires shader storage.");
    await loadProbe(
      page,
      "computed-storage-page.ts",
      "[data-computed-storage='ready']",
    );
    const { frames, fallback } = await page.evaluate(() =>
      window.computedStorageProbe(false, false, true),
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    const indices = (rgba: number[]) => rgba.filter((_, i) => i % 4 === 0);
    expect(indices(frames[0].actual)).toEqual([64, 191, 255, 0]);
    expect(indices(frames[1].actual)).toEqual([0, 0, 0, 0]);
    expect(indices(fallback)).toEqual([0, 0, 0, 64]);
  });
  test("runtime storage loop sums a per-fragment prefix like r187 TSL Loop", async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "webgpu", "Requires shader storage.");
    await loadProbe(
      page,
      "computed-storage-page.ts",
      "[data-computed-storage='ready']",
    );
    const { frames, fallback } = await page.evaluate(() =>
      window.computedStorageProbe(false, true),
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    expect(frames[0].actual.filter((_, i) => i % 4 === 1)).toEqual([
      0, 16, 48, 64,
    ]);
    expect(frames[1].actual.filter((_, i) => i % 4 === 1)).toEqual([
      0, 48, 143, 191,
    ]);
    expect(fallback.filter((_, i) => i % 4 === 1)).toEqual([0, 64, 191, 255]);
  });
  test("bounded accumulation agrees with r187 TSL loops at per-fragment counts", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    const frames = await page.evaluate(
      (gpu) => window.shaderMat2Probe(gpu, false, true),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    expect(frames[0].actual).not.toEqual(frames[1].actual);
    expect(frames[0].actual.slice(0, 4)).not.toEqual(
      frames[0].actual.slice(12, 16),
    );
  });
  test("screen graph grouped switch cases and dynamic labels match r187 TSL", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "screen-coordinate-page.ts",
      "[data-screen-coordinate='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.screenCoordinateProbe(gpu, false, true),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    const [first, second] = frames;
    expect(first.actual.slice(0, 16)).toEqual([
      255, 0, 0, 255, 0, 0, 255, 255, 0, 255, 0, 255, 0, 0, 255, 255,
    ]);
    expect(second.actual.slice(0, 4)).toEqual([0, 255, 0, 255]);
  });
  test("active shader viewport rectangle matches r187 on full and cropped targets", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "screen-coordinate-page.ts",
      "[data-screen-coordinate='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.screenCoordinateProbe(gpu, true),
      info.project.name === "webgpu",
    );
    const cropRect = { x: 1, y: 1, width: 2, height: 1 };
    expect(
      frames.some(({ h }) => 2 * cropRect.y + cropRect.height !== h),
      "at least one cropped target must be vertically asymmetric",
    ).toBe(true);
    for (const { w, h, actual, expected, crop, referenceCrop } of frames) {
      expect(actual).toEqual(expected);
      const topY = h - cropRect.y - cropRect.height;
      expect(referenceCrop).toEqual([
        (cropRect.x / 8) * 256,
        (topY / 8) * 256,
        (cropRect.width / 8) * 256,
        (cropRect.height / 8) * 256,
      ]);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = 4 * (y * w + x);
          expect(crop.slice(i, i + 4)).toEqual(
            y === 1 && (x === 1 || x === 2) ? referenceCrop : [0, 0, 0, 255],
          );
        }
    }
  });
  test("refraction rejects foreground samples across camera projections and depth conventions", async ({
    page,
  }, info) => {
    await loadProbe(page, "depth-safe-uv-page.mjs", "[data-safe-uv='ready']");
    for (const perspective of [false, true])
      for (const reversed of [false, true]) {
        const frames = await page.evaluate(
          ({ gpu, reversed, perspective }) =>
            (
              window as unknown as {
                depthSafeUvProbe(
                  gpu: boolean,
                  reversed: boolean,
                  perspective: boolean,
                ): Promise<{ actual: number[]; expected: number[] }[]>;
              }
            ).depthSafeUvProbe(gpu, reversed, perspective),
          { gpu: info.project.name === "webgpu", reversed, perspective },
        );
        for (const frame of frames)
          expect(frame.actual).toEqual(frame.expected);
        expect(
          new Set(frames.map((frame) => frame.actual.join(","))).size,
        ).toBe(3);
      }
  });
  test("screen remainder metrics and render output match r187 TSL", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "screen-coordinate-page.ts",
      "[data-screen-coordinate='ready']",
    );
    const rows = await page.evaluate(
      (gpu) => window.screenRemainderProbe(gpu),
      info.project.name === "webgpu",
    );
    const signatures = new Set<string>();
    for (const { name, dpr, cropWidth, cropHeight, actual, expected } of rows) {
      const label = `${name} dpr ${dpr}`;
      expect(actual, label).toEqual(expected);
      expect(actual.length, label).toBe(cropWidth * cropHeight * 4);
      const colors = new Set<string>();
      for (let i = 0; i < actual.length; i += 4) {
        const pixel = actual.slice(i, i + 3);
        const reference = expected.slice(i, i + 3);
        expect(pixel, label).not.toEqual([0, 0, 0]);
        expect(reference, label).not.toEqual([0, 0, 0]);
        colors.add(pixel.join(","));
      }
      expect(colors.size, label).toBeGreaterThan(1);
      signatures.add(`${label}:${actual.join(",")}`);
    }
    expect(signatures.size).toBe(rows.length);
    const byName = (name: string) => rows.filter((row) => row.name === name);
    const dprRows = byName("screenDPR");
    expect(dprRows.map((row) => row.actual[0])).toEqual([85, 170]);
    const sizeRows = byName("viewportSize");
    expect(sizeRows[0].actual.slice(0, 2)).toEqual([64, 64]);
    expect(sizeRows[1].actual.slice(0, 2)).toEqual([96, 64]);
    expect(sizeRows[0].actual).not.toEqual(sizeRows[1].actual);
    const frameRows = byName("ScreenNode");
    expect(frameRows[0].actual.slice(0, 2)).toEqual([128, 128]);
    expect(frameRows[1].actual.slice(0, 2)).toEqual([191, 128]);
    expect(frameRows[0].actual).not.toEqual(frameRows[1].actual);
    // The class row ran at both pixel ratios. It used to be skipped at ratio 2
    // because the page imported the class from `three/src`, which loaded a
    // second copy of three's node core and threw in `Node.build()`; #1486
    // imports it from `three/tsl` and the row now matches.
    const outputRows = byName("RenderOutputNode");
    expect(outputRows.map((row) => row.dpr)).toEqual([1, 2]);
  });
  test("screen pixel centers and target sizes match r187 for unequal source and destination extents", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "screen-coordinate-page.ts",
      "[data-screen-coordinate='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.screenCoordinateProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const { w, h, actual, expected, crop } of frames) {
      expect(actual).toEqual(expected);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = 4 * (y * w + x);
          expect(crop.slice(i, i + 4)).toEqual(
            y === 1 && (x === 1 || x === 2)
              ? expected.slice(i, i + 4)
              : [0, 0, 0, 255],
          );
        }
    }
  });
  test("nearest and filtered depth comparison match r187 shadow samplers", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "depth-compare-page.ts",
      "[data-depth-compare='ready']",
    );
    for (const [linear, greater] of [
      [false, false],
      [true, false],
      [true, true],
    ] as const) {
      const frames = await page.evaluate(
        ({ gpu, linear, greater }) =>
          window.depthCompareProbe(gpu, linear, greater),
        { gpu: info.project.name === "webgpu", linear, greater },
      );
      for (const { actual, expected } of frames)
        expect(actual).toEqual(expected);
      expect(
        frames[1].actual.filter((_, i) => i % 4 === 0).slice(0, 4),
      ).toEqual(greater ? [255, 128, 0, 0] : [0, linear ? 128 : 255, 255, 255]);
    }
  });
  test("marching surfaces reuse mesh buffers across changing draw ranges like r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "marching-cubes-update-page.mjs",
      "[data-marching-edit='ready']",
    );
    const frames = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            marchingCubesUpdateProbe(gpu: boolean): Promise<
              {
                covered: number;
                differences: number;
                count: number;
                expected: number;
              }[]
            >;
          }
        ).marchingCubesUpdateProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(frames).toHaveLength(5);
    for (const f of frames) {
      expect(f.differences).toBe(0);
      expect(f.count).toBe(f.expected);
    }
    expect(frames[1].covered).toBeGreaterThan(frames[0].covered);
    expect(frames[0].covered).toBeGreaterThan(frames[2].covered);
    expect(frames[2].covered).toBeGreaterThan(0);
    expect(frames[3].covered).toBe(0);
    expect(frames[4].covered).toBeGreaterThan(0);
  });
  test("four-texel channel gather matches r187 across clamped and repeated edges", async ({
    page,
  }, info) => {
    await loadProbe(page, "texel-load-page.ts", "[data-texel-load='ready']");
    for (const channel of [0, 2] as const) {
      const frames = await page.evaluate(
        ({ gpu, c }) => window.texelLoadProbe(gpu, "2d", false, c),
        { gpu: info.project.name === "webgpu", c: channel },
      );
      for (const { actual, expected } of frames)
        expect(actual).toEqual(expected);
      expect(frames[0].actual.slice(0, 4)).toEqual(
        channel === 0 ? [24, 0, 0, 24] : [216, 240, 240, 216],
      );
      expect(frames[1].actual.slice(4, 8)).toEqual(
        channel === 0 ? [64, 72, 40, 32] : [176, 168, 200, 208],
      );
    }
  });
  test("shader debugging identifies the fragment expression and preserves r187 output", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    const frames = await page.evaluate(
      (gpu) => window.shaderMat2Probe(gpu, "debug-expression"),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
  });
  test("scoped texture UVs and procedural sampling match r187", async ({
    page,
  }, info) => {
    await loadProbe(page, "texel-load-page.ts", "[data-texel-load='ready']");
    const frames = await page.evaluate(
      (gpu) => window.texelLoadProbe(gpu, "2d", false, undefined, true),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    expect(frames[0].actual).not.toEqual(frames[1].actual);
  });
  test("shader texture dimensions match r187 across nonsquare mip levels", async ({
    page,
  }, info) => {
    await loadProbe(page, "texel-load-page.ts", "[data-texel-load='ready']");
    const frames = await page.evaluate(
      (gpu) => window.texelLoadProbe(gpu, "2d", true),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    expect(frames.map((f) => f.actual.slice(0, 2))).toEqual([
      [255, 128],
      [128, 64],
      [64, 64],
    ]);
  });
  test("maximum mip level preserves the fractional base size of tall and wide textures", async ({
    page,
  }, info) => {
    await loadProbe(page, "texel-load-page.ts", "[data-texel-load='ready']");
    for (const shape of ["tall", "wide"] as const) {
      const frames = await page.evaluate(
        ({ gpu, shape }) => window.texelLoadProbe(gpu, "2d", shape),
        { gpu: info.project.name === "webgpu", shape },
      );
      for (const { actual, expected } of frames) {
        expect(actual).toEqual(expected);
        expect(actual[2]).toBe(Math.round((Math.log2(5) * 255) / 4));
        expect(actual[3]).toBe(shape === "tall" ? 255 : 102);
      }
    }
  });
  test("scalar arithmetic, thresholds and vector geometry match r187 across signed inputs", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    for (const mode of [
      "signed-values",
      "bounds",
      "arithmetic",
      "powers-and-modulo",
      "derivatives",
      "direction-aliases",
      "thresholds",
      "vector-geometry",
      "normal-directions",
    ] as const) {
      const frames = await page.evaluate(
        ({ gpu, mode }) => window.shaderMat2Probe(gpu, mode),
        { gpu: info.project.name === "webgpu", mode },
      );
      for (const { actual, expected } of frames)
        expect(actual).toEqual(expected);
    }
  });
  test("direction and inverse-view normal transforms match r187 with translated camera axes", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    for (const mode of ["direction3", "direction4"] as const) {
      const frames = await page.evaluate(
        ({ gpu, mode }) => window.shaderMat2Probe(gpu, mode),
        { gpu: info.project.name === "webgpu", mode },
      );
      for (const { actual, expected } of frames)
        expect(actual).toEqual(expected);
    }
  });
  test("animated 3D triangle noise matches r187 for signed speed and position", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    const frames = await page.evaluate(
      (gpu) => window.shaderMat2Probe(gpu, "triangle-noise"),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) {
      expect(actual).toEqual(expected);
      expect(new Set(actual).size).toBeGreaterThan(3);
    }
  });
  test("array and volume texel loads address distinct layers and mip slices like r187", async ({
    page,
  }, info) => {
    await loadProbe(page, "texel-load-page.ts", "[data-texel-load='ready']");
    for (const dimension of ["array", "3d"] as const) {
      const frames = await page.evaluate(
        ({ gpu, dim }) => window.texelLoadProbe(gpu, dim),
        { gpu: info.project.name === "webgpu", dim: dimension },
      );
      for (const { actual, expected } of frames)
        expect(actual).toEqual(expected);
      expect(frames.map((f) => f.actual[2])).toEqual(
        dimension === "array" ? [192, 192, 192] : [192, 160, 96],
      );
    }
  });
  test("integer texel coordinates fetch exact color mip levels like r187 textureLoad", async ({
    page,
  }, info) => {
    await loadProbe(page, "texel-load-page.ts", "[data-texel-load='ready']");
    const frames = await page.evaluate(
      (gpu) => window.texelLoadProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    expect(frames.map((f) => f.actual.filter((_, i) => i % 4 === 0))).toEqual([
      [64, 72, 80, 88],
      [20, 20, 36, 36],
      [60, 60, 60, 60],
    ]);
  });
  test("surface discard preserves depth holes like r187 TSL Discard", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "surface-coverage-page.ts",
      "[data-surface-coverage='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.surfaceCoverageProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    const red = [255, 0, 0, 255],
      blue = [0, 0, 255, 255];
    expect(frames.map((f) => f.actual)).toEqual([
      [red, red, red, red].flat(),
      [blue, blue, red, red].flat(),
      [blue, blue, blue, blue].flat(),
    ]);
  });
  test("inherited and independent shader fragment caches match r187 pixels", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "surface-coverage-page.ts",
      "[data-surface-coverage='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.surfaceCoverageProbe(gpu, "scopes"),
      info.project.name === "webgpu",
    );
    expect(frames).toHaveLength(3);
    for (const [i, frame] of frames.entries()) {
      expect(frame.actual).toEqual(frame.expected);
      const expected = Array.from({ length: 4 }, (_, p) => {
        const channel = (p + 0.5) / 8 + i * 0.125;
        return [channel, channel, channel + 0.25, 1].map((v) =>
          Math.round(v * 255),
        );
      }).flat();
      expect(frame.actual).toEqual(expected);
    }
  });
  test("named and nested shader sub-builds match r187 pixels", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "surface-coverage-page.ts",
      "[data-surface-coverage='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.surfaceCoverageProbe(gpu, "sub-builds"),
      info.project.name === "webgpu",
    );
    expect(frames).toHaveLength(3);
    for (const [i, frame] of frames.entries()) {
      expect(frame.actual).toEqual(frame.expected);
      const expected = Array.from({ length: 4 }, (_, p) => {
        const channel = (p + 0.5) / 16 + i / 16;
        return [channel, channel + 0.25, channel + 0.5, 1].map((v) =>
          Math.round(v * 255),
        );
      }).flat();
      expect(frame.actual).toEqual(expected);
    }
  });
  test("reflected shader arguments bind live uniforms, vertex varyings and local samples like r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "surface-coverage-page.ts",
      "[data-surface-coverage='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.surfaceCoverageProbe(gpu, "signature"),
      info.project.name === "webgpu",
    );
    expect(frames).toHaveLength(3);
    for (const [i, frame] of frames.entries()) {
      expect(frame.actual).toEqual(frame.expected);
      const expected = Array.from({ length: 4 }, (_, pixel) => {
        const x = (pixel + 0.5) / 4,
          interpolated = 0.25 + 0.5 * x,
          sample = interpolated * i * 0.5;
        return [sample, sample + x * 0.25, interpolated, 1].map((channel) =>
          Math.round(channel * 255),
        );
      }).flat();
      expect(frame.actual).toEqual(expected);
    }
  });
  test("ordered shader locals retain snapshots and run side effects before their output", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "surface-coverage-page.ts",
      "[data-surface-coverage='ready']",
    );
    for (const flow of ["functions", "constructors"] as const) {
      const frames = await page.evaluate(
        ([gpu, mode]) => window.surfaceCoverageProbe(gpu, mode),
        [info.project.name === "webgpu", flow] as const,
      );
      expect(frames).toHaveLength(3);
      for (const [i, frame] of frames.entries()) {
        expect(frame.actual).toEqual(frame.expected);
        const expected = Array.from({ length: 4 }, (_, p) => {
          const x = (p + 0.5) / 4,
            initial = x * 0.5 + i * 0.125;
          return [initial * 0.5, initial, 0.25 + x * 0.5, 1].map((c) =>
            Math.round(c * 255),
          );
        }).flat();
        expect(frame.actual).toEqual(expected);
      }
    }
  });
  const displayProbeXs = [0.125, 0.375, 0.625, 0.875];
  const displayProbeGates = [0, 1, -1, -1];
  const displayProbeWeights = [0.2, 0.3, 0.5] as const;

  /**
   * Closed-form channels must quantize to the stored UNORM code.
   * A one-code gap is accepted only when the formula sits on a rounding
   * boundary (`blendDodge` division). Equality with r187 stays exact.
   */
  function expectDisplayFormula(
    actual: number[],
    ideal: readonly number[],
  ): void {
    expect(actual).toHaveLength(ideal.length);
    ideal.forEach((value, index) => {
      const scaled = Math.min(1, Math.max(0, value)) * 255;
      const nearest = Math.round(scaled);
      const gap = Math.abs(actual[index] - nearest);
      expect(
        gap === 0 || (gap === 1 && Math.abs(scaled - nearest) >= 0.45),
      ).toBe(true);
    });
  }

  /** Four RGBA texels for one blend or grading draw, independent of r187. */
  function displayProbeFormula(
    mode:
      | "burn"
      | "dodge"
      | "screen"
      | "overlay"
      | "source-over"
      | "grayscale"
      | "saturation"
      | "vibrance"
      | "hue"
      | "posterize"
      | "cdl",
    gate: number,
  ): number[] {
    return displayProbeXs.flatMap((x) => {
      const base: [number, number, number] = [x, 0.5, gate * 0.25 + 0.5];
      const top: [number, number, number] = [0.25, 0.75, x];
      if (mode === "burn") return [...referenceBlendBurn(base, top), 1];
      if (mode === "dodge") return [...referenceBlendDodge(base, top), 1];
      if (mode === "screen") return [...referenceBlendScreen(base, top), 1];
      if (mode === "overlay") return [...referenceBlendOverlay(base, top), 1];
      if (mode === "source-over")
        return referenceBlendColor(
          [...base, 0.625],
          [...top, gate * 0.5 + 0.5],
        );
      const samples: [number, number, number][] = [
        [x, 0.25, 0.75],
        [0.75, x, 0.25],
        [0.25, 0.75, x],
        [gate, x, 0.5],
      ];
      if (mode === "grayscale")
        return samples.map((sample) =>
          referenceShaderGrayscale(sample, displayProbeWeights),
        );
      if (mode === "saturation") {
        const graded = samples.map((sample) =>
          referenceShaderSaturation(sample, gate + 1, displayProbeWeights),
        );
        return [graded[0][0], graded[1][1], graded[2][2], graded[3][0]];
      }
      if (mode === "vibrance") {
        const graded = samples.map((sample) =>
          referenceShaderVibrance(sample, gate),
        );
        return [graded[0][0], graded[1][1], graded[2][2], graded[3][0]];
      }
      if (mode === "hue") {
        const graded = samples.map((sample) =>
          referenceShaderHue(sample, gate),
        );
        return [graded[0][0], graded[1][1], graded[2][2], graded[3][0]];
      }
      if (mode === "posterize")
        return [
          referenceShaderPosterize(x, 3),
          referenceShaderPosterize(gate + 0.25, 5),
          referenceShaderPosterize(x * 0.75 + 0.125, 4),
          referenceShaderPosterize(gate, 6),
        ];
      return referenceShaderCdl([x, 0.25, 0.75, x], {
        slope: [1.5, 0.75, 1],
        offset: [-0.25, 0.125, 0],
        power: [1.5, 2, 0.5],
        saturation: gate + 1,
        coefficients: displayProbeWeights,
      });
    });
  }

  for (const mode of [
    "burn",
    "dodge",
    "screen",
    "overlay",
    "source-over",
  ] as const) {
    const r187Name = {
      burn: "blendBurn",
      dodge: "blendDodge",
      screen: "blendScreen",
      overlay: "blendOverlay",
      "source-over": "blendColor",
    }[mode];
    test(`TSL ${r187Name} matches r187 on both backends`, async ({
      page,
    }, info) => {
      await loadProbe(
        page,
        "shader-mat2-page.ts",
        "[data-shader-mat2='ready']",
      );
      const frames = await page.evaluate(
        ({ gpu, mode }) => window.shaderMat2Probe(gpu, mode),
        { gpu: info.project.name === "webgpu", mode },
      );
      expect(frames).toHaveLength(displayProbeGates.length);
      frames.forEach((frame, index) => {
        expect(frame.actual).toEqual(frame.expected);
        expectDisplayFormula(
          frame.actual,
          displayProbeFormula(mode, displayProbeGates[index]),
        );
      });
    });
  }
  test("range remapping matches extrapolated and clamped r187 outputs", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    const frames = await page.evaluate(
      (gpu) => window.shaderMat2Probe(gpu, "range"),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    expect(frames[0].actual.slice(0, 4)).toEqual([32, 32, 255, 191]);
    expect(frames[0].actual.slice(12)).toEqual([223, 223, 0, 64]);
  });
  test("normal packing and hemisphere reconstruction match r187", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    const frames = await page.evaluate(
      (gpu) => window.shaderMat2Probe(gpu, "packing"),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    expect(frames[0].actual.slice(0, 4)).toEqual([32, 128, 169, 80]);
    expect(frames[1].actual.slice(0, 4)).toEqual([32, 255, 0, 80]);
  });
  test("plane and ordered Euler position rotations match r187", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    for (const order of [
      "plane-rotation",
      "XYZ",
      "YXZ",
      "XZY",
      "YZX",
      "ZXY",
      "ZYX",
    ] as const) {
      const frames = await page.evaluate(
        ({ gpu, order }) => window.shaderMat2Probe(gpu, order),
        { gpu: info.project.name === "webgpu", order },
      );
      for (const { actual, expected } of frames)
        expect(actual).toEqual(expected);
    }
  });
  test("rotated Vogel disk samples and interleaved gradient noise match r187", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    const frames = await page.evaluate(
      (gpu) => window.shaderMat2Probe(gpu, "disk-sampling"),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) {
      expect(actual).toEqual(expected);
      expect(new Set(actual).size).toBeGreaterThan(4);
    }
  });
  test("four oscillator waveforms match r187 across signed phase boundaries", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    const frames = await page.evaluate(
      (gpu) => window.shaderMat2Probe(gpu, "waves"),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    expect(frames[0].actual.slice(0, 4)).toEqual([0, 0, 0, 0]);
    expect(frames[0].actual.slice(12)).toEqual([128, 255, 128, 191]);
  });
  for (const mode of [
    "grayscale",
    "saturation",
    "vibrance",
    "hue",
    "posterize",
    "cdl",
  ] as const) {
    test(`TSL color adjustment ${mode} matches r187 and native output`, async ({
      page,
    }, info) => {
      await loadProbe(
        page,
        "shader-mat2-page.ts",
        "[data-shader-mat2='ready']",
      );
      const frames = await page.evaluate(
        ({ gpu, mode }) => window.shaderMat2Probe(gpu, mode),
        { gpu: info.project.name === "webgpu", mode },
      );
      expect(frames).toHaveLength(displayProbeGates.length);
      frames.forEach((frame, index) => {
        expect(frame.actual).toEqual(frame.expected);
        expectDisplayFormula(
          frame.actual,
          displayProbeFormula(mode, displayProbeGates[index]),
        );
      });
    });
  }
  for (const mode of ["distort", "atlas", "equirect"] as const) {
    test(`UV coordinate utility ${mode} matches r187`, async ({
      page,
    }, info) => {
      await loadProbe(
        page,
        "shader-mat2-page.ts",
        "[data-shader-mat2='ready']",
      );
      const frames = await page.evaluate(
        ({ gpu, mode }) => window.shaderMat2Probe(gpu, mode),
        { gpu: info.project.name === "webgpu", mode },
      );
      for (const { actual, expected } of frames)
        expect(actual).toEqual(expected);
    });
  }
  test("signed powers, reciprocals and magnitudes match r187", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    for (const mode of ["powers", "reciprocals", "magnitudes"] as const) {
      const frames = await page.evaluate(
        ({ gpu, mode }) => window.shaderMat2Probe(gpu, mode),
        { gpu: info.project.name === "webgpu", mode },
      );
      for (const { actual, expected } of frames)
        expect(actual).toEqual(expected);
      expect(new Set(frames[0].actual).size).toBeGreaterThan(4);
    }
  });
  test("matrix inverses match every r187 column for nonsymmetric mat2, mat3 and mat4 uniforms", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    for (const mode of ["inverse-2", "inverse-3", "inverse-4"] as const) {
      const frames = await page.evaluate(
        ({ gpu, mode }) => window.shaderMat2Probe(gpu, mode),
        { gpu: info.project.name === "webgpu", mode },
      );
      for (const { actual, expected } of frames)
        expect(actual).toEqual(expected);
      expect(new Set(frames[0].actual).size).toBeGreaterThan(4);
    }
  });
  test("hyperbolic and inverse hyperbolic functions match r187 across signed inputs", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    for (const mode of ["hyperbolic", "inverse-hyperbolic"] as const) {
      const frames = await page.evaluate(
        ({ gpu, mode }) => window.shaderMat2Probe(gpu, mode),
        { gpu: info.project.name === "webgpu", mode },
      );
      for (const { actual, expected } of frames)
        expect(actual).toEqual(expected);
      expect(new Set(frames[0].actual).size).toBeGreaterThan(4);
    }
  });
  test("elementary shader math matches r187 across changing uniforms and signed UV offsets", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    for (const mode of [
      "trigonometry",
      "inverse-trig",
      "rounding",
      "magnitudes-and-logs",
    ] as const) {
      const frames = await page.evaluate(
        ({ gpu, mode }) => window.shaderMat2Probe(gpu, mode),
        { gpu: info.project.name === "webgpu", mode },
      );
      for (const { actual, expected } of frames)
        expect(actual).toEqual(expected);
      expect(new Set(frames[0].actual).size).toBeGreaterThan(4);
    }
  });
  test("scalar shader mix endpoints broadcast to per-component weights like r187", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    const frames = await page.evaluate(
      (gpu) => window.shaderMat2Probe(gpu, "mix-endpoints"),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) {
      expect(actual).toEqual(expected);
      expect(new Set(actual).size).toBeGreaterThan(4);
    }
  });
  test("overload selection, argument conversions and declaration-order ties match r187", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    for (const mode of [
      "overloads",
      "overload-conversions",
      "integer-overloads",
    ] as const) {
      const frames = await page.evaluate(
        ({ gpu, mode }) => window.shaderMat2Probe(gpu, mode),
        { gpu: info.project.name === "webgpu", mode },
      );
      for (const { actual, expected } of frames)
        expect(actual).toEqual(expected);
      expect(new Set(frames[0].actual).size).toBeGreaterThan(4);
    }
  });
  test("screen projection and view reconstruction match r187 with perspective division", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    for (const mode of ["project", "unproject"] as const) {
      const frames = await page.evaluate(
        ({ gpu, mode }) => window.shaderMat2Probe(gpu, mode),
        { gpu: info.project.name === "webgpu", mode },
      );
      for (const { actual, expected } of frames)
        expect(actual).toEqual(expected);
    }
  });
  test("four shaping curves match r187 MathUtils across the gain midpoint and sinc peak", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    const frames = await page.evaluate(
      (gpu) => window.shaderMat2Probe(gpu, "curves"),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    expect(frames[0].actual.slice(8, 12)).toEqual([255, 128, 180, 255]);
  });
  test("native scene voxel levels match r187 WebGPU conservative surface occupancy and emission", async ({
    page,
  }, info) => {
    test.skip(
      info.project.name !== "webgpu",
      "The r187 VXGI compute volume requires WebGPU.",
    );
    await loadProbe(page, "vxgi-scene-page.ts", "[data-vxgi-scene='ready']");
    const result = await page.evaluate(() => window.vxgiSceneProbe());
    expect(result.occupied).toBeGreaterThan(0);
    expect(result.cones.highest).toBeGreaterThan(0.1);
    expect(result.cones.error).toBeLessThan(0.015);
    expect(result.bounds).toEqual(result.expected);
    for (const difference of result.errors)
      expect(difference).toBeLessThanOrEqual(1 / 255 + 0.0001);
  });
  test("directional, point and spot lights inject matching voxel radiance on r187 WebGPU", async ({
    page,
  }, info) => {
    test.skip(
      info.project.name !== "webgpu",
      "The r187 voxelizer requires WebGPU.",
    );
    await loadProbe(page, "vxgi-scene-page.ts", "[data-vxgi-scene='ready']");
    const result = await page.evaluate(() =>
      window.vxgiSceneProbe(false, true),
    );
    for (const peak of result.peak) expect(peak).toBeGreaterThan(0.01);
    for (const error of result.errors) expect(error).toBeLessThan(0.005);
    expect(result.cones.error).toBeLessThan(0.015);
  });
  test("one and two cached diffuse voxel bounces match r187 and increase indirect receiver radiance", async ({
    page,
  }, info) => {
    test.skip(
      info.project.name !== "webgpu",
      "The r187 voxelizer requires WebGPU.",
    );
    await loadProbe(page, "vxgi-scene-page.ts", "[data-vxgi-scene='ready']");
    let previous = 0;
    for (const bounces of [1, 2]) {
      const result = await page.evaluate(
        (n) => window.vxgiSceneProbe(false, false, n),
        bounces,
      );
      expect(result.receiver).toBeGreaterThan(previous + 0.01);
      previous = result.receiver;
      for (const error of result.errors) expect(error).toBeLessThan(0.004);
      expect(result.cones.error).toBeLessThan(0.01);
    }
  });
  test("six directional radiance blocks match r187 after two voxel bounces across three levels", async ({
    page,
  }, info) => {
    test.skip(
      info.project.name !== "webgpu",
      "The r187 voxelizer requires WebGPU.",
    );
    await loadProbe(page, "vxgi-scene-page.ts", "[data-vxgi-scene='ready']");
    const result = await page.evaluate(() =>
      window.vxgiSceneProbe(false, false, 2, true),
    );
    expect(result.directionalWidths).toEqual([108, 54]);
    expect(result.cones.highest).toBeGreaterThan(0.05);
    expect(result.cones.error).toBeLessThan(0.005);
    for (const error of result.errors) expect(error).toBeLessThan(0.004);
  });
  test("GL and WebGPU shadow atlases inject matching r187 directional, point and spot voxel lighting", async ({
    page,
  }, info) => {
    test.skip(
      info.project.name !== "webgpu",
      "The r187 shadow injection reference uses WebGPU compute.",
    );
    await loadProbe(page, "vxgi-shadow-page.ts", "[data-voxel-shadow='ready']");
    for (const gpu of [false, true]) {
      const result = await page.evaluate(
        (gpu) => window.voxelShadowProbe(gpu),
        gpu,
      );
      expect(result.sampled).toEqual([
        [0, 1],
        [0, 1],
        [0, 1],
      ]);
      for (let c = 0; c < 3; c++) {
        expect(result.error[c]).toBeLessThan(0.002);
        expect(result.shadowed[c]).toBeGreaterThan(20);
        expect(result.lit[c]).toBeGreaterThan(200);
      }
    }
  });
  test("closed emissive mesh matches r187 solid occupancy and unlit interior radiance", async ({
    page,
  }, info) => {
    test.skip(
      info.project.name !== "webgpu",
      "The r187 VXGI compute volume requires WebGPU.",
    );
    await loadProbe(page, "vxgi-scene-page.ts", "[data-vxgi-scene='ready']");
    const result = await page.evaluate(() => window.vxgiSceneProbe(true));
    expect(Array.from(result.inside)).toEqual([1, 1, 1, 1]);
    expect(result.innerEmission).toBe(0);
    expect(result.cones.error).toBeLessThan(0.015);
    for (const difference of result.errors)
      expect(difference).toBeLessThanOrEqual(1 / 255 + 0.0001);
  });
  test("vector comparisons match all six relational operations in r187", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    const frames = await page.evaluate(
      (gpu) => window.shaderMat2Probe(gpu, "relational"),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    expect(frames[0].actual.slice(4, 8)).toEqual([223, 223, 28, 128]);
  });
  test("vector predicate reductions match r187 TSL any and all", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    const frames = await page.evaluate(
      (gpu) => window.shaderMat2Probe(gpu, "reduction"),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    expect(frames[0].actual.slice(12)).toEqual([0, 0, 0, 255]);
    expect(frames[1].actual.slice(0, 4)).toEqual([255, 255, 0, 255]);
  });
  test("scalar logic matches the r187 TSL truth tables", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    const frames = await page.evaluate(
      (gpu) => window.shaderMat2Probe(gpu, "logical"),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    expect(frames[0].actual.slice(0, 4)).toEqual([0, 255, 255, 255]);
    expect(frames[1].actual.slice(0, 4)).toEqual([255, 255, 0, 0]);
  });
  test("bounded continue skips just the current update like r187 TSL", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    const frames = await page.evaluate(
      (gpu) => window.shaderMat2Probe(gpu, false, true, false, true),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    expect(frames[0].actual.filter((_, i) => i % 4 === 0)).toEqual([
      84, 129, 100, 68,
    ]);
  });
  test("bounded early exit freezes the accumulator like r187 TSL Break", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    const frames = await page.evaluate(
      (gpu) => window.shaderMat2Probe(gpu, false, true, true),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    expect(frames[0].actual.filter((_, i) => i % 4 === 0)).toEqual([
      16, 8, 36, 82,
    ]);
    expect(frames[1].actual.filter((_, i) => i % 4 === 0)).toEqual([
      8, 36, 82, 82,
    ]);
  });
  test("runtime scalar conditions select per-fragment values like r187 TSL", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    const frames = await page.evaluate(
      (gpu) => window.shaderMat2Probe(gpu, true),
      info.project.name === "webgpu",
    );
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    expect(frames[0].actual).not.toEqual(frames[1].actual);
    expect(frames[1].actual.slice(0, 4)).not.toEqual(
      frames[1].actual.slice(12, 16),
    );
  });
  test("mat2 material uniforms and matrix products match r187 TSL", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-mat2-page.ts", "[data-shader-mat2='ready']");
    const frames = await page.evaluate(
      (gpu) => window.shaderMat2Probe(gpu),
      info.project.name === "webgpu",
    );
    for (const frame of frames) {
      expect(frame.expected[0], JSON.stringify(frames)).toBeGreaterThan(20);
      for (let c = 0; c < 4; c++)
        expect(
          Math.abs(frame.actual[c] - frame.expected[c]),
          JSON.stringify(frame),
        ).toBeLessThanOrEqual(1);
    }
    expect(frames[0].actual).not.toEqual(frames[1].actual);
  });
  test("shader textures select explicit and biased mip levels", async ({
    page,
  }, info) => {
    await loadProbe(page, "shader-lod-page.ts", "[data-shader-lod='ready']");
    expect(
      await page.evaluate(
        (gpu) => window.shaderLodProbe(gpu),
        info.project.name === "webgpu",
      ),
    ).toEqual([
      [255, 0, 0, 255],
      [0, 255, 0, 255],
      [0, 0, 255, 255],
      [255, 0, 0, 255],
      [0, 0, 255, 255],
      [255, 255, 0, 255],
      [0, 255, 0, 255],
      [255, 255, 255, 255],
      [0, 0, 0, 255],
    ]);
  });

  test("scene transitions match r187 crossfade and masked output", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "scene-transition-page.ts",
      "[data-transition='ready']",
    );
    const result = await page.evaluate(
      (gpu) => window.compareSceneTransition(gpu),
      info.project.name === "webgpu",
    );
    expect(Math.max(...result.differences)).toBeLessThanOrEqual(1);
    expect(result.hard).toEqual([
      255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 64, 0, 0, 255, 64,
    ]);
  });

  test("debug environment captures the three r187 HDR emitters and room illumination", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "room-environment-page.ts",
      "[data-studio-room='ready']",
    );
    const f = await page.evaluate(
      (gpu) => window.captureRoom(gpu, 64, true),
      info.project.name === "webgpu",
    );
    expect(f.interiorMismatches, JSON.stringify(f)).toBe(0);
    expect(f.brightPerFace.map((n) => n > 0)).toEqual([
      false,
      true,
      true,
      false,
      true,
      false,
    ]);
    expect(f.mismatches).toBeLessThanOrEqual(4);
    for (let k = 0; k < 3; k++) {
      expect(f.channels[k]).toBeGreaterThan(10);
      expect(f.channels[k]).toBeCloseTo(f.referenceChannels[k], 1);
    }
    expect(f.panelError, JSON.stringify(f)).toBeLessThan(0.05);
    expect(f.wallError, JSON.stringify(f)).toBeLessThan(0.1);
    expect(f.levels).toBe(3);
  });
  test("room capture preserves r187 emitter positions and HDR radiance on all six faces", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "room-environment-page.ts",
      "[data-studio-room='ready']",
    );
    for (const size of [48, 64]) {
      const frame = await page.evaluate(
        ({ gpu, size }) => window.captureRoom(gpu, size),
        { gpu: info.project.name === "webgpu", size },
      );
      expect(frame.referenceBright).toBeGreaterThan(100);
      expect(
        Math.abs(frame.nativeBright - frame.referenceBright),
      ).toBeLessThanOrEqual(4);
      expect(frame.interiorMismatches).toBe(0);
      expect(frame.mismatches).toBeLessThanOrEqual(size === 48 ? 24 : 2);
      expect(frame.highest).toBeGreaterThanOrEqual(99);
      expect(frame.levels).toBe(3);
    }
  });
  test("five-level HDR bloom matches r187 across tints, resize, and thresholds", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "multiscale-bloom-page.ts",
      "[data-multiscale-bloom='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.multiscaleBloomProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const frame of frames)
      expect(frame.error, JSON.stringify(frame)).toBeLessThan(0.012);
    expect(frames[0].halo).toBeGreaterThan(frames[2].halo);
  });
  test("copy, blend and depth display match r187 RGBA on floating-point targets", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "composite-depth-page.ts",
      "[data-composite-depth='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.compositeDepthProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(frames).toHaveLength(15);
    for (const frame of frames)
      expect(frame.error, JSON.stringify(frame)).toBeLessThanOrEqual(0.001);
    const packed = frames.find((f) => f.name === "rgba reversed")!.pixels;
    expect(packed[0]).toBeCloseTo(1 / 256, 5);
    expect(packed[4]).toBeCloseTo(1 / 65536, 7);
    expect(frames.find((f) => f.name === "red reversed")!.pixels[0]).toBe(0);
  });
  test("scoped and inverse masks match r187 composer across swaps and frames", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "composer-mask-page.ts",
      "[data-composer-mask='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.composerMaskProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const frame of frames)
      expect(frame.difference, JSON.stringify(frames)).toBeLessThanOrEqual(1);
    expect(frames[0].left).toBeLessThan(frames[0].middle);
    expect(frames[1].left).toBeLessThan(frames[1].middle);
    expect(frames[2].left).toBe(frames[2].middle);
    expect(frames[3].left).toBeGreaterThan(frames[2].left);
  });
  test("dot screen, film, glitch, edge, vignette and symmetry filters match r187 on native targets", async ({
    page,
  }, info) => {
    await loadProbe(page, "dot-film-page.ts", "[data-dot-film='ready']");
    const frames = await page.evaluate(
      (gpu) => window.dotFilmProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const frame of frames) {
      expect(frame.max, JSON.stringify(frames)).toBeLessThanOrEqual(2);
      expect(frame.alpha).toBeLessThanOrEqual(
        frame.name === "glitch snow"
          ? 2
          : frame.name === "kaleido" ||
              frame.name.startsWith("tilt") ||
              frame.name.startsWith("blur") ||
              frame.name === "convolution"
            ? 1
            : 0,
      );
      if (frame.name === "high pass default") expect(frame.range).toBe(0);
      else expect(frame.range).toBeGreaterThan(10);
    }
  });

  test("mip depth of field biases derivative-selected color mips like r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "mip-depth-of-field-page.ts",
      "[data-mip-dof='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.mipDofProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const frame of frames) {
      expect(frame.error, JSON.stringify(frames)).toBeLessThanOrEqual(2);
      expect(frame.minAlpha).toBe(255);
    }
    const samples = frames[0].samples;
    expect(samples[0][0]).toBe(255);
    expect(samples[1][0]).toBeCloseTo(128, 0);
    expect(samples[1][1]).toBeCloseTo(64, 0);
    expect(samples[2][1]).toBeCloseTo(128, 0);
    expect(samples[3][2]).toBeCloseTo(128, 0);
    expect(frames[2].samples[0][0]).toBeCloseTo(128, 0);
  });
  test("41-sample bokeh matches r187 under perspective and orthographic projection", async ({
    page,
  }, info) => {
    await loadProbe(page, "bokeh-rings-page.ts", "[data-bokeh-rings='ready']");
    const {
      results: frames,
      optical,
      depthBlur,
    } = await page.evaluate(
      (gpu) => window.bokehRingProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const [i, f] of frames.entries()) {
      expect(f.error, JSON.stringify(frames)).toBeLessThanOrEqual(2);
      expect(f.minAlpha).toBe(255);
      if (i % 3 === 0) {
        expect(f.change[0]).toBeLessThan(50);
        expect(f.change[1]).toBeGreaterThan(2000);
      }
      if (i % 3 === 2) {
        expect(f.change[1]).toBeLessThan(50);
        expect(f.change[0]).toBeGreaterThan(2000);
      }
    }
    expect(
      Math.max(...depthBlur),
      JSON.stringify(depthBlur),
    ).toBeLessThanOrEqual(2);
    for (const frame of optical) {
      expect(frame.max, JSON.stringify(optical)).toBeLessThanOrEqual(3);
      expect(frame.mean).toBeLessThan(0.5);
      expect(frame.alpha).toBe(255);
    }
  });
  test("WebGL samples application-owned vertex buffers and preserves their lifetime", async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "chromium", "WebGL handle contract");
    await loadProbe(
      page,
      "borrowed-attribute-page.ts",
      "[data-borrowed-buffer='ready']",
    );
    expect(await page.evaluate(() => window.borrowedBufferProbe())).toEqual({
      first: [0, 255, 0, 255],
      changed: [0, 0, 255, 255],
      restored: [255, 0, 0, 255],
      foreign: true,
      retained: true,
      error: 0,
    });
  });
  test("uniform groups match r187 across object draws, render calls, frames and manual refreshes", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "scheduled-uniform-groups-page.mjs",
      "[data-scheduled-uniforms='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            scheduledUniformGroupsProbe(gpu: boolean): Promise<
              {
                manual: boolean;
                channel: number;
                frame: number;
                pass: number;
                actual: number[];
                expected: number[];
              }[]
            >;
          }
        ).scheduledUniformGroupsProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(
      rows.map(({ channel, frame, pass }) => [channel, frame, pass]),
    ).toEqual(
      [-1, 0, 1, 2].flatMap((channel) =>
        [0, 1].flatMap((frame) => [0, 1].map((pass) => [channel, frame, pass])),
      ),
    );
    for (const row of rows) {
      const compared = row.actual.map((value, i) => {
        const component = i % 4;
        return row.manual && component < 3
          ? row.actual[i - component + row.channel]
          : value;
      });
      expect(compared, JSON.stringify(row)).toEqual(row.expected);
      const frameStart = row.frame * 4 + 1;
      const renderStart = frameStart + row.pass * 2;
      const channels = [0, 1].flatMap((object) =>
        row.manual
          ? [frameStart + object, frameStart, renderStart + object]
          : [renderStart + object, renderStart, frameStart],
      );
      const rgb = row.actual.filter((_, index) => index % 4 !== 3);
      expect(rgb, JSON.stringify(row)).toEqual(
        channels.map((value) => Math.round((value * 255) / 16)),
      );
    }
  });
  test("shared uniform groups update two materials and detach their values independently", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shared-uniform-page.ts",
      "[data-shared-uniform='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.sharedUniformProbe(gpu),
      info.project.name === "webgpu",
    );
    const red = [255, 0, 0, 255],
      green = [0, 255, 0, 255],
      blue = [0, 0, 255, 255];
    expect(frames).toEqual([
      [red, red],
      [green, green],
      [blue, green],
    ]);
  });
  test("arcball rings render at the picked pivot on native targets", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "arcball-rings-page.ts",
      "[data-arcball-rings='ready']",
    );
    const { initial, shifted, hidden } = await page.evaluate(
      (gpu) => window.arcballRingPixels(gpu),
      info.project.name === "webgpu",
    );
    expect(Math.min(...initial.counts)).toBeGreaterThan(30);
    expect(Math.min(...shifted.counts)).toBeGreaterThan(30);
    expect(shifted.blueX - initial.blueX).toBeCloseTo(12, 0);
    expect(hidden.counts).toEqual([0, 0, 0]);
  });

  test("orientation widget renders colored pickable axes and matches the r187 click orbit", async ({
    page,
  }, info) => {
    await loadProbe(page, "view-helper-page.ts", "[data-view-helper='ready']");
    const r = await page.evaluate(
      (gpu) => window.viewHelperProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(r.hit && r.refHit).toBe(true);
    expect(r.axisHits).toBe(6);
    expect(r.glyphPixels).toBeGreaterThan(8);
    expect(r.maxError).toBeLessThan(1e-6);
    expect(r.xColor[0]).toBeGreaterThan(200);
    expect(r.xColor[1]).toBeLessThan(100);
    expect(r.yColor[1]).toBeGreaterThan(200);
    expect(r.yColor[0]).toBeLessThan(100);
    expect(r.zColor[2]).toBeGreaterThan(200);
    expect(r.zColor[0]).toBeLessThan(100);
    expect(r.background[0]).toBeGreaterThan(10);
    expect(r.background[0]).toBe(r.background[1]);
  });
  test("selected screen outlines distinguish visible and occluded edges against r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "selective-outline-page.ts",
      "[data-selective-outline='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.selectiveOutlineProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const f of frames) {
      expect(f.left[0], JSON.stringify(frames)).toBeGreaterThan(12);
      expect(f.right[1]).toBeGreaterThan(12);
      expect(f.left[1] + f.right[0]).toBe(0);
      expect(f.inside).toEqual([0, 0]);
      expect(f.max, JSON.stringify(frames)).toBeLessThanOrEqual(4);
    }
    expect(frames[1].red + frames[1].green).toBeGreaterThan(
      frames[0].red + frames[0].green,
    );
  });
  test("contrast-adaptive sharpening matches the r187 SharpenNode with noise attenuation and resized input", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "contrast-adaptive-sharpen-page.mjs",
      "[data-adaptive-sharpen='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            sharpenFrames(gpu: boolean): Promise<
              {
                w: number;
                h: number;
                maxError: number;
                borderError: number;
                changed: number;
                difference: number;
                first: number[];
                last: number[];
                edgeAlpha: number[];
              }[]
            >;
          }
        ).sharpenFrames(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(8);
    for (const row of rows) {
      expect(row.maxError, JSON.stringify(row)).toBeLessThanOrEqual(1);
      expect(row.borderError, JSON.stringify(row)).toBeLessThanOrEqual(1);
      expect(row.changed).toBeGreaterThan(20);
      expect(row.first).toEqual([0, 0, 0, row.edgeAlpha[0]]);
      expect(row.last).toEqual([255, 255, 255, row.edgeAlpha[1]]);
    }
    for (const w of [64, 96]) {
      const [strong, denoised, normal, weak] = rows.filter(
        (row) => row.w === w,
      );
      for (const row of [denoised, normal])
        expect(row.difference).toBeLessThan(strong.difference);
      expect(weak.difference).toBeLessThan(normal.difference);
    }
  });

  test("low-resolution scene pixelation matches r187 depth and normal creases", async ({
    page,
  }, info) => {
    await loadProbe(page, "pixelated-page.ts", "[data-pixelated='ready']");
    const frames = await page.evaluate(
      async (gpu) => [
        ...(await window.pixelatedProbe(gpu)),
        ...(await window.pixelatedProbe(gpu, true)),
      ],
      info.project.name === "webgpu",
    );
    for (const frame of frames)
      expect(frame.max, JSON.stringify(frames)).toBeLessThanOrEqual(2);
    expect(frames[0].dark + frames[0].bright).toBe(0);
    expect(frames[1].dark).toBeGreaterThan(0);
    expect(frames[2].bright).toBeGreaterThan(0);
    expect(frames[3].dark).toBeGreaterThan(0);
    expect(frames[3].bright).toBeGreaterThan(0);
  });
  test("scene optimization preserves pixels and collapses rigid draws", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "scene-optimizer-page.ts",
      "[data-scene-optimizer='ready']",
    );
    const f = await page.evaluate(
      (gpu) => window.sceneOptimizerProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(f.liveDraws).toBe(4);
    expect(f.liveDiff).toBe(0);
    expect(f.instances).toBe(4);
    expect(f.groupedBefore).toBe(6);
    expect(f.groupedAfter).toBe(1);
    expect(f.groupedDiff).toBe(0);
    expect(f.nativeDiff).toBe(0);
    expect(f.referenceDiff).toBe(0);
    expect(f.restoredDiff).toBe(0);
    expect(f.matches).toBe(0);
    expect(f.before).toBe(4);
    expect(f.after).toBe(1);
    expect(f.restored).toBe(4);
    expect(f.triangles).toBe(8);
    expect(f.litPixels).toBeGreaterThan(120);
  });
  test("instanced curve selections and live atlas updates match r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "instanced-flow-page.ts",
      "[data-instanced-flow='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.instancedFlowProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const f of frames) {
      expect(f.mismatch, JSON.stringify(frames)).toBe(0);
      expect(f.count).toBeGreaterThan(10);
      expect(f.draws).toBe(1);
    }
    expect(new Set(frames.map((f) => f.sum)).size).toBe(6);
  });
  test("transform gizmo renders axis handles and follows a captured drag", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "transform-gizmo-page.ts",
      "[data-transform-gizmo='ready']",
    );
    const r = await page.evaluate(
      (gpu) => window.transformGizmoProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(r.before.red, JSON.stringify(r)).toBeGreaterThan(15);
    expect(r.before.green).toBeGreaterThan(15);
    expect(r.rings.red).toBeGreaterThan(15);
    expect(r.rings.green).toBeGreaterThan(15);
    expect(r.x).toBeCloseTo(0.25, 5);
    expect(r.y).toBe(0);
    expect(r.after.centerX - r.before.centerX).toBeCloseTo(12, 0);
  });

  test("custom blend factors and independent RGB and alpha equations match r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "custom-blend-page.ts",
      "[data-custom-blend='ready']",
    );
    const r = await page.evaluate(
      (gpu) => window.fourCustomBlend(gpu ? "webgpu" : "webgl"),
      info.project.name === "webgpu",
    );
    expect(r.pixels).toHaveLength(37);
    for (const [i, pixel] of r.pixels.entries())
      for (let channel = 0; channel < 4; channel++)
        expect(
          Math.abs(pixel[channel] - r.oracle[i][channel]),
          "case " +
            i +
            " channel " +
            channel +
            " got " +
            pixel.join(",") +
            " expected " +
            r.oracle[i].join(","),
        ).toBeLessThanOrEqual(2);
    expect(r.msaa).toEqual(r.pixels.at(-1));
    expect(r.opaque).toEqual([191, 128, 64, 128]);
    if (r.restored) expect(r.restored).toEqual([0x8006, 0x8006, 0, 0, 0, 0]);
  });

  test("premultiplied multiply and subtractive draws track live opacity and retain r187 destination alpha", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "custom-blend-page.ts",
      "[data-custom-blend='ready']",
    );
    const rows = await page.evaluate(
      (gpu) => window.fourPremultipliedBlend(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(6);
    for (const { blending, mode, frames } of rows) {
      const label = JSON.stringify({ blending, mode, frames });
      expect(frames, label).toHaveLength(5);
      for (const { value, actual, expected } of frames) {
        expect(actual[3], label).toBe(204);
        expect(expected[3], label).toBe(204);
        if (value === 0) expect(actual, label).toEqual([51, 102, 153, 204]);
        for (let channel = 0; channel < 3; channel++)
          expect(
            Math.abs(actual[channel] - expected[channel]),
            label,
          ).toBeLessThanOrEqual(2);
      }
      expect(new Set(frames.map((f) => f.actual.join())).size, label).toBe(4);
      expect(frames.at(-1)?.actual, label).toEqual(frames[0].actual);
    }
  });

  test("scalar volume projections match r187 for maximum intensity and lit isosurfaces", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "scalar-volume-page.ts",
      "[data-scalar-volume='ready']",
    );
    for (const reversed of [false, true]) {
      const results = await page.evaluate(
        ({ gpu, reversed }) => window.scalarVolumeProbe(gpu, reversed),
        { gpu: info.project.name === "webgpu", reversed },
      );
      for (const row of results) {
        expect(row.visible, JSON.stringify(row)).toBeGreaterThan(8);
        if (row.placement === "front" || row.placement === "inside")
          expect(row.green).toBeGreaterThan(30);
        if (row.placement === "behind") {
          expect(row.volumePixels).toBeGreaterThan(30);
          expect(row.depthVisibility, JSON.stringify(row)).toEqual([
            true,
            false,
          ]);
        }
        expect(Math.abs(row.actualGreen - row.green)).toBeLessThanOrEqual(1);
        expect(row.bad, JSON.stringify(row)).toBeLessThanOrEqual(3);
        expect(row.mean, JSON.stringify(row)).toBeLessThan(1.2);
      }
    }
  });
  test("hashed transparency matches r187 layer populations and preserves repeatable depth coverage", async ({
    page,
  }, info) => {
    await loadProbe(page, "alpha-hash-page.ts", "[data-alpha-hash='ready']");
    const r = await page.evaluate(
      (gpu) => window.alphaHashProbe(gpu ? "webgpu" : "webgl"),
      info.project.name === "webgpu",
    );
    for (const [i, row] of r.evidence.entries()) {
      const alpha = [0, 0.25, 0.5, 1][i];
      expect(row.stable).toBe(true);
      const expected = [alpha, (1 - alpha) * 0.5, (1 - alpha) * 0.5];
      for (let ch = 0; ch < 3; ch++) {
        expect(Math.abs(row.native[ch] - row.reference[ch])).toBeLessThan(0.04);
        expect(Math.abs(row.native[ch] - expected[ch])).toBeLessThan(0.04);
      }
    }
    expect(r.shaded).toEqual(r.evidence[1].native);
    expect(r.anchored).toBe(true);
    expect(r.disabled).toEqual([1, 0, 0]);
    expect(r.sprites.cut).toBe(0);
    expect(r.sprites.full).toBe(1);
    expect(r.sprites.multiplied).toBe(0);
    expect(r.sprites.stable).toBe(true);
    expect(Math.abs(r.sprites.half - 0.5)).toBeLessThan(0.04);
    expect(Math.abs(r.sprites.quarter - 0.25)).toBeLessThan(0.04);
  });
  test("multisample targets resolve four-sample triangle edges, effects and isolated mip layers", async ({
    page,
  }, info) => {
    await loadProbe(page, "multisample-page.ts", "[data-msaa='ready']");
    const r = await page.evaluate(
      (gpu) => window.probeMultisample(gpu ? "webgpu" : "webgl"),
      info.project.name === "webgpu",
    );
    expect(r.limit).toBeGreaterThanOrEqual(4);
    expect(new Set(r.binary)).toEqual(new Set([0, 255]));
    expect(
      r.antialiased.filter((x) => x > 0 && x < 255).length,
    ).toBeGreaterThanOrEqual(8);
    expect(r.copy).toEqual(r.antialiased);
    expect(r.graphCopy).toEqual(r.antialiased);
    expect(r.nodeEdge).toEqual(r.antialiased);
    expect(r.coverage).toEqual(r.referenceCoverage.maxima);
    expect(r.ramp).toEqual(r.referenceCoverage.ramp);
    for (const [i, value] of r.coverage.entries())
      expect(Math.abs(value - (i * 255) / 4)).toBeLessThanOrEqual(1);
    expect(r.disabled).toBe(255);
    expect(r.singleSample).toBe(255);
    expect(r.partial).toEqual(r.copy.map((x, i) => (i % 16 < 4 ? 0 : x)));
    expect(r.layer).toEqual(r.antialiased);
    expect(r.neighbor).toBe(false);
    expect(r.resized).toHaveLength(64);
    expect(r.resized.some((x) => x > 0 && x < 255)).toBe(true);
  });

  test("camera-facing textured sprites match r187 anchor, scale, rotation, picking and perspective attenuation", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "camera-sprite-page.ts",
      "[data-camera-sprite='ready']",
    );
    const cases = await page.evaluate(
      (gpu) => window.cameraSpriteProbe(gpu ? "webgpu" : "webgl"),
      info.project.name === "webgpu",
    );
    for (const r of cases) {
      expect(r.ink).toBeGreaterThan(50);
      expect(r.changed).toBeLessThanOrEqual(3);
      expect(r.hitCount).toBeGreaterThan(0);
      expect(r.hitMismatch).toBe(0);
      expect(r.maxHitError).toBeLessThan(0.0001);
    }
  });
  test("live scene texture helper samples 2D, cube and GPU-written array and volume slices", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "texture-helper-page.ts",
      "[data-texture-helper='ready']",
    );
    const samples = await page.evaluate(
      (gpu) => window.textureHelperProbe(gpu ? "webgpu" : "webgl"),
      info.project.name === "webgpu",
    );
    expect(samples).toEqual([
      [255, 0, 0],
      [255, 0, 0],
      [0, 255, 0],
      [64, 0, 128],
      [64, 128, 0],
      [64, 0, 128],
      [64, 128, 0],
    ]);
  });

  test("material faces control reflected draws, two-sided lighting and shadow caster faces", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "material-side-page.ts",
      "[data-material-side='ready']",
    );
    const result = await page.evaluate(
      (b) => window.fourMaterialSide!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    expect(result.blending).toEqual([
      [2, 128, 64],
      [1, 128, 0],
    ]);
    expect(result.reflectedView.map((v) => v > 20)).toEqual([
      true,
      true,
      false,
    ]);
    const rows = result.rows.map((row) => row.map((v) => v > 20));
    expect(rows).toEqual(
      Array.from({ length: 12 }, (_, i) =>
        i % 2 ? [false, true, true] : [true, false, true],
      ),
    );
    expect(result.shadow.map((v) => v > 20)).toEqual([
      true,
      false,
      false,
      false,
      false,
      true,
      false,
      true,
      true,
      false,
      false,
      false,
      false,
      true,
      false,
      true,
    ]);
  });
  test("lens flare ghosts follow the viewport and fade behind camera-space occluders", async ({
    page,
  }, info) => {
    await loadProbe(page, "lensflare-page.ts", "[data-lensflare='ready']");
    const backend = info.project.name === "webgpu" ? "webgpu" : "webgl";
    for (const reversed of [false, true]) {
      const r = await page.evaluate(
        ([b, reverse]) => window.fourLensflareProbe!(b, reverse),
        [backend, reversed] as const,
      );
      const black = [0, 0, 0];
      expect(r.clear).toEqual([
        [255, 0, 0],
        [0, 255, 0],
        [0, 0, 255],
        black,
        black,
      ]);
      for (const pixels of [r.blocked, r.outside, r.behind])
        expect(pixels).toEqual(Array(5).fill(black));
      expect(r.combined[2]).toEqual([255, 0, 255]);
      expect(r.isolated).toEqual([black, black, [255, 0, 0], black, black]);
      expect(r.partial[0][0]).toBeGreaterThan(0);
      expect(r.partial[0][0]).toBeLessThan(255);
      expect(r.partial[1][1]).toBe(r.partial[0][0]);
      expect(r.partial[2][2]).toBe(r.partial[0][0]);
    }
  });
  test("fractional sun disc radiance matches the active r187 sky shader", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "atmospheric-sky-page.ts",
      "[data-atmosphere='ready']",
    );
    const [native, reference] = await page.evaluate(
      async (gpu) => [
        await window.fourAtmosphere(gpu ? "webgpu" : "webgl", true),
        window.skyDiscReference(gpu),
      ],
      info.project.name === "webgpu",
    );
    expect(reference[0][0]).toBeGreaterThan(1);
    expect(reference[3][0]).toBeGreaterThan(60000);
    native.forEach((pixel, i) =>
      pixel.forEach((v, c) =>
        expect(Math.abs(v - reference[i][c])).toBeLessThan(
          Math.max(0.001, reference[i][c] * 0.001),
        ),
      ),
    );
  });
  test("atmospheric sky follows the r187 Sky and SkyMesh HDR radiance", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "atmospheric-sky-page.ts",
      "[data-atmosphere='ready']",
    );
    const pixels = await page.evaluate(
      (b) => window.fourAtmosphere(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    // RGB32F center pixels from r187 Sky (WebGL2) and SkyMesh (WebGPU), for clear skies and cloud banks.
    const reference = [
      [60805.996, 60812.746, 60824.582],
      [7.965964, 11.063515, 12.039429],
      [0.211912, 0.198844, 0.219759],
      [0.033619, 0.100188, 0.24339],
      [0.000653482, 0.000361613, 0.000750393],
      [5.997626, 12.744699, 24.583857],
      // Animated r187 cloud banks at 0, 8 and 22 seconds.
      [1.711984, 1.648514, 1.700626],
      [1.853324, 1.772349, 1.793931],
      [2.042435, 1.93803, 1.918752],
      // The original GL Sky leaves the direct disc in the cloud composite. SkyMesh attenuates it.
      [3159.972656, 6856.773438, 13994.1875],
      [17.14537, 32.626648, 61.407967],
      [2.350997, 3.077812, 3.265744],
      // Center of a 1025-square r187 target looking along (4/17, 1, -6/17).
      [0.242456, 0.406612, 0.89325],
    ];
    for (const [i, rgb] of reference.entries()) {
      expect(pixels[i][3]).toBe(1);
      rgb.forEach((expected, c) =>
        expect(
          Math.abs(pixels[i][c] - expected),
          `probe ${i} channel ${c}: ${pixels[i][c]} against ${expected}`,
        ).toBeLessThan(Math.max(0.000001, expected * 0.003)),
      );
    }
  });
  test("RGBE panorama radiance survives sky and standard material sampling above one", async ({
    page,
  }, info) => {
    await loadProbe(page, "hdr-environment-page.ts", "[data-hdr-cube='ready']");
    const pixels = await page.evaluate(
      (backend) => window.fourHdrCubeProbe!(backend as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    for (const i of [0, 1, 2]) {
      expect(pixels[i][0]).toBeCloseTo(4, 2);
      expect(pixels[i][1]).toBeCloseTo(2.01, 1);
      expect(pixels[i].slice(2)).toEqual([0, 1]);
    }
    expect(pixels[3][0]).toBeCloseTo(2, 2);
    expect(pixels[3][1]).toBeCloseTo(1.005, 1);
    expect(Math.abs(pixels[4][0] - 231)).toBeLessThanOrEqual(1);
    expect(Math.abs(pixels[4][1] - 213)).toBeLessThanOrEqual(1);
  });
  test("cube background intensity, rotation and blur agree with r187 face samples", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "cube-controls-page.ts",
      "[data-cube-controls='ready']",
    );
    const samples = await page.evaluate(
      (b) => window.fourCubeControls!(b),
      info.project.name === "webgpu" ? ("webgpu" as const) : ("webgl" as const),
    );
    await info.attach("cube samples", {
      contentType: "application/json",
      body: JSON.stringify(samples),
    });
    for (const i of [0, 1, 2, 3, 6, 7])
      expect(samples.native[i]).toEqual(samples.reference[i]);
    for (const i of [4, 5]) {
      expect(samples.native[i][3]).toBe(255);
      for (let c = 0; c < 3; c++)
        expect(
          Math.abs(samples.native[i][c] - samples.reference[i][c]),
        ).toBeLessThanOrEqual(10);
    }
    expect(samples.native[5][0]).toBeGreaterThan(samples.native[4][0]);
    expect(samples.native[5][2]).toBeLessThan(samples.native[4][2]);
  });
  test("cube backgrounds follow each camera's direction behind foreground geometry", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "cube-background-page.ts",
      "[data-cube-probe='ready']",
    );
    const samples = await page.evaluate(
      (backend) =>
        window.fourCubeBackgroundProbe!(backend as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    const blue = [0, 0, 255, 255],
      red = [255, 0, 0, 255],
      white = [255, 255, 255, 255],
      black = [0, 0, 0, 255];
    expect(samples).toEqual([
      blue,
      white,
      red,
      red,
      white,
      blue,
      [0, 0, 128, 255],
      white,
      [128, 0, 0, 255],
      blue,
      blue,
      red,
      black,
      black,
      black,
      [0, 255, 0, 255],
      [0, 255, 0, 255],
      [0, 255, 0, 255],
      black,
      black,
      black,
    ]);
  });
  test("multi-material draws match r187 for indexed and nonindexed intersections", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "material-groups-page.ts",
      "[data-material-groups='ready']",
    );
    const results = await page.evaluate(
      (b) => window.fourMaterialGroups!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    for (const r of results) {
      expect(r.colored).toBeGreaterThan(30);
      expect(r.mismatches).toBe(0);
      expect(r.pickMismatches).toBe(0);
    }
  });

  test("cube capture preserves all six face orientations and publishes live scene changes", async ({
    page,
  }, info) => {
    await loadProbe(page, "cube-camera-page.ts", "[data-cube-capture='ready']");
    const capture = await page.evaluate(
      (b) => window.fourCubeCameraProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    const { ambient, near, far, filtered, ...image } = capture;
    // At the final 1×1 mip, seamless linear cube sampling mixes the red -Z face with green neighboring faces.
    expect(filtered[0]).toBeGreaterThan(200);
    expect(filtered[1]).toBeLessThan(55);
    expect(filtered[0] + filtered[1]).toBe(255);
    expect(filtered.slice(2)).toEqual([0, 255]);
    for (let c = 0; c < 3; c++)
      expect(ambient[c]).toBeCloseTo(
        [2, 1, 0.5][c] * Math.sqrt(4 * Math.PI),
        3,
      );
    // A nearby red plane blocks green HDR radiance from the first probe.
    expect(near[1]).toBeLessThan(ambient[1] - 0.1);
    // The plane obscures the -Z hemisphere, leaving a positive green L10 coefficient.
    expect(near[7]).toBeGreaterThan(0.1);
    expect(far[1]).toBeGreaterThan(near[1] + 0.1);
    expect(far[1]).toBeLessThanOrEqual(ambient[1] + 0.001);
    expect(image).toEqual({
      differences: 0,
      masked: [0, 255, 0, 255],
      foreground: [255, 0, 0, 255],
      sampled: [255, 0, 0, 255],
      restored: true,
    });
  });
  test("unlit material uses base and vertex RGBA, the selected UV set, and glTF alpha modes", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "unlit-material-page.ts",
      "[data-unlit-probe='ready']",
    );
    const samples = await page.evaluate(
      (b) => window.fourUnlitMaterialProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    expect(samples.opaque).toEqual([
      [128, 0, 0, 255],
      [0, 255, 0, 255],
    ]);
    expect(samples.lit).toEqual(samples.opaque);
    expect(samples.masked).toEqual([
      [128, 0, 0, 255],
      [0, 0, 255, 255],
    ]);
    expect(samples.blended.map((pixel) => pixel.slice(0, 3))).toEqual([
      [32, 0, 191],
      [0, 0, 255],
    ]);
  });
  test("cube radiance lights diffuse and reflective standard materials independently of the background", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "environment-light-page.ts",
      "[data-environment-probe='ready']",
    );
    const samples = await page.evaluate(
      (backend) => window.fourEnvironmentProbe!(backend as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    expect(samples[0]).toEqual([0, 255, 0]);
    expect(samples[1]).toEqual([255, 0, 0]);
    expect(samples[2]).toEqual(samples[0]);
    const rough = samples[3];
    const diffuse = samples[5];
    for (const lit of [rough, diffuse]) {
      expect(lit[0]).toBeGreaterThan(50);
      expect(lit[2]).toBeGreaterThan(40);
      expect(lit[1]).toBe(0);
    }
    expect(samples[6]).toEqual([0, 0, 0]);
    for (const c of [0, 2])
      expect(Math.abs(samples[7][c] * 2 - diffuse[c])).toBeLessThanOrEqual(2);
    expect(samples[9]).toEqual([0, 0, 0]);
    expect(samples[11]).toEqual([0, 0, 0]);
    expect(samples[13][0]).toBeGreaterThan(8);
    expect(samples[13][2]).toBe(0);
    expect(samples[15][0]).toBeLessThan(samples[13][0]);
    expect(samples[15][2]).toBeGreaterThan(1);
  });
  test("GGX-prefiltered HDR environment levels follow surface roughness", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "prefilter-environment-page.ts",
      "[data-pmrem='ready']",
    );
    if (info.project.name === "chromium") {
      const scene = await page.evaluate(() => window.compareScenePreblur());
      scene.actual.forEach((v, i) =>
        expect(Math.abs(v - scene.ref[i])).toBeLessThan(0.035),
      );
      expect(scene.ref[2]).toBeLessThan(0.9);
      expect(scene.ref[0]).toBeGreaterThan(0.02);
      const pairs = await page.evaluate(() => window.compareLdrPrefilter());
      for (const { actual, ref } of pairs)
        actual.forEach((v, i) => expect(v).toBeCloseTo(ref[i], 2));
    }
    const result = await page.evaluate(
      (b) => window.fourPmremProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    const [sharp, medium, rough, marked] = [
      result[1],
      result[3],
      result[5],
      result[7],
    ];
    expect(sharp[0]).toBeGreaterThan(6);
    expect(medium[0]).toBeLessThan(sharp[0]);
    expect(rough[0]).toBeLessThan(medium[0]);
    expect(rough[2]).toBeGreaterThan(1);
    expect(marked).toEqual([0, 3, 0, 1]);
    expect(result[9]).toEqual([2, 1.5, 0.5, 1]);
    expect(result[11][0]).toBeCloseTo(0, 3);
    expect(result[11][1]).toBeCloseTo(3 * 0.04, 3);
    expect(result[11][2]).toBeCloseTo(0, 3);
    for (const i of [2, 4, 6]) expect(result[i]).toEqual(result[0]);
    expect(result[12]).toEqual([0, 1.5, 0, 1]);
    expect(result[14]).toEqual([2, 0, 0.5, 1]);
  });
  test("linear and exponential fog use camera depth across surface families", async ({
    page,
  }, info) => {
    await loadProbe(page, "scene-fog-page.ts", "[data-fog-probe='ready']");
    const result = await page.evaluate(
      (backend) => window.fourFogProbe!(backend as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    if (info.project.name !== "webgpu") {
      const reversed = await page.evaluate(() =>
        window.fourFogProbe!("webgl", true),
      );
      expect(reversed).toEqual(result);
    }
    function check(actual: number[], factor: number): void {
      expect(Math.abs(actual[0] - 255 * (1 - factor))).toBeLessThanOrEqual(2);
      expect(actual[1]).toBe(0);
      expect(Math.abs(actual[2] - 255 * factor)).toBeLessThanOrEqual(2);
    }
    for (let i = 0; i < 5; i++) {
      const base = i * 6;
      check(result[base], 0.15625);
      check(result[base + 1], 0.84375);
      check(result[base + 3], 1 - Math.exp(-0.36));
      check(result[base + 4], 1 - Math.exp(-1.96));
      expect(result[base + 2]).toEqual([0, 255, 0]);
      expect(result[base + 5]).toEqual([0, 255, 0]);
    }
    check(result[30], 0);
    check(result[31], 0);
    const blended = result[33];
    for (const [channel, value] of [
      [0, 108],
      [1, 128],
      [2, 20],
    ])
      expect(Math.abs(blended[channel] - value)).toBeLessThanOrEqual(2);
  });
}
