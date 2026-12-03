import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import { ATOMIC_OPS } from "./shader-compute-class-expected.mjs";

/** One row from the compute-class probe: the kernel, fourJS words, r187 words, CPU words. */
export interface ComputeClassRow {
  readonly name: string;
  readonly value: number;
  readonly shader: string;
  readonly actual: readonly number[];
  readonly reference: readonly number[];
  readonly expected: readonly number[];
}

/** One atomic-op matrix row: the mutated `words` and the call's captured return. */
export interface AtomicOpRow {
  readonly op: string;
  readonly method: string;
  readonly shader: string;
  readonly words: readonly number[];
  readonly out: readonly number[];
  readonly reference: readonly number[];
  readonly referenceOut: readonly number[];
  readonly expected: readonly number[];
  readonly expectedOut: readonly number[];
}

/** One edge row: the emitted `atomicAdd` aimed at index 0 or the last index. */
export interface AtomicEdgeRow {
  readonly index: number;
  readonly shader: string;
  readonly actual: readonly number[];
  readonly reference: readonly number[];
  readonly expected: readonly number[];
}

/** The signed and overflow operand rows. */
export interface OperandRow {
  readonly shader: string;
  readonly actual: readonly number[];
  readonly reference: readonly number[];
  readonly expected: readonly number[];
}

/** The 64-lane barrier discrimination row. */
export interface BarrierLanesRow {
  readonly lanes: number;
  readonly repeats: number;
  readonly shader: string;
  readonly actual: readonly number[];
  readonly reference: readonly number[];
  readonly expected: readonly number[];
}

/** The probe's full report: the three class rows plus the challenger rows. */
export interface ComputeClassReport {
  readonly rows: readonly ComputeClassRow[];
  readonly ops: readonly AtomicOpRow[];
  readonly edges: readonly AtomicEdgeRow[];
  readonly signed: readonly OperandRow[];
  readonly overflow: readonly OperandRow[];
  readonly barrier: BarrierLanesRow;
}

/** The three r187 class names this probe credits, one per row group. */
const NAMES = ["AtomicFunctionNode", "BarrierNode", "WorkgroupInfoNode"];

/**
 * The statement each class must contribute to the fourJS kernel. This is the
 * half of the comparison a word readback cannot prove: a barrier's effect is
 * *ordering*, and a kernel without one still reads the right value here (the
 * GPU happens to run lane 0 first), so the emitted text is asserted directly
 * instead of pretending the pixel row discriminates it.
 */
const EMISSIONS: Readonly<Record<string, readonly string[]>> = {
  AtomicFunctionNode: [
    "atomicAdd(&words[1u], 5u);",
    "atomicAdd(&words[1u], 9u);",
  ],
  BarrierNode: ["storageBarrier();"],
  WorkgroupInfoNode: [
    "var<workgroup> lanes: array<u32, 1>;",
    "workgroupBarrier();",
    "words[1u] = lanes[0u];",
  ],
};

/**
 * Compares r187's three compute classes with the fourJS WGSL emitters on the
 * `webgpu` project. Every class runs at two operand values (5 and 9), and each
 * row is checked four ways: the r187 words are the CPU words, the fourJS words
 * are the CPU words, the two agree exactly, and the kernel the fourJS side
 * dispatched contains the statement the class is supposed to emit.
 *
 * The "off the clear colour" check here is "off the buffer's initial contents":
 * every row starts from zeros and no expected row is all zeros, so a dispatch
 * that silently did nothing fails instead of matching. The words are `u32` in an
 * integer storage buffer, so nothing is clipped through a normalized target.
 */
export function registerShaderComputeClassTest(): void {
  test("r187 compute classes match native WGSL emitters and a CPU oracle", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "shader-compute-class-page.mjs",
      "[data-shader-compute-class=ready]",
    );
    const report = await page.evaluate(() =>
      (
        window as unknown as {
          shaderComputeClassProbe(): Promise<ComputeClassReport>;
        }
      ).shaderComputeClassProbe(),
    );
    const rows = report.rows;
    expect(rows).toHaveLength(NAMES.length * 2);
    expect(rows.map((row) => row.name + ":" + String(row.value))).toEqual([
      "AtomicFunctionNode:5",
      "AtomicFunctionNode:9",
      "BarrierNode:5",
      "BarrierNode:9",
      "WorkgroupInfoNode:5",
      "WorkgroupInfoNode:9",
    ]);
    for (const { name, value, shader, actual, reference, expected } of rows) {
      const label = `${name}@${String(value)}`;
      expect(reference, `${label} r187`).toEqual(expected);
      expect(actual, `${label} fourJS`).toEqual(expected);
      expect(actual, `${label} pair`).toEqual(reference);
      // A row that never wrote would read back the allocation's zeros.
      expect(
        expected.some((word) => word !== 0),
        `${label} varies`,
      ).toBe(true);
      // The fourJS kernel really carries this class's statement. For the atomic
      // class the operand moves with the row, so the emitted text is checked
      // against the operand the row ran at.
      const emitted = EMISSIONS[name];
      const fragments =
        name === "AtomicFunctionNode"
          ? [`atomicAdd(&words[1u], ${String(value)}u);`]
          : name === "WorkgroupInfoNode"
            ? [...emitted, `lanes[lane] = ${String(value)}u;`]
            : emitted;
      for (const fragment of fragments)
        expect(shader, `${label} emission`).toContain(fragment);
    }
    // Each class's two rows differ from each other, so a row cannot pass by
    // ignoring its operand.
    for (const name of NAMES) {
      const [first, second] = rows.filter((row) => row.name === name);
      expect(first.expected, `${name} operand variation`).not.toEqual(
        second.expected,
      );
    }
  });

  test("atomic op matrix, edge indices, signed and overflow operands, and a 64-lane barrier discriminator", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "shader-compute-class-page.mjs",
      "[data-shader-compute-class=ready]",
    );
    const report = await page.evaluate(() =>
      (
        window as unknown as {
          shaderComputeClassProbe(): Promise<ComputeClassReport>;
        }
      ).shaderComputeClassProbe(),
    );

    // One row per op beyond atomicAdd — and for the RMW ops the call's return
    // (the pre-op value) is captured into `out[0u]`, so both halves of the
    // semantics are read back. The store row pairs the emitted store with an
    // emitted atomicLoad instead of a return value.
    expect(report.ops.map((row) => row.op)).toEqual(
      ATOMIC_OPS.map((entry) => entry.op),
    );
    for (const row of report.ops) {
      const label = `op:${row.op}`;
      expect(row.reference, `${label} r187 words`).toEqual(row.expected);
      expect(row.words, `${label} fourJS words`).toEqual(row.expected);
      expect(row.referenceOut, `${label} r187 return`).toEqual(row.expectedOut);
      expect(row.out, `${label} fourJS return`).toEqual(row.expectedOut);
      expect(row.expectedOut[0], `${label} return varies`).not.toBe(0);
      expect(row.shader, `${label} emission`).toContain(
        `${row.op}(&words[1u], `,
      );
      for (const fragment of [
        `@group(0) @binding(0) var<storage, read_write> words: array<atomic<u32>>;`,
        `@group(0) @binding(1) var<storage, read_write> out: array<u32>;`,
      ])
        expect(row.shader, `${label} binding`).toContain(fragment);
    }
    expect(
      new Set(
        report.ops.map(
          (row) => row.expected.join(",") + "|" + row.expectedOut.join(","),
        ),
      ).size,
      "op rows are pairwise distinct",
    ).toBe(report.ops.length);

    // atomicAdd reaches index 0 and the last index, not only the middle slot.
    expect(report.edges.map((row) => row.index)).toEqual([0, 2]);
    for (const row of report.edges) {
      const label = `edge:${String(row.index)}`;
      expect(row.reference, `${label} r187`).toEqual(row.expected);
      expect(row.actual, `${label} fourJS`).toEqual(row.expected);
      expect(row.shader, `${label} emission`).toContain(
        `atomicAdd(&words[${String(row.index)}u], 5u);`,
      );
    }
    expect(report.edges[0].expected.join(","), "edge rows differ").not.toBe(
      report.edges[1].expected.join(","),
    );

    // A negative i32 operand narrows to `-5` and the signed arithmetic lands.
    for (const row of report.signed) {
      expect(row.reference, "signed r187").toEqual(row.expected);
      expect(row.actual, "signed fourJS").toEqual(row.expected);
      expect(row.shader, "signed emission").toContain(
        "atomicAdd(&words[1u], -5);",
      );
      expect(row.shader).toContain("array<atomic<i32>>");
    }

    // 4294967295u added to 2 wraps to 1 — the u32 modular arithmetic, not a
    // saturated or reinterpreted value.
    for (const row of report.overflow) {
      expect(row.reference, "overflow r187").toEqual(row.expected);
      expect(row.actual, "overflow fourJS").toEqual(row.expected);
      expect(row.shader, "overflow emission").toContain(
        "atomicAdd(&words[1u], 4294967295u);",
      );
    }

    // The 64-lane barrier row. Lane `i` writes workgroup slot `i`, the emitted
    // `workgroupBarrier()` orders the workgroup, then lane `i` reads slot
    // `63 - i` — a lane that dispatch order puts *after* it — and accumulates
    // it into storage slot `i`, `repeats` dispatches over. With the barrier the
    // read is exactly the neighbour's write on every lane; without one, the
    // lanes that read ahead of their writers read the array's zeros, so this
    // row — unlike the two-lane rows — fails a barrier-less kernel.
    expect(report.barrier.lanes).toBe(64);
    expect(report.barrier.repeats).toBeGreaterThanOrEqual(2);
    expect(
      report.barrier.expected,
      "the oracle is not flat across lanes",
    ).not.toEqual(Array(report.barrier.lanes).fill(report.barrier.expected[0]));
    expect(report.barrier.reference, "barrier r187 (64 lanes)").toEqual(
      report.barrier.expected,
    );
    expect(report.barrier.actual, "barrier fourJS (64 lanes)").toEqual(
      report.barrier.expected,
    );
    expect(report.barrier.shader, "barrier emission").toContain(
      "var<workgroup> tiles: array<u32, 64>;",
    );
    expect(report.barrier.shader).toContain("workgroupBarrier();");
    expect(report.barrier.shader).toContain(
      "words[lane] = words[lane] + tiles[prev];",
    );
  });
}
