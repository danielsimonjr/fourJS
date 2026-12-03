import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** One row from the compute-class probe: the kernel, fourJS words, r187 words, CPU words. */
export interface ComputeClassRow {
  readonly name: string;
  readonly value: number;
  readonly shader: string;
  readonly actual: readonly number[];
  readonly reference: readonly number[];
  readonly expected: readonly number[];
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
    const rows = await page.evaluate(() =>
      (
        window as unknown as {
          shaderComputeClassProbe(): Promise<ComputeClassRow[]>;
        }
      ).shaderComputeClassProbe(),
    );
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
}
