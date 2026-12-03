import { fileURLToPath } from "node:url";
import { build } from "vite";
import { test, expect } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
export function registerTextureInspectorTest() {
  test("renderer memory inspector follows allocated, reused and released GPU resources like r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "inspector-backend-memory-page.mjs",
      "[data-backend-memory='ready']",
    );
    type Snapshot = {
      geometries: number;
      textures: number;
      renderTargets: number;
      targetColorBytes: number;
    };
    type Result = {
      beforeInit: Snapshot;
      disposed: Snapshot;
      floatTargets: boolean;
      rows: {
        label: string;
        native: Snapshot;
        dom: string[][];
        ref: {
          geometries: number;
          textures: number;
          targets: number;
          textureBytes: number;
        };
      }[];
      nativePixel: number[];
      threePixel: number[];
      nativeMsPixel: number[];
      threeMsPixel: number[];
      preparedAfterDisposal: boolean;
    };
    const result = await page.evaluate(
      async (gpu) =>
        (
          window as unknown as { backendMemory(gpu: boolean): Promise<Result> }
        ).backendMemory(gpu),
      info.project.name === "webgpu",
    );
    const zero = {
      geometries: 0,
      textures: 0,
      renderTargets: 0,
      targetColorBytes: 0,
    };
    expect(result.beforeInit).toEqual(zero);
    expect(result.disposed).toEqual(zero);
    expect(result.preparedAfterDisposal).toBe(false);
    for (const pixel of [
      result.nativePixel,
      result.threePixel,
      result.nativeMsPixel,
      result.threeMsPixel,
    ])
      expect(pixel).toEqual([255, 0, 0, 255]);
    // Native geometry, sampled texture, target, and color-byte counts; r187 texture count and bytes.
    const expected = [
      ["described", 0, 0, 0, 0, 0, 0],
      ["upload", 0, 1, 0, 0, 1, 32],
      ["reuse texture", 0, 1, 0, 0, 1, 32],
      ["dispose description", 0, 1, 0, 0, 0, 0],
      ["release texture", 0, 0, 0, 0, 0, 0],
      ["allocate target", 0, 0, 1, 32, 1, 32],
      ["allocate geometry", 1, 0, 1, 32, 1, 32],
      ["shared geometry", 1, 0, 1, 32, 1, 32],
      ["resize target", 1, 0, 1, 128, 1, 128],
      ["release target", 1, 0, 0, 0, 0, 0],
      ["multisample target", 1, 0, 1, 160, 1, 32],
      ...(result.floatTargets
        ? [["additional half-float target", 1, 0, 2, 224, 2, 96] as const]
        : []),
    ] as const;
    expect(result.rows).toEqual(
      expected.map(
        ([
          label,
          geometries,
          textures,
          renderTargets,
          targetColorBytes,
          refTextures,
          textureBytes,
        ]) => ({
          label,
          native: { geometries, textures, renderTargets, targetColorBytes },
          dom: [
            [String(geometries), "—"],
            [String(textures), "—"],
            [String(renderTargets), targetColorBytes + " Bytes"],
          ],
          ref: {
            geometries,
            textures: refTextures,
            targets: renderTargets,
            textureBytes,
          },
        }),
      ),
    );
  });
  test("inspector reports program counts and buffer and texture bytes that match an independent sum and r187's record", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "inspector-backend-memory-page.mjs",
      "[data-backend-memory-counts='ready']",
    );
    type Backend = {
      programs: number;
      buffers: number;
      bufferBytes: number;
      textures: number;
      textureBytes: number;
      targets: number;
      targetColorBytes: number;
      totalBytes: number;
    };
    type Counts = {
      rows: {
        label: string;
        native: Backend;
        dom: string[][];
        ref: {
          programs: number;
          attributeBytes: number;
          indexAttributeBytes: number;
          textureBytes: number;
          renderTargets: number;
        };
      }[];
      geometryBytes: number;
      targetBytes: number;
    };
    const result = await page.evaluate(
      async (gpu) =>
        (
          window as unknown as {
            backendMemoryCounts(gpu: boolean): Promise<Counts>;
          }
        ).backendMemoryCounts(gpu),
      info.project.name === "webgpu",
    );
    // The triangle's position stream: three vertices, three floats each, four
    // bytes per float. Both sides must bill exactly these 36 bytes.
    expect(result.geometryBytes).toBe(36);
    // A 4x4 RGBA8 target at four samples: colour per sample, plus the
    // single-sampled resolve image the descriptor's own byteLength reports.
    expect(result.targetBytes).toBe(320);
    const [baseline, ...rows] = result.rows;
    expect(baseline.native).toEqual({
      programs: 0,
      buffers: 0,
      bufferBytes: 0,
      textures: 0,
      textureBytes: 0,
      targets: 0,
      targetColorBytes: 0,
      totalBytes: 0,
    });
    // Independent expectations, written as literals rather than read back from
    // either engine: distinct compiled variants, the one shared 36-byte
    // geometry, sampled texture bytes at four bytes per texel, and the one
    // 4x4 four-sample target (320 bytes) while it is retained.
    const expected = [
      ["one program, one buffer", 1, 0, 0, 0],
      ["shared material", 1, 0, 0, 0],
      ["4x4 texture", 2, 1, 64, 0],
      ["8x8 texture", 2, 1, 256, 0],
      ["4x4 multisample target", 2, 1, 256, 320],
      ["released target", 2, 1, 256, 0],
    ] as const;
    expect(rows.map((row) => row.label)).toEqual(
      expected.map(([label]) => label),
    );
    for (const [
      i,
      [label, programs, textures, textureBytes, targetBytes],
    ] of expected.entries()) {
      const row = rows[i];
      expect(row.label).toBe(label);
      expect(row.native.programs).toBe(programs);
      expect(row.native.textures).toBe(textures);
      expect(row.native.textureBytes).toBe(textureBytes + targetBytes);
      expect(row.native.targets).toBe(targetBytes === 0 ? 0 : 1);
      expect(row.native.targetColorBytes).toBe(targetBytes);
      // The buffer row is always the one shared geometry, and the panel's
      // three backend rows are the same integers the sample returned.
      expect(row.native.buffers).toBe(1);
      expect(row.native.bufferBytes).toBe(36);
      expect(row.native.totalBytes).toBe(36 + textureBytes + targetBytes);
      expect(row.dom).toEqual([
        [String(programs), "\u2014"],
        ["1", "36 Bytes"],
        [String(textures), String(textureBytes + targetBytes) + " Bytes"],
      ]);
      // r187 bills a vertex stage and a fragment stage per surface variant, so
      // its record grows by twice the variants this scene added — derived from
      // the description, not copied from the reading.
      expect(row.ref.programs - baseline.ref.programs).toBe(2 * programs);
      // It bills each uploaded attribute stream: one 36-byte position stream,
      // shared by every draw, so the delta from the baseline draw is 36.
      expect(row.ref.attributeBytes - baseline.ref.attributeBytes).toBe(36);
      expect(row.ref.indexAttributeBytes).toBe(0);
      // Its texture total bills each sampled texture and each target colour
      // texture at one sample, with no resolve image, so the delta is the
      // sampled bytes plus a 4x4 RGBA8 colour texture whenever a target lives.
      expect(row.ref.textureBytes - baseline.ref.textureBytes).toBe(
        textureBytes + (targetBytes === 0 ? 0 : 64),
      );
      expect(row.ref.renderTargets - baseline.ref.renderTargets).toBe(
        row.native.targets,
      );
    }
    // A 4x4 RGBA8 texture is 64 bytes, not 256: four bytes per texel.
    expect(rows[2].native.textureBytes).toBe(4 * 4 * 4);
    // Resizing 4x4 to 8x8 changes the total by exactly that difference.
    expect(rows[3].native.textureBytes - rows[2].native.textureBytes).toBe(
      8 * 8 * 4 - 4 * 4 * 4,
    );
    // The multisample target costs four colour samples plus one resolve.
    expect(
      rows[4].native.targetColorBytes - rows[3].native.targetColorBytes,
    ).toBe(320);
    // Releasing it removes both the bytes and the count.
    expect(rows[5].native.totalBytes).toBe(rows[3].native.totalBytes);
  });
  test("texture inspector previews match the r187 Viewer quad and update from live render targets", async ({
    page,
  }, testInfo) => {
    const webgpu = testInfo.project.name === "webgpu";
    await page.route("http://localhost/inspector", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<section id="native"></section>',
      }),
    );
    await page.goto("http://localhost/inspector");
    if (webgpu)
      test.skip(
        !(await page.evaluate(
          async () => !!(await navigator.gpu?.requestAdapter()),
        )),
        "No WebGPU adapter",
      );
    const bundle = await build({
      logLevel: "error",
      build: {
        write: false,
        minify: false,
        lib: {
          entry: fileURLToPath(
            new URL("./inspector-textures.mjs", import.meta.url),
          ),
          formats: ["iife"],
          name: "textureInspectorFixture",
        },
      },
    });
    const result = Array.isArray(bundle) ? bundle[0] : bundle;
    if (!("output" in result)) throw Error("Missing texture inspector fixture");

    for (const chunk of result.output)
      if (chunk.type === "chunk")
        await page.addScriptTag({ content: chunk.code });
    const pixels = () =>
      page.evaluate(() =>
        (
          window as unknown as { textureInspection: { pixels: () => number[] } }
        ).textureInspection.pixels(),
      );
    const [reference, firstPass] = await page.evaluate(async (backend) => {
      const api = window as unknown as {
        startTextureInspector: (useGpu: boolean) => Promise<void>;
        textureInspection: { reference: number[]; firstPass: unknown };
      };
      await api.startTextureInspector(backend);
      return [
        api.textureInspection.reference,
        api.textureInspection.firstPass,
      ] as const;
    }, webgpu);
    expect(firstPass).toEqual({
      method: "render",
      drawCalls: 1,
      instances: 1,
      triangles: 2,
    });
    const operations = await page.evaluate(
      () =>
        (
          window as unknown as {
            textureInspection: {
              operations: { method: string; depth: number }[];
            };
          }
        ).textureInspection.operations,
    );
    expect(operations.filter((op) => op.method === "render")).toHaveLength(1);
    expect(operations).toContainEqual({ method: "renderEffect", depth: 0 });
    if (!webgpu)
      expect(
        operations.some((op) => op.method.startsWith("draw") && op.depth > 0),
      ).toBe(true);
    const original = await pixels();
    expect(
      Math.max(...original.map((v, i) => Math.abs(v - reference[i]))),
    ).toBeLessThanOrEqual(2);
    expect(original[3]).toBe(0);
    expect(original[4 * (8 * 16 + 8) + 3]).toBe(255);
    await page
      .getByRole("combobox", { name: "Texture", exact: true })
      .selectOption("Scene / Color");
    await expect(page.locator("output")).toHaveText("3 × 3");
    expect((await pixels()).slice(0, 4)).toEqual([0, 255, 0, 255]);
    await page.evaluate(() =>
      (
        window as unknown as {
          textureInspection: { change: () => Promise<void> };
        }
      ).textureInspection.change(),
    );
    expect((await pixels()).slice(0, 4)).toEqual([0, 0, 255, 255]);
    await page.evaluate(() =>
      (
        window as unknown as {
          textureInspection: { remove: () => Promise<void> };
        }
      ).textureInspection.remove(),
    );
    expect(await pixels()).toEqual(original);
    const frames = await page.evaluate(() =>
      (
        window as unknown as {
          textureInspection: {
            graphFrames(): Promise<{ actual: number[]; expected: number[] }[]>;
          };
        }
      ).textureInspection.graphFrames(),
    );
    expect(frames).toHaveLength(2);
    expect(frames[0].actual).not.toEqual(frames[1].actual);
    for (const { actual, expected } of frames) {
      expect(actual[3]).toBe(255);
      expect(Math.abs(actual[0] - actual[15 * 4])).toBeGreaterThan(140);
      expect(
        Math.max(...actual.map((v, i) => Math.abs(v - expected[i]))),
      ).toBeLessThanOrEqual(2);
    }
    type Frame = { format: string; actual: number[]; expected: number[] };
    const { integers, layers, expressions, volumes, faces } =
      await page.evaluate(() =>
        (
          window as unknown as {
            textureInspection: {
              inspectorDataFrames(): Promise<{
                integers: Frame[];
                expressions: {
                  name: string;
                  actual: number[];
                  expected: number[];
                  owner: number[];
                  ownerExpected: number[];
                  unchanged: boolean;
                }[];
                layers: (Frame & { step: string })[];
                volumes: (Frame & { step: string })[];
                faces: { face: number; actual: number[]; expected: number[] }[];
              }>;
            };
          }
        ).textureInspection.inspectorDataFrames(),
      );
    const colors = [
      [0, 255, 0, 255],
      [255, 0, 255, 255],
      [255, 0, 255, 255],
      [0, 255, 255, 255],
      [0, 0, 0, 255],
      [255, 255, 255, 255],
    ];
    expect(integers.map(({ format }) => format)).toEqual([
      "rgba8sint",
      "rgba8sint",
      "rgba8uint",
      "rgba8uint",
      ...(webgpu ? ["r32uint", "r32uint"] : []),
    ]);
    for (const [i, { actual, expected }] of integers.entries()) {
      expect(actual).toHaveLength(16 * 16 * 4);
      expect(actual).toEqual(expected);
      expect(actual.slice(0, 4)).toEqual([0, 0, 0, 0]);
      const left = 4 * (8 * 16 + 4);
      const right = 4 * (8 * 16 + 12);
      expect(actual.slice(left, left + 4)).toEqual(colors[i]);
      expect(actual.slice(right, right + 4)).toEqual(colors[i ^ 1]);
    }
    expect(layers.map(({ format, step }) => [format, step])).toEqual([
      ["rgba8unorm", "initial"],
      ["rgba8unorm", "layer 2"],
      ["rgba8unorm", "layer 1"],
      ["rgba8unorm", "edited"],
      ["r8unorm", "initial"],
      ["r8unorm", "layer 2"],
      ["r8unorm", "layer 1"],
      ["r8unorm", "edited"],
      ["r8unorm", "2D"],
    ]);
    const leftColors = [
      [255, 0, 0],
      [0, 255, 255],
      [0, 0, 255],
      [255, 255, 255],
      [0, 0, 0],
      [255, 255, 255],
      [137, 137, 137],
      [255, 255, 255],
      [137, 137, 137],
    ];
    for (const [index, { actual, expected }] of layers.entries()) {
      expect(actual).toHaveLength(16 * 16 * 4);
      expect(expected).toHaveLength(actual.length);
      expect(
        Math.max(...actual.map((v, i) => Math.abs(v - expected[i]))),
      ).toBeLessThanOrEqual(2);
      expect(actual.slice(0, 4)).toEqual([0, 0, 0, 0]);
      const left = 4 * (8 * 16 + 4);
      expect(actual[left + 3]).toBe(255);
      for (const [channel, value] of leftColors[index].entries())
        expect(Math.abs(actual[left + channel] - value)).toBeLessThanOrEqual(2);
    }
    expect(volumes.map((row) => [row.format, row.step])).toEqual(
      ["rgba8unorm", "r8unorm"].flatMap((format) =>
        ["front", "back", "middle", "edited"].map((step) => [format, step]),
      ),
    );
    const centers = [
      [255, 0, 0],
      [0, 0, 255],
      [0, 255, 0],
      [255, 0, 255],
      [0, 0, 0],
      [255, 255, 255],
      [188, 188, 188],
      [137, 137, 137],
    ];
    for (const [i, { actual, expected }] of volumes.entries()) {
      expect(actual).toHaveLength(16 * 16 * 4);
      expect(expected).toHaveLength(actual.length);
      expect(
        Math.max(...actual.map((x, j) => Math.abs(x - expected[j]))),
      ).toBeLessThanOrEqual(2);
      const center = (8 * 16 + 8) * 4;
      expect(actual[center + 3]).toBe(255);
      for (const [channel, value] of centers[i].entries())
        expect(Math.abs(actual[center + channel] - value)).toBeLessThanOrEqual(
          2,
        );
    }
    expect(faces.map((row) => row.face)).toEqual([0, 1, 2, 3, 4, 5]);
    const faceColors = new Set<string>();
    for (const { actual, expected } of faces) {
      expect(actual).toHaveLength(16 * 16 * 4);
      expect(expected).toHaveLength(actual.length);
      expect(
        Math.max(...actual.map((v, i) => Math.abs(v - expected[i]))),
      ).toBeLessThanOrEqual(2);
      const quadrants = [
        [4, 4],
        [12, 4],
        [4, 12],
        [12, 12],
      ].map(([x, y]) =>
        actual.slice((16 * y + x) * 4, (16 * y + x) * 4 + 4).join(","),
      );
      expect(new Set(quadrants).size).toBe(4);
      faceColors.add(quadrants[0]);
    }
    expect(faceColors.size).toBe(6);
    expect(expressions.map(({ name }) => name)).toEqual([
      "Signal / Raw",
      "Signal / Raw",
      "Signal / Mapped",
      "Signal / Mapped",
    ]);
    for (const [i, row] of expressions.entries()) {
      expect(row.unchanged).toBe(true);
      expect(row.actual).toHaveLength(16 * 16 * 4);
      expect(row.expected).toHaveLength(row.actual.length);
      expect(
        Math.max(...row.actual.map((v, j) => Math.abs(v - row.expected[j]))),
      ).toBeLessThanOrEqual(2);
      expect(row.owner).toHaveLength(row.actual.length);
      expect(row.owner).toEqual(row.ownerExpected);
      if (i > 1) expect(row.owner).toEqual(expressions[i - 2].owner);
      const pixel = 4 * (8 * 16 + 8);
      const r = (8.5 / 16) * (i % 2 === 0 ? 0.5 : 0.75),
        g = i % 2 === 0 ? 0.25 : 0.5;
      const linear = i < 2 ? [r, g, 0.25] : [g / 2, r / 2, 0.125];
      for (const [j, channel] of linear.entries()) {
        const encoded = 255 * (1.055 * channel ** (1 / 2.4) - 0.055);
        expect(Math.abs(row.actual[pixel + j] - encoded)).toBeLessThanOrEqual(
          2,
        );
      }
    }
    const timings = await page.evaluate(() =>
      (
        window as unknown as {
          textureInspection: {
            timingSamples(): {
              actual: string[][];
              expected: string[][];
              graph: number[];
              refGraph: number[];
            }[];
          };
        }
      ).textureInspection.timingSamples(),
    );
    for (const row of timings) {
      expect(row.actual).toEqual(row.expected);
      expect(row.graph).toEqual(row.refGraph);
    }
    expect(timings[0].actual).toEqual([
      ["10.00", "20.00", "30.00"],
      ["5.00", "9.00", "14.00"],
      ["2.00", "9.00", "11.00"],
    ]);
    const memory = await page.evaluate(() =>
      (
        window as unknown as {
          textureInspection: {
            memorySamples(): { actual: number[]; expected: number[] }[];
          };
        }
      ).textureInspection.memorySamples(),
    );
    for (const { actual, expected } of memory) expect(actual).toEqual(expected);
    expect(memory.map((s) => s.actual)).toEqual([
      [0, 0, 0],
      [1, 32, 32],
      [2, 288, 288],
      [1, 256, 256],
      [0, 0, 0],
    ]);
    const displays = await page.evaluate(() =>
      (
        window as unknown as {
          textureInspection: {
            displayFrames(): Promise<
              { actual: number[]; expected: number[] }[]
            >;
          };
        }
      ).textureInspection.displayFrames(),
    );
    expect(
      displays.map(
        ({ actual }) =>
          actual.filter((value, i) => i % 4 === 3 && value > 0).length,
      ),
    ).toEqual([128, 192, 256]);
    for (const { actual, expected } of displays)
      expect(
        Math.max(...actual.map((v, i) => Math.abs(v - expected[i]))),
      ).toBeLessThanOrEqual(2);
    await page.evaluate(() =>
      (
        window as unknown as { textureInspection: { dispose: () => void } }
      ).textureInspection.dispose(),
    );
    await expect(page.locator("#native canvas")).toHaveCount(0);
  });
}
