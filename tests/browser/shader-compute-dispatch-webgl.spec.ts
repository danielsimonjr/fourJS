import { expect, test } from "@playwright/test";
import { loadProbe } from "./fixtures/cube-background-check.js";

/** One r187 row's outcome under the WebGL 2 fallback. */
interface WebglOutcome {
  readonly threw: boolean;
  readonly message: string;
  readonly words: readonly number[];
}

/** The report `shaderComputeDispatchWebglProbe` returns. */
interface WebglReport {
  readonly capability: boolean | null;
  readonly supportsCompute: boolean;
  readonly hasCompute: boolean;
  readonly fourJS: { readonly threw: boolean; readonly message: string };
  readonly builtin: WebglOutcome;
  readonly computeNode: WebglOutcome;
  readonly subgroup: WebglOutcome;
  readonly subgroupMethod: string;
  readonly subgroupErrors: readonly string[];
  readonly refSubgroups: boolean;
  readonly errors: readonly string[];
}

/**
 * The WebGL 2 half of §1397b: these three classes dispatch compute, and
 * WebGL 2 has no compute stage in fourJS.
 *
 * fourJS states that structurally — `capabilities.computeShaders` is `false`
 * and the renderer never declares `compute` at all (§82's
 * presence-is-the-capability rule), so this spec asserts the absent member
 * rather than inventing an error code for it.
 *
 * r187's WebGL fallback does dispatch compute through transform feedback, but
 * its GLSL builder declares no `local_invocation_id` (or any
 * `ComputeBuiltinNode` builtin) and no subgroup functions, so the emitted GLSL
 * does not compile: three reports the shader error through `console.error` and
 * the buffer stays untouched. The spec records that per class rather than
 * asserting one blanket rejection.
 *
 * None of the three produces a WebGL 2 compute result, which is why none is
 * credited from this project — the WebGPU project carries the comparison.
 */
test("r187 compute-dispatch classes have no WebGL 2 compute path, and neither does fourJS", async ({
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
        shaderComputeDispatchWebglProbe(): Promise<WebglReport>;
      }
    ).shaderComputeDispatchWebglProbe(),
  );

  // fourJS: the capability is absent and the member is not declared at all.
  expect(report.capability).toBe(false);
  expect(report.supportsCompute).toBe(false);
  expect(report.hasCompute).toBe(false);
  expect(report.fourJS.threw).toBe(true);
  expect(report.fourJS.message).toMatch(/compute is not a function/);

  // r187 `ComputeBuiltinNode`: the GLSL fallback never declares the builtin.
  expect(report.builtin.threw).toBe(false);
  expect(
    report.builtin.words.every((word) => word === 0),
    "builtin row left untouched",
  ).toBe(true);
  expect(report.errors.join("\n")).toMatch(/localId/);

  // r187 `ComputeNode`: the dispatch machinery runs, but the kernel's builtin
  // read fails to compile, so the buffer stays untouched too.
  expect(report.computeNode.threw).toBe(false);
  expect(
    report.computeNode.words.every((word) => word === 0),
    "compute row left untouched",
  ).toBe(true);

  // Subgroups: recorded per name, not skipped as a family. The WebGL 2
  // fallback does not report the feature, so no subgroup word runs; the class
  // still carries `subgroupAdd`, and the emitted GLSL fails to compile so the
  // buffer stays untouched.
  expect(report.refSubgroups).toBe(false);
  expect(report.subgroupMethod).toBe("subgroupAdd");
  expect(report.subgroup.threw).toBe(false);
  expect(
    report.subgroup.words.every((word) => word === 0),
    "subgroup row left untouched",
  ).toBe(true);
  expect(report.subgroupErrors.join("\n")).toMatch(/subgroup/i);
});
