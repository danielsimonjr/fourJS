/**
 * §82 compute on a real adapter (WP-R1.8, 2026-08-29) — the dispatch the R-1
 * plan's probe demonstrated, run through the backend's own kernel: storage
 * buffers, a compute pipeline, `dispatchWorkgroups`, and an exact readback.
 *
 * The claim the fake-device suite cannot make: that
 * `PARTICLE_INTEGRATOR_SHADER_SOURCE` satisfies a real WGSL front end and
 * that the kernel *computes* — one semi-implicit Euler step lands the exact
 * f32 values `@fourjs/particles`' closed form predicts (`v += g·dt`, then
 * `p += v·dt`), the read-only params binding validates against
 * `var<storage, read>`, and the `count` guard leaves the lane past it
 * untouched. Exact equality, deliberately: the chosen inputs are all exact
 * in binary f32, so the discrete step has one right answer and a threshold
 * would only blur it (compute-with-storage-buffers is probe-verified to run
 * headless under SwiftShader — R-1 plan §2.2 — so this spec skips only where
 * every WebGPU spec skips).
 *
 * Mechanics follow the sibling specs' recorded decisions verbatim: imported
 * WGSL, a string page program, a served page, self-skip without an adapter.
 *
 * **Measured on the first run (2026-08-29, SwiftShader — the WP-R1.9 gate,
 * this spec's first execution since WP-R1.8 committed it):** the §36
 * integrator's one semi-implicit-Euler step read back **exactly** (bit
 * equality on every lane), and the count guard left the untouched lane
 * untouched.
 */

import {
  COMPUTE_ENTRY_POINT,
  PARTICLE_INTEGRATOR_SHADER_SOURCE,
  PARTICLE_SIMULATION_PARAMS_FLOATS,
  particleIntegratorWorkgroups,
} from "@fourjs/render-webgpu";
import { expect, test } from "@playwright/test";
import { loadProbe } from "../fixtures/cube-background-check.js";

/** Restates `PORT` in `playwright.config.ts` — the site whose origin is borrowed. */
const PORT = 4173;

/** Integrated particles; a third lane sits past `count` as the guard's probe. */
const COUNT = 2;

interface ComputeResult {
  readonly adapter: boolean;
  readonly error: string | null;
  readonly positions: number[];
  readonly velocities: number[];
}

/**
 * The page-side program: three particles' lanes, two integrated under
 * gravity `(0, -2, 0)` at `dt = 0.5`, read back exactly.
 */
const PAGE_SCRIPT = `async (options) => {
  const { shader, entryPoint, workgroups } = options;
  if (navigator.gpu === undefined) return { adapter: false };
  const adapter = await navigator.gpu.requestAdapter();
  if (adapter === null) return { adapter: false };
  const device = await adapter.requestDevice();

  const storage = (floats) => {
    const buffer = device.createBuffer({
      size: floats.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    device.queue.writeBuffer(buffer, 0, floats);
    return buffer;
  };
  // deltaSeconds 0.5, count 2, pad, pad, gravity (0, -2, 0, 0) in the header
  // lanes the writer packs; the block is sized from the exported constant
  // (wave 6 widened it to carry the §27 field stack and the depth-collide
  // header), never hand-counted, so this spec cannot drift from the kernel.
  const paramFloats = new Float32Array(options.paramsFloats);
  paramFloats.set([0.5, 2, 0, 0, 0, -2, 0, 0]);
  const params = storage(paramFloats);
  const positions = storage(new Float32Array([0, 0, 0, 10, 20, 30, 7, 7, 7]));
  const velocities = storage(new Float32Array([1, 0, 0, 0, 0, 0, 5, 5, 5]));

  // The backend's compute layout for pattern "rww" (wgpu-compute.ts):
  // read-only params, read-write positions and velocities, COMPUTE-visible.
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "read-only-storage" } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "storage" } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "storage" } },
    ],
  });

  device.pushErrorScope("validation");
  const module = device.createShaderModule({ code: shader });
  const pipeline = device.createComputePipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    compute: { module, entryPoint },
  });
  const bindGroup = device.createBindGroup({
    layout,
    entries: [
      { binding: 0, resource: { buffer: params } },
      { binding: 1, resource: { buffer: positions } },
      { binding: 2, resource: { buffer: velocities } },
    ],
  });

  const readable = (byteLength) =>
    device.createBuffer({
      size: byteLength,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
  const positionsOut = readable(36);
  const velocitiesOut = readable(36);

  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bindGroup);
  pass.dispatchWorkgroups(workgroups[0], workgroups[1], workgroups[2]);
  pass.end();
  encoder.copyBufferToBuffer(positions, 0, positionsOut, 0, 36);
  encoder.copyBufferToBuffer(velocities, 0, velocitiesOut, 0, 36);
  device.queue.submit([encoder.finish()]);
  const error = await device.popErrorScope();

  await positionsOut.mapAsync(GPUMapMode.READ);
  const outPositions = Array.from(new Float32Array(positionsOut.getMappedRange().slice(0)));
  positionsOut.unmap();
  await velocitiesOut.mapAsync(GPUMapMode.READ);
  const outVelocities = Array.from(new Float32Array(velocitiesOut.getMappedRange().slice(0)));
  velocitiesOut.unmap();

  return {
    adapter: true,
    error: error === null ? null : String(error.message),
    positions: outPositions,
    velocities: outVelocities,
  };
}`;

/** Runs the page program with `options` — the sibling specs' wrapped-call gotcha. */
async function inPage<T>(
  page: import("@playwright/test").Page,
  program: string,
  options: unknown,
): Promise<T> {
  return await page.evaluate(`(${program})(${JSON.stringify(options)})`);
}

test.describe("WebGPU compute, on a real adapter (§82, WP-R1.8)", () => {
  test("dispatches the §36 integrator and reads back the exact step", async ({
    page,
  }) => {
    await page.goto(`http://localhost:${String(PORT)}/`);
    const result = await inPage<ComputeResult>(page, PAGE_SCRIPT, {
      // The real kernel, imported rather than retyped.
      shader: PARTICLE_INTEGRATOR_SHADER_SOURCE,
      entryPoint: COMPUTE_ENTRY_POINT,
      workgroups: particleIntegratorWorkgroups(COUNT),
      paramsFloats: PARTICLE_SIMULATION_PARAMS_FLOATS,
    });
    test.skip(
      !result.adapter,
      "no WebGPU adapter — is --enable-unsafe-webgpu still set?",
    );

    // A validation error names the mistake — a mis-typed binding, an illegal
    // kernel — with far more signal than nine wrong floats.
    expect(result.error).toBeNull();

    // Semi-implicit Euler, dt = 0.5, g = (0, -2, 0), exact in f32:
    //   particle 0: v (1,0,0) → (1,-1,0);   p (0,0,0)    → (0.5,-0.5,0)
    //   particle 1: v (0,0,0) → (0,-1,0);   p (10,20,30) → (10,19.5,30)
    // The third lane sits past `count` and must come back untouched — the
    // guard, observed rather than trusted.
    expect(result.velocities).toEqual([1, -1, 0, 0, -1, 0, 5, 5, 5]);
    expect(result.positions).toEqual([0.5, -0.5, 0, 10, 19.5, 30, 7, 7, 7]);
  });
});

for (const batch of [false, true]) {
  const mode = batch ? "one batch" : "separate submissions";
  test(`reads a GPU-produced three-dimensional dispatch grid in ${mode} like r187`, async ({
    page,
  }) => {
    await loadProbe(
      page,
      "indirect-compute-page.mjs",
      "[data-indirect-compute='ready']",
    );
    const frames = await page.evaluate(
      (batched) =>
        (
          window as unknown as {
            indirectComputeProbe(
              batched: boolean,
            ): Promise<
              { grid: number[]; native: number[]; reference: number[] }[]
            >;
          }
        ).indirectComputeProbe(batched),
      batch,
    );
    expect(frames).toHaveLength(5);
    const expected = new Array<number>(16).fill(0);
    for (const { grid, native, reference } of frames) {
      for (let z = 0; z < grid[2]; z++)
        for (let y = 0; y < grid[1]; y++)
          for (let x = 0; x < grid[0]; x++) expected[x + 4 * y + 8 * z]++;
      expect(reference).toEqual(expected);
      expect(native).toEqual(reference);
    }
  });
}

test("writes, loads and samples storage images and volumes like r187", async ({
  page,
}) => {
  await loadProbe(
    page,
    "storage-image-page.mjs",
    "[data-storage-image='ready']",
  );
  const rows = await page.evaluate(() =>
    (
      window as unknown as {
        storageImageProbe(): Promise<
          {
            depth: number;
            mipLevel: number;
            untouchedBase: boolean;
            actual: number[];
            expected: number[];
            direct: number[];
            pixel: number[];
          }[]
        >;
      }
    ).storageImageProbe(),
  );
  expect(rows.map((r) => [r.depth, r.mipLevel])).toEqual([
    [1, 0],
    [1, 1],
    [2, 0],
    [2, 1],
    [3, 1], // Three array layers, including the last layer at mip one.
  ]);
  for (const {
    depth,
    actual,
    expected,
    direct,
    pixel,
    untouchedBase,
  } of rows) {
    expect(untouchedBase).toBe(true);
    const pattern = Array.from({ length: 15 * depth }, (_, i) => [
      i + 1,
      (Math.floor(i / 5) % 3) * 31,
      Math.floor(i / 15) * 103,
      255,
    ]).flat();
    expect(expected).toEqual(pattern);
    expect(actual).toEqual(expected);
    expect(direct).toEqual(expected);
    expect(pixel).toEqual(expected.slice(-4));
  }
});

test("shares updated unsigned storage texels across lanes with a texture barrier like r187", async ({
  page,
}) => {
  await loadProbe(
    page,
    "storage-image-page.mjs",
    "[data-storage-image='ready']",
  );
  const { results: rows, byteFormats } = await page.evaluate(() =>
    (
      window as unknown as {
        storageIntegerProbe(): Promise<{
          results: {
            actual: number[];
            expected: number[];
            neighbors: number[];
          }[];
          byteFormats: number[][];
        }>;
      }
    ).storageIntegerProbe(),
  );
  expect(byteFormats).toEqual([
    [255, 128, 1, 0],
    [128, 255, 0, 127],
  ]);
  expect(rows).toHaveLength(3);
  let previous = Array<number>(6).fill(0);
  for (const { actual, expected, neighbors } of rows) {
    previous = previous.map((n, i) => (Math.imul(n, 3) + 0x81000001 + i) >>> 0);
    expect(actual).toEqual(previous);
    expect(expected).toEqual(
      previous.map((_, i) => previous[Math.floor(i / 3) * 3 + ((i + 1) % 3)]),
    );
    expect(neighbors).toEqual(expected);
  }
});

test("bounds counted invocations and flattens their global IDs like r187", async ({
  page,
}) => {
  await loadProbe(
    page,
    "counted-compute-page.mjs",
    "[data-counted-compute='ready']",
  );
  const results = await page.evaluate(() =>
    (
      window as unknown as {
        countedComputeProbe(): Promise<
          {
            count: number;
            capacity: number;
            beforeFirstDispatch: number[];
            initializations: number[];
            nativeMismatch: number;
            referenceMismatch: number;
          }[]
        >;
      }
    ).countedComputeProbe(),
  );
  expect(results.map((row) => row.count)).toEqual([
    0, 1, 19, 3, 32, 9, 65538, 65535, 0,
  ]);
  for (const row of results.slice(0, 6))
    expect(row.beforeFirstDispatch).toEqual([1, 1]);
  for (const row of results.slice(6))
    expect(row.beforeFirstDispatch).toEqual([0, 0]);
  for (const row of results) {
    expect(row.initializations).toEqual([1, 1]);
    expect(row.referenceMismatch, JSON.stringify(row)).toBe(-1);
    expect(row.nativeMismatch, JSON.stringify(row)).toBe(-1);
  }
});

test("compares optional subgroup arithmetic, votes, shuffles and quad operations with r187", async ({
  page,
}, testInfo) => {
  await loadProbe(
    page,
    "compute-subgroups-page.mjs",
    "[data-compute-subgroups='ready']",
  );
  const result = await page.evaluate(() =>
    (
      window as unknown as {
        computeSubgroupProbe(): Promise<{
          has: boolean;
          refHas: boolean;
          words?: number;
          sameWidth?: boolean;
          failures?: unknown[];
        }>;
      }
    ).computeSubgroupProbe(),
  );
  expect(result.has).toBe(result.refHas);
  test.skip(!result.has, "WebGPU adapter does not provide subgroups.");
  expect(result.words).toBe(256 * 30);
  if (!result.sameWidth)
    testInfo.annotations.push({
      type: "r187 comparison not run",
      description:
        "The adapter's subgroup width differs from the recorded one. Only the CPU oracle checked these words.",
    });
  expect(result.failures).toEqual([]);
});

test("compares workgroup-local subgroup ordinals with r187 on supporting adapters", async ({
  page,
}) => {
  await loadProbe(
    page,
    "compute-subgroup-index-page.mjs",
    "[data-compute-subgroup-index='ready']",
  );
  const result = await page.evaluate(() =>
    (
      window as unknown as {
        computeSubgroupIndexProbe(): Promise<{
          has: boolean;
          refHas: boolean;
          groups?: number;
          groupSize?: number;
          columns?: number;
          native?: number[];
          reference?: number[];
        }>;
      }
    ).computeSubgroupIndexProbe(),
  );
  expect(result.has).toBe(result.refHas);
  test.skip(
    !result.has,
    "Workgroup subgroup ordinals require device subgroups and the subgroup_id WGSL language feature.",
  );
  const groups = 2,
    groupSize = 256,
    columns = 5;
  expect([result.groups, result.groupSize, result.columns]).toEqual([
    groups,
    groupSize,
    columns,
  ]);
  for (const words of [result.native!, result.reference!])
    expect(words).toHaveLength(groups * groupSize * columns);
  function membership(words: number[], group: number, reference: boolean) {
    const ordinals = new Map<number, number[]>();
    const anchors = new Map<number, number[]>();
    const add = (map: Map<number, number[]>, key: number, local: number) => {
      const members = map.get(key);
      if (members) members.push(local);
      else map.set(key, [local]);
    };
    const start = group * groupSize * columns;
    const width = words[start + 2];
    expect([4, 8, 16, 32, 64, 128]).toContain(width);
    const pairs = new Set<number>();
    const totals = new Set<number>();
    const invalidRows: number[] = [];
    const elected = new Map<number, number>();
    for (let local = 0; local < groupSize; local++) {
      const i = start + local * columns;
      const [id, lane, size, anchor, check] = words.slice(i, i + columns);
      if (size !== width || lane >= width || (reference && check > 1))
        invalidRows.push(local);
      add(ordinals, id, local);
      add(anchors, anchor, local);
      pairs.add(id * width + lane);
      if (reference) {
        elected.set(id, (elected.get(id) ?? 0) + check);
      } else totals.add(check);
    }
    expect(invalidRows).toEqual([]);
    expect(pairs.size).toBe(groupSize);
    const ids = [...ordinals.keys()].sort((a, b) => a - b);
    expect(ids).toEqual(Array.from({ length: ids.length }, (_, i) => i));
    expect(ids.length).toBeGreaterThan(1);
    if (reference) expect([...elected.values()]).toEqual(ids.map(() => 1));
    else expect([...totals]).toEqual([ids.length]);

    // An independent broadcast identifies the members of each subgroup without using its ordinal.
    for (const [anchor, members] of anchors) expect(members).toContain(anchor);
    const sortedMembers = (map: Map<number, number[]>) =>
      [...map.values()].sort((a, b) => a[0] - b[0]);
    expect(sortedMembers(ordinals)).toEqual(sortedMembers(anchors));
    return {
      width,
      counts: ids.map((id) => ordinals.get(id)!.length).sort((a, b) => a - b),
    };
  }
  for (let group = 0; group < groups; group++) {
    const a = membership(result.native!, group, false),
      b = membership(result.reference!, group, true);
    // Compilers can choose different subgroup widths or leave lanes inactive.
    // When both dispatches fill every subgroup, their ordinal population sizes are comparable.
    if (
      a.width === b.width &&
      a.counts.every((n) => n === a.width) &&
      b.counts.every((n) => n === b.width)
    )
      expect(a.counts).toEqual(b.counts);
  }
});

test("synchronizes workgroup data and signed and unsigned storage atomics like r187", async ({
  page,
}) => {
  await loadProbe(
    page,
    "compute-atomics-page.mjs",
    "[data-compute-atomics='ready']",
  );
  const reports = await page.evaluate(() =>
    (
      window as unknown as { computeAtomicsProbe(): Promise<unknown[]> }
    ).computeAtomicsProbe(),
  );
  expect(reports).toEqual(
    [false, true].map((signed) => ({
      signed,
      words: 480,
      mismatch: -1,
      values: [],
    })),
  );
});

test("precompiles compute pipelines with progress before dispatch like r187", async ({
  page,
}) => {
  await loadProbe(
    page,
    "prepare-compute-page.mjs",
    "[data-prepare-compute='ready']",
  );
  const value = await page.evaluate(() =>
    (
      window as unknown as {
        prepareComputeProbe(): Promise<{
          frames: { native: number[]; ref: number[] }[];
          events: number[][];
          refEvents: number[][];
          rejected: boolean;
        }>;
      }
    ).prepareComputeProbe(),
  );
  const initial = [7, 11, 23, 31],
    after = initial.map((n) => (n + 3) * 2 + 3);
  expect(value.frames).toEqual(
    [initial, after, after, after.map((n) => n * 2)].map((row) => ({
      native: row,
      ref: row,
    })),
  );
  expect(value.events).toEqual([
    [1, 3],
    [2, 3],
    [3, 3],
    [1, 3],
    [2, 3],
    [3, 3],
  ]);
  expect(value.refEvents).toEqual(value.events);
  expect(value.rejected).toBe(true);
});

test("reads GPU-written byte ranges into reusable destinations like r187", async ({
  page,
}) => {
  await loadProbe(
    page,
    "compute-readback-page.mjs",
    "[data-compute-readback='ready']",
  );
  const frames = await page.evaluate(() =>
    (
      window as unknown as { computeReadbackProbe(): Promise<unknown[]> }
    ).computeReadbackProbe(),
  );
  const expected = [1, 2].map((frame) => {
    const row = Array.from(
      { length: 12 },
      (_, i) => (0xfffffff0 + 17 * i + frame * (3 * i + 1)) >>> 0,
    );
    const suffix = row.slice(8);
    const target = [...row.slice(1, 4), 0xdecafbad, 0xdecafbad, 0xdecafbad];
    const mapped = frame === 1 ? row.slice(2, 8) : row.slice(10);
    const values = {
      full: row,
      suffix,
      target,
      targetIdentity: true,
      mapped,
      mappedIdentity: true,
      busy: "rejected",
      released: true,
      detached: 0,
    };
    return { actual: values, expected: values };
  });
  expect(frames).toEqual(expected);
});
