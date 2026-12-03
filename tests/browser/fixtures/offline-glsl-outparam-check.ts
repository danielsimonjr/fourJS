import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page } from "@playwright/test";
import type { ShaderGraph } from "@fourjs/materials";

/**
 * Compares an offline GLSL helper with output parameters across the native
 * graph, the fourJS-emitted TSL module and the r187 GLSL transpiler output.
 *
 * The r187 transpiler lowers out and inout parameters to by-value Fn
 * parameters, so its emitted module keeps the caller's variables untouched
 * (verified against three@0.187.0 on both backends). The fixture draws that
 * module anyway and pins the divergence instead of asserting agreement.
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
  const upstream = execFileSync(
    process.execPath,
    [
      fileURLToPath(new URL("./reference-glsl-tsl.mjs", import.meta.url)),
      input,
    ],
    { encoding: "utf8" },
  );
  const upstreamRoot = dirname(createRequire(import.meta.url).resolve("three"));
  const prefix = "/__offline_outparam__/";
  await page.route("**/__offline_outparam__/*", async (route) => {
    const name = new URL(route.request().url()).pathname.slice(prefix.length);
    const contentType = "application/javascript";
    if (name === "emitted.mjs")
      return route.fulfill({ body: emitted, contentType });
    if (name === "upstream.mjs")
      return route.fulfill({ body: upstream, contentType });
    if (name === "reference.mjs")
      return route.fulfill({
        path: fileURLToPath(
          new URL("./offline-glsl-outparam-reference.mjs", import.meta.url),
        ),
        contentType,
      });
    if (["three.tsl.js", "three.webgpu.js", "three.core.js"].includes(name))
      return route.fulfill({ path: join(upstreamRoot, name), contentType });
    await route.abort();
  });
  await page.addScriptTag({
    type: "importmap",
    content: JSON.stringify({
      imports: {
        "three/tsl": prefix + "three.tsl.js",
        "three/webgpu": prefix + "three.webgpu.js",
      },
    }),
  });
  const actual = await page.evaluate(
    async ({ gpu, graph, url }) => {
      const { referenceOfflineOutparam } = (await import(url)) as {
        referenceOfflineOutparam: (gpu: boolean) => Promise<{
          emitted: number[];
          upstream: number[];
        }>;
      };
      const { nativeOfflineTsl } = window as unknown as {
        nativeOfflineTsl: (
          gpu: boolean,
          graph: ShaderGraph,
          pixels: number[],
          frames: [number, number][],
        ) => Promise<number[][]>;
      };
      return {
        native: await nativeOfflineTsl(
          gpu,
          graph,
          Array.from({ length: 64 }, () => 0),
          [[0, 0]],
        ),
        reference: await referenceOfflineOutparam(gpu),
      };
    },
    { gpu, graph, url: prefix + "reference.mjs" },
  );
  const { emitted: rows, upstream: reference } = actual.reference;
  const native = actual.native[0];
  expect(rows).toHaveLength(64);
  expect(reference).toHaveLength(64);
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
    // The r187 module drops every helper write: plant's out stays unwritten,
    // grow leaves the caller's inout at 0.5 and split never reaches halves.
    expect(
      reference[index],
      label + " r187 transpiler by-value limitation",
    ).toBe([0, Math.round(255 * 0.5), 0, 255][index % 4]);
  }
}
