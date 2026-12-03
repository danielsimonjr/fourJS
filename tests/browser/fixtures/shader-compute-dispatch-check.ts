import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  BUILTIN_SHAPES,
  COMPUTE_NODE_COUNTS,
  SUBGROUP_VALUES,
} from "./shader-compute-dispatch-expected.mjs";

/** One `ComputeBuiltinNode` row: the localId readback on both engines. */
export interface DispatchBuiltinRow {
  readonly shape: readonly number[];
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
    expect(rows.map((row) => row.shape.join("x") + "@" + row.count)).toEqual(
      BUILTIN_SHAPES.map(({ shape, count }) => shape.join("x") + "@" + count),
    );
    for (const row of rows) {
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
    expect(rows[0].expected, "shape rows differ").not.toEqual(rows[1].expected);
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
    const rows = report.computeNodes;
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
