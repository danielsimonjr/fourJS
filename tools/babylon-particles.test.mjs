import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Color4,
  GPUParticleSystem,
  Matrix,
  NullEngine,
  ParticleSystem,
  Scene,
  SphereParticleEmitter,
  Vector3,
} from "@babylonjs/core";
import {
  ParticleEmitter,
  SeededRandom,
  particleSpriteCell,
} from "@fourjs/particles";
import { Vector4, Vector3 as NativeVector } from "@fourjs/math";
import {
  WgpuParticleSimulation,
  WgpuComputeCache,
} from "@fourjs/render-webgpu";
import { createRecordingGpu } from "../tests/integration/helpers/recording-gpu.ts";

const dt = 1 / 8;
const options = {
  maxParticles: 8,
  initialSpeed: { min: 2, max: 2 },
  lifetime: { min: 1, max: 1 },
  size: { start: 1, stops: [{ t: 0.5, value: 3 }], end: 2 },
  color: { start: { r: 1, g: 0, b: 0, a: 1 }, end: { r: 0, g: 0, b: 1, a: 0 } },
};

test("point emitter positions, gradients, atlas cells and expiry at fixed dt", (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  assert.ok(!GPUParticleSystem.IsSupported);
  const r = new ParticleSystem("reference", 8, scene, null, true);
  r.emitter = Vector3.Zero();
  r.createPointEmitter(Vector3.Up(), Vector3.Up());
  r.minEmitPower = r.maxEmitPower = 2;
  r.minLifeTime = r.maxLifeTime = 1;
  r.startSpriteCellID = 2;
  r.endSpriteCellID = 5;
  r.spriteCellLoop = true;
  r.spriteCellChangeSpeed = 2;
  r.addSizeGradient(0, 1).addSizeGradient(0.5, 3).addSizeGradient(1, 2);
  r.addColorGradient(0, new Color4(1, 0, 0, 1)).addColorGradient(
    1,
    new Color4(0, 0, 1, 0),
  );
  r.updateSpeed = dt;
  r.manualEmitCount = 4;
  r.start();
  const n = new ParticleEmitter(options);
  n.emit(4);
  for (let step = 0; step <= 8; step++) {
    r.animate(true);
    if (step) n.step(dt);
    assert.equal(n.particleCount, step < 8 ? 4 : 0);
    assert.equal(r.getActiveCount(), n.particleCount);
    for (const [i, p] of r.particles.entries()) {
      assert.equal(n.pool.ages[i], p.age);
      assert.deepEqual(
        [...n.pool.positions.slice(i * 3, i * 3 + 3)],
        p.position.asArray(),
      );
      assert.equal(n.evaluateSize(i), p.size);
      const c = n.evaluateColor(i, new Vector4());
      assert.deepEqual([c.x, c.y, c.z, c.w], p.color.asArray());
      assert.equal(
        particleSpriteCell(
          { start: 2, end: 5, cycles: 2 },
          n.pool.getNormalizedAge(i),
        ),
        p.cellIndex,
      );
    }
  }
});

test("full-spread velocities match Babylon unit sphere Y distribution", (t) => {
  const count = 4096,
    seed = 17;
  const n = new ParticleEmitter({
    maxParticles: count,
    seed,
    spreadAngle: Math.PI,
    initialSpeed: { min: 1, max: 1 },
  });
  n.emit(count);
  const stream = new SeededRandom(seed);
  const sphere = new SphereParticleEmitter(1, 0, 0),
    p = new Vector3(),
    identity = Matrix.Identity();
  const bins = Array(8).fill(0),
    expected = Array(8).fill(0);
  let samples = [];
  t.mock.method(Math, "random", () => samples.shift());
  for (let i = 0; i < count; i++) {
    // Skip lifetime and speed. Babylon samples elevation before azimuth.
    stream.nextFloat01();
    stream.nextFloat01();
    const azimuth = stream.nextFloat01(),
      polar = stream.nextFloat01();
    samples = [1 - polar, azimuth];
    sphere.startPositionFunction(identity, p, null, true);
    const [x, y, z] = n.pool.velocities.subarray(i * 3, i * 3 + 3);
    assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-6 && y >= -1 && y <= 1);
    assert.ok(Math.abs(y - p.y) < 1e-6);
    bins[Math.min(7, Math.floor((y + 1) * 4))]++;
    expected[Math.min(7, Math.floor((p.y + 1) * 4))]++;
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
