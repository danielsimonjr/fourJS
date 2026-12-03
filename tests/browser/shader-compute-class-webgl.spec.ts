import { expect, test } from "@playwright/test";
import { loadProbe } from "./fixtures/cube-background-check.js";

/** One class's outcome under r187's WebGL 2 fallback. */
interface WebglOutcome {
  readonly threw: boolean;
  readonly message: string;
  readonly words: readonly number[];
}

/** The report `shaderComputeClassWebglProbe` returns. */
interface WebglReport {
  readonly capability: boolean | null;
  readonly supportsCompute: boolean;
  readonly hasCompute: boolean;
  readonly fourJS: { readonly threw: boolean; readonly message: string };
  readonly workgroup: WebglOutcome;
  readonly atomic: WebglOutcome;
  readonly barrier: WebglOutcome;
  readonly errors: readonly string[];
}

/**
 * The WebGL 2 half of §1397a: these three classes are compute, and WebGL 2 has
 * no compute stage.
 *
 * fourJS states that structurally — `capabilities.computeShaders` is `false` and
 * the renderer never declares `compute` at all (§82's presence-is-the-capability
 * rule), so this spec asserts the absent member rather than inventing an error
 * code for it.
 *
 * r187's fallback is not uniform, so the spec records each class separately and
 * asserts the mechanism it actually uses:
 *
 * - `WorkgroupInfoNode` needs the WGSL builder's `getScopedArray`, which the
 *   GLSL builder does not have, and throws.
 * - `AtomicFunctionNode` emits `atomicAdd( &words[i], v )` into GLSL, which does
 *   not compile; three reports it through `console.error` and leaves the buffer
 *   untouched.
 * - `BarrierNode` emits the barrier as a comment (r187's own `generate` branch);
 *   `packages/render-webgpu/tests/shader-compute-class.test.ts` pins that GLSL
 *   comment against the r187 class directly.
 *
 * None of the three produces a compute result on WebGL 2, which is why none is
 * credited from this project — the WebGPU project carries the comparison.
 */
test("r187 compute classes have no WebGL 2 compute path, and neither does fourJS", async ({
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
        shaderComputeClassWebglProbe(): Promise<WebglReport>;
      }
    ).shaderComputeClassWebglProbe(),
  );

  // fourJS: the capability is absent and the member is not declared at all.
  expect(report.capability).toBe(false);
  expect(report.supportsCompute).toBe(false);
  expect(report.hasCompute).toBe(false);
  expect(report.fourJS.threw).toBe(true);
  expect(report.fourJS.message).toMatch(/compute is not a function/);

  // r187 `WorkgroupInfoNode`: the GLSL builder cannot scope a workgroup array.
  expect(report.workgroup.threw).toBe(true);
  expect(report.workgroup.message).toMatch(/getScopedArray/);
  expect(report.workgroup.words).toEqual([]);

  // r187 `AtomicFunctionNode`: no throw, no write — the emitted GLSL is rejected.
  expect(report.atomic.threw).toBe(false);
  expect(report.atomic.words).toEqual([0, 0, 0]);
  expect(report.errors.join("\n")).toMatch(/Shade(?:r|Program) Error/);
  expect(report.errors.join("\n")).toContain("atomicAdd( &");

  // r187 `BarrierNode`: no throw; the chromium probe only checks the buffer was
  // left alone. GLSL comment emission is pinned in the package test.
  expect(report.barrier.threw).toBe(false);
  expect(report.barrier.words).toHaveLength(3);
});
