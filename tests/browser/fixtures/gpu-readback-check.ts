import { serveFixture } from "./fixture-server.js";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

export function registerGpuReadbackTest(): void {
  let fixture: Awaited<ReturnType<typeof serveFixture>>;
  test.beforeAll(async () => {
    const result = await build({
      logLevel: "error",
      build: {
        write: false,
        minify: false,
        target: "es2022",
        lib: {
          entry: fileURLToPath(
            new URL("gpu-readback-page.ts", import.meta.url),
          ),
          formats: ["es"],
        },
      },
    });
    const output = Array.isArray(result) ? result[0] : result;
    if (!("output" in output)) throw new Error("Missing fixture bundle");
    const code = output.output
      .filter((chunk) => chunk.type === "chunk")
      .map((chunk) => chunk.code)
      .join("\n");
    fixture = await serveFixture(code);
  });
  test.afterAll(async () => {
    await fixture?.close();
  });
  test.beforeEach(async ({ page }) => {
    await page.goto(fixture.url);
    await page.waitForSelector("body[data-readback-ready='1']", {
      state: "attached",
    });
  });

  test("mixed Three Object JSON scene matches r187 before and after skeletal animation", async ({
    page,
  }, info) => {
    const frames = await page.evaluate(
      (b) => window.fourMixedThreeScene!(b),
      info.project.name === "webgpu" ? ("webgpu" as const) : ("webgl" as const),
    );
    for (const frame of frames) {
      expect(frame.nodeCount).toBeGreaterThan(12);
      expect(frame.environment).toBeCloseTo(0.6);
      expect(frame.samples[6][0]).toEqual([255, 0, 255]);
      for (const [actual, reference] of frame.samples)
        for (let c = 0; c < 3; c++)
          expect(
            Math.abs(actual[c] - reference[c]),
            JSON.stringify(frames),
          ).toBeLessThanOrEqual(2);
      expect(Math.min(...frame.line)).toBeGreaterThan(7);
    }
    expect(frames[0].samples[4][0][2]).toBeGreaterThan(245);
    expect(frames[1].samples[4][0][2]).toBeLessThan(30);
  });
  test("Three Object JSON skins and instance colors match r187 raster output", async ({
    page,
  }, info) => {
    const [rest, moved] = await page.evaluate(
      (b) => window.fourThreeObjectRigs!(b),
      info.project.name === "webgpu" ? ("webgpu" as const) : ("webgl" as const),
    );
    for (const frame of [rest, moved]) {
      expect(frame.max, JSON.stringify([rest, moved])).toBeLessThanOrEqual(1);
      expect(frame.red).toBeGreaterThan(20);
      expect(frame.green).toBeGreaterThan(20);
    }
    expect(moved.blueY).toBeGreaterThan(rest.blueY);
  });
  test("HTMLTexture samples a painted DOM child and retains caller-owned sibling listeners", async ({
    page,
  }, info) => {
    const result = await page.evaluate(
      (backend) => window.fourHTMLTextureProbe!(backend),
      info.project.name === "webgpu" ? ("webgpu" as const) : ("webgl" as const),
    );
    expect(result).toEqual({
      first: true,
      edited: true,
      sibling: true,
      owned: true,
    });
  });
  test("named vertex and instance inputs survive edits and use the shortest instance stream", async ({
    page,
  }, info) => {
    const results = await page.evaluate(
      (backend) => window.fourNamedAttributesProbe!(backend),
      info.project.name === "webgpu" ? ("webgpu" as const) : ("webgl" as const),
    );
    expect(results).toEqual([
      [
        [64, 32, 0, 255],
        [0, 0, 0, 255],
        [64, 192, 0, 255],
      ],
      [
        [128, 255, 0, 255],
        [0, 0, 0, 255],
        [128, 0, 0, 255],
      ],
      [
        [64, 128, 0, 255],
        [0, 0, 0, 255],
        [64, 191, 0, 255],
      ],
      [
        [223, 128, 0, 255],
        [0, 0, 0, 255],
        [223, 32, 0, 255],
      ],
      [
        [223, 128, 0, 255],
        [0, 0, 0, 255],
        [223, 64, 0, 255],
      ],
      [
        [223, 44, 0, 255],
        [223, 188, 0, 255],
        [223, 44, 0, 255],
      ],
      [
        [223, 255, 0, 255],
        [223, 64, 0, 255],
        [223, 255, 0, 255],
      ],
      [
        [223, 128, 0, 255],
        [223, 32, 0, 255],
        [223, 128, 0, 255],
      ],
      [
        [223, 100, 0, 255],
        [223, 250, 0, 255],
        [223, 20, 0, 255],
      ],
      [
        [223, 100, 0, 255],
        [0, 0, 0, 255],
        [0, 0, 0, 255],
      ],
      [
        [0, 0, 0, 255],
        [0, 0, 0, 255],
        [0, 0, 0, 255],
      ],
      [
        [223, 100, 0, 255],
        [223, 250, 0, 255],
        [223, 20, 0, 255],
      ],
      [
        [0, 0, 0, 255],
        [0, 0, 0, 255],
        [0, 0, 0, 255],
      ],
    ]);
  });

  test("shader binary math preserves signed modulo and atan2 quadrants", async ({
    page,
  }, info) => {
    const pixels = await page.evaluate(
      (backend) => window.fourBinaryMathProbe!(backend),
      info.project.name === "webgpu" ? ("webgpu" as const) : ("webgl" as const),
    );
    [-1.25, 2.75].forEach((x, i) => {
      const expected = [
        0.5 ** Math.abs(x),
        x - Math.floor(x),
        1 + x + Math.floor(-x),
        0.5 + Math.atan2(x, -1) / (2 * Math.PI),
      ];
      expected.forEach((value, k) =>
        expect(Math.abs(pixels[i][k] - 255 * value)).toBeLessThan(1.6),
      );
    });
  });
  test("fragment derivatives measure the signed screen-space UV gradient", async ({
    page,
  }, info) => {
    const pixels = await page.evaluate(
      (backend) => window.fourBinaryMathProbe!(backend, "derivatives"),
      info.project.name === "webgpu" ? ("webgpu" as const) : ("webgl" as const),
    );
    [-1.25, 2.75].forEach((x, i) => {
      const expected = [0.25, 0.25, Math.abs(x) / 4, Math.min(1, 0.5 + x / 4)];
      expected.forEach((v, k) =>
        expect(Math.abs(pixels[i][k] - 255 * v)).toBeLessThan(1.6),
      );
    });
  });
  test("shader distance, cross and reflect match signed geometric results", async ({
    page,
  }, info) => {
    const pixels = await page.evaluate(
      (backend) => window.fourBinaryMathProbe!(backend, "geometric"),
      info.project.name === "webgpu" ? ("webgpu" as const) : ("webgl" as const),
    );
    [-1.25, 2.75].forEach((x, i) => {
      const expected = [
        (3 + x) / 6,
        (3 - x) / 6,
        Math.hypot(x, 1) / 4,
        Math.abs(x) / 4,
      ];
      expected.forEach((v, k) =>
        expect(Math.abs(pixels[i][k] - 255 * v)).toBeLessThan(1.6),
      );
    });
  });
  test("shader interpolation, refraction and normal orientation agree with the native formulas", async ({
    page,
  }, info) => {
    const pixels = await page.evaluate(
      (backend) => window.fourBinaryMathProbe!(backend, "ternary"),
      info.project.name === "webgpu" ? ("webgpu" as const) : ("webgl" as const),
    );
    [-1.25, 2.75].forEach((x, i) => {
      const t = (x / 4 + 1) / 2;
      const expected = [
        Math.min(0.3, Math.max(-0.2, x / 4)) + 0.2,
        t * t * (3 - 2 * t),
        x < 0 ? 0.75 : 0,
        x < 0 ? 1 : 0,
      ];
      expected.forEach((v, k) =>
        expect(Math.abs(pixels[i][k] - 255 * v)).toBeLessThan(1.6),
      );
    });
  });
  test("HDR-base PQ JPEG preserves its highlights and reverses gain at SDR display headroom", async ({
    page,
  }, info) => {
    const bytes = Array.from(
      await readFile(
        new URL(
          "../../../packages/assets/tests/fixtures/ultrahdr/reverse-pq.jpg",
          import.meta.url,
        ),
      ),
    );
    const [hdr, sdr] = await page.evaluate(
      async ({ backend, bytes }) => [
        await window.fourUltraHdrProbe!(backend, bytes),
        await window.fourUltraHdrProbe!(backend, bytes, 1),
      ],
      {
        backend:
          info.project.name === "webgpu"
            ? ("webgpu" as const)
            : ("webgl" as const),
        bytes,
      },
    );
    for (const [actual, expected] of [
      [hdr, [0.46339, 0.02574, 4.97619, 1.55742]],
      [sdr, [0.27745, 0.04125, 0.6077, 0.54135]],
    ] as const)
      expected.forEach((v, i) =>
        expect(Math.abs(actual[i][0] - v), JSON.stringify(actual)).toBeLessThan(
          0.035,
        ),
      );
  });
  test("Ultra HDR JPEG reconstruction survives native half-float texture sampling", async ({
    page,
  }, info) => {
    const bytes = Array.from(
      await readFile(
        new URL(
          "../../../packages/assets/tests/fixtures/ultrahdr/patches.jpg",
          import.meta.url,
        ),
      ),
    );
    const result = await page.evaluate(
      ({ backend, bytes }) => window.fourUltraHdrProbe!(backend, bytes),
      {
        backend:
          info.project.name === "webgpu"
            ? ("webgpu" as const)
            : ("webgl" as const),
        bytes,
      },
    );
    const expected = [
      [0.30054, 0.1377, 0.08533],
      [0.02499, 0.02499, 0.02499],
      [3.79492, 2.08789, 1.0166],
      [1.50195, 0.39575, 0.10516],
    ];
    expected.forEach((patch, i) =>
      patch.forEach((value, c) =>
        expect(
          Math.abs(result[i][c] - value),
          JSON.stringify(result),
        ).toBeLessThan(0.055),
      ),
    );
  });
  test("KMZ textures follow independently sampled COLLADA morph poses", async ({
    page,
  }, info) => {
    const bytes = Array.from(
      await readFile(
        new URL(
          "../../../packages/fourjs/tests/fixtures/kmz/textured-morph.kmz",
          import.meta.url,
        ),
      ),
    );
    const backend =
      info.project.name === "webgpu" ? ("webgpu" as const) : ("webgl" as const);
    expect(
      await page.evaluate(
        ({ bytes, backend }) => window.fourKmzMorph!(bytes, backend),
        { bytes, backend },
      ),
    ).toEqual([1152, 648, 288]);
  });
  test("Gaussian splats blend in depth order with anisotropic falloff", async ({
    page,
  }, info) => {
    const [center, major, minor, shaded, imported, radialNear, radialFar] =
      await page.evaluate(
        (b) => window.fourGaussianProbe!(b as "webgl" | "webgpu"),
        info.project.name === "webgpu" ? "webgpu" : "webgl",
      );
    expect(center[0]).toBeGreaterThan(115);
    expect(center[2]).toBeGreaterThan(115);
    expect(Math.abs(center[0] - center[2])).toBeLessThan(8);
    expect(center[1]).toBe(0);
    expect(shaded[1]).toBeGreaterThan(40);
    expect(shaded[0]).toBe(center[0]);
    expect(shaded[2]).toBe(center[2]);
    expect(imported[0]).toBeCloseTo(128, -1);
    expect(imported[1]).toBeCloseTo(34, -1);
    expect(imported[2]).toBe(imported[0]);
    expect(radialNear[0]).toBeGreaterThan(235);
    expect(radialFar.slice(0, 3)).toEqual([0, 0, 255]);
    expect(major[0]).toBeGreaterThan(35);
    expect(major[0]).toBeLessThan(center[0]);
    expect(minor.slice(0, 3)).toEqual([0, 0, 0]);
  });
  test("planar shadows project point lights and darken overlapping faces once", async ({
    page,
  }, info) => {
    const backend = info.project.name === "webgpu" ? "webgpu" : "webgl";
    const rows = await page.evaluate(
      (b) => window.fourPlanarShadow!(b as "webgl" | "webgpu"),
      backend,
    );
    for (const [i, row] of rows.entries()) {
      const radius = i === 0 ? 4 : 8;
      expect(row).toEqual(
        Array.from({ length: 32 }, (_, x) =>
          x >= 16 - radius && x < 16 + radius ? 102 : 255,
        ),
      );
    }
  });
  test("planar refraction preserves handedness and clips foreground objects", async ({
    page,
  }, info) => {
    const pixels = await page.evaluate(
      (gpu) =>
        window.fourReflectionCameraProbe!(gpu ? "webgpu" : "webgl", true),
      info.project.name === "webgpu",
    );
    expect(pixels).toEqual([
      [0, 255, 0, 255],
      [0, 0, 0, 255],
      [255, 0, 0, 255],
    ]);
  });
  test("planar reflection reverses the objects and clips across the mirror surface", async ({
    page,
  }, info) => {
    const backend = info.project.name === "webgpu" ? "webgpu" : "webgl";
    const result = await page.evaluate(
      (b) => window.fourReflectionCameraProbe!(b as "webgl" | "webgpu"),
      backend,
    );
    expect(result).toEqual([
      [255, 0, 0, 255],
      [0, 0, 0, 255],
      [0, 255, 0, 255],
    ]);
  });

  test("stereo displays combine the real eye views and interleave physical destination rows", async ({
    page,
  }, info) => {
    const r = await page.evaluate(
      (b) => window.fourStereoDisplay!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    expect(Math.min(...r.markers)).toBeGreaterThanOrEqual(0);
    expect(r.markers[0]).toBeGreaterThan(r.markers[1]);
    const [l, g, b] = r.left,
      [x, y, z, alpha] = r.right;
    const reference = [
      0.4561 * l +
        0.500484 * g +
        0.176381 * b -
        0.0434706 * x -
        0.0879388 * y -
        0.00155529 * z,
      -0.0400822 * l -
        0.0378246 * g -
        0.0157589 * b +
        0.378476 * x +
        0.73364 * y -
        0.0184503 * z,
      -0.0152161 * l -
        0.0205971 * g -
        0.00546856 * b -
        0.0721527 * x -
        0.112961 * y +
        1.2264 * z,
      alpha,
    ];
    reference.forEach((v, i) =>
      expect(
        Math.abs(r.dubois[i] - Math.max(0, Math.min(255, v))),
      ).toBeLessThanOrEqual(1),
    );
    expect(r.custom).toEqual([y, z, l, alpha]);
    for (const rows of [r.even, r.odd])
      rows.forEach((pixel, i) =>
        expect(pixel).toEqual(i % 2 ? r.left : r.right),
      );
  });
  test("ambient occlusion darkens a depth crease and preserves planar surfaces in both projections", async ({
    page,
  }, info) => {
    const results = await page.evaluate(
      (b) => window.fourAmbientOcclusionProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    for (const { raw, full, half, small, zero, crease } of results) {
      expect(raw.slice(0, 3)).toEqual([255, 255, 255]);
      expect(full[0]).toBeLessThan(248);
      expect(half[0]).toBeGreaterThan(full[0]);
      expect(full.slice(1)).toEqual(raw.slice(1));
      expect(small).toEqual(raw);
      expect(zero).toEqual(raw);
      expect(crease[0]).toBeLessThan(249);
      expect(crease[1]).toBe(255);
      expect(crease[2]).toBe(255);
    }
  });
  test("IES photometry replaces the cone and rotates asymmetric LM-63 intensity with the spotlight", async ({
    page,
  }, info) => {
    const r = await page.evaluate(
      (b) => window.fourIesLightProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    expect(r.first[0]).toBeCloseTo(51, 0);
    expect(r.first[1]).toBeGreaterThan(85);
    expect(r.first[2]).toBeLessThan(3);
    expect(r.first[3]).toBeGreaterThan(20);
    expect(r.first[3]).toBeLessThan(27);
    expect(r.rotated[1]).toBe(r.first[2]);
    expect(r.rotated[2]).toBe(r.first[1]);
    expect(r.initialRadial).toEqual(r.symmetric);
    expect(r.shared).toEqual(r.first);
    for (let i = 0; i < r.first.length; i++) {
      expect(
        Math.abs(r.combined[i] - (r.first[i] + r.symmetric[i]) / 2),
      ).toBeLessThanOrEqual(1);
      expect(Math.abs(r.updated[i] - r.first[i] / 2)).toBeLessThanOrEqual(1);
    }
    expect(r.symmetric[0]).toBe(255);
    expect(r.symmetric[1]).toBe(r.symmetric[2]);
    expect(r.analytic.slice(1)).toEqual([0, 0, 0]);
    expect(r.emptyShadow).toEqual(r.first);
    expect(r.shadow[1]).toBeLessThan(r.first[1] / 2);
    expect(r.pbr[1]).toBeGreaterThan(r.pbr[2] + 40);
  });
  test("inverse-hull outlines match r187 silhouettes under depth occlusion", async ({
    page,
  }, info) => {
    const backend = info.project.name === "webgpu" ? "webgpu" : "webgl";
    const result = await page.evaluate(
      (b) => window.fourHullOutline!(b as "webgl" | "webgpu"),
      backend,
    );
    for (const [i, e] of result.entries()) {
      expect(e.mismatch).toBeLessThan(10);
      expect(e.fillPixels).toBeGreaterThan(250);
      expect(e.occluded).toBeGreaterThan(100);
      if (i % 3) expect(e.inkPixels).toBeGreaterThan(80);
      else expect(e.inkPixels).toBe(0);
    }
  });
  test("finite rectangular emission follows area, direction, rotation and the material lobe", async ({
    page,
  }, info) => {
    const r = await page.evaluate(
      (b) => window.fourRectAreaLightProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    // Independent midpoint integration of L cos(emitter) cos(receiver) / (π r²).
    const reference = (x: number, y: number) => {
      let sum = 0;
      for (let a = 0; a < 100; a++)
        for (let b = 0; b < 100; b++) {
          const dx = x - ((a + 0.5) / 100 - 0.5) * 2,
            dy = y - ((b + 0.5) / 100 - 0.5) * 0.5;
          sum += 1 / (Math.PI * (1 + dx * dx + dy * dy) ** 2);
        }
      return (255 * sum) / 10000;
    };
    const offset = (8 * 4) / 33;
    [reference(0, 0), reference(offset, 0), reference(0, offset)].forEach(
      (expected, i) => {
        expect(Math.abs(r.horizontal[i][0] - expected)).toBeLessThan(2);
        expect(Math.abs(r.horizontal[i][1] - expected * 0.5)).toBeLessThan(2);
        expect(r.horizontal[i][2]).toBe(0);
        expect(Math.abs(r.half[i][0] - expected * 0.5)).toBeLessThan(2);
      },
    );
    expect(r.vertical).toEqual([
      r.horizontal[0],
      r.horizontal[2],
      r.horizontal[1],
    ]);
    expect(r.back.flat()).toEqual(Array(9).fill(0));
    expect(r.empty).toEqual(r.back);
    expect(r.metallic[0][0]).toBeGreaterThan(0);
    expect(r.metallic[1][0]).toBeGreaterThan(r.metallic[2][0]);
  });
  test("hardware bounds visibility queries preserve color and count depth-passing samples", async ({
    page,
  }, info) => {
    const results = await page.evaluate(
      (b) => window.fourBoundsVisibilityProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    for (const { first, second, preserved, uncovered } of results) {
      expect(first).toEqual([true, false, true, true, false, true]);
      expect(second).toEqual(first);
      expect(preserved).toBe(true);
      expect(uncovered).toEqual([true]);
    }
  });
  test("depth of field moves focus between identical near and far bars in perspective and orthographic views", async ({
    page,
  }, info) => {
    const results = await page.evaluate(
      (b) => window.fourDepthOfFieldProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    for (const { raw, near, far, reset } of results) {
      expect(raw.slice(0, 2)).toEqual([255, 255]);
      expect(near[0]).toBeGreaterThan(250);
      expect(near[1]).toBeLessThan(170);
      expect(far[1]).toBeGreaterThan(250);
      expect(far[0]).toBeLessThan(170);
      expect(near.slice(2)).toEqual(raw.slice(2));
      expect(far.slice(2)).toEqual(raw.slice(2));
      expect(reset).toEqual(raw);
    }
  });
  test("variance shadow visibility matches filtered depth moments for planar blockers", async ({
    page,
  }, info) => {
    const r = await page.evaluate(
      (b) => window.fourVarianceShadowProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    // The camera and directional light align one output pixel with each shadow texel.
    const blocker = (2 - 1.5 - 0.1) / 2.5,
      receiver = (2 - 0.1) / 2.5;
    function expected(
      x: number,
      radius: number,
      bleed: number,
      nearDepth = blocker,
      receiverDepth = receiver,
    ) {
      let total = 0,
        far = 0;
      for (let dx = -radius; dx <= radius; dx++) {
        const weight = radius + 1 - Math.abs(dx);
        total += weight;
        if (x + dx >= 8) far += weight;
      }
      const fraction = far / total;
      const mean = nearDepth * (1 - fraction) + fraction;
      if (receiverDepth <= mean) return 255;
      const variance = fraction * (1 - fraction) * (1 - nearDepth) ** 2;
      const visibility = variance / (variance + (receiverDepth - mean) ** 2);
      return Math.round(255 * Math.max(0, (visibility - bleed) / (1 - bleed)));
    }
    for (let x = 0; x < 16; x++) {
      expect(Math.abs(r.variance[x] - expected(x, 1, 0))).toBeLessThanOrEqual(
        1,
      );
      expect(Math.abs(r.reduced[x] - expected(x, 2, 0.3))).toBeLessThanOrEqual(
        1,
      );
    }
    // A perspective shadow map stores f * (z - n) / ((f - n) * z).
    const projected = (z: number) => (2.6 * (z - 0.1)) / (2.5 * z);
    for (let x = 0; x < 16; x++)
      expect(
        Math.abs(
          r.perspective[x] - expected(x, 1, 0, projected(0.5), projected(2)),
        ),
      ).toBeLessThanOrEqual(1);
    expect([127, 128]).toContain(r.floored[3]);
    expect(r.pcf.slice(7, 9)).toEqual([85, 170]);
    expect(r.atlas).toEqual(r.reduced);
    expect(r.reset).toEqual(r.pcf);
  });
  test("mesh motion vectors track rigid, morphed and skinned surfaces across views", async ({
    page,
  }, info) => {
    const v = await page.evaluate(
      (b) => window.fourMotionVectors!(b),
      info.project.name === "webgpu" ? ("webgpu" as const) : ("webgl" as const),
    );
    const still = [0, 0, 0, 1],
      empty = [0, 0, 0, 0];
    const both = (left: number, right: number) => [
      [left, 0, 0, 1],
      [right, 0, 0, 1],
    ];
    expect(v.batches.instanceDraws).toEqual(Array(9).fill(1));
    expect(v.batches.rotated).toEqual(v.batches.reference);
    expect(v.batches.start).toEqual(both(0, 0));
    expect(v.batches.moving).toEqual(both(0.0625, -0.0625));
    expect(v.batches.fresh).toEqual(both(0, 0));
    expect(v.batches.pan).toEqual(both(-0.0625, -0.0625));
    expect(v.batches.repacked).toEqual(both(0, 0));
    expect(v.batches.alt).toEqual(both(0, 0.0625));
    expect(v.batches.changedShape).toEqual([empty, still]);
    expect(v.batches.shown).toEqual(both(0, 0.0625));
    expect(v.rest).toEqual([still, still]);
    expect(v.animated).toEqual([
      [0.125, 0.0546875, 0, 1],
      [0.125, 0.0859375, 0, 1],
    ]);
    expect(v.initialized).toEqual([still, still]);
    expect(v.returned).toEqual([
      [-0.125, -0.0859375, 0, 1],
      [-0.125, -0.1171875, 0, 1],
    ]);
    expect(v.continuing).toEqual([
      [0, -0.0546875, 0, 1],
      [0, -0.0859375, 0, 1],
    ]);
    expect(v.expansion).toEqual([0.109375, 0.046875, 0, 1]);
    expect(v.first).toEqual([still, still, empty]);
    expect(v.moved).toEqual([[0.125, -0.0625, 0, 1], still, empty]);
    expect(v.firstB).toEqual(v.first);
    expect(v.cameraMoved[0]).toEqual([-0.125, 0, 0, 1]);
    expect(v.cameraMoved[1]).toEqual([-0.125, 0, 0, 1]);
    expect(v.hidden[0]).toEqual(still);
    expect(v.reappeared[0]).toEqual(still);
    expect(v.secondB[0]).toEqual([0, 0.0625, 0, 1]);
    expect(v.reset[0]).toEqual(still);
  });
  test("spatial and temporal antialiasing resolve r187 subpixel edge coverage", async ({
    page,
  }, info) => {
    const r = await page.evaluate(
      (b) => window.fourTemporalAAProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    expect(r.history.map((frame) => frame.count)).toEqual([
      0, 4, 8, 0, 8, 24, 32,
    ]);
    for (const { actual, expected } of r.history)
      for (const [i, v] of actual.entries())
        expect(
          Math.abs(v - expected[i]),
          JSON.stringify(r.history),
        ).toBeLessThanOrEqual(2);
    for (const frame of r.spatialFrames)
      expect(frame.max, JSON.stringify(r.spatialFrames)).toBeLessThanOrEqual(2);
    expect(r.spatialFrames[4].edge).not.toBe(r.spatialFrames[5].edge);
    expect(r.first).toEqual([255, 8, 0]);
    expect(r.end[0]).toBe(255);
    expect(r.end[2]).toBe(0);
    expect(r.refFirst).toEqual(r.first);
    expect(r.refEnd[1]).toBeGreaterThan(r.first[1]);
    expect(Math.abs(r.end[1] - r.refEnd[1])).toBeLessThanOrEqual(1);
    expect(r.held).toEqual(r.end);
    expect(r.reset).toEqual(r.first);
  });
  test("motion blur integrates signed velocity with clamped borders and alpha", async ({
    page,
  }, info) => {
    const errors = await page.evaluate(
      (backend) => window.fourMotionBlurProbe!(backend),
      info.project.name === "webgpu" ? ("webgpu" as const) : ("webgl" as const),
    );
    expect(errors[0]).toBeLessThanOrEqual(1);
    expect(errors[1]).toBeLessThanOrEqual(1);
    expect(errors.slice(2)).toEqual([0, 0]);
  });
  test("afterimage history preserves motion, per-channel decay, HDR and resets", async ({
    page,
  }, info) => {
    const r = await page.evaluate(
      (b) => window.fourAfterimageProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    const dark = [0, 0, 0, 0];
    expect(r.first).toEqual([[255, 25, 26, 204], dark]);
    expect(r.moved).toEqual([
      [128, 0, 13, 102],
      [0, 255, 0, 64],
    ]);
    expect(r.faded).toEqual([
      [64, 0, 0, 51],
      [0, 128, 0, 32],
    ]);
    expect(r.reset).toEqual([dark, dark]);
    expect(r.resized).toEqual([dark, dark]);
    expect(r.high).toEqual([2, 0.25, 0, 0.5]);
  });
  test("shadow-only receiver composites tint and opacity exclusively inside cast shadows", async ({
    page,
  }, info) => {
    const r = await page.evaluate(
      (b) => window.fourShadowReceiverProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    const background = [64, 128, 255, 255];
    expect(r.half[1]).toEqual(background);
    expect(r.half[0][0]).toBeCloseTo(32, 0);
    expect(r.half[0][1]).toBeCloseTo(64, 0);
    expect([127, 128]).toContain(r.half[0][2]);
    expect(r.tint).toEqual([[255, 0, 0, 255], background]);
    expect(r.transparent[1][3]).toBe(0);
    expect([127, 128]).toContain(r.transparent[0][3]);
    expect(r.disabled).toEqual([background, background]);
    expect(r.noLight).toEqual([background, background]);
  });
  test("WebGPU reversed depth resolves distant surfaces, picking and sampled camera passes", async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "webgpu");
    const [forward, reversed] = await page.evaluate(async () => [
      await window.fourReversedDepth!(false),
      await window.fourReversedDepth!(true),
    ]);
    expect(forward).toMatchObject({
      color: [0, 255, 0, 255],
      nearId: false,
      depth: 1,
      clear: 1,
    });
    expect(reversed).toMatchObject({
      color: [255, 0, 0, 255],
      nearId: true,
      clear: 0,
    });
    const clustered = await page.evaluate(async () => [
      await window.fourMeshletDepthProbe!(false),
      await window.fourMeshletDepthProbe!(true),
    ]);
    expect(clustered[1]).toEqual(clustered[0]);
    const visibility = await page.evaluate(
      async () => await window.fourVisibilityProbe!(true),
    );
    expect(visibility.max).toBeLessThanOrEqual(1);
    expect(visibility.litMax).toBeLessThanOrEqual(2);
    expect(visibility.nonblack).toBeGreaterThan(0);
    expect(Math.abs(reversed.depth - 9.99e-9)).toBeLessThan(1e-13);
    for (const name of [
      "fourDepthFunctions",
      "fourBoundsVisibilityProbe",
      "fourShadowReceiverProbe",
      "fourDepthOfFieldProbe",
      "fourAmbientOcclusionProbe",
    ] as const) {
      const [a, b] = await page.evaluate(
        async (probe) => [
          await window[probe]!("webgpu", false),
          await window[probe]!("webgpu", true),
        ],
        name,
      );
      expect(b, name).toEqual(a);
    }
  });
  test("WebGL reversed depth preserves distant separation, authored comparisons and forward shadows", async ({
    page,
  }, info) => {
    test.skip(info.project.name === "webgpu");
    const active = await page.evaluate(() =>
      window.fourGlDepthPrecision!(false),
    );
    expect(active).toEqual({
      active: true,
      stored: true,
      pixel: [0, 255, 0],
      pickedNear: true,
      unchanged: true,
      restoredTest: true,
      restoredClear: true,
    });
    const fallback = await page.evaluate(() =>
      window.fourGlDepthPrecision!(true),
    );
    expect(fallback).toEqual({
      active: false,
      stored: false,
      pixel: [255, 0, 0],
      pickedNear: false,
      unchanged: true,
      restoredTest: true,
      restoredClear: true,
    });
    const [forward, reversed] = await page.evaluate(async () => [
      await window.fourDepthFunctions!("webgl"),
      await window.fourDepthFunctions!("webgl", true),
    ]);
    expect(reversed).toEqual(forward);
    const [shadowForward, shadowReversed] = await page.evaluate(async () => [
      await window.fourWorldClippingProbe!("webgl", true),
      await window.fourWorldClippingProbe!("webgl", true, true),
    ]);
    const [boundsForward, boundsReversed] = await page.evaluate(async () => [
      await window.fourBoundsVisibilityProbe!("webgl"),
      await window.fourBoundsVisibilityProbe!("webgl", true),
    ]);
    expect(boundsReversed).toEqual(boundsForward);
    expect(shadowReversed.shadows).toEqual(shadowForward.shadows);
    expect(shadowReversed.fullCaster).toEqual(shadowForward.fullCaster);
  });
  test("ID picking honors front, back and double faces across mirrored transforms", async ({
    page,
  }, info) => {
    const ids = await page.evaluate(
      (backend) => window.fourFacePicking!(backend as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    const sides = [true, false, true, false, true, true];
    expect(ids).toEqual([...sides, ...sides, ...sides, ...sides]);
  });
  test("all depth comparisons select matching color and picking IDs at near, equal and far depths", async ({
    page,
  }, info) => {
    const result = await page.evaluate(
      (backend) => window.fourDepthFunctions!(backend as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    for (const [func, expected] of Object.entries({
      default: [1, 1, 0],
      never: [0, 0, 0],
      less: [1, 0, 0],
      equal: [0, 1, 0],
      lequal: [1, 1, 0],
      greater: [0, 0, 1],
      notequal: [1, 0, 1],
      gequal: [0, 1, 1],
      always: [1, 1, 1],
      polygonPull: [1, 1, 0],
      polygonPush: [1, 0, 0],
      slopePull: [1, 1, 0],
      slopePush: [1, 0, 0],
      polygonOff: [1, 0, 0],
    })) {
      expect(result[func], func).toEqual({ color: expected, id: expected });
    }
  });
  for (const grouped of [false, true])
    test(`${grouped ? "group" : "world"} clipping matches depth, picking and shadow silhouettes with union and intersection planes`, async ({
      page,
    }, info) => {
      const r = await page.evaluate(
        ({ backend, grouped }) =>
          window.fourWorldClippingProbe!(backend, grouped),
        {
          backend:
            info.project.name === "webgpu"
              ? ("webgpu" as const)
              : ("webgl" as const),
          grouped,
        },
      );
      const red = [255, 0, 0],
        blue = [0, 0, 255];
      expect(r.union).toEqual([blue, blue, blue, red]);
      expect(r.ids).toEqual([false, false, false, true]);
      expect(r.intersection).toEqual([blue, red, red, red]);
      expect(r.moved).toEqual([blue, blue, red, red]);
      expect(r.shadows[0][0]).toBeGreaterThan(r.shadows[1][0] + 30);
      expect(r.shadows[0][0]).toBeGreaterThan(r.shadows[2][0] + 30);
      if (grouped)
        expect(r.fullCaster[0][0]).toBeLessThan(r.shadows[0][0] - 30);
      expect(r.reset).toEqual([red, red, red, red]);
    });
  test("loaded 3D color LUT preserves HDR, interpolates within its domain, clamps edges and resets", async ({
    page,
  }, info) => {
    const backend = info.project.name === "webgpu" ? "webgpu" : "webgl";
    const r = await page.evaluate(
      (b) => window.fourColorLutProbe!(b as "webgl" | "webgpu"),
      backend,
    );
    const close = (actual: number[], expected: number[]) =>
      expected.forEach((v, i) => expect(actual[i]).toBeCloseTo(v, 2));
    close(r.full, [3, 0.75, 0.25, 0.375]);
    close(r.partial, [1.125, 0.5625, 1.9375, 0.375]);
    close(r.reset, [0.5, 0.5, 2.5, 0.375]);
    close(r.copy, r.reset);
    close(r.clamped, [4, 1, 0, 0.125]);
    close(r.gradedImage, [0.75, 1, 0.25, 0.25]);
  });
  test("FXAA smooths a diagonal edge while preserving flat RGB and center alpha", async ({
    page,
  }, info) => {
    const backend = info.project.name === "webgpu" ? "webgpu" : "webgl";
    const result = await page.evaluate(
      (b) => window.fourFxaaProbe!(b as "webgl" | "webgpu"),
      backend,
    );
    expect(result.intermediate).toBeGreaterThan(15);
    expect(result.flatChanges).toBe(0);
    expect(result.alphaChanges).toBe(0);
    expect(result.reset).toBe(true);
  });

  test("dielectric specular tint and strength respond to direct light and independently transformed RGB/alpha maps", async ({
    page,
  }, info) => {
    const backend = info.project.name === "webgpu" ? "webgpu" : "webgl";
    const r = await page.evaluate(
      (b) => window.fourSpecularProbe!(b as "webgl" | "webgpu"),
      backend,
    );
    expect(r.direct[0]).toBeGreaterThan(10);
    const near = (actual: number[], expected: number[]) => {
      for (let i = 0; i < 3; i++)
        expect(Math.abs(actual[i] - expected[i])).toBeLessThanOrEqual(2);
    };
    near(r.directTint, [r.direct[0] / 2, 0, r.direct[0] / 8]);
    near(r.environment, [32, 0, 8]);
    near(r.mapped, [0, 7, 32]);
    near(r.brightTint, [0, 55, 128]);
    near(r.disabled, [0, 0, 0]);
    near(r.metal, [128, 64, 255]);
    near(r.grazing, [113, 113, 113]);
    near(r.grazingDisabled, [0, 0, 0]);
  });
  test("sheen responds to grazing light, independently transformed color and alpha maps, and environment lighting", async ({
    page,
  }, info) => {
    const r = await page.evaluate(
      (b) => window.fourSheenProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    expect(r.bare).toEqual([0, 0, 0]);
    expect(r.direct[0]).toBeGreaterThan(10);
    expect(r.mapped[0]).toBe(0);
    expect(r.mapped[2]).toBeGreaterThan(10);
    expect(Math.abs(r.mapped[1] - r.mapped[2] * 0.216)).toBeLessThan(2);
    expect(r.smooth[2]).toBeLessThan(r.mapped[2]);
    expect(r.indirect[2]).toBeGreaterThan(5);
  });
  test("closed dielectric volume attenuates world-space paths and independently samples green thickness", async ({
    page,
  }, info) => {
    const r = await page.evaluate(
      (b) => window.fourVolumeProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    const near = (actual: number[], want: number[]) => {
      for (let i = 0; i < 3; i++)
        expect(
          Math.abs(actual[i] - want[i]),
          JSON.stringify(r),
        ).toBeLessThanOrEqual(2);
    };
    near(r.solid, [64, 128, 255]);
    near(r.scaled, [16, 64, 255]);
    near(r.half, [127, 180, 255]);
    near(r.mixed, [64, 90, 128]);
    near(r.thin, [128, 128, 128]);
    near(r.clear, [255, 255, 255]);
  });
  test("rough diffuse reflection matches the EON direct and integrated response", async ({
    page,
  }, info) => {
    const r = await page.evaluate(
      (b) => window.fourDiffuseRoughnessProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    const a = 1 / (1 + 0.5 - 2 / (3 * Math.PI)),
      average = a * (1 + 2 / 3 - 28 / (15 * Math.PI));
    const expected = (direct: boolean) =>
      [0.5, 0.25, 0.125].map((rho) => {
        const multiple = (rho * rho * average) / (1 - rho * (1 - average));
        return Math.round(
          255 *
            (rho * a +
              multiple * (1 - a) * (direct ? (1 - a) / (1 - average) : 1)),
        );
      });
    const mu = 0.5,
      x = 1 - mu;
    const e =
      a *
      (1 +
        x *
          (0.0571085289 +
            x * (0.491881867 + x * (-0.332181442 + x * 0.0714429953))));
    const retro = [0.5, 0.25, 0.125].map((rho) => {
      const multiple = (rho * rho * average) / (1 - rho * (1 - average));
      return Math.round(
        255 *
          mu *
          (rho * a * (1 + (1 - mu * mu) / mu) +
            (multiple * (1 - e) ** 2) / (1 - average)),
      );
    });
    for (const [actual, want] of [
      [r.lambert, [128, 64, 32]],
      [r.rough, expected(true)],
      [r.mapped, expected(true)],
      [r.smooth, r.lambert],
      [r.retro, retro],
      [r.indirect, expected(false)],
    ])
      want.forEach((v, i) =>
        expect(Math.abs(actual[i] - v), JSON.stringify(r)).toBeLessThanOrEqual(
          2,
        ),
      );
  });
  test("diffuse transmission moves diffuse energy to the opposite hemisphere and samples independent tint, weight and thickness maps", async ({
    page,
  }, info) => {
    const r = await page.evaluate(
      (b) => window.fourDiffuseTransmissionProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    const near = (actual: number[], expected: number[]) =>
      expected.forEach((c, i) =>
        expect(Math.abs(actual[i] - c), JSON.stringify(r)).toBeLessThanOrEqual(
          2,
        ),
      );
    near(r.front, [0, 0, 255]);
    near(r.mixedFront, [0, 0, 128]);
    near(r.mixedBack, [128, 0, 0]);
    near(r.back, [255, 0, 0]);
    near(r.mapped, [0, 28, 128]);
    near(r.independentAo, r.mapped);
    near(r.ambientAo, [0, 7, 64]);
    near(r.blocked, [0, 0, 0]);
    near(r.attenuated, [64, 128, 255]);
    near(r.scaled, [16, 64, 255]);
    near(r.metallic, [0, 0, 0]);
    near(r.environment, [255, 0, 0]);
  });
  test("matcap follows the view basis, inverse-transpose surface normals and authored texture color spaces", async ({
    page,
  }, info) => {
    const r = await page.evaluate(
      (b) => window.fourMatcapProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    expect(r.angled[0]).toBeGreaterThan(220);
    expect(r.angled[1]).toBeCloseTo(128, -1);
    expect(r.angled.slice(2)).toEqual([128, 255]);
    expect(r.rolled[0]).toBeCloseTo(128, -1);
    expect(r.rolled[1]).toBeLessThan(35);
    expect(r.scaled[0]).toBeGreaterThan(150);
    expect(r.scaled[0]).toBeLessThan(185);
    expect(r.right[0]).toBeGreaterThan(r.left[0] + 30);
    expect(r.orthoRight[0]).toBeGreaterThan(r.orthoLeft[0] + 20);
    expect(r.tinted.slice(0, 3)).toEqual([29, 29, 28]);
  });
  test("physical transmission refracts the opaque scene with a red map and wavelength-dependent dispersion", async ({
    page,
  }, info) => {
    const result = await page.evaluate(
      (b) => window.fourTransmissionProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    expect(result.restoredEdge).toEqual(result.neutralEdge);
    expect(result.chromaticEdge.filter((_, i) => i % 4 === 1)).toEqual(
      result.neutralEdge.filter((_, i) => i % 4 === 1),
    );
    const fringe = (row: number[]) =>
      Math.max(
        ...row.filter((_, i) => i % 4 === 0).map((r, i) => row[4 * i + 2] - r),
      );
    expect(fringe(result.neutralEdge)).toBe(0);
    expect(fringe(result.chromaticEdge)).toBeGreaterThan(35);
    expect(result.blurred[0]).toBeGreaterThan(20);
    expect(result.blurred[2]).toBeGreaterThan(80);
    expect(result.foreground).toEqual([0, 0, 255]);
    expect(result.green[1]).toBeGreaterThan(240);
    expect(result.green[0]).toBe(0);
    expect(result.red[0]).toBeGreaterThan(240);
    expect(result.red[1]).toBe(0);
    // IOR 1 has zero F0. The orthographic ray sees N·V = 0.6 everywhere.
    expect(result.thin).toEqual([0, 0, Math.round(255 * (1 - 0.4 ** 5))]);
    expect(result.thick[0]).toBeGreaterThan(200);
    expect(result.thick[2]).toBe(0);
    expect(result.blocked).toEqual([0, 0, 0]);
  });
  test("authored signed tangent frames orient base and clearcoat normals", async ({
    page,
  }, info) => {
    const r = await page.evaluate(
      (b) => window.fourNormalFramesProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    expect(r.constantHeight).toBe(r.flatHeight);
    expect(r.ascending).toBeLessThan(r.flatHeight - 5);
    expect(r.descending).toBeGreaterThan(r.flatHeight + 5);
    expect(r.morphRest).toBe(r.authored);
    expect(r.morphTurned).toBe(r.turned);
    expect(r.morphHalf).toBeGreaterThan(r.morphTurned);
    expect(r.morphHalf).toBeLessThan(r.morphRest);
    expect(r.morphMoved).toBe(0);
    expect([r.morphHit, r.movedHit]).toEqual([true, false]);
    expect([r.nativeSkinRest, r.nativeSkinMoved]).toEqual([r.morphTurned, 0]);
    expect([r.nativeRestHit, r.nativeMovedHit]).toEqual([true, false]);
    expect(Math.abs(r.authored - r.derivative)).toBeLessThanOrEqual(2);
    expect(r.authored).toBeGreaterThan(r.turned + 10);
    expect(r.mirrored).toBeGreaterThan(r.flipped + 15);
    expect(r.coatMirrored).toBeGreaterThan(r.coatFlipped + 10);
    expect(Math.abs(r.coatDerivative - r.coatAuthored)).toBeLessThanOrEqual(2);
  });
  test("anisotropy rotates directional GGX highlights with mapped tangent vectors", async ({
    page,
  }, info) => {
    const result = await page.evaluate(
      (b) => window.fourAnisotropyProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    expect(result.horizontal[0]).toBeGreaterThan(result.vertical[0] + 10);
    expect(result.environmentAlong).not.toEqual(result.environmentAcross);
    expect(result.mappedIsotropic).toEqual(result.bare);
    expect(result.positiveHanded[0]).toBeGreaterThan(
      result.negativeHanded[0] + 10,
    );
    expect(result.convertedRotation).toEqual(result.positiveHanded);
    expect(result.authoredVertical).toEqual(result.vertical);
    expect(result.authoredHorizontal).toEqual(result.horizontal);
    expect(
      Math.abs(result.mappedVertical[0] - result.vertical[0]),
    ).toBeLessThanOrEqual(2);
    expect(
      Math.abs(result.mappedHorizontal[0] - result.horizontal[0]),
    ).toBeLessThanOrEqual(2);
  });
  test("iridescence shifts reflected color with independently mapped film thickness and strength", async ({
    page,
  }, info) => {
    const backend = info.project.name === "webgpu" ? "webgpu" : "webgl";
    const result = await page.evaluate(
      (b) => window.fourIridescenceProbe!(b as "webgl" | "webgpu"),
      backend,
    );
    expect(result.zero).toEqual(result.bare);
    expect(result.zeroThickness).toEqual(result.bare);
    expect(result.blendedThin).toEqual(result.thin);
    expect(result.combined).toEqual(result.thin);
    for (const [actual, expected] of [
      [result.thin, [57, 38, 17]],
      [result.thick, [61, 18, 49]],
    ])
      actual.forEach((channel, i) =>
        expect(Math.abs(channel - expected[i])).toBeLessThanOrEqual(2),
      );
    expect(result.mappedThin).toEqual(result.thin);
    expect(result.mappedThick).toEqual(result.thick);
    expect(result.thin).not.toEqual(result.thick);
    expect(Math.max(...result.thin) - Math.min(...result.thin)).toBeGreaterThan(
      4,
    );
    expect(result.lit).not.toEqual(result.neutral);
  });
  test("clearcoat adds a roughness-dependent highlight to a black substrate", async ({
    page,
  }, info) => {
    const backend = info.project.name === "webgpu" ? "webgpu" : "webgl";
    const result = await page.evaluate(
      (b) => window.fourClearcoatProbe!(b as "webgl" | "webgpu"),
      backend,
    );
    expect(result.bare).toBe(0);
    expect(result.shiny).toBeGreaterThan(50);
    expect(result.noWeight).toBe(0);
    expect(result.mapped).toBeGreaterThan(50);
    expect(result.tilted).toBeLessThan(result.mapped / 8);
    expect(Math.abs(result.otherNormalUv - result.mapped)).toBeLessThanOrEqual(
      2,
    );
    expect(Math.abs(result.flat - result.mapped)).toBeLessThanOrEqual(1);
    expect(result.environmentFlat).toBeGreaterThan(5);
    expect(result.environmentTilted).toBeGreaterThan(
      result.environmentFlat + 10,
    );
    expect(result.rough).toBeGreaterThan(0);
    expect(result.rough).toBeLessThan(result.shiny);
    expect(result.reset).toBe(0);
  });
  test("persistent heterogeneous batches draw once per camera and sort independently", async ({
    page,
  }, info) => {
    const r = await page.evaluate(
      (b) => window.fourBatchedMeshProbe!(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    expect(r.sorted.draws).toBe(2);
    expect(r.sorted.triangles).toBe(6);
    expect(r.sorted.samples[0][2], JSON.stringify(r)).toBeGreaterThan(
      r.sorted.samples[0][0] + 20,
    );
    expect(r.sorted.samples[1][0], JSON.stringify(r)).toBeGreaterThan(
      r.sorted.samples[1][2] + 20,
    );
    for (const row of [r.hidden, r.moved])
      for (const p of row.samples) {
        expect(p[0]).toBeGreaterThan(90);
        expect(p[2]).toBe(0);
      }
    expect(r.tinted.triangles).toBe(4);
    expect(r.tinted.samples).toEqual([
      [0, 255, 0],
      [0, 255, 0],
    ]);
    expect(r.ranged.triangles).toBe(2);
    for (const p of r.ranged.samples) {
      expect(p[0]).toBe(0);
      expect(p[2]).toBeGreaterThan(90);
    }
  });
  test("Khronos glTF instance draws agree with the individual cubes", async ({
    page,
  }, info) => {
    const bytes = Array.from(
      await readFile(
        new URL(
          "../../fixtures/gltf/instancing/SimpleInstancing.glb",
          import.meta.url,
        ),
      ),
    );
    const result = await page.evaluate(
      ({ bytes, backend }) => window.fourInstancedGltfProbe!(backend, bytes),
      {
        bytes,
        backend:
          info.project.name === "webgpu"
            ? ("webgpu" as const)
            : ("webgl" as const),
      },
    );
    expect(result.individual).toBe(125);
    expect(result.batched).toBe(1);
    expect(result.visible).toBeGreaterThan(100);
    expect(result.mismatches).toBe(0);
  });
  test("meshopt geometry and quaternion-filtered animation render through the native scene", async ({
    page,
  }, info) => {
    const bytes = Array.from(
      await readFile(
        new URL("../../fixtures/gltf/meshopt/khr-cube.glb", import.meta.url),
      ),
    );
    const [before, after] = await page.evaluate(
      ({ bytes, backend }) =>
        window.fourMeshoptGltfProbe!(backend as "webgl" | "webgpu", bytes),
      { bytes, backend: info.project.name === "webgpu" ? "webgpu" : "webgl" },
    );
    expect(before).toBe(1024);
    expect(after).toBeGreaterThan(1380);
    expect(after).toBeLessThan(1500);
  });
  test("quantized glTF positions render at their transformed world bounds", async ({
    page,
  }, info) => {
    const bytes = Array.from(
      await readFile(
        new URL(
          "../../fixtures/gltf/quantized/interleaved.glb",
          import.meta.url,
        ),
      ),
    );
    const result = await page.evaluate(
      ({ bytes, backend }) =>
        window.fourQuantizedGltfProbe!(backend as "webgl" | "webgpu", bytes),
      { bytes, backend: info.project.name === "webgpu" ? "webgpu" : "webgl" },
    );
    expect(result.count).toBeGreaterThan(480);
    expect(result.count).toBeLessThan(545);
    expect(result.left).toBeGreaterThanOrEqual(15);
    expect(result.right).toBeLessThanOrEqual(48);
  });
  test("COLLADA skin and morph changes reach native GPU geometry", async ({
    page,
  }, info) => {
    const xml = await readFile(
      new URL(
        "../../../packages/fourjs/tests/fixtures/collada/posed-triangle.dae",
        import.meta.url,
      ),
      "utf8",
    );
    const [rest, moved, morphed] = await page.evaluate(
      ({ backend, xml }) =>
        window.fourColladaSkinProbe!(backend as "webgl" | "webgpu", xml),
      { backend: info.project.name === "webgpu" ? "webgpu" : "webgl", xml },
    );
    expect(rest.count).toBeGreaterThan(55);
    expect(rest.count).toBeLessThan(75);
    expect(rest.left).toBe(0);
    expect(moved.count).toBe(rest.count);
    expect(moved.left).toBe(16);
    expect(morphed.count).toBeGreaterThan(235);
    expect(morphed.count).toBeLessThan(275);
    expect(morphed.left).toBe(16);
  });
  test("an OpenUSD binary package renders and picks the animated skin", async ({
    page,
  }, info) => {
    const backend = info.project.name === "webgpu" ? "webgpu" : "webgl";
    const bytes = Array.from(
      await readFile(
        new URL(
          "../../../packages/fourjs/tests/fixtures/usd/rig.usdz",
          import.meta.url,
        ),
      ),
    );
    const [rest, moved] = await page.evaluate(
      ({ backend, bytes }) =>
        window.fourUsdSceneProbe!(backend as "webgl" | "webgpu", bytes),
      { backend, bytes },
    );
    expect(rest.green).toBeGreaterThan(140);
    expect(moved.green).toBeGreaterThan(rest.green * 1.7);
    expect([rest.low, rest.high, moved.low, moved.high]).toEqual([
      true,
      false,
      false,
      true,
    ]);
  });
  test("COLLADA native cameras and lights project and illuminate the instanced mesh", async ({
    page,
  }, info) => {
    const xml = await readFile(
      new URL(
        "../../../packages/fourjs/tests/fixtures/collada/cameras-lights.dae",
        import.meta.url,
      ),
      "utf8",
    );
    const value = await page.evaluate(
      ({ backend, xml }) => window.fourColladaOpticsProbe!(backend, xml),
      {
        backend:
          info.project.name === "webgpu"
            ? ("webgpu" as const)
            : ("webgl" as const),
        xml,
      },
    );
    expect(value.dark.center).toEqual([0, 0, 0]);
    expect(value.sun.center[0]).toBeGreaterThan(30);
    expect(value.sun.center[1]).toBe(0);
    expect(value.ambient.center[1]).toBeGreaterThan(20);
    expect(value.both.center[1]).toBeGreaterThan(value.ambient.center[1]);
    expect(value.point.center[2]).toBeGreaterThan(20);
    expect(value.spot.center[2]).toBeGreaterThan(20);
    expect(value.sun.lit).toBe(24 * 24);
    expect(value.perspective.lit).toBeLessThan(value.sun.lit);
    expect(value.perspective.lit).toBeGreaterThan(300);
    expect(value.offscreen.lit).toBe(0);
  });
  test("glTF PBR skin renders and picks the animated GLB elbow", async ({
    page,
  }, info) => {
    const backend = info.project.name === "webgpu" ? "webgpu" : "webgl";
    const bytes = Array.from(
      await readFile(
        new URL("../../fixtures/gltf/skinned-column.glb", import.meta.url),
      ),
    );
    const result = await page.evaluate(
      ({ backend, bytes }) =>
        window.fourSkinnedGltfProbe!(backend as "webgl" | "webgpu", bytes),
      { backend, bytes },
    );
    expect(result.bind.all).toBeGreaterThan(100);
    expect(result.bind.right).toBe(0);
    expect(result.bent.right).toBeGreaterThan(20);
    expect(result.bind.picks).toEqual([true, false]);
    expect(result.bent.picks).toEqual([false, true]);
  });

  test("glTF missing normals shade each indexed face as in r187", async ({
    page,
  }, info) => {
    const rows = await page.evaluate(
      (b) => window.fourGltfFlatNormalProbe!(b),
      info.project.name,
    );
    for (const [a, b, x, y] of rows) {
      expect(Math.abs(a - x)).toBeLessThan(8);
      expect(Math.abs(b - y)).toBeLessThan(8);
    }
    expect(rows[0][0] - rows[0][1]).toBeGreaterThan(35);
    expect(Math.abs(rows[1][2] - rows[1][3])).toBeLessThan(8);
  });

  test("glTF points and lines match r187 unlit color without lighting the shared triangle", async ({
    page,
  }, info) => {
    const result = await page.evaluate(
      (backend) => window.fourGltfBasicPrimitiveProbe!(backend),
      info.project.name,
    );
    expect(result[0]).toEqual([3, 3]);
    expect(result[1][0]).toBeGreaterThan(1);
    expect(result[1][1]).toBe(result[1][0]);
    expect(result[2]).toEqual([0, 0]);
  });

  test("one-pixel indexed points draw and pick only their vertices", async ({
    page,
  }, info) => {
    const backend = info.project.name === "webgpu" ? "webgpu" : "webgl";
    const result = await page.evaluate(
      (b) => window.fourPointListProbe!(b as "webgl" | "webgpu"),
      backend,
    );
    expect(result).toEqual({
      lit: 3,
      drawCalls: 1,
      instances: 1,
      triangles: 0,
      hit: true,
      empty: true,
    });
  });

  test("desktop stereo renders opposite foreground parallax in adjacent viewports", async ({
    page,
  }, info) => {
    const backend = info.project.name === "webgpu" ? "webgpu" : "webgl";
    expect(
      await page.evaluate(
        (b) => window.fourStereoCameraProbe!(b as "webgl" | "webgpu"),
        backend,
      ),
    ).toEqual({
      eyes: [
        { count: 4, center: 20 },
        { count: 4, center: 12 },
      ],
      separate: 1,
      shared: 2,
      samePixels: true,
    });
  });

  test("RFC 0009 refresh then CanvasTexture upload preserves target pixels", async ({
    page,
  }, info) => {
    const backend = info.project.name === "webgpu" ? "webgpu" : "webgl";
    const resultBytes = await page.evaluate(
      async (b) => window.fourReadbackProbe!(b as "webgl" | "webgpu"),
      backend,
    );
    const expected = Array.from({ length: 16 * 16 * 4 }, (_, i) =>
      i % 4 === 0 || i % 4 === 3 ? 255 : 0,
    );
    expect(resultBytes.snapshot).toEqual(expected);
    expect(resultBytes.sampled).toEqual(expected);
    expect(resultBytes.wrapped).toEqual([0, 0, 255, 255]);
  });
  test("bloom spreads HDR scene light and retains local alpha", async ({
    page,
  }, info) => {
    const result = await page.evaluate(
      (b) => window.fourBloomProbe!(b),
      info.project.name === "webgpu" ? ("webgpu" as const) : ("webgl" as const),
    );
    const expected = [
      4 + (4 * 36) / 256,
      (4 * 24) / 256,
      (4 * 24) / 256,
      (4 * 16) / 256,
      0,
    ];
    for (let i = 0; i < expected.length; i++) {
      expect(result.bloom[i][0]).toBeCloseTo(expected[i], 2);
      expect(result.bloom[i].slice(1)).toEqual([0, 0, i === 0 ? 1 : 0.5]);
      expect(result.below[i][0]).toBeCloseTo(i === 0 ? 4 : 0, 2);
    }
  });

  test("world-unit wide lines match r187 solid caps and dash gaps at two perspective distances and viewport sizes", async ({
    page,
  }, info) => {
    const results = await page.evaluate(
      (b) => window.fourWorldLinesProbe!(b),
      info.project.name === "webgpu" ? ("webgpu" as const) : ("webgl" as const),
    );
    for (const { ink, mismatch } of results) {
      expect(ink).toBeGreaterThan(50);
      // A dash boundary can lie on pixel centers and cover one extra raster column.
      expect(mismatch).toBeLessThanOrEqual(8);
    }
  });
  test("wide lines retain their pixel width at different depths", async ({
    page,
  }, info) => {
    const thickness = await page.evaluate(
      (b) => window.fourWideLinesProbe!(b),
      info.project.name === "webgpu" ? ("webgpu" as const) : ("webgl" as const),
    );
    expect(thickness).toEqual([8, 8]);
  });
  test("HDR scene values survive storage and selectable output tone mapping", async ({
    page,
  }, info) => {
    const result = await page.evaluate(
      (b) => window.fourHdrOutputProbe!(b),
      info.project.name === "webgpu" ? ("webgpu" as const) : ("webgl" as const),
    );
    expect(result.peaks[0]).toBeGreaterThan(1.8);
    expect(result.peaks[1]).toBe(1);
    for (const sample of result.comparisons) {
      for (let k = 0; k < 4; k++)
        expect(
          Math.abs(sample.actual[k] - sample.expected[k]),
          JSON.stringify(sample),
        ).toBeLessThanOrEqual(1);
    }
    expect(result.floating).toBe(true);
    expect(result.stored).toEqual([4, 1, 0.25, 1]);
    expect(result.exrPixel).toEqual(result.stored);
    expect(result.capturedFormat).toBe(97);
    expect(result.capturedPixel).toEqual([0x4400, 0x3c00, 0x3400, 0x3c00]);
    expect(result.transparent).toEqual([0, 0, 0, 128]);
    const srgb = (x: number) =>
      Math.round(
        255 *
          Math.min(
            1,
            x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055,
          ),
      );
    for (const [key, exposure] of [
      ["neutral", 0.5],
      ["neutralDark", 0.0625],
    ] as const) {
      const rgb = result.stored.slice(0, 3).map((v) => v * exposure);
      const low = Math.min(...rgb);
      const adjusted = rgb.map(
        (v) => v - (low < 0.08 ? low - 6.25 * low * low : 0.04),
      );
      const peak = Math.max(...adjusted),
        d = 1 - 0.76;
      const newPeak = 1 - (d * d) / (peak + d - 0.76);
      const g = 1 - 1 / (0.15 * (peak - newPeak) + 1);
      for (let c = 0; c < 3; c++) {
        const expected =
          peak < 0.76
            ? adjusted[c]
            : ((adjusted[c] * newPeak) / peak) * (1 - g) + newPeak * g;
        expect(Math.abs(result[key][c] - srgb(expected))).toBeLessThanOrEqual(
          1,
        );
      }
      expect(result[key][3]).toBe(255);
    }
    for (const [key, map] of [
      ["reinhard", (x: number) => x / (1 + x)],
      [
        "aces",
        (x: number) => (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14),
      ],
      [
        "cineon",
        (value: number) => {
          const x = Math.max(0, value - 0.004);
          return ((x * (6.2 * x + 0.5)) / (x * (6.2 * x + 1.7) + 0.06)) ** 2.2;
        },
      ],
      ["linear", (x: number) => x * 0.25],
      ["defaults", (x: number) => x * 2],
    ] as const) {
      const expected = [2, 0.5, 0.125].map((x) => srgb(map(x)));
      for (let c = 0; c < 3; c++)
        expect(Math.abs(result[key][c] - expected[c])).toBeLessThanOrEqual(1);
      expect(result[key][3]).toBe(255);
    }
  });

  test("unlit half alpha blends only on explicitly transparent meshes", async ({
    page,
  }, info) => {
    const pixels = await page.evaluate(
      (b) => window.fourUnlitBlendProbe!(b),
      info.project.name === "webgpu" ? ("webgpu" as const) : ("webgl" as const),
    );
    expect(pixels.opaque).toEqual([255, 0, 0, 128]);
    expect(pixels.restored).toEqual(pixels.opaque);
    for (const [i, expected] of [84, 167, 211, 175].entries())
      expect(Math.abs(pixels.materialX[i] - expected)).toBeLessThanOrEqual(2);
    for (const [i, expected] of [255, 0, 128, 255].entries())
      expect(Math.abs(pixels.premultiplied[i] - expected)).toBeLessThanOrEqual(
        1,
      );
    for (const [i, expected] of [128, 0, 128, 191].entries())
      expect(Math.abs(pixels.blended[i] - expected)).toBeLessThanOrEqual(1);
  });
  test("WebXR samples each real depth texture layer and renders both compositor views", async ({
    page,
  }, info) => {
    test.skip(info.project.name === "webgpu", "WebXR base layers use WebGL");
    for (const mode of ["base", "texture", "texture-array"] as const)
      expect(
        await page.evaluate((m) => window.fourXrFramebufferProbe!(m), mode),
      ).toEqual([
        [255, 0, 0, 255],
        [0, 255, 0, 255],
        [0, 0, 0, 0],
        [64, 0, 0, 255],
        [128, 0, 0, 255],
        ...(mode === "texture-array"
          ? [
              [32, 0, 0, 255],
              [64, 0, 0, 255],
              [96, 0, 0, 255],
              ...[0, 32, 64, 96, 128, 159].map((g) => [128, g, 0, 255]),
              [0, 255, 0, 255],
              [255, 0, 0, 255],
            ]
          : []),
      ]);
  });

  test("WebXR multiview shares geometry submissions across compatible compositor layers", async ({
    page,
  }, info) => {
    test.skip(info.project.name === "webgpu", "OVR_multiview2 uses WebGL");
    for (const order of ["forward", "reversed"] as const) {
      const [left, right, canvas, [draws, maxViews]] = await page.evaluate(
        (o) => window.fourXrFramebufferProbe!("texture-array", o),
        order,
      );
      expect([left, right, canvas]).toEqual([
        [255, 0, 0, 255],
        [0, 255, 0, 255],
        [0, 0, 0, 0],
      ]);
      expect(draws).toBe(order === "forward" && maxViews >= 2 ? 2 : 4);
    }
  });

  test("indexed point clouds share textured pixel footprints with picking", async ({
    page,
  }, info) => {
    const backend = info.project.name === "webgpu" ? "webgpu" : "webgl";
    const rows = await page.evaluate(
      (b) => window.fourPointCloud!(b as "webgl" | "webgpu"),
      backend,
    );
    for (const [i, row] of rows.entries()) {
      const expected = Array.from({ length: 32 }, (_, x) =>
        x >= 8 && x < (i === 0 ? 12 : 16)
          ? [255, 0, 0, 1]
          : x >= 24 && x < 28
            ? [0, 255, 0, 1]
            : [0, 0, 0, 0],
      );
      expect(row).toEqual(expected);
    }
  });
  test("alpha cutouts preserve colour, depth, picking and shadow silhouettes", async ({
    page,
  }, info) => {
    const backend = info.project.name === "webgpu" ? "webgpu" : "webgl";
    const cutoff = await page.evaluate(
      (b) => window.fourAlphaCutoffProbe!(b as "webgl" | "webgpu"),
      backend,
    );
    expect(cutoff.overridden).toEqual([
      [0, 255, 0, 255],
      [0, 255, 0, 255],
    ]);
    expect(cutoff.protectedFront).toEqual([
      [0, 255, 0, 255],
      [255, 0, 0, 255],
    ]);
    expect(cutoff.overridePickedFront).toBe(true);
    expect(cutoff.restored).toEqual(cutoff.masked);
    expect(cutoff.shadow[0][0]).toBeGreaterThan(160);
    expect(cutoff.shadow[1][0]).toBeLessThan(50);
    expect(cutoff.mirroredShadow[0][0]).toBeLessThan(50);
    expect(cutoff.mirroredShadow[1][0]).toBeGreaterThan(160);
    expect(cutoff.secondary).toEqual(cutoff.mirrored);
    expect(cutoff.separateSlots[0][0]).toBeCloseTo(64, 0);
    expect(cutoff.secondaryEmission[0][0]).toBeCloseTo(192, 0);
    expect(cutoff.separateSlots[1]).toEqual(cutoff.secondary[1]);
    expect(cutoff.secondaryShadow).toEqual(cutoff.mirroredShadow);
    expect(cutoff.sheared).toEqual(cutoff.masked);
    expect(cutoff.mirroredPicks).toEqual([true, true]);
    expect(cutoff.mirrored).toEqual([cutoff.masked[1], cutoff.masked[0]]);
    expect(cutoff.vertexOnly[0]).toEqual([0, 0, 255, 255]);
    expect(cutoff.vertexOnly[1][1]).toBeGreaterThan(220);
    expect(cutoff.vertexOnly[1][0]).toBe(0);
    expect(cutoff.combined).toEqual([
      [0, 0, 255, 255],
      [0, 0, 255, 255],
    ]);
    expect(cutoff.transformed).toEqual(cutoff.vertexOnly);
    expect(cutoff.transformedPick).toEqual([true, true]);
    expect(cutoff.vertexPick).toEqual([true, true]);
    expect(cutoff.combinedPick).toEqual([true, false]);
    expect(cutoff.vertexShadow[0][0]).toBeGreaterThan(160);
    expect(cutoff.vertexShadow[1][0]).toBeLessThan(50);
    expect(cutoff.picked).toEqual([true, true]);
    expect(cutoff.masked).toEqual([
      [0, 0, 255, 255],
      [255, 0, 0, 255],
    ]);
    expect(cutoff.zero).toEqual([
      [255, 0, 0, 255],
      [255, 0, 0, 255],
    ]);
    expect(cutoff.disabled[0][3]).toBeCloseTo(32, 0);
    expect(cutoff.disabled[1][3]).toBeCloseTo(128, 0);
  });
  test("seeded forest placement renders the r187 foreground", async ({
    page,
  }, info) => {
    const result = await page.evaluate(
      (gpu) => window.fourGeneratedForest!(gpu ? "webgpu" : "webgl"),
      info.project.name === "webgpu",
    );
    expect(result.visible).toBeGreaterThan(40);
    expect(result.different).toBeLessThanOrEqual(2);
  });
  test("eroded terrain renders the r187 ridge silhouette", async ({
    page,
  }, info) => {
    const result = await page.evaluate(
      (gpu) => window.fourGeneratedForest!(gpu ? "webgpu" : "webgl", true),
      info.project.name === "webgpu",
    );
    expect(result.visible).toBeGreaterThan(40);
    expect(result.different).toBeLessThanOrEqual(2);
  });
  test("assembled city renders the detailed r187 skyline and streets", async ({
    page,
  }, info) => {
    const result = await page.evaluate(
      (gpu) => window.fourCityProxy!(gpu ? "webgpu" : "webgl", "scene"),
      info.project.name === "webgpu",
    );
    expect(result.visible).toBeGreaterThan(300);
    expect(result.different).toBeLessThanOrEqual(2);
  });
  test("detailed taxi renders the r187 vehicle silhouette", async ({
    page,
  }, info) => {
    const result = await page.evaluate(
      (gpu) => window.fourCityProxy!(gpu ? "webgpu" : "webgl", true),
      info.project.name === "webgpu",
    );
    expect(result.visible).toBeGreaterThan(200);
    expect(result.different).toBeLessThanOrEqual(2);
  });
  test("seeded city proxy renders the r187 street skyline", async ({
    page,
  }, info) => {
    const result = await page.evaluate(
      (gpu) => window.fourCityProxy!(gpu ? "webgpu" : "webgl"),
      info.project.name === "webgpu",
    );
    expect(result.visible).toBeGreaterThan(200);
    expect(result.different).toBeLessThanOrEqual(2);
  });
}
