import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Both backends must hit each posed plane, never the overlapping bind pose. */
export function registerRigPickingTest(): void {
  test("GPU picking resolves mixed 513, 1 and 49 joint rigs over two poses", async ({
    page,
  }, info) => {
    await loadProbe(page, "rig-picking-page.mjs", "[data-rig-picking=ready]");
    const hits = await page.evaluate(
      (gpu) =>
        (
          window as unknown as { rigPicking(gpu: boolean): Promise<number[]> }
        ).rigPicking(gpu),
      info.project.name === "webgpu",
    );
    expect(hits).toEqual([0, -1, -1, 1, 2, 2, 1, -1, -1, 0]);
  });
}
