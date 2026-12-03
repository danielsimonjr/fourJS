import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  BUILTIN_GRIDS,
  BUILTIN_SHAPES,
  COMPUTE_NODE_COUNTS,
  NON_DIVIDING_COUNTS,
  SUBGROUP_VALUES,
  builtinGridLaneCount,
} from "./shader-compute-dispatch-expected.mjs";

/** One `ComputeBuiltinNode` row: the localId readback on both engines. */
export interface DispatchBuiltinRow {
  /** `"grid"` for the multi-workgroup rows; absent for the triples rows. */
  readonly row?: string;
  readonly shape: readonly number[];
  readonly grid?: readonly number[];
  readonly count: number;
  readonly builtinName: string;
  readonly nativeBuiltinName: string;
  readonly shader: string;
  readonly parameter: string;
  readonly nativeWorkgroups: readonly number[];
  readonly nativeWorkgroupSize: readonly number[];
  readonly referenceWorkgroupSize: readonly number[];
  readonly actual: readonly number[];
  readonly reference: readonly number[];
  readonly expected: readonly number[];
}

/** One `ComputeNode` row: the stored size, the derived grid and the words. */
export interface DispatchComputeNodeRow {
  /** `"count-bounded"` for the non-dividing rows; absent for the counted rows. */
  readonly row?: string;
  readonly count: number;
  readonly scale: number;
  readonly offset: number;
  readonly shader: string;
  readonly directive: string;
  readonly nativeWorkgroups: readonly number[];
  readonly nativeWorkgroupSize: readonly number[];
  readonly referenceWorkgroupSize: readonly number[];
  readonly actual: readonly number[];
  readonly reference: readonly number[];
  readonly expected: readonly number[];
}

/** One subgroup row: the reduced word on both engines. */
export interface DispatchSubgroupRow {
  readonly a: number;
  readonly b: number;
  readonly shader: string;
  readonly method: string;
  readonly error: string | null;
  readonly actual: readonly number[];
  readonly reference: readonly number[];
  readonly expected: readonly number[];
}

/** The probe's full report. */
export interface DispatchReport {
  readonly builtins: readonly DispatchBuiltinRow[];
  readonly computeNodes: readonly DispatchComputeNodeRow[];
  readonly subgroups: {
    readonly native: boolean;
    readonly reference: boolean;
    readonly rows: readonly DispatchSubgroupRow[];
  };
}

/**
 * Compares r187's three compute-dispatch classes with the fourJS emitters on
 * the `webgpu` project. Every row is checked three ways — the r187 words are
 * the CPU words, the fourJS words are the CPU words, and the two agree — and
 * the fourJS kernel text is asserted to carry the emitted statements, since a
 * dispatch without the builtin parameter could only compile by accident.
 *
 * The "off the clear colour" check here is "off the buffer's initial
 * contents": every buffer starts at zeros and no expected row is all zeros,
 * so a dispatch that silently did nothing fails instead of matching.
 */
export function registerShaderComputeDispatchTest(): void {
  test("r187 ComputeBuiltinNode reads the per-workgroup localId the native emitter declares", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "shader-compute-dispatch-page.mjs",
      "[data-shader-compute-dispatch=ready]",
    );
    const report = await page.evaluate(() =>
      (
        window as unknown as {
          shaderComputeDispatchProbe(): Promise<DispatchReport>;
        }
      ).shaderComputeDispatchProbe(),
    );
    const rows = report.builtins;
    // The triples rows are the first two; the multi-workgroup rows follow.
    const triples = rows.filter((row) => row.row !== "grid");
    expect(triples.map((row) => row.shape.join("x") + "@" + row.count)).toEqual(
      BUILTIN_SHAPES.map(({ shape, count }) => shape.join("x") + "@" + count),
    );
    for (const row of triples) {
      const label = `localId ${row.shape.join("x")}@${row.count}`;
      // The credited class is on both sides of the comparison, not a string key.
      expect(row.builtinName, `${label} r187 class`).toBe("localId");
      expect(row.nativeBuiltinName, `${label} native class`).toBe("localId");
      expect(row.parameter, `${label} parameter`).toBe(
        "@builtin(local_invocation_id) localId: vec3<u32>",
      );
      expect(row.referenceWorkgroupSize, `${label} r187 size`).toEqual(
        row.shape,
      );
      expect(row.nativeWorkgroupSize, `${label} native size`).toEqual(
        row.shape,
      );
      expect(row.nativeWorkgroups, `${label} native grid`).toEqual([1, 1, 1]);
      expect(row.reference, `${label} r187`).toEqual(row.expected);
      expect(row.actual, `${label} fourJS`).toEqual(row.expected);
      expect(row.actual, `${label} pair`).toEqual(row.reference);
      // A dispatch that did nothing would read back the allocation's zeros.
      expect(
        row.expected.some((word) => word !== 0),
        `${label} varies`,
      ).toBe(true);
      // The kernel really declares and reads the builtin, per component.
      expect(row.shader, `${label} emission`).toContain(row.parameter);
      for (const fragment of [
        "out[lane * 3u] = localId.x;",
        "out[lane * 3u + 1u] = localId.y;",
        "out[lane * 3u + 2u] = localId.z;",
      ])
        expect(row.shader, `${label} component`).toContain(fragment);
    }
    // The shapes produce different component series: a row cannot pass by
    // ignoring its shape.
    expect(triples[0].expected, "shape rows differ").not.toEqual(
      triples[1].expected,
    );
  });

  test("r187 ComputeNode stores its size unpadded and dispatches its count like the native class", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "shader-compute-dispatch-page.mjs",
      "[data-shader-compute-dispatch=ready]",
    );
    const report = await page.evaluate(() =>
      (
        window as unknown as {
          shaderComputeDispatchProbe(): Promise<DispatchReport>;
        }
      ).shaderComputeDispatchProbe(),
    );
    const rows = report.computeNodes.filter(
      (row) => row.row !== "count-bounded",
    );
    expect(rows.map((row) => row.count)).toEqual(
      COMPUTE_NODE_COUNTS.map((entry) => entry.count),
    );
    for (const row of rows) {
      const label = `compute ${row.count}`;
      // The class does not pad: the size set in the constructor is the size
      // both instances carry into the dispatch.
      expect(row.nativeWorkgroupSize, `${label} native size`).toEqual([
        8, 1, 1,
      ]);
      expect(row.referenceWorkgroupSize, `${label} r187 size`).toEqual([
        8, 1, 1,
      ]);
      // The derived grid is the documented ceil(count / lanes) rule, computed
      // here independently of the helper.
      expect(row.nativeWorkgroups, `${label} native grid`).toEqual([
        Math.ceil(row.count / 8),
        1,
        1,
      ]);
      expect(row.directive, `${label} header`).toBe(
        "@compute @workgroup_size( 8, 1, 1 )",
      );
      expect(row.reference, `${label} r187`).toEqual(row.expected);
      expect(row.actual, `${label} fourJS`).toEqual(row.expected);
      expect(row.actual, `${label} pair`).toEqual(row.reference);
      expect(
        row.expected.some((word) => word !== 0),
        `${label} varies`,
      ).toBe(true);
      expect(row.shader, `${label} emission`).toContain(row.directive);
      expect(row.shader, `${label} body`).toContain(
        `out[globalId.x] = localId.x${row.scale === 1 ? "" : ` * ${row.scale}u + ${row.offset}u`};`,
      );
    }
    expect(rows[0].expected, "count rows differ").not.toEqual(rows[1].expected);
  });

  test("each of the four vector builtins reads its own WGSL attribute across a multi-workgroup grid", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "shader-compute-dispatch-page.mjs",
      "[data-shader-compute-dispatch=ready]",
    );
    const report = await page.evaluate(() =>
      (
        window as unknown as {
          shaderComputeDispatchProbe(): Promise<DispatchReport>;
        }
      ).shaderComputeDispatchProbe(),
    );
    // A single workgroup cannot separate `localId` from `globalId`: every lane
    // of the only workgroup has the same local and global position, so a
    // kernel declaring the wrong attribute still matches. These rows span
    // several workgroups at three shapes, and read all four vector builtins, so
    // each one leaves a different series in storage.
    const rows = report.builtins.filter((row) => row.row === "grid");
    const expectedLabels = BUILTIN_GRIDS.flatMap(({ shape, grid }) =>
      ["localId", "globalId", "workgroupId", "numWorkgroups"].map(
        (name) => `${name}@${shape.join("x")}x${grid.join("x")}`,
      ),
    );
    expect(
      rows.map(
        (row) =>
          `${row.nativeBuiltinName}@${row.shape.join("x")}x${row.grid?.join("x")}`,
      ),
    ).toEqual(expectedLabels);
    for (const row of rows) {
      const label = `${row.nativeBuiltinName} ${row.shape.join("x")}x${row.grid?.join("x")}`;
      expect(row.count, `${label} lanes`).toBe(
        builtinGridLaneCount(row.shape, row.grid ?? [1, 1, 1]),
      );
      // The attribute spelling is the r187 builder's own, per builtin.
      expect(row.parameter, `${label} parameter`).toBe(
        {
          localId: "@builtin(local_invocation_id) localId: vec3<u32>",
          globalId: "@builtin(global_invocation_id) globalId: vec3<u32>",
          workgroupId: "@builtin(workgroup_id) workgroupId: vec3<u32>",
          numWorkgroups: "@builtin(num_workgroups) numWorkgroups: vec3<u32>",
        }[row.nativeBuiltinName],
      );
      expect(row.nativeWorkgroups, `${label} native grid`).toEqual(row.grid);
      expect(row.reference, `${label} r187`).toEqual(row.expected);
      expect(row.actual, `${label} fourJS`).toEqual(row.expected);
      expect(row.actual, `${label} pair`).toEqual(row.reference);
      expect(row.shader, `${label} emission`).toContain(row.parameter);
    }
    // The four builtins are four different series over each grid: a kernel
    // that read one attribute for all four matches at most one row per grid.
    for (const { shape, grid } of BUILTIN_GRIDS) {
      const variant = rows.filter(
        (row) =>
          row.shape.join("x") === shape.join("x") &&
          row.grid?.join("x") === grid.join("x"),
      );
      expect(variant.length, `${shape.join("x")}x${grid.join("x")} rows`).toBe(
        4,
      );
      expect(
        new Set(variant.map((row) => JSON.stringify(row.expected))).size,
        `${shape.join("x")}x${grid.join("x")} four builtins, four series`,
      ).toBe(variant.length);
    }
    // The grids differ too, so `numWorkgroups` and `workgroupId` cannot be a
    // compile-time constant: the same builtin at two grid counts leaves two
    // different series.
    const numWorkgroups = rows.filter(
      (row) => row.nativeBuiltinName === "numWorkgroups",
    );
    expect(
      new Set(numWorkgroups.map((row) => JSON.stringify(row.expected))).size,
      "numWorkgroups tracks the dispatched grid",
    ).toBe(numWorkgroups.length);
  });

  test("a numeric count bounds the kernel at count, so lanes past it stay unwritten", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "shader-compute-dispatch-page.mjs",
      "[data-shader-compute-dispatch=ready]",
    );
    const report = await page.evaluate(() =>
      (
        window as unknown as {
          shaderComputeDispatchProbe(): Promise<DispatchReport>;
        }
      ).shaderComputeDispatchProbe(),
    );
    // The class does two things with a numeric count, and this test separates
    // them: it derives the ceil grid, and r187's `ComputeNode.generate` puts
    // `if ( instanceIndex >= countNode ) return;` at the head of the kernel
    // (`node_modules/three/src/nodes/gpgpu/ComputeNode.js`, the
    // `allowEarlyReturns` branch). A workgroup product that does not divide
    // the count is the only dispatch where the two differ: the grid runs
    // `ceil(count / lanes) * lanes` lanes and all but `count` of them must be
    // discarded.
    //
    // DEFECT (#1397b, found by the challenger): `ShaderComputeNode` derives the
    // grid but emits no bounds check, so `workgroups()` alone writes every lane
    // the grid covers. See the report on PR #1455 — the assertion below is
    // expected to stay red until the implementation carries the count guard.
    const rows = report.computeNodes.filter(
      (row) => row.row === "count-bounded",
    );
    expect(rows.map((row) => [row.count, row.scale, row.offset])).toEqual(
      NON_DIVIDING_COUNTS.map((entry) => [
        entry.count,
        entry.scale,
        entry.offset,
      ]),
    );
    for (const row of rows) {
      const label = `count ${row.count} at [${String(row.nativeWorkgroupSize.join(","))}]`;
      expect(row.nativeWorkgroups, `${label} native grid`).toEqual([
        Math.ceil(row.count / row.nativeWorkgroupSize[0]),
        1,
        1,
      ]);
      // The buffer is sized to the whole over-dispatched grid, so a lane the
      // bounds check skipped is a zero and a lane that ran is a nonzero word.
      expect(row.expected.length, `${label} buffer`).toBe(
        Math.ceil(row.count / row.nativeWorkgroupSize[0]) *
          row.nativeWorkgroupSize[0],
      );
      expect(row.reference, `${label} r187`).toEqual(row.expected);
      expect(row.actual, `${label} fourJS`).toEqual(row.expected);
      // A grid-derived dispatch with no bounds check writes every lane, so its
      // tail is nonzero where the oracle has a zero. Naming that here is what
      // makes this row fail for the right reason.
      const tail = row.expected.slice(row.count);
      expect(
        tail.every((word) => word === 0),
        `${label} oracle tail is unwritten`,
      ).toBe(true);
      expect(
        row.actual.slice(row.count).every((word) => word === 0),
        `${label} fourJS leaves lanes ${String(row.count)}+ unwritten`,
      ).toBe(true);
      expect(
        row.reference.slice(row.count).every((word) => word === 0),
        `${label} r187 leaves lanes ${String(row.count)}+ unwritten`,
      ).toBe(true);
    }
    expect(rows[0].expected.length, "bounded rows differ").not.toBe(
      rows[1].expected.length,
    );
  });

  test("r187 SubgroupFunctionNode carries its method and reduces across the subgroup", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "shader-compute-dispatch-page.mjs",
      "[data-shader-compute-dispatch=ready]",
    );
    const report = await page.evaluate(() =>
      (
        window as unknown as {
          shaderComputeDispatchProbe(): Promise<DispatchReport>;
        }
      ).shaderComputeDispatchProbe(),
    );
    const { native, reference, rows } = report.subgroups;
    if (rows.length === 0) {
      // Recorded rather than assumed: at least one device lacks the feature,
      // so no subgroup word is invented for this run.
      expect(native && reference, "neither device reports subgroups").toBe(
        false,
      );
      return;
    }
    expect(native, "fourJS device reports subgroups").toBe(true);
    expect(reference, "r187 device reports subgroups").toBe(true);
    expect(rows.map((row) => [row.a, row.b])).toEqual(
      SUBGROUP_VALUES.map((pair) => [...pair]),
    );
    for (const row of rows) {
      const label = `subgroupAdd(${row.a}, ${row.b})`;
      // The method string is the credit's host half: the class carries the
      // WGSL function name, not a wrapper export.
      expect(row.method, `${label} method`).toBe("subgroupAdd");
      expect(row.error, `${label} dispatched without a validation error`).toBe(
        null,
      );
      expect(row.shader, `${label} directive`).toContain("enable subgroups;");
      expect(row.shader, `${label} emission`).toContain("subgroupAdd( v )");
      expect(row.reference, `${label} r187`).toEqual(row.expected);
      expect(row.actual, `${label} fourJS`).toEqual(row.expected);
      expect(row.actual, `${label} pair`).toEqual(row.reference);
      expect(
        row.expected.some((word) => word !== 0),
        `${label} varies`,
      ).toBe(true);
    }
    expect(rows[0].expected, "subgroup rows differ").not.toEqual(
      rows[1].expected,
    );
  });
}
