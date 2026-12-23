import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, type Page } from "@playwright/test";
import type { ShaderGraph } from "@fourjs/materials";
import { recorded } from "../../../tools/reference/recorded.mjs";

const r187 = recorded(import.meta.url);

interface R187Pixels {
  readonly frames: { emitted: number[]; upstream: number[] }[];
  readonly wave: number[];
  readonly originalWave: number[];
}

/**
 * Compares CLI-generated modules with native graphs, handwritten TSL and the r187 transpiler.
 *
 * The r187 pixels are recorded. `emitted` and `wave` are r187 renders of the modules that the
 * fourJS CLI generated, so they hold only for that exact source: the check compares the source
 * that the CLI generates now with the recorded one.
 */
export async function checkOfflineTslModule(
  page: Page,
  gpu: boolean,
): Promise<void> {
  const script = fileURLToPath(
    new URL("../../../tools/transpile-glsl.mjs", import.meta.url),
  );
  const compile = (fixture: string) => {
    const input = fileURLToPath(new URL(fixture, import.meta.url));
    const run = (program: string, ...args: string[]) =>
      execFileSync(process.execPath, [program, ...args, input], {
        encoding: "utf8",
      });
    return {
      graph: JSON.parse(run(script)) as ShaderGraph,
      module: run(script, "--format=tsl"),
    };
  };
  const scene = compile("./transpiler-tsl-module.glsl");
  const wave = compile("./transpiler-shadertoy.glsl");
  const frames: [number, number][] = [
    [0, 0],
    [1.5, 1],
    [8, 2],
  ];
  const pixels = Array.from({ length: 16 }, (_, i) => [
    (i % 2) * 192,
    0,
    0,
    255,
  ]).flat();
  const actual = await page.evaluate(
    async ({ gpu, graph, waveGraph, pixels, frames }) => {
      const { nativeOfflineTsl } = window as unknown as {
        nativeOfflineTsl: (
          gpu: boolean,
          graph: ShaderGraph,
          pixels: number[],
          frames: number[][],
        ) => Promise<number[][]>;
      };
      return {
        native: await nativeOfflineTsl(gpu, graph, pixels, frames),
        nativeWave: (
          await nativeOfflineTsl(gpu, waveGraph, pixels, [[0, 0]])
        )[0],
      };
    },
    {
      gpu,
      graph: scene.graph,
      waveGraph: wave.graph,
      pixels,
      frames,
    },
  );
  const modules = r187<{ scene: string; wave: string }>("modules");
  const reference = r187<R187Pixels>(gpu ? "webgpu" : "webgl");
  const drawn = "r187 drew this module source, record its pixels again";
  expect(scene.module, drawn).toBe(modules.scene);
  expect(wave.module, drawn).toBe(modules.wave);
  const { wave: emittedWave, originalWave: upstreamWave } = reference;
  for (const input of [emittedWave, upstreamWave, actual.nativeWave])
    expect(input).toHaveLength(64);
  for (const [index, emitted] of emittedWave.entries()) {
    const label = `r187 transpiler wave channel ${index}`;
    const pixel = Math.floor(index / 4),
      u = ((pixel % 4) + 0.5) / 4,
      v = (Math.floor(pixel / 4) + 0.5) / 4;
    const expected = [u, v, Math.cos(v * 2) * 0.25 + 0.5, 1][index % 4];
    expect(Math.abs(emitted - upstreamWave[index]), label).toBeLessThanOrEqual(
      1,
    );
    expect(
      Math.abs(emitted - actual.nativeWave[index]),
      label,
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(emitted - Math.round(255 * expected)),
      label,
    ).toBeLessThanOrEqual(1);
  }
  expect(reference.frames).toHaveLength(frames.length);
  expect(actual.native).toHaveLength(frames.length);
  for (const [
    frame,
    { emitted, upstream: control },
  ] of reference.frames.entries()) {
    const native = actual.native[frame];
    expect(emitted).toHaveLength(64);
    expect(control).toHaveLength(64);
    expect(native).toHaveLength(64);
    for (const [channel, value] of emitted.entries()) {
      const pixel = Math.floor(channel / 4),
        x = pixel % 4,
        y = Math.floor(pixel / 4);
      const [cap, clock] = frames[frame];
      const steps = Math.min(Math.ceil(cap), x < 2 ? 1 : 3);
      const tex = (x % 2) * 192;
      const u = (x + 0.5) / 4;
      const rayX = (0.75 * (u - 0.5)) / Math.hypot(u - 0.5, 0.75);
      const bend =
        0.5 + rayX / Math.sqrt(2 + u) - Math.sqrt(1 - rayX * rayX) * 0.125;
      const expected = [
        tex * 0.5 + steps * 0.0625 * 255,
        96,
        48 + clock * 0.125 * 255,
        tex * 0.25 + ((y + 0.5) / 4 + bend) * 0.25 * 255,
      ];
      const label = `frame ${frame}, pixel ${x},${y}, channel ${channel % 4}`;
      expect(
        Math.abs(value - control[channel]),
        label + " emitted / handwritten",
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(value - native[channel]),
        label + " emitted / native",
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(value - Math.round(expected[channel % 4])),
        label + " emitted / analytic",
      ).toBeLessThanOrEqual(1);
    }
  }
}
