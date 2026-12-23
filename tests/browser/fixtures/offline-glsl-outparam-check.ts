import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, type Page } from "@playwright/test";
import type { ShaderGraph } from "@fourjs/materials";
import { recorded } from "../../../tools/reference/recorded.mjs";

const r187 = recorded(import.meta.url);

/**
 * Compares an offline GLSL helper with output parameters across the native
 * graph and the fourJS-emitted TSL module as three r187 drew it.
 *
 * The pixels were recorded from r187 on both backends, so they only hold for
 * the module text recorded with them. The r187 GLSL transpiler cannot serve as
 * a reference here: it lowers out and inout parameters to by-value Fn
 * parameters and drops every write the helpers make.
 */
export async function checkOfflineGlslOutparam(
  page: Page,
  gpu: boolean,
): Promise<void> {
  const script = fileURLToPath(
    new URL("../../../tools/transpile-glsl.mjs", import.meta.url),
  );
  const input = fileURLToPath(
    new URL("./transpiler-outparams.glsl", import.meta.url),
  );
  const graph = JSON.parse(
    execFileSync(process.execPath, [script, input], { encoding: "utf8" }),
  ) as ShaderGraph;
  const emitted = execFileSync(
    process.execPath,
    [script, "--format=tsl", input],
    {
      encoding: "utf8",
    },
  );
  expect(emitted, "module r187 compiled for the recorded pixels").toBe(
    r187("module r187 compiled"),
  );
  const rows = r187<number[]>(
    `${gpu ? "webgpu" : "webgl"} pixels r187 drew from the module`,
  );
  const native = await page.evaluate(
    async ({ gpu, graph }) => {
      const { nativeOfflineTsl } = window as unknown as {
        nativeOfflineTsl: (
          gpu: boolean,
          graph: ShaderGraph,
          pixels: number[],
          frames: [number, number][],
        ) => Promise<number[][]>;
      };
      const frames = await nativeOfflineTsl(
        gpu,
        graph,
        Array.from({ length: 64 }, () => 0),
        [[0, 0]],
      );
      return frames[0];
    },
    { gpu, graph },
  );
  expect(rows).toHaveLength(64);
  expect(native).toHaveLength(64);
  for (const [index, value] of rows.entries()) {
    const pixel = Math.floor(index / 4),
      u = ((pixel % 4) + 0.5) / 4,
      v = (Math.floor(pixel / 4) + 0.5) / 4;
    // plant writes 0.25 through out float; grow carries 0.5 in through
    // inout float and adds 0.25; split fans uv out through two components.
    const expected = [0.25, 0.75, 0.5 * u * v + (1 - 0.5 * u) * u, 1][
      index % 4
    ];
    const label = `out-param channel ${index % 4}, pixel ${pixel % 4},${Math.floor(pixel / 4)}`;
    expect(
      Math.abs(value - native[index]),
      label + " emitted / native",
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(value - Math.round(255 * expected)),
      label + " emitted / analytic",
    ).toBeLessThanOrEqual(1);
  }
}
