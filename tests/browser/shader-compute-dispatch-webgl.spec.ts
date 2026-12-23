import { expect, test } from "@playwright/test";
import { loadProbe } from "./fixtures/cube-background-check.js";

/** The report `shaderComputeDispatchWebglProbe` returns. */
interface WebglReport {
  readonly capability: boolean | null;
  readonly supportsCompute: boolean;
  readonly hasCompute: boolean;
  readonly fourJS: { readonly threw: boolean; readonly message: string };
}

/**
 * The WebGL 2 half of §1397b: the counterparts of r187's three
 * compute-dispatch classes dispatch compute, and WebGL 2 has no compute stage
 * in fourJS.
 *
 * fourJS states that structurally — `capabilities.computeShaders` is `false`
 * and the renderer never declares `compute` at all (§82's
 * presence-is-the-capability rule), so this spec asserts the absent member
 * rather than inventing an error code for it.
 *
 * r187 has no WebGL 2 result to compare with: its WebGL fallback dispatches
 * compute through transform feedback, but its GLSL builder declares no
 * `local_invocation_id` and no subgroup functions, so the GLSL that these
 * classes emit does not compile. That is why none of the three is credited
 * from this project — the WebGPU project carries the comparison.
 */
test("the r187 compute-dispatch class counterparts have no WebGL 2 compute path in fourJS", async ({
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

  // The capability is absent and the member is not declared at all.
  expect(report.capability).toBe(false);
  expect(report.supportsCompute).toBe(false);
  expect(report.hasCompute).toBe(false);
  expect(report.fourJS.threw).toBe(true);
  expect(report.fourJS.message).toMatch(/compute is not a function/);
});
