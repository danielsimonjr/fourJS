# @fourjs/particles

Particle systems — deterministic CPU simulation with force fields. Part of [fourJS](../../README.md).

Implements §27 and §36 of [`docs/SPECIFICATION.md`](../../docs/SPECIFICATION.md); shipped in Phase 9 (§112). Simulation is seeded and deterministic: emitters burn a fixed `PARTICLE_DRAWS_PER_SPAWN` RNG draws per spawn slot, so the stream is a function of history.

## What's here

- **`ParticleEmitter`** — spawn rate, bursts (`ParticleBurst`), ranges/ramps (`ParticleRange`, `ParticleLifetimeRamp`), seeded via `SeededRandom` (re-exported from `@fourjs/core`).
- **`ParticlePool`** — structure-of-arrays `Float32Array` storage with swap-remove; capacity is part of the deterministic contract.
- **`particleSpriteCell`** — select a frame for a custom atlas renderer with `particleSpriteCell({ start: 2, end: 5, cycles: 2 }, emitter.pool.getNormalizedAge(slot))`. The default billboard renderer uses the full particle texture.
- **Force fields (§27)** — factories `uniformGravityField`, `dragField`, `windField`, `radialField` (inverse-square), `vortexField`, `turbulenceField` (bounded hash-noise curl; honestly _not_ divergence-free), and `volumeField` over box/sphere volumes.
- **`ParticleSystem`** — the fixed-step system (`PRIORITY_PARTICLES` = 500) advancing emitters and fields.
- **`ParticleRenderable`** — bridges to `@fourjs/render`'s instanced particle path (`PARTICLE_INSTANCE_FLOATS` stride-8 interleaved instances; the `ParticleDrawable` contract is deliberately duck-typed — the dependency matrix forbids the edge).

100k particles + 3 fields measured at ~16.5 ms/step on CI hardware (recorded benchmark, not a 60 fps claim).

## Recording a trail on WebGPU

Set `simulation: "gpu"` and `trail: { length: 8, width: 0.05 }` when constructing
the emitter. Bind the renderer simulation before the first spawn.

```ts
const node = new ParticleRenderable(emitter);
const simulation = renderer.createParticleSimulation({
  systemId: node.id,
  capacity: emitter.pool.capacity,
});
emitter.bindGpuSimulation(simulation);
scene.add(node);
```

Spawn seeds a ring. Each fixed step samples integrated positions after depth
collision. `minDistance` skips close samples. On expiry the surviving slot's
history follows it. The renderer draws one instanced triangle list per system
using the current particle colors. Like the CPU ribbon, samples run from
oldest to newest with increasing alpha and a width scaled toward
`tailWidthFactor`. GPU history occupies 16 header bytes and
`8 + 12 * length` bytes per slot plus a one-slot move buffer. Dispose the
simulation on teardown. The emitter exposes no CPU mirror in GPU mode.

GPU trails use standard billboards. Texture, velocity alignment and softness
require the wider stream and cannot be combined with GPU trails. Device motion
is display-tier. Particle interaction with rigid bodies remains outside this path.

Unit tests are colocated in `tests/` per §92.

Workspace name `@fourjs/particles`; publishes as `@danielsimonjr/fourjs-particles`.
