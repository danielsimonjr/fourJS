import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { onBothBackends, recordedRows } from "./recorded-rows.mjs";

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

// The oracle module imports no renderer, so the pins below can call it in
//-process. Top-level await is fine here; the describe bodies stay synchronous.
const oracle =
  await import("../../../tests/browser/fixtures/addon-scene-motion-expected.mjs");

describe("#1409e-6 page scope", () => {
  it("draws both modules this packet owns", () => {
    expect(MODULES).toEqual(["HalftoneShader", "VelocityShader"]);
    for (const name of MODULES)
      expect(page, `${name} is drawn by the page`).toContain(name);
  });

  it("replays the r187 rows of both modules", () => {
    const { HALFTONE_ROWS, VELOCITY_ROWS } = oracle;
    expect(
      new Set([...HALFTONE_ROWS, ...VELOCITY_ROWS].map((row) => row.module)),
    ).toEqual(new Set(MODULES));
    for (const [suffix, rows] of [
      [" halftone", HALFTONE_ROWS],
      [" velocity", VELOCITY_ROWS],
    ])
      recordedRows(
        "addon-scene-motion-page",
        onBothBackends(
          rows.map((row) => row.id),
          suffix,
        ),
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

describe("#1409e-6 oracle arithmetic (pinned, renderer-free)", () => {
  // The browser rows hold each engine to the CPU port within measured terms;
  // these pins hold the PORT to exact arithmetic so an oracle edit cannot
  // drift under its own measured term. `packDepthToRG`, `velocityNative` and
  // `velocityPacked` are pure float64 arithmetic and are pinned exactly; the
  // hash and the synthetic-image pins involve `Math.sin`, so they pin at a
  // 1e-6 window — far below the terms the measured bounds carry, far above
  // the run-to-run noise of one transcendental call.

  it("packs the fragment's two halvings the way packing.glsl.js does", () => {
    expect(oracle.packDepthToRG(0)).toEqual([0, 0]);
    expect(oracle.packDepthToRG(1)).toEqual([1, 1]);
    expect(oracle.packDepthToRG(-0.25)).toEqual([0, 0]);
    expect(oracle.packDepthToRG(1.25)).toEqual([1, 1]);
    expect(oracle.packDepthToRG(0.5)).toEqual([128 / 255, 0]);
    expect(oracle.packDepthToRG(0.25)).toEqual([64 / 255, 0]);
    expect(oracle.packDepthToRG(0.75)).toEqual([192 / 255, 0]);
    expect(oracle.packDepthToRG(0.25 + 1 / 512)).toEqual([64 / 255, 0.5]);
    expect(oracle.packDepthToRG(0.5 + 1 / 1024)).toEqual([128 / 255, 0.25]);
  });

  it("encodes the signed UV as the delta halved once, alpha one", () => {
    expect(oracle.velocityNative([0.08, -0.04])).toEqual([0.04, -0.02, 0, 1]);
    expect(oracle.velocityNative([-0.3, 0.22])).toEqual([-0.15, 0.11, 0, 1]);
    expect(oracle.velocityNative([0, 0])).toEqual([0, 0, 0, 1]);
  });

  it("encodes the packed RGBA as the delta halved twice, biased, bit-packed", () => {
    expect(oracle.velocityPacked([0.08, -0.04])).toEqual([
      133 / 255,
      0.12000000000000455,
      125 / 255,
      0.4399999999999977,
    ]);
    expect(oracle.velocityPacked([0, 0])).toEqual([128 / 255, 0, 128 / 255, 0]);
  });

  it("hashes with the module's constants and float32 rounding", () => {
    // The values are float32 results of the module hash with SwiftShader's
    // `sin` (the pinned adapter), not host `Math.sin`. Each seed is an integer
    // pair, so `fround` passes it through. A constant edited by a thousandth,
    // a dropped `fround`, a swapped constant pair, or host `Math.sin` in place
    // of `swiftShaderSin` moves at least one of these far past 1e-6.
    const PINS = [
      [[0, 0], 0],
      [[1, 2], 0.1044921875],
      [[3, 7], 0.80859375],
      [[12, 31], 0.8203125],
      [[-4, 9], 0.3828125],
      [[16, 27], 0.75390625],
    ];
    for (const [seed, value] of PINS)
      expect(
        Math.abs(oracle.halftoneRand(seed) - value),
        `halftoneRand(${JSON.stringify(seed)})`,
      ).toBeLessThan(1e-6);
  });

  it("screens a synthetic non-uniform image to pinned coverage values", () => {
    // A 32×32 image: the clear blue everywhere but one red 10×10 block, so a
    // row's disc taps mix two colours and the tap count, disc radius, exponent
    // and UV row order no longer cancel the way they do on a uniform
    // footprint. The inside and outside texels saturate; the edge texel is
    // the fractional value of THIS port at THIS image.
    const bytes = new Uint8Array(32 * 32 * 4);
    for (let index = 0; index < 32 * 32; index++)
      bytes.set([13, 13, 51, 255], index * 4);
    for (let by = 8; by < 18; by++)
      for (let bx = 8; bx < 18; bx++)
        bytes.set([255, 0, 0, 255], 4 * (by * 32 + bx));
    const settings = {
      radius: 2.6,
      rotations: [Math.PI / 12, Math.PI / 6, Math.PI / 4],
      scatter: 0,
    };
    const inside = oracle.halftoneExpected(bytes, 13, 13, settings);
    const outside = oracle.halftoneExpected(bytes, 2, 2, settings);
    const edge = oracle.halftoneExpected(bytes, 7, 12, settings);
    expect(inside).toEqual([1, 0, 0, 1]);
    expect(outside).toEqual([0, 0, 0, 1]);
    for (let channel = 0; channel < 3; channel++)
      expect(
        Math.abs(edge[channel] - [0.44642295995648507, 0, 0][channel]),
        `synthetic edge channel ${String(channel)}`,
      ).toBeLessThan(1e-6);
    expect(edge[3]).toBe(1);
  });

  it("keeps the line-shape screen on SwiftShader's grid angle", () => {
    // Clear-blue ink at grid-d. Host cos(π/4) screens this texel to 0.153904.
    // SwiftShader cos of the uniform screens it to 0.149300, and the pass's
    // half-float store is 0.149292. The 1.3e-4 bound is that store, documented
    // on HALFTONE_EXACT_MEASURED.
    const bytes = new Uint8Array(32 * 32 * 4);
    for (let index = 0; index < 32 * 32; index++)
      bytes.set([13, 13, 51, 255], index * 4);
    const settings = {
      radius: 2.5,
      rotations: oracle.HALFTONE_ROTATIONS,
      scatter: 0,
      shape: "line",
      blendingMode: "linear",
      blending: 1,
    };
    const pixel = oracle.halftoneExpected(bytes, 26, 5, settings);
    expect(Math.abs(pixel[2] - 0.14929992765486055)).toBeLessThan(1e-12);
    expect(pixel[0]).toBe(0);
    expect(pixel[1]).toBe(0);
    const f32Pow = Math.fround(Math.pow(Math.fround(0.2), Math.fround(1.5)));
    expect(Math.abs(Math.pow(0.2, 1.5) - f32Pow)).toBeLessThan(1e-7);
    expect(oracle.HALFTONE_EXACT_MEASURED).toBe(1.3e-4);
    expect(oracle.HALFTONE_SCATTER_DELTA).toBe(6e-5);
  });
});

describe("#1409e-6 blend modes", () => {
  it("replays a different r187 result for every blend mode and shape", () => {
    for (const uniform of ["blendingMode", "shape"]) {
      const ids = oracle.HALFTONE_ROWS.filter(
        (row) => row.uniform === uniform,
      ).map((row) => row.id);
      expect(ids.length).toBe(4);
      const recordings = recordedRows(
        "addon-scene-motion-page",
        onBothBackends(ids, " halftone"),
      );
      for (const rows of Object.values(recordings))
        expect(
          new Set(Object.values(rows).map((row) => JSON.stringify(row))).size,
        ).toBe(ids.length);
    }
  });
});
