import { fileURLToPath } from "node:url";
import { test, expect } from "@playwright/test";
import { build } from "vite";
import { serveFixture } from "./fixtures/fixture-server.js";
import { ParticleEmitter } from "@fourjs/particles";

test("Babylon transform feedback point emission and restart", async ({
  page,
}) => {
  const result = await build({
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      target: "es2022",
      lib: {
        entry: fileURLToPath(
          new URL("./fixtures/babylon-particle-page.mjs", import.meta.url),
        ),
        formats: ["iife"],
        name: "probe",
      },
    },
  });
  const output = Array.isArray(result) ? result[0] : result;
  if (!("output" in output)) throw Error("Missing fixture bundle");
  const server = await serveFixture(output.output[0].code);
  try {
    await page.goto(server.url);
    const runs: { states: number[][]; reset: number; error: number }[] =
      await page.evaluate(() => Reflect.get(window, "particleProbe")());
    expect(runs).toHaveLength(2);
    expect(runs[0].error).toBe(0);
    expect(runs[0].reset).toBe(0);
    const native = new ParticleEmitter({
      maxParticles: 8,
      initialSpeed: { min: 2, max: 2 },
    });
    native.emit(4);
    for (let step = 0; step <= 6; step++) {
      expect(runs[0].states[step]).toEqual([
        native.particleCount,
        ...native.pool.positions.slice(0, 12),
      ]);
      native.step(0.125);
    }
    // Babylon recycles slots at the final update. Native one-shot particles expire.
    expect(runs[0].states[7]).toEqual(runs[0].states[0]);
    expect(runs[0].states[8]).toEqual(runs[0].states[1]);
    native.step(0.125);
    expect(native.particleCount).toBe(0);
    expect(runs[0]).toEqual(runs[1]);
  } finally {
    await server.close();
  }
});
