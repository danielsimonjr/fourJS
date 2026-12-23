import assert from "node:assert/strict";
import { test } from "node:test";
import { ParticleEmitter, particleSpriteCell } from "@fourjs/particles";
import { Vector4, Vector3 as NativeVector } from "@fourjs/math";
import {
  WgpuParticleSimulation,
  WgpuComputeCache,
} from "@fourjs/render-webgpu";
import { recorded } from "../recorded.mjs";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.ts";

const reference = recorded(import.meta.url);
const dt = 1 / 8;
const options = {
  maxParticles: 8,
  initialSpeed: { min: 2, max: 2 },
  lifetime: { min: 1, max: 1 },
  size: { start: 1, stops: [{ t: 0.5, value: 3 }], end: 2 },
  color: { start: { r: 1, g: 0, b: 0, a: 1 }, end: { r: 0, g: 0, b: 1, a: 0 } },
};

test("point emitter positions, gradients, atlas cells and expiry at fixed dt", () => {
  const steps = reference("point emitter steps");
  const n = new ParticleEmitter(options);
  n.emit(4);
  for (let step = 0; step <= 8; step++) {
    if (step) n.step(dt);
    assert.equal(n.particleCount, step < 8 ? 4 : 0);
    assert.equal(steps[step].length, n.particleCount);
    for (const [i, p] of steps[step].entries()) {
      assert.equal(n.pool.ages[i], p.age);
      assert.deepEqual(
        [...n.pool.positions.slice(i * 3, i * 3 + 3)],
        p.position,
      );
      assert.equal(n.evaluateSize(i), p.size);
      const c = n.evaluateColor(i, new Vector4());
      assert.deepEqual([c.x, c.y, c.z, c.w], p.color);
      assert.equal(
        particleSpriteCell(
          { start: 2, end: 5, cycles: 2 },
          n.pool.getNormalizedAge(i),
        ),
        p.cell,
      );
    }
  }
});

test("transform feedback positions match until Babylon recycles a slot", () => {
  // Read from a WebGL2 GPUParticleSystem on Chromium SwiftShader. A second run
  // after reset gave the same states.
  const states = reference("transform feedback states");
  const native = new ParticleEmitter({
    maxParticles: 8,
    initialSpeed: { min: 2, max: 2 },
  });
  native.emit(4);
  for (let step = 0; step <= 6; step++) {
    assert.deepEqual(states[step], [
      native.particleCount,
      ...native.pool.positions.slice(0, 12),
    ]);
    native.step(0.125);
  }
  // Babylon starts over from states[0]. Native one-shot particles expire.
  assert.deepEqual(states.slice(7), states.slice(0, 2));
  native.step(0.125);
  assert.equal(native.particleCount, 0);
});

test("full-spread velocities match a recorded unit sphere Y distribution", () => {
  const count = 4096;
  // SphereParticleEmitter heights for the azimuth and polar samples of SeededRandom(17).
  const heights = reference("sphere emitter y");
  assert.equal(heights.length, count);
  const n = new ParticleEmitter({
    maxParticles: count,
    seed: 17,
    spreadAngle: Math.PI,
    initialSpeed: { min: 1, max: 1 },
  });
  n.emit(count);
  const bins = Array(8).fill(0),
    expected = Array(8).fill(0);
  for (let i = 0; i < count; i++) {
    const [x, y, z] = n.pool.velocities.subarray(i * 3, i * 3 + 3);
    assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-6 && y >= -1 && y <= 1);
    assert.ok(Math.abs(y - heights[i]) < 1e-6);
    bins[Math.min(7, Math.floor((y + 1) * 4))]++;
    expected[Math.min(7, Math.floor((heights[i] + 1) * 4))]++;
  }
  assert.deepEqual(bins, expected);
  assert.ok(bins.every((value) => Math.abs(value - count / 8) < 80));
});

test("compute refusal before allocation permits explicit CPU ground fallback", () => {
  const gpu = createRecordingGpu();
  const device = { ...gpu.device, createComputePipeline: undefined };
  const cache = new WgpuComputeCache(device);
  assert.throws(
    () =>
      new WgpuParticleSimulation(
        device,
        cache,
        { capacity: 8, systemId: "unsupported" },
        () => {},
      ),
    { code: "UNSUPPORTED_GPU_FEATURE" },
  );
  assert.equal(gpu.countOf("device.createBuffer"), 0);
  cache.dispose();
  const cpu = new ParticleEmitter({
    ...options,
    collisions: "depth-buffer",
    direction: new NativeVector(0, -1, 0),
  });
  cpu.emit(4);
  cpu.step(dt);
  assert.equal(cpu.particleCount, 0);
});

test("restart reuses GPU buffers, mirrors CPU expiry and releases allocations once per driver", () => {
  const gpu = createRecordingGpu();
  const cache = new WgpuComputeCache(gpu.device);
  let released = 0;
  for (let cycle = 1; cycle <= 2; cycle++) {
    const driver = new WgpuParticleSimulation(
      gpu.device,
      cache,
      { capacity: 8, systemId: "restart" },
      () => released++,
    );
    const config = {
      ...options,
      seed: 73,
      lifetime: { min: 0.25, max: 1 },
      spreadAngle: 0.5,
    };
    const cpu = new ParticleEmitter(config),
      n = new ParticleEmitter({ ...config, simulation: "gpu" });
    n.bindGpuSimulation(driver);
    const runs = [];
    for (let run = 0; run < 2; run++) {
      n.reset();
      cpu.reset();
      assert.equal(n.particleCount, 0);
      n.emit(8);
      cpu.emit(8);
      assert.deepEqual(n.pool.velocities, cpu.pool.velocities);
      const counts = [];
      for (let step = 1; step <= 8; step++) {
        n.step(dt);
        cpu.step(dt);
        assert.equal(n.particleCount, cpu.particleCount);
        counts.push(n.particleCount);
      }
      assert.equal(counts.at(-1), 0);
      runs.push(counts);
      assert.equal(gpu.countOf("device.createBuffer"), 4 * cycle);
    }
    assert.deepEqual(runs[0], runs[1]);
    assert.ok(gpu.countOf("computePass.dispatchWorkgroups") > 0);
    driver.dispose();
    driver.dispose();
    assert.equal(released, cycle);
    assert.equal(gpu.countOf("buffer.destroy"), 4 * cycle);
  }
  cache.dispose();
});
