/**
 * `ParticleEmitter` — the CPU particle simulation (§36, plan P9-1, WP-9.1).
 *
 * ```ts
 * const emitter = new ParticleEmitter({
 *   maxParticles: 10000,
 *   seed: 1337,
 *   emissionRate: 500,                     // particles per second
 *   bursts: [{ time: 0, count: 100 }],
 *   lifetime: { min: 1, max: 3 },          // seconds (§7a)
 *   initialSpeed: { min: 2, max: 5 },
 *   direction: new Vector3(0, 1, 0),       // Y-up (§7a)
 *   spreadAngle: Math.PI / 8,              // radians, cone half-angle
 *   size: { start: 1, end: 0 },
 *   color: { start: { r: 1, g: 1, b: 1, a: 1 }, end: { r: 1, g: 0, b: 0, a: 0 } },
 *   gravity: new Vector3(0, -9.81, 0),
 *   fields: [wind],                        // §27, applied in this order
 *   collisionPlaneY: 0,
 *   restitution: 0.5,
 * });
 *
 * emitter.step(1 / 60, simulationTime);    // one fixed step (§10)
 * ```
 *
 * ## Scope — what §36 this is, and what it is not
 *
 * §36's option sketch is `{ maxParticles, simulation: "gpu", forces, collisions:
 * "depth-buffer" }` and its feature list runs to eleven items. Plan P9-1 pins
 * the MVP tier and this packet ships that tier:
 *
 * | §36 feature                 | WP-9.1                                        |
 * | --------------------------- | --------------------------------------------- |
 * | CPU simulation              | **ships** (this module)                       |
 * | emitters, lifetimes         | **ships**                                     |
 * | velocity distributions      | **ships** — seeded cone, speed range           |
 * | forces                      | **ships** — gravity + §27 fields (WP-9.2 implements the fields) |
 * | colour and size over lifetime | **ships** — two-stop linear ramp            |
 * | collision                   | **MVP tier** — `collisionPlaneY` bounce, plus `collisions: "depth-buffer"` kill-below-ground |
 * | GPU compute simulation      | **integrator tier ships** (R-31 wiring, 2026-08-29): `simulation: "gpu"` + a bound {@link ParticleGpuSimulation} — CPU spawn, GPU semi-implicit Euler under gravity and up to eight GPU field records. `collisions: "depth-buffer"` kills against a bound scene depth texture on WebGPU (`bindParticleSceneDepth`; `depth32float` render target), resting on `y = ground` when none is bound. |
 * | trails | CPU history and WebGPU device rings with ribbon drawing. |
 * | attractors, custom data channels | Use a negative-strength radial field for attraction. Use `ParticlePool.channel(name)` for custom CPU scalars. |
 *
 * `collisions: "depth-buffer"` is now an accepted option (R-31 residue /
 * R-32): the CPU path kills particles whose `y` falls below the ground
 * (`collisionPlaneY`, or `0` when omitted). A GPU emitter accepts the same
 * spelling. On WebGPU, bind scene depth to park occluded particles. Without
 * that binding the device kernel rests particles on the plane. Rendering is
 * WP-9.3; nothing in this module draws, owns a node, or reads a clock.
 *
 * ## GPU mode (§36 "GPU compute simulation" — the R-31 wiring, 2026-08-29)
 *
 * With `simulation: "gpu"` this emitter keeps every §33-bearing decision on
 * the CPU — spawn draws, bursts, the accumulator, ageing, expiry, ramps —
 * and delegates the per-particle integration to a bound
 * {@link ParticleGpuSimulation} (`types.ts` owns the contract, the
 * division-of-labour argument, and the §33/§34 posture). Consequences,
 * stated plainly:
 *
 * - **The pool's position/velocity lanes hold spawn-time values only.**
 *   The live state is device-resident and is drawn from the device (the
 *   WebGPU backend binds the simulation's position buffer as the instance
 *   position stream, keyed by the emitting node's id); it is never read
 *   back per frame, because a per-frame readback would forfeit the point.
 * - **A GPU emitter must be bound before it steps or emits** —
 *   {@link ParticleEmitter.bindGpuSimulation}; an unbound `step()`/`emit()`
 *   throws rather than silently simulating nothing (§85, the WP-9.1 rule
 *   again). Binding is once: a driver's device dying takes the particle
 *   state with it (§34 posture in `types.ts`), so recovery is a new
 *   emitter, not a rebind.
 * - **Hand-written `fields`, more than `MAX_GPU_FIELDS`, and bounce-only
 *   `collisionPlaneY` are refused** in GPU mode. Every built-in field (the
 *   `gpuField` record) is applied on the device in declaration order with
 *   the CPU formulas (float32). `collisions: "depth-buffer"` kills against
 *   a bound scene depth (WebGPU) or rests on the ground plane.
 * - The step order is the CPU order with integration hoisted: one
 *   `integrate()` over the pre-expiry live count (every live particle
 *   integrates exactly once, as on the CPU, where the swap-remove re-process
 *   guarantees the same), then the age/expiry scan mirroring each
 *   swap-remove to the device via `moveSlot`, then spawns via `writeSpawn`.
 *
 * ## The step, in order (pinned, WP-9.1)
 *
 * `step(deltaSeconds, time)` does exactly this, in exactly this order:
 *
 * 1. **Simulate every live particle**, ascending index:
 *    1. acceleration = `gravity` + each field's `sample(...)`, **in declaration
 *       order**;
 *    2. **semi-implicit (symplectic) Euler**: `v += a·dt` then `p += v·dt`;
 *    3. plane collision, if `collisionPlaneY` is set;
 *    4. `age += dt`;
 *    5. if `age >= lifetime`, swap-remove it and re-process the slot (the swap
 *       moved an unprocessed particle in).
 * 2. **Spawn**: bursts whose time falls in `[elapsed, elapsed + dt)`, in
 *    declaration order, then the rate-driven emission for this step.
 * 3. `elapsed += dt`.
 *
 * Simulating before spawning is what gives the age invariant: **a particle's age
 * is exactly `dt` × the number of steps in which it was integrated**, so a
 * particle spawned during step *n* sits at its spawn position with age 0 at the
 * end of step *n*, and first moves in step *n + 1*. That is what makes the
 * closed forms below exact rather than off-by-one-step.
 *
 * ### The integrator, in closed form
 *
 * Semi-implicit Euler under a constant acceleration `g` from `(p₀, v₀)` gives,
 * after *n* steps of `dt`:
 *
 * ```text
 * vₙ = v₀ + n·g·dt
 * pₙ = p₀ + n·v₀·dt + g·dt²·(1 + 2 + … + n)
 *    = p₀ + v₀·t + ½·g·t·(t + dt)          with t = n·dt
 * ```
 *
 * — the continuous `p₀ + v₀t + ½gt²` plus a `½·g·t·dt` discretisation bias that
 * vanishes with `dt`. `tests/emitter.test.ts` pins this exactly; it is the
 * discrete truth, and rounding it to the continuous formula in a test would be
 * pretending the simulation is something it is not.
 *
 * Semi-implicit rather than explicit Euler because it is the engine's default
 * (`@fourjs/motion`'s `DEFAULT_INTEGRATOR`) and does not pump energy into orbiting
 * particles under a radial field. It is **inlined here** rather than delegated to
 * `@fourjs/motion`'s `semiImplicitEuler`: §3.1 gives particles no motion
 * dependency, and the inline form works on `Float32Array` lanes without boxing
 * each particle into an `IntegratorState`.
 *
 * ## Randomness and the per-particle draw order (pinned, WP-9.1)
 *
 * §33 forbids `Math.random`; every spawn draw comes from this emitter's own
 * {@link SeededRandom} (see `random.ts` for why the generator is a copy).
 *
 * **Each successfully spawned particle consumes exactly
 * {@link PARTICLE_DRAWS_PER_SPAWN} = 4 draws, always, in this order:**
 *
 * 1. `lifetime` — `nextRange(lifetime.min, lifetime.max)`
 * 2. `speed` — `nextRange(initialSpeed.min, initialSpeed.max)`
 * 3. cone azimuth `φ` — `nextRange(0, 2π)`
 * 4. cone polar `u` — `nextFloat01()`, mapped to `cos θ = 1 − u·(1 − cos spread)`
 *
 * The count and the order are **fixed, not conditional**: a zero `spreadAngle`
 * or a degenerate range still consumes its draws. That is deliberate — it means
 * widening a cone or changing a lifetime range shifts *those particles'* values
 * and nothing else's, instead of re-phasing the whole stream. Adding a fifth
 * draw later is a breaking change to every §33 golden, by design.
 *
 * Two consequences worth stating plainly:
 *
 * - **Draws are consumed only by *successful* spawns.** A spawn that finds the
 *   pool full is dropped before it draws (it is counted in
 *   {@link ParticleEmitter.droppedCount}). This keeps a saturated
 *   100 000-particle emitter from burning four RNG draws per dropped spawn every
 *   step — but it does mean **`maxParticles` is part of the determinism
 *   contract**: the same seed with a different capacity is a different stream
 *   once the pool saturates.
 * - **The stream is per emitter.** Nothing is module-level, so two emitters with
 *   the same seed reproduce each other regardless of what else the scene does.
 *
 * ## Determinism (§33)
 *
 * Same seed + same `(deltaSeconds, time)` sequence ⇒ **bit-identical pools**,
 * tested over 600 steps with spawns, deaths, fields, and bounces active. The
 * ingredients: a seeded stream, a fixed draw order, ascending-index iteration,
 * a fixed acceleration summation order (gravity, then fields in declaration
 * order — floating-point addition is not associative, so this is a contract and
 * not an implementation detail), and the pool's deterministic swap-remove
 * compaction (see `pool.ts`).
 *
 * ## Allocation (§7b, plan D7)
 *
 * **`step()` allocates nothing.** Three scratch `Vector3`s are built in the
 * constructor and reused: two carry the particle's position and velocity into
 * `ParticleForceField.sample`, one is the `out` it writes. Options are copied
 * into plain number fields and own arrays at construction, so no option object
 * is read on the hot path and later mutation of the caller's arrays cannot
 * change the simulation. Loops are indexed (`for (let i = …)`) rather than
 * `for…of`, which would allocate an iterator per loop.
 *
 * Consequence of the shared scratch: a `ParticleForceField.sample`
 * implementation must not re-enter the *same* emitter's `step()`. Nothing in the
 * engine does.
 */

import { FourError } from "@fourjs/core";
import { Vector3, Vector4 } from "@fourjs/math";

import {
  FIELD_DRAG,
  FIELD_UNIFORM,
  FIELD_VORTEX,
  evalBuiltinFieldInto,
  getBuiltinFieldDesc,
  type BuiltinFieldDesc,
} from "./fields.js";
import { ParticlePool, copyPoolSlot, getPoolInternals } from "./pool.js";
import { SeededRandom } from "./random.js";
import {
  ParticleTrailStore,
  resolveTrailOptions,
  type ParticleTrailOptions,
} from "./trail.js";
import type {
  ParticleBurst,
  ParticleCollisionMode,
  MutableParticleColor,
  ParticleColor,
  ParticleForceField,
  ParticleGpuIntegrateExtras,
  ParticleGpuField,
  ParticleGpuRadialField,
  ParticleGpuSimulation,
  ParticleLifetimeRamp,
  ParticleLifetimeStop,
  ParticleRange,
  ParticleSimulationMode,
  ParticleTexture,
} from "./types.js";
import {
  MAX_GPU_FIELDS,
  evaluateLifetimeRampColorInto,
  evaluateLifetimeRampNumber,
} from "./types.js";

/** `2π`. */
const TAU = Math.PI * 2;

/**
 * Seeded draws consumed per successfully spawned particle — see the module note
 * on draw order. Exported so a test or a §33 golden can assert the stream
 * position instead of hard-coding `4`.
 */
export const PARTICLE_DRAWS_PER_SPAWN = 4;

/** Seed used when {@link ParticleEmitterOptions.seed} is omitted. */
export const DEFAULT_PARTICLE_SEED = 0;

/** Lifetime in seconds used when {@link ParticleEmitterOptions.lifetime} is omitted. */
export const DEFAULT_PARTICLE_LIFETIME_SECONDS = 1;

/** Size used at both ramp ends when {@link ParticleEmitterOptions.size} is omitted. */
export const DEFAULT_PARTICLE_SIZE = 1;

/** Restitution used when {@link ParticleEmitterOptions.restitution} is omitted. */
export const DEFAULT_PARTICLE_RESTITUTION = 0;

/**
 * §36 emitter options, MVP tier. Every field except `maxParticles` is optional;
 * the defaults are listed per field and are all constants, never clocks or
 * `Math.random` (§33).
 *
 * Options are read **once, in the constructor**. Runtime re-authoring
 * (`emitter.emissionRate = 20`) is **staged** (2026-08-02, WP-9.1): the derived
 * cone basis, the burst schedule, and the emission accumulator would all need
 * invalidation rules, and §36 gives none. Build a new emitter, or call
 * {@link ParticleEmitter.emit} for one-off bursts.
 */
export interface ParticleEmitterOptions {
  /**
   * Pool capacity — the most particles that can be live at once. A non-negative
   * safe integer. Spawns beyond it are dropped and counted
   * ({@link ParticleEmitter.droppedCount}); see the draw-order note for why this
   * value is part of the determinism contract.
   */
  readonly maxParticles: number;

  /**
   * Seed for this emitter's stream (§33). Default
   * {@link DEFAULT_PARTICLE_SEED} — a *constant*, so the default is still
   * reproducible; there is deliberately no clock- or entropy-derived default.
   */
  readonly seed?: number;

  /**
   * Who integrates (§36's `simulation` option). Default `"cpu"`. `"gpu"`
   * requires a subsequent {@link ParticleEmitter.bindGpuSimulation} before
   * the first `step()`/`emit()`, refuses non-radial `fields` and bounce-only
   * `collisionPlaneY` (module header, "GPU mode"), and requires
   * `maxParticles > 0` (a zero-capacity device buffer cannot exist, so a
   * zero-capacity GPU emitter could never bind — refused where it was
   * written).
   */
  readonly simulation?: ParticleSimulationMode;

  /**
   * World position particles spawn at. Copied at construction; default the
   * origin. Not spec text — WP-9.1 addition, because an emitter that can only
   * spawn at the origin cannot be tested against a moving frame and scene
   * attachment does not arrive until WP-9.4.
   */
  readonly position?: Vector3;

  /**
   * Continuous emission in **particles per second**. Default `0`. Fractional
   * rates are honoured through an accumulator, so `2.5` emits 2, 3, 2, 3, …
   * across steps rather than truncating to 2.
   */
  readonly emissionRate?: number;

  /**
   * One-shot bursts, each fired the first time emitter-local elapsed time
   * reaches its `time`. Default none. Copied at construction; declaration order
   * is the firing order within a step.
   */
  readonly bursts?: readonly ParticleBurst[];

  /**
   * Lifetime range in seconds, drawn per particle. Default
   * `{ min: 1, max: 1 }`. Both bounds must be finite and `> 0`.
   */
  readonly lifetime?: ParticleRange;

  /**
   * Initial speed range in units/s along the spawn direction, drawn per
   * particle. Default `{ min: 0, max: 0 }`. Negative bounds are legal and mean
   * "backwards along the cone axis".
   */
  readonly initialSpeed?: ParticleRange;

  /**
   * Cone axis. Copied and normalized at construction; default `(0, 1, 0)` —
   * **+Y, because the world is Y-up in both 2D and 3D (§7a)**. A zero-length
   * direction falls back to `(0, 1, 0)` rather than throwing, so
   * `new Vector3()` is a usable default in authoring code.
   */
  readonly direction?: Vector3;

  /**
   * Cone **half-angle** in radians (§7a), in `[0, π]`. Default `0` — every
   * particle exactly along `direction`. `π/2` is a hemisphere, `π` the whole
   * sphere. Directions are uniform over the spherical cap, not over the angle.
   */
  readonly spreadAngle?: number;

  /**
   * Size at age 0 and at age = lifetime, linearly interpolated (§36 "size over
   * lifetime"). Default `{ start: 1, end: 1 }`.
   */
  readonly size?: ParticleLifetimeRamp<number>;

  /**
   * Straight RGBA at age 0 and at age = lifetime, linearly interpolated per
   * component (§36 "color over lifetime"). Default opaque white at both ends.
   */
  readonly color?: ParticleLifetimeRamp<ParticleColor>;

  /**
   * Constant acceleration in units/s² applied to every particle, e.g.
   * `(0, −9.81, 0)`. Copied at construction; default none (zero). Summed
   * **before** the fields.
   */
  readonly gravity?: Vector3;

  /**
   * §27 force fields, sampled once per particle per step and summed **in this
   * order**, after gravity. The array is copied at construction. WP-9.1 applies
   * fields; **WP-9.2 implements them** (see `types.ts`).
   */
  readonly fields?: readonly ParticleForceField[];

  /**
   * World `y` of an infinite horizontal collision plane, or omitted for no
   * collision (§36 collision, MVP tier — see
   * {@link ParticleEmitter.collisionPlaneY}).
   */
  readonly collisionPlaneY?: number;

  /**
   * Normal restitution of the collision plane: the fraction of downward speed
   * returned by a bounce. Default {@link DEFAULT_PARTICLE_RESTITUTION} (`0`,
   * i.e. the particle stops descending and slides). Values above `1` add energy
   * and are not rejected.
   */
  readonly restitution?: number;

  /**
   * Optional position-history trail (§36). GPU mode requires a driver with
   * device-resident trail support. Omit for no trail.
   */
  readonly trail?: ParticleTrailOptions;

  /**
   * Texture-like handle or `true` (R-32). Truthy opts into the wide instance
   * stream and tells the backend to sample `map` like an unlit sprite.
   */
  readonly texture?: ParticleTexture;

  /**
   * Rotate each billboard by `atan2(vy, vx)` of the particle's velocity
   * (R-32). Default `false`. Opts into the wide instance stream.
   */
  readonly alignToVelocity?: boolean;

  /**
   * Soft-particle fade in `[0, 1]` (R-32). `0` / omitted keeps the default
   * 8-float stream. Backends fade by depth difference vs a bound scene
   * depth texture; when none is bound, the honest fallback is
   * `saturate(1 − |viewZ| · softness)`.
   */
  readonly softness?: number;

  /**
   * §36 collision mode. `"depth-buffer"` parks particles behind a bound WebGPU
   * depth surface, or rests them on the ground if unbound. The CPU fallback
   * kills particles below {@link collisionPlaneY} or zero.
   * Default `"none"` (the existing `collisionPlaneY` bounce still applies
   * on CPU when that field is set and this is omitted).
   */
  readonly collisions?: ParticleCollisionMode;
}

/**
 * Package-internal ramp flags for `ParticleRenderable` (not re-exported from
 * package root). Keeps {@link ParticleEmitter}'s public surface unchanged.
 */
export interface EmitterRampInternals {
  readonly hasSizeStops: boolean;
  readonly hasColorStops: boolean;
}

let extractEmitterRampInternals!: (
  emitter: ParticleEmitter,
) => EmitterRampInternals;

/**
 * A seeded, fixed-capacity CPU particle emitter. See the module documentation
 * for the step order, the closed forms, the draw-order contract, and the
 * determinism and allocation guarantees.
 */
export class ParticleEmitter {
  /** The storage this emitter drives. Read it to render, inspect, or checksum. */
  readonly pool: ParticlePool;

  /** This emitter's seeded stream (§33). Exposed for §34-style snapshotting via `clone()`. */
  readonly random: SeededRandom;

  readonly #emissionRate: number;
  readonly #bursts: readonly ParticleBurst[];
  readonly #burstFired: Uint8Array;
  readonly #lifetimeMin: number;
  readonly #lifetimeMax: number;
  readonly #speedMin: number;
  readonly #speedMax: number;
  readonly #sizeRamp: ParticleLifetimeRamp<number>;
  readonly #colorRamp: ParticleLifetimeRamp<ParticleColor>;
  readonly #startSize: number;
  readonly #endSize: number;
  readonly #startColor: ParticleColor;
  readonly #endColor: ParticleColor;
  readonly #startR: number;
  readonly #startG: number;
  readonly #startB: number;
  readonly #startA: number;
  readonly #endR: number;
  readonly #endG: number;
  readonly #endB: number;
  readonly #endA: number;
  readonly #hasSizeStops: boolean;
  readonly #hasColorStops: boolean;

  readonly #originX: number;
  readonly #originY: number;
  readonly #originZ: number;

  /** Normalized cone axis. */
  readonly #dirX: number;
  readonly #dirY: number;
  readonly #dirZ: number;

  /** First cone tangent — unit, perpendicular to the axis. */
  readonly #tanAX: number;
  readonly #tanAY: number;
  readonly #tanAZ: number;

  /** Second cone tangent — unit, `axis × tangentA`, completing a right-handed basis. */
  readonly #tanBX: number;
  readonly #tanBY: number;
  readonly #tanBZ: number;

  /** `1 - cos(spreadAngle)`, precomputed for the cap mapping. */
  readonly #oneMinusCosSpread: number;

  /** True when `spreadAngle === 0` and axis has no `-0` component (skips trig safely). */
  readonly #zeroSpread: boolean;

  /** True when `lifetime.min === lifetime.max`. */
  readonly #constLifetime: boolean;

  /** True when `initialSpeed.min === initialSpeed.max` without `-0`. */
  readonly #constSpeed: boolean;

  readonly #gravityX: number;
  readonly #gravityY: number;
  readonly #gravityZ: number;

  readonly #fields: readonly ParticleForceField[];

  /**
   * Non-`undefined` when every configured field is a recognised built-in §27
   * field (including 0 fields). Leading non-volumed uniform gravity fields are
   * folded into `#fusedGravity*` in exact left-to-right order so the common
   * stacks run in a single cache-friendly pass with zero accumulator buffer.
   */
  readonly #fusedFields: readonly BuiltinFieldDesc[] | undefined;
  readonly #fusedGravityX: number;
  readonly #fusedGravityY: number;
  readonly #fusedGravityZ: number;

  /** Package-internal pool fast-path hooks (cached once at construction). */
  readonly #poolCustomValues: readonly Float32Array[];
  readonly #setPoolAliveCount: (count: number) => void;
  readonly #killPoolSlot: (index: number) => void;

  // --- R-34: §27 batched field sampling (begin) ---
  /**
   * Per-particle acceleration accumulator, in binary64, allocated **only** when
   * the fused built-in path does not apply (custom fields present) and at least
   * one configured field offers `sampleAll` — otherwise `undefined`.
   */
  readonly #fieldAccumulator: Float64Array | undefined;
  // --- R-34: §27 batched field sampling (end) ---

  readonly #hasPlane: boolean;
  readonly #planeY: number;
  readonly #restitution: number;
  readonly #collisions: ParticleCollisionMode;
  readonly #texture: ParticleTexture | undefined;
  readonly #alignToVelocity: boolean;
  readonly #softness: number;
  readonly #instanceFloats: number;
  readonly #gpuRadial: ParticleGpuRadialField | undefined;
  readonly #gpuFields: readonly ParticleGpuField[];

  /** §36's `simulation` option, frozen at construction. */
  readonly #simulation: ParticleSimulationMode;

  /** The bound GPU driver, or `null` (always `null` in CPU mode). */
  #gpu: ParticleGpuSimulation | null = null;

  /** Per-slot position history, or `undefined` when trails are off. */
  readonly #trail: ParticleTrailStore | undefined;
  readonly #gpuTrailLength: number;
  readonly #trailMinDistance: number;
  readonly #trailHeadWidth: number;
  readonly #trailTailWidthFactor: number;

  /** Scratch handed to `ParticleForceField.sample` — never allocated per step. */
  readonly #samplePosition = new Vector3();
  readonly #sampleVelocity = new Vector3();
  readonly #sampleForce = new Vector3();
  /** Ramp scratch for `evaluateColor` / `evaluateSize` stop paths (§7b). */
  readonly #colorRampScratch: {
    start: MutableParticleColor;
    end: MutableParticleColor;
    stops?: readonly ParticleLifetimeStop<ParticleColor>[];
  } = {
    start: { r: 0, g: 0, b: 0, a: 0 },
    end: { r: 0, g: 0, b: 0, a: 0 },
  };
  readonly #colorOut: MutableParticleColor = { r: 0, g: 0, b: 0, a: 0 };
  readonly #sizeRampScratch: {
    start: number;
    end: number;
    stops?: readonly ParticleLifetimeStop<number>[];
  } = { start: 0, end: 0 };

  #elapsedTime = 0;
  #emissionAccumulator = 0;
  #emittedCount = 0;
  #droppedCount = 0;

  static {
    extractEmitterRampInternals = (
      emitter: ParticleEmitter,
    ): EmitterRampInternals => ({
      hasSizeStops: emitter.#hasSizeStops,
      hasColorStops: emitter.#hasColorStops,
    });
  }

  /**
   * Validates and freezes the options into scalar fields, allocates the pool and
   * the scratch vectors, and seeds the stream. This is the only allocating
   * operation on the type.
   *
   * @throws RangeError on any out-of-domain option — see
   * {@link ParticleEmitterOptions} for each field's domain. Options are checked
   * eagerly because an emitter is authored once and stepped thousands of times:
   * a `NaN` lifetime should fail where it was written, not as an invisible
   * never-expiring particle ten seconds later.
   */
  constructor(options: ParticleEmitterOptions) {
    this.pool = new ParticlePool(options.maxParticles);
    const poolInternals = getPoolInternals(this.pool);
    this.#poolCustomValues = poolInternals.customValues;
    this.#setPoolAliveCount = poolInternals.setAliveCount;
    this.#killPoolSlot = poolInternals.killUnchecked;
    this.random = new SeededRandom(options.seed ?? DEFAULT_PARTICLE_SEED);

    const simulation = options.simulation ?? "cpu";
    if (simulation !== "cpu" && simulation !== "gpu") {
      throw new RangeError(
        `ParticleEmitter: simulation must be "cpu" or "gpu" (§36); received ${String(simulation)}`,
      );
    }
    this.#simulation = simulation;
    const collisions = options.collisions ?? "none";
    if (collisions !== "none" && collisions !== "depth-buffer") {
      throw new RangeError(
        `ParticleEmitter: collisions must be "none" or "depth-buffer" (§36); received ${String(collisions)}`,
      );
    }
    this.#collisions = collisions;
    this.#texture =
      options.texture === true || typeof options.texture === "object"
        ? options.texture
        : undefined;
    this.#alignToVelocity = options.alignToVelocity === true;
    this.#softness =
      options.softness === undefined
        ? 0
        : assertFiniteAtLeast(options.softness, 0, "softness");
    if (this.#softness > 1) {
      throw new RangeError(
        `ParticleEmitter: softness must be in [0, 1]; received ${String(this.#softness)}`,
      );
    }
    this.#instanceFloats =
      this.#texture !== undefined || this.#alignToVelocity || this.#softness > 0
        ? 10
        : 8;

    // No development-build warning here: `particles` is a §33 simulation
    // package and may not import the §85 flag (`dev-build-mode` suite). The
    // CPU fallback for `collisions: "depth-buffer"` — kill below the ground
    // plane — is documented in the header table and in the option's JSDoc;
    // scene-depth collide-and-kill needs `simulation: "gpu"` on WebGPU
    // (`capabilities.particleDepthCollision`).
    const authoredFields =
      options.fields === undefined ? [] : [...options.fields];
    let gpuRadial: ParticleGpuRadialField | undefined;
    let gpuFields: readonly ParticleGpuField[] = [];
    if (simulation === "gpu") {
      if (
        this.#instanceFloats !== 8 &&
        options.trail &&
        options.trail.enabled !== false
      )
        throw new RangeError(
          "GPU trails require the standard billboard stream.",
        );
      if (authoredFields.length > 0) {
        gpuFields = resolveGpuFields(authoredFields);
        const only = gpuFields.length === 1 ? gpuFields[0] : undefined;
        if (only?.kind === "radial" && only.volume === undefined) {
          gpuRadial = only;
        }
      }
      if (
        options.collisionPlaneY !== undefined &&
        collisions !== "depth-buffer"
      ) {
        throw new RangeError(
          'ParticleEmitter: simulation "gpu" does not accept `collisionPlaneY` (§36 bounce plane is CPU-only; use collisions: "depth-buffer" for the ground stub)',
        );
      }
      if (this.pool.capacity === 0) {
        throw new RangeError(
          'ParticleEmitter: simulation "gpu" requires maxParticles > 0',
        );
      }
    }
    this.#gpuRadial = gpuRadial;
    this.#gpuFields = gpuFields;

    this.#emissionRate = assertFiniteAtLeast(
      options.emissionRate ?? 0,
      0,
      "emissionRate",
    );

    const bursts = options.bursts ?? [];
    const copiedBursts: ParticleBurst[] = [];
    for (let i = 0; i < bursts.length; i += 1) {
      const burst = bursts[i];
      assertFiniteAtLeast(burst.time, 0, `bursts[${String(i)}].time`);
      if (!Number.isSafeInteger(burst.count) || burst.count < 0) {
        throw new RangeError(
          `ParticleEmitter: bursts[${String(i)}].count must be a non-negative safe integer; received ${String(burst.count)}`,
        );
      }
      copiedBursts.push({ time: burst.time, count: burst.count });
    }
    this.#bursts = copiedBursts;
    this.#burstFired = new Uint8Array(copiedBursts.length);

    const lifetime = options.lifetime ?? {
      min: DEFAULT_PARTICLE_LIFETIME_SECONDS,
      max: DEFAULT_PARTICLE_LIFETIME_SECONDS,
    };
    this.#lifetimeMin = assertFiniteAbove(lifetime.min, 0, "lifetime.min");
    this.#lifetimeMax = assertFiniteAtLeast(
      lifetime.max,
      this.#lifetimeMin,
      "lifetime.max",
    );

    const speed = options.initialSpeed ?? { min: 0, max: 0 };
    this.#speedMin = assertFinite(speed.min, "initialSpeed.min");
    this.#speedMax = assertFiniteAtLeast(
      speed.max,
      this.#speedMin,
      "initialSpeed.max",
    );

    const size = options.size ?? {
      start: DEFAULT_PARTICLE_SIZE,
      end: DEFAULT_PARTICLE_SIZE,
    };
    this.#sizeRamp = copySizeRamp(size);
    this.#hasSizeStops =
      this.#sizeRamp.stops !== undefined && this.#sizeRamp.stops.length > 0;
    this.#startSize = assertFinite(size.start, "size.start");
    this.#endSize = assertFinite(size.end, "size.end");

    const color = options.color;
    this.#colorRamp = copyColorRamp(color);
    this.#hasColorStops =
      this.#colorRamp.stops !== undefined && this.#colorRamp.stops.length > 0;
    this.#startColor = copyColor(color?.start, "color.start");
    this.#endColor = copyColor(color?.end, "color.end");
    this.#startR = this.#startColor.r;
    this.#startG = this.#startColor.g;
    this.#startB = this.#startColor.b;
    this.#startA = this.#startColor.a;
    this.#endR = this.#endColor.r;
    this.#endG = this.#endColor.g;
    this.#endB = this.#endColor.b;
    this.#endA = this.#endColor.a;
    this.#constLifetime = this.#lifetimeMin === this.#lifetimeMax;
    this.#constSpeed =
      this.#speedMin === this.#speedMax && !Object.is(this.#speedMin, -0);

    const origin = options.position;
    this.#originX = assertFinite(origin?.x ?? 0, "position.x");
    this.#originY = assertFinite(origin?.y ?? 0, "position.y");
    this.#originZ = assertFinite(origin?.z ?? 0, "position.z");

    // Cone basis, derived once. A zero-length direction falls back to +Y (§7a).
    const dx = assertFinite(options.direction?.x ?? 0, "direction.x");
    const dy = assertFinite(options.direction?.y ?? 1, "direction.y");
    const dz = assertFinite(options.direction?.z ?? 0, "direction.z");
    const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const axisX = length > 0 ? dx / length : 0;
    const axisY = length > 0 ? dy / length : 1;
    const axisZ = length > 0 ? dz / length : 0;
    this.#dirX = axisX;
    this.#dirY = axisY;
    this.#dirZ = axisZ;

    // tangentA = normalize(axis × e), where e is the world axis least aligned
    // with `axis` — that choice keeps the cross product well away from zero, and
    // being a pure function of `axis` keeps the basis reproducible (§33).
    const absX = Math.abs(axisX);
    const absY = Math.abs(axisY);
    const absZ = Math.abs(axisZ);
    let ex = 0;
    let ey = 0;
    let ez = 0;
    if (absX <= absY && absX <= absZ) {
      ex = 1;
    } else if (absY <= absZ) {
      ey = 1;
    } else {
      ez = 1;
    }
    const crossX = axisY * ez - axisZ * ey;
    const crossY = axisZ * ex - axisX * ez;
    const crossZ = axisX * ey - axisY * ex;
    const crossLength = Math.sqrt(
      crossX * crossX + crossY * crossY + crossZ * crossZ,
    );
    this.#tanAX = crossX / crossLength;
    this.#tanAY = crossY / crossLength;
    this.#tanAZ = crossZ / crossLength;
    // tangentB = axis × tangentA — already unit, since both are unit and
    // perpendicular.
    this.#tanBX = axisY * this.#tanAZ - axisZ * this.#tanAY;
    this.#tanBY = axisZ * this.#tanAX - axisX * this.#tanAZ;
    this.#tanBZ = axisX * this.#tanAY - axisY * this.#tanAX;

    const spreadAngle = assertFinite(options.spreadAngle ?? 0, "spreadAngle");
    if (spreadAngle < 0 || spreadAngle > Math.PI) {
      throw new RangeError(
        `ParticleEmitter: spreadAngle must be a cone half-angle in [0, π] radians (§7a); received ${String(spreadAngle)}`,
      );
    }
    const cosSpread = Math.cos(spreadAngle);
    this.#oneMinusCosSpread = 1 - cosSpread;
    this.#zeroSpread =
      cosSpread === 1 &&
      !Object.is(axisX, -0) &&
      !Object.is(axisY, -0) &&
      !Object.is(axisZ, -0);

    this.#gravityX = assertFinite(options.gravity?.x ?? 0, "gravity.x");
    this.#gravityY = assertFinite(options.gravity?.y ?? 0, "gravity.y");
    this.#gravityZ = assertFinite(options.gravity?.z ?? 0, "gravity.z");

    this.#fields = options.fields === undefined ? [] : [...options.fields];
    const builtInDescs: BuiltinFieldDesc[] = [];
    let allBuiltIn = true;
    for (let i = 0; i < this.#fields.length; i += 1) {
      const desc = getBuiltinFieldDesc(this.#fields[i]);
      if (desc === undefined) {
        allBuiltIn = false;
        break;
      }
      builtInDescs.push(desc);
    }
    if (allBuiltIn) {
      // Fold any contiguous leading prefix of non-volumed uniform fields into
      // the starting gravity in exact left-to-right order (bit-identical §33).
      let fgx = this.#gravityX;
      let fgy = this.#gravityY;
      let fgz = this.#gravityZ;
      let start = 0;
      while (
        start < builtInDescs.length &&
        builtInDescs[start].kind === FIELD_UNIFORM
      ) {
        const u = builtInDescs[start];
        fgx += u.a;
        fgy += u.b;
        fgz += u.c;
        start += 1;
      }
      this.#fusedGravityX = fgx;
      this.#fusedGravityY = fgy;
      this.#fusedGravityZ = fgz;
      this.#fusedFields = start > 0 ? builtInDescs.slice(start) : builtInDescs;
      this.#fieldAccumulator = undefined;
    } else {
      this.#fusedGravityX = this.#gravityX;
      this.#fusedGravityY = this.#gravityY;
      this.#fusedGravityZ = this.#gravityZ;
      this.#fusedFields = undefined;
      this.#fieldAccumulator = this.#fields.some(
        (field) => field.sampleAll !== undefined,
      )
        ? new Float64Array(this.pool.capacity * 3)
        : undefined;
    }

    const planeY = options.collisionPlaneY;
    this.#hasPlane = planeY !== undefined;
    this.#planeY =
      planeY === undefined ? 0 : assertFinite(planeY, "collisionPlaneY");
    this.#restitution = assertFiniteAtLeast(
      options.restitution ?? DEFAULT_PARTICLE_RESTITUTION,
      0,
      "restitution",
    );

    const trail = resolveTrailOptions(options.trail);
    this.#gpuTrailLength = simulation === "gpu" ? (trail?.length ?? 0) : 0;
    if (trail === undefined) {
      this.#trail = undefined;
      this.#trailMinDistance = 0;
      this.#trailHeadWidth = -1;
      this.#trailTailWidthFactor = 0;
    } else {
      this.#trail = this.#gpuTrailLength
        ? undefined
        : new ParticleTrailStore(this.pool.capacity, trail.length!);
      this.#trailMinDistance = trail.minDistance!;
      this.#trailHeadWidth = trail.width!;
      this.#trailTailWidthFactor = trail.tailWidthFactor!;
    }
  }

  /** Live particle count — `pool.aliveCount`. */
  get particleCount(): number {
    return this.pool.aliveCount;
  }

  /** Emitter-local time in seconds: the sum of every `deltaSeconds` stepped so far. */
  get elapsedTime(): number {
    return this.#elapsedTime;
  }

  /** Particles successfully spawned since construction or {@link ParticleEmitter.reset}. */
  get emittedCount(): number {
    return this.#emittedCount;
  }

  /**
   * Spawns that found the pool full and were discarded. A non-zero value means
   * `maxParticles` is smaller than `emissionRate × lifetime` — the honest signal
   * that the budget, not the authoring, is shaping the effect.
   */
  get droppedCount(): number {
    return this.#droppedCount;
  }

  /** Fractional remainder of the emission accumulator, in `[0, 1)`. */
  get emissionAccumulator(): number {
    return this.#emissionAccumulator;
  }

  /** Plane height for §36 MVP collision, or `undefined` when collision is off. */
  get collisionPlaneY(): number | undefined {
    return this.#hasPlane ? this.#planeY : undefined;
  }

  /** §36 `collisions` option, as constructed. */
  get collisions(): ParticleCollisionMode {
    return this.#collisions;
  }

  /** Texture handle or `true`, or `undefined` when untextured. */
  get texture(): ParticleTexture | undefined {
    return this.#texture;
  }

  /** Whether billboards rotate from velocity (`atan2(vy, vx)`). */
  get alignToVelocity(): boolean {
    return this.#alignToVelocity;
  }

  /** Softness in `[0, 1]`. `0` keeps the default 8-float stream. */
  get softness(): number {
    return this.#softness;
  }

  /**
   * Instance-stream stride this emitter's renderable must allocate —
   * `8` by default, `10` when R-32 appearance is opted in.
   */
  get instanceFloats(): number {
    return this.#instanceFloats;
  }

  /** The GPU-applied field stack (empty on CPU emitters), declaration order. */
  get gpuFields(): readonly ParticleGpuField[] {
    return this.#gpuFields;
  }

  /** The GPU-applied radial field when it is the whole stack, or `undefined`. */
  get gpuRadial(): ParticleGpuRadialField | undefined {
    return this.#gpuRadial;
  }

  /** §36's `simulation` option, as constructed. */
  get simulationMode(): ParticleSimulationMode {
    return this.#simulation;
  }

  /** Whether this emitter records position-history trails. */
  get hasTrail(): boolean {
    return this.#trail !== undefined || this.#gpuTrailLength > 0;
  }

  /** CPU trail store. Device-resident trails have no host mirror. */
  get trailStore(): ParticleTrailStore | undefined {
    return this.#trail;
  }

  /** Trail ribbon head width in world units, or `-1` to use particle size. */
  get trailHeadWidth(): number {
    return this.#trailHeadWidth;
  }

  /** Tail width as a fraction of the head width. */
  get trailTailWidthFactor(): number {
    return this.#trailTailWidthFactor;
  }

  /**
   * Current size of live particle `index`, including multi-stop ramps when
   * configured. Endpoints come from the pool slot (spawn values). Allocates
   * nothing (§7b).
   */
  evaluateSize(index: number): number {
    const pool = this.pool;
    const t = pool.getNormalizedAge(index);
    const sizeBase = index * 2;
    const start = pool.sizes[sizeBase];
    const end = pool.sizes[sizeBase + 1];
    const stops = this.#sizeRamp.stops;
    if (stops === undefined || stops.length === 0) {
      return start + (end - start) * t;
    }
    const scratch = this.#sizeRampScratch;
    scratch.start = start;
    scratch.end = end;
    scratch.stops = stops;
    return evaluateLifetimeRampNumber(scratch, t);
  }

  /**
   * Current colour of live particle `index`, including multi-stop ramps when
   * configured. Writes straight RGBA into `out`; endpoints come from the pool.
   * Allocates nothing (§7b).
   */
  evaluateColor(index: number, out: Vector4): Vector4 {
    const pool = this.pool;
    const t = pool.getNormalizedAge(index);
    const colors = pool.colors;
    const base = index * 8;
    const sr = colors[base];
    const sg = colors[base + 1];
    const sb = colors[base + 2];
    const sa = colors[base + 3];
    const er = colors[base + 4];
    const eg = colors[base + 5];
    const eb = colors[base + 6];
    const ea = colors[base + 7];
    const stops = this.#colorRamp.stops;
    if (stops === undefined || stops.length === 0) {
      return out.set(
        sr + (er - sr) * t,
        sg + (eg - sg) * t,
        sb + (eb - sb) * t,
        sa + (ea - sa) * t,
      );
    }
    const scratch = this.#colorRampScratch;
    scratch.start.r = sr;
    scratch.start.g = sg;
    scratch.start.b = sb;
    scratch.start.a = sa;
    scratch.end.r = er;
    scratch.end.g = eg;
    scratch.end.b = eb;
    scratch.end.a = ea;
    scratch.stops = stops;
    const color = evaluateLifetimeRampColorInto(scratch, t, this.#colorOut);
    return out.set(color.r, color.g, color.b, color.a);
  }

  /**
   * The bound GPU driver, or `null` — non-`null` exactly when this is a
   * `simulation: "gpu"` emitter that has been wired
   * ({@link ParticleEmitter.bindGpuSimulation}).
   */
  get gpuSimulation(): ParticleGpuSimulation | null {
    return this.#gpu;
  }

  /**
   * Wires a `simulation: "gpu"` emitter to its device driver (module header,
   * "GPU mode"; the contract and posture live on
   * {@link ParticleGpuSimulation}).
   *
   * Binding is **once**: the driver owns device state this emitter's whole
   * history flows into, and a mid-life swap would splice two unrelated
   * device histories. A driver whose device died takes the particle state
   * with it — build a new emitter (§34 posture).
   *
   * @throws FourError `INVALID_APPLICATION_STATE` on a CPU-mode emitter, a
   * second bind, or a driver whose `capacity` differs from the pool's.
   */
  bindGpuSimulation(simulation: ParticleGpuSimulation): void {
    if (this.#simulation !== "gpu") {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        'bindGpuSimulation: this emitter is not simulation "gpu" (§36)',
      );
    }
    if (this.#gpu !== null) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "This emitter already has a GPU simulation bound (binding is once)",
      );
    }
    if (simulation.capacity !== this.pool.capacity) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "bindGpuSimulation: the driver's capacity must equal the pool's (§36)",
        {
          context: {
            driverCapacity: simulation.capacity,
            poolCapacity: this.pool.capacity,
          },
        },
      );
    }
    if (this.#gpuTrailLength > 0) {
      if (!simulation.enableTrails)
        throw new FourError(
          "UNSUPPORTED_GPU_FEATURE",
          "The bound GPU simulation does not support particle trails.",
        );
      simulation.enableTrails(
        this.#gpuTrailLength,
        this.#trailMinDistance,
        this.#trailHeadWidth,
        this.#trailTailWidthFactor,
      );
    }
    this.#gpu = simulation;
  }

  /**
   * Advances the simulation by `deltaSeconds` (§7a: seconds), sampling force
   * fields at absolute simulation time `time`.
   *
   * `time` defaults to {@link ParticleEmitter.elapsedTime}, which makes a
   * standalone emitter self-consistent; the §39 loop passes the simulation
   * clock instead. It is used **only** for field sampling — bursts and emission
   * are scheduled on emitter-local elapsed time, so an emitter behaves the same
   * whether it was created at simulation time 0 or 900.
   *
   * `deltaSeconds === 0` is a legal no-op step: nothing moves, nothing ages, no
   * burst window opens (the window `[elapsed, elapsed)` is empty) and the
   * accumulator gains nothing.
   *
   * @throws RangeError if `deltaSeconds` is not a finite number `>= 0`, or if
   * `time` is not finite. A negative step is rejected rather than run backwards:
   * ageing backwards would resurrect nothing (the particle is already gone) and
   * silently break the age invariant.
   */
  step(deltaSeconds: number, time: number = this.#elapsedTime): void {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds < 0) {
      throw new RangeError(
        `ParticleEmitter.step: deltaSeconds must be a finite number >= 0 (§7a: seconds); received ${String(deltaSeconds)}`,
      );
    }
    if (!Number.isFinite(time)) {
      throw new RangeError(
        `ParticleEmitter.step: time must be a finite number of seconds (§7a); received ${String(time)}`,
      );
    }

    if (this.#simulation === "gpu") {
      this.#simulateGpu(this.#requireGpu("step"), deltaSeconds, time);
    } else {
      this.#simulate(deltaSeconds, time);
    }
    this.#emitBursts(deltaSeconds);
    this.#emitFromRate(deltaSeconds);
    this.#elapsedTime += deltaSeconds;
  }

  /**
   * Spawns up to `count` particles immediately, using the same draw order as
   * automatic emission, and returns how many were actually created (the rest are
   * counted as dropped).
   *
   * This is the §36 "burst" primitive exposed directly, for effects driven by
   * game events rather than by the burst schedule.
   *
   * @throws RangeError if `count` is not a non-negative safe integer.
   */
  emit(count: number): number {
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new RangeError(
        `ParticleEmitter.emit: count must be a non-negative safe integer; received ${String(count)}`,
      );
    }
    if (this.#simulation === "gpu") {
      // Same guard as `step` (§85): a spawn the device never received would
      // be a particle that exists on the CPU and nowhere the drawn state
      // lives — the silent half-truth the WP-9.1 rule forbids.
      this.#requireGpu("emit");
    }
    return this.#spawnMany(count);
  }

  /**
   * Returns the emitter to its just-constructed state: pool emptied, stream
   * rewound to its seed, elapsed time, accumulator, burst schedule, and counters
   * zeroed. Stepping a reset emitter with the same deltas reproduces the
   * original run bit for bit (§33, §34).
   */
  reset(): this {
    this.pool.clear();
    this.random.reset();
    this.#burstFired.fill(0);
    this.#elapsedTime = 0;
    this.#emissionAccumulator = 0;
    this.#emittedCount = 0;
    this.#droppedCount = 0;
    this.#trail?.clear();
    return this;
  }

  /** Step phase 1 — integrate, collide, age, expire. See the module step order. */
  #simulate(deltaSeconds: number, time: number): void {
    const pool = this.pool;
    const startAlive = pool.aliveCount;
    if (startAlive === 0) {
      return;
    }

    const fused = this.#fusedFields;
    if (fused !== undefined) {
      const positions = pool.positions;
      const velocities = pool.velocities;
      const ages = pool.ages;
      const lifetimes = pool.lifetimes;
      const sizes = pool.sizes;
      const colors = pool.colors;
      const customValues = this.#poolCustomValues;
      const gx = this.#fusedGravityX;
      const gy = this.#fusedGravityY;
      const gz = this.#fusedGravityZ;
      const fLen = fused.length;
      const isSimple =
        this.#collisions === "none" &&
        !this.#hasPlane &&
        this.#trail === undefined;

      let alive: number;
      if (isSimple) {
        if (fLen === 0) {
          alive = simulateZeroFieldSimple(
            positions,
            velocities,
            ages,
            lifetimes,
            sizes,
            colors,
            customValues,
            startAlive,
            deltaSeconds,
            gx,
            gy,
            gz,
          );
        } else if (fLen === 1 && fused[0].kind === FIELD_DRAG) {
          alive = simulateDragSimple(
            positions,
            velocities,
            ages,
            lifetimes,
            sizes,
            colors,
            customValues,
            startAlive,
            deltaSeconds,
            gx,
            gy,
            gz,
            -fused[0].a,
          );
        } else if (
          fLen === 2 &&
          fused[0].kind === FIELD_DRAG &&
          fused[1].kind === FIELD_VORTEX
        ) {
          alive = simulateDragVortexSimple(
            positions,
            velocities,
            ages,
            lifetimes,
            sizes,
            colors,
            customValues,
            startAlive,
            deltaSeconds,
            gx,
            gy,
            gz,
            -fused[0].a,
            fused[1],
          );
        } else {
          alive = simulateFusedGeneral(
            positions,
            velocities,
            ages,
            lifetimes,
            sizes,
            colors,
            customValues,
            startAlive,
            deltaSeconds,
            time,
            gx,
            gy,
            gz,
            fused,
            false,
            false,
            0,
            0,
            undefined,
            0,
            this.#sampleForce,
          );
        }
      } else {
        alive = simulateFusedGeneral(
          positions,
          velocities,
          ages,
          lifetimes,
          sizes,
          colors,
          customValues,
          startAlive,
          deltaSeconds,
          time,
          gx,
          gy,
          gz,
          fused,
          this.#collisions === "depth-buffer",
          this.#hasPlane,
          this.#planeY,
          this.#restitution,
          this.#trail,
          this.#trailMinDistance,
          this.#sampleForce,
        );
      }
      if (alive !== startAlive) {
        this.#setPoolAliveCount(alive);
      }
      return;
    }

    const positions = pool.positions;
    const velocities = pool.velocities;
    const ages = pool.ages;
    const lifetimes = pool.lifetimes;
    const fields = this.#fields;
    const fieldCount = fields.length;
    const gx = this.#gravityX;
    const gy = this.#gravityY;
    const gz = this.#gravityZ;
    const hasDepthKill = this.#collisions === "depth-buffer";
    const hasPlane = this.#hasPlane;
    const planeY = this.#planeY;
    const restitution = this.#restitution;
    const trail = this.#trail;
    const trailMinDistance = this.#trailMinDistance;

    // --- R-34: §27 batched field sampling (custom/mixed field fallback) ---
    const accumulator =
      fieldCount > 0 && this.#fieldAccumulator !== undefined
        ? this.#fieldAccumulator
        : undefined;
    if (accumulator !== undefined) {
      for (let i = 0; i < startAlive; i += 1) {
        const base = i * 3;
        accumulator[base] = gx;
        accumulator[base + 1] = gy;
        accumulator[base + 2] = gz;
      }
      for (let f = 0; f < fieldCount; f += 1) {
        const field = fields[f];
        if (field.sampleAll !== undefined) {
          field.sampleAll(positions, velocities, startAlive, time, accumulator);
          continue;
        }
        for (let i = 0; i < startAlive; i += 1) {
          const base = i * 3;
          const position = this.#samplePosition.set(
            positions[base],
            positions[base + 1],
            positions[base + 2],
          );
          const velocity = this.#sampleVelocity.set(
            velocities[base],
            velocities[base + 1],
            velocities[base + 2],
          );
          const sampled = field.sample(
            position,
            velocity,
            time,
            this.#sampleForce,
          );
          accumulator[base] += sampled.x;
          accumulator[base + 1] += sampled.y;
          accumulator[base + 2] += sampled.z;
        }
      }
    }

    let index = 0;
    while (index < pool.aliveCount) {
      const base = index * 3;

      let ax = gx;
      let ay = gy;
      let az = gz;

      if (accumulator !== undefined) {
        ax = accumulator[base];
        ay = accumulator[base + 1];
        az = accumulator[base + 2];
      } else {
        const position = this.#samplePosition.set(
          positions[base],
          positions[base + 1],
          positions[base + 2],
        );
        const velocity = this.#sampleVelocity.set(
          velocities[base],
          velocities[base + 1],
          velocities[base + 2],
        );
        for (let f = 0; f < fieldCount; f += 1) {
          const sampled = fields[f].sample(
            position,
            velocity,
            time,
            this.#sampleForce,
          );
          ax += sampled.x;
          ay += sampled.y;
          az += sampled.z;
        }
      }

      // Semi-implicit Euler: velocity first, then position from the *new*
      // velocity.
      const vx = velocities[base] + ax * deltaSeconds;
      let vy = velocities[base + 1] + ay * deltaSeconds;
      const vz = velocities[base + 2] + az * deltaSeconds;
      const px = positions[base] + vx * deltaSeconds;
      let py = positions[base + 1] + vy * deltaSeconds;
      const pz = positions[base + 2] + vz * deltaSeconds;

      if (hasDepthKill) {
        if (py < planeY) {
          if (accumulator !== undefined) {
            const last = (pool.aliveCount - 1) * 3;
            accumulator[base] = accumulator[last];
            accumulator[base + 1] = accumulator[last + 1];
            accumulator[base + 2] = accumulator[last + 2];
          }
          if (trail !== undefined) {
            const last = pool.aliveCount - 1;
            if (index !== last) {
              trail.copySlot(last, index);
            }
          }
          this.#killPoolSlot(index);
          continue;
        }
      } else if (hasPlane && py < planeY) {
        py = planeY;
        if (vy < 0) {
          vy = -vy * restitution;
        }
      }

      velocities[base] = vx;
      velocities[base + 1] = vy;
      velocities[base + 2] = vz;
      positions[base] = px;
      positions[base + 1] = py;
      positions[base + 2] = pz;

      if (trail !== undefined) {
        trail.pushSample(index, px, py, pz, trailMinDistance);
      }

      ages[index] = ages[index] + deltaSeconds;

      if (ages[index] >= lifetimes[index]) {
        if (accumulator !== undefined) {
          const last = (pool.aliveCount - 1) * 3;
          accumulator[base] = accumulator[last];
          accumulator[base + 1] = accumulator[last + 1];
          accumulator[base + 2] = accumulator[last + 2];
        }
        if (trail !== undefined) {
          const last = pool.aliveCount - 1;
          if (index !== last) {
            trail.copySlot(last, index);
          }
        }
        this.#killPoolSlot(index);
      } else {
        index += 1;
      }
    }
  }

  /**
   * The bound GPU driver, or a loud `INVALID_APPLICATION_STATE` refusal —
   * an unbound GPU emitter must not silently simulate nothing (§85; module
   * header, "GPU mode").
   */
  #requireGpu(method: string): ParticleGpuSimulation {
    const gpu = this.#gpu;
    if (gpu === null) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `ParticleEmitter.${method}: no GPU simulation bound (§36) — call bindGpuSimulation first`,
      );
    }
    return gpu;
  }

  /**
   * Step phase 1, GPU mode — one `integrate()` over the pre-expiry live
   * count, then the CPU age/expiry scan with each swap-remove mirrored to
   * the device (module header, "GPU mode"; `types.ts` owns the call
   * contract).
   *
   * Integration is hoisted before the scan rather than interleaved as in
   * {@link ParticleEmitter.#simulate}: on the CPU the swap-remove re-process
   * guarantees every live particle integrates exactly once, and one batched
   * dispatch over `[0, aliveCount)` is the same guarantee — expiry reads
   * only ages and lifetimes, never positions, so the order between the two
   * halves is unobservable.
   */
  #simulateGpu(
    gpu: ParticleGpuSimulation,
    deltaSeconds: number,
    time: number,
  ): void {
    const pool = this.pool;
    const live = pool.aliveCount;
    if (live > 0 && deltaSeconds > 0) {
      const extras = this.#gpuIntegrateExtras(time);
      if (extras === undefined) {
        gpu.integrate(
          live,
          deltaSeconds,
          this.#gravityX,
          this.#gravityY,
          this.#gravityZ,
        );
      } else {
        gpu.integrate(
          live,
          deltaSeconds,
          this.#gravityX,
          this.#gravityY,
          this.#gravityZ,
          extras,
        );
      }
    }

    const ages = pool.ages;
    const lifetimes = pool.lifetimes;
    let index = 0;
    while (index < pool.aliveCount) {
      // Store first, then re-read — the CPU path's float32 expiry rule.
      ages[index] = ages[index] + deltaSeconds;
      if (ages[index] >= lifetimes[index]) {
        const last = pool.aliveCount - 1;
        if (index !== last) {
          // Mirror the swap the pool is about to perform, in the same
          // order, so slot contents on the device track slot contents in
          // the CPU channels exactly (`types.ts` on chained moves).
          gpu.moveSlot(last, index);
        }
        this.#killPoolSlot(index);
      } else {
        index += 1;
      }
    }
  }

  /** Step phase 2a — bursts whose time lies in `[elapsed, elapsed + dt)`. */
  #emitBursts(deltaSeconds: number): void {
    const bursts = this.#bursts;
    const from = this.#elapsedTime;
    const to = from + deltaSeconds;
    for (let i = 0; i < bursts.length; i += 1) {
      if (this.#burstFired[i] === 1) {
        continue;
      }
      const burst = bursts[i];
      if (burst.time >= from && burst.time < to) {
        this.#burstFired[i] = 1;
        this.#spawnMany(burst.count);
      }
    }
  }

  /** Step phase 2b — rate-driven emission through the fractional accumulator. */
  #emitFromRate(deltaSeconds: number): void {
    if (this.#emissionRate <= 0) {
      return;
    }
    this.#emissionAccumulator += this.#emissionRate * deltaSeconds;
    if (!Number.isFinite(this.#emissionAccumulator)) {
      // Only reachable when rate × dt overflows binary64 (both astronomically
      // large). Resetting keeps the accumulator from becoming a permanent NaN
      // that silently stops all emission; this step emits nothing.
      this.#emissionAccumulator = 0;
      return;
    }
    const whole = Math.floor(this.#emissionAccumulator);
    if (whole <= 0) {
      return;
    }
    this.#emissionAccumulator -= whole;
    this.#spawnMany(whole);
  }

  /**
   * Spawns `min(count, free capacity)` particles and counts the remainder as
   * dropped. The clamp is computed up front so a saturated emitter costs O(1)
   * rather than O(count).
   *
   * Writes every pool channel directly in one pass without pre-zeroing or
   * per-channel `#assertLive` checks, consuming exactly
   * {@link PARTICLE_DRAWS_PER_SPAWN} draws per particle in the pinned order.
   */
  #spawnMany(count: number): number {
    const pool = this.pool;
    const start = pool.aliveCount;
    const free = pool.capacity - start;
    const spawnable = count < free ? count : free;
    if (spawnable === 0) {
      this.#droppedCount += count;
      return 0;
    }

    const end = start + spawnable;
    const customValues = this.#poolCustomValues;
    const customLen = customValues.length;
    if (customLen > 0) {
      for (let c = 0; c < customLen; c += 1) {
        customValues[c].fill(0, start, end);
      }
    }

    const positions = pool.positions;
    const velocities = pool.velocities;
    const ages = pool.ages;
    const lifetimes = pool.lifetimes;
    const sizes = pool.sizes;
    const colors = pool.colors;

    const random = this.random;
    const lifetimeMin = this.#lifetimeMin;
    const lifetimeMax = this.#lifetimeMax;
    const speedMin = this.#speedMin;
    const speedMax = this.#speedMax;
    const constLifetime = this.#constLifetime;
    const constSpeed = this.#constSpeed;

    const originX = this.#originX;
    const originY = this.#originY;
    const originZ = this.#originZ;
    const dirX0 = this.#dirX;
    const dirY0 = this.#dirY;
    const dirZ0 = this.#dirZ;
    const tanAX = this.#tanAX;
    const tanAY = this.#tanAY;
    const tanAZ = this.#tanAZ;
    const tanBX = this.#tanBX;
    const tanBY = this.#tanBY;
    const tanBZ = this.#tanBZ;
    const oneMinusCosSpread = this.#oneMinusCosSpread;
    const zeroSpread = this.#zeroSpread;

    const startSize = this.#startSize;
    const endSize = this.#endSize;
    const sr = this.#startR;
    const sg = this.#startG;
    const sb = this.#startB;
    const sa = this.#startA;
    const er = this.#endR;
    const eg = this.#endG;
    const eb = this.#endB;
    const ea = this.#endA;

    const trail = this.#trail;
    const gpu = this.#gpu;
    const hasTrail = trail !== undefined;
    const hasGpu = gpu !== null;

    if (!hasGpu) {
      this.#setPoolAliveCount(end);
    }

    let vecBase = start * 3;
    let sizeBase = start * 2;
    let colorBase = start * 8;

    for (let index = start; index < end; index += 1) {
      // Draw order is a contract — see the module note. Always 4 draws per
      // spawned particle in exact order: lifetime, speed, azimuth, polar.
      let lifetime: number;
      if (constLifetime) {
        random.nextUint32();
        lifetime = lifetimeMin;
      } else {
        lifetime = random.nextRange(lifetimeMin, lifetimeMax);
      }
      let speed: number;
      if (constSpeed) {
        random.nextUint32();
        speed = speedMin;
      } else {
        speed = random.nextRange(speedMin, speedMax);
      }

      let dirX: number;
      let dirY: number;
      let dirZ: number;
      if (zeroSpread) {
        random.nextUint32();
        random.nextUint32();
        dirX = dirX0;
        dirY = dirY0;
        dirZ = dirZ0;
      } else {
        const azimuth = random.nextRange(0, TAU);
        const polar = random.nextFloat01();
        const cosTheta = 1 - polar * oneMinusCosSpread;
        const sinThetaSq = 1 - cosTheta * cosTheta;
        const sinTheta = sinThetaSq > 0 ? Math.sqrt(sinThetaSq) : 0;
        const cosAzimuth = Math.cos(azimuth);
        const sinAzimuth = Math.sin(azimuth);

        dirX =
          dirX0 * cosTheta +
          (tanAX * cosAzimuth + tanBX * sinAzimuth) * sinTheta;
        dirY =
          dirY0 * cosTheta +
          (tanAY * cosAzimuth + tanBY * sinAzimuth) * sinTheta;
        dirZ =
          dirZ0 * cosTheta +
          (tanAZ * cosAzimuth + tanBZ * sinAzimuth) * sinTheta;
      }

      positions[vecBase] = originX;
      positions[vecBase + 1] = originY;
      positions[vecBase + 2] = originZ;
      velocities[vecBase] = dirX * speed;
      velocities[vecBase + 1] = dirY * speed;
      velocities[vecBase + 2] = dirZ * speed;
      ages[index] = 0;
      lifetimes[index] = lifetime;
      sizes[sizeBase] = startSize;
      sizes[sizeBase + 1] = endSize;
      colors[colorBase] = sr;
      colors[colorBase + 1] = sg;
      colors[colorBase + 2] = sb;
      colors[colorBase + 3] = sa;
      colors[colorBase + 4] = er;
      colors[colorBase + 5] = eg;
      colors[colorBase + 6] = eb;
      colors[colorBase + 7] = ea;

      if (hasTrail) {
        trail.resetSlot(index);
        trail.pushSample(index, originX, originY, originZ, 0);
      }
      if (hasGpu) {
        this.#setPoolAliveCount(index + 1);
        gpu.writeSpawn(
          index,
          positions[vecBase],
          positions[vecBase + 1],
          positions[vecBase + 2],
          velocities[vecBase],
          velocities[vecBase + 1],
          velocities[vecBase + 2],
        );
      }

      vecBase += 3;
      sizeBase += 2;
      colorBase += 8;
    }

    this.#emittedCount += spawnable;
    this.#droppedCount += count - spawnable;
    return spawnable;
  }

  /**
   * GPU integrate extras, or `undefined` on the gravity-only path so a
   * 5-argument driver recording stays identical.
   */
  #gpuIntegrateExtras(time: number): ParticleGpuIntegrateExtras | undefined {
    if (this.#gpuFields.length === 0 && this.#collisions !== "depth-buffer") {
      return undefined;
    }
    const extras: {
      radial?: ParticleGpuRadialField;
      fields?: readonly ParticleGpuField[];
      time?: number;
      collisionGroundY?: number;
      collisions?: ParticleCollisionMode;
    } = {};
    if (this.#gpuRadial !== undefined) {
      extras.radial = this.#gpuRadial;
    } else if (this.#gpuFields.length > 0) {
      extras.fields = this.#gpuFields;
      extras.time = time;
    }
    if (this.#collisions === "depth-buffer") {
      extras.collisions = "depth-buffer";
      extras.collisionGroundY = this.#planeY;
    }
    return extras;
  }
}

/**
 * Collects the GPU-expressible field stack in declaration order (the CPU
 * summation order), refusing hand-written fields and stacks longer than
 * {@link MAX_GPU_FIELDS}.
 */
function resolveGpuFields(
  fields: readonly ParticleForceField[],
): readonly ParticleGpuField[] {
  if (fields.length > MAX_GPU_FIELDS) {
    throw new RangeError(
      `ParticleEmitter: simulation "gpu" accepts at most ${String(MAX_GPU_FIELDS)} fields (§27 GPU field stack); received ${String(fields.length)}`,
    );
  }
  const stack: ParticleGpuField[] = [];
  for (let i = 0; i < fields.length; i += 1) {
    const gpuField = fields[i]?.gpuField;
    if (gpuField === undefined) {
      throw new RangeError(
        'ParticleEmitter: simulation "gpu" does not accept a hand-written or nested-volume field; use the built-in §27 fields (radial, uniform gravity, drag, wind, vortex, turbulence, or one volumeField over them)',
      );
    }
    stack.push(gpuField);
  }
  return stack;
}

/** Rejects a non-finite option. */
function assertFinite(value: number, name: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(
      `ParticleEmitter: ${name} must be a finite number; received ${String(value)}`,
    );
  }
  return value;
}

/** Rejects a non-finite option or one below `bound`. */
function assertFiniteAtLeast(
  value: number,
  bound: number,
  name: string,
): number {
  if (!Number.isFinite(value) || value < bound) {
    throw new RangeError(
      `ParticleEmitter: ${name} must be a finite number >= ${String(bound)}; received ${String(value)}`,
    );
  }
  return value;
}

/** Rejects a non-finite option or one not strictly above `bound`. */
function assertFiniteAbove(value: number, bound: number, name: string): number {
  if (!Number.isFinite(value) || value <= bound) {
    throw new RangeError(
      `ParticleEmitter: ${name} must be a finite number > ${String(bound)}; received ${String(value)}`,
    );
  }
  return value;
}

/** Validates and copies a colour endpoint; `undefined` becomes opaque white. */
function copyColor(
  color: ParticleColor | undefined,
  name: string,
): ParticleColor {
  if (color === undefined) {
    return { r: 1, g: 1, b: 1, a: 1 };
  }
  return {
    r: assertFinite(color.r, `${name}.r`),
    g: assertFinite(color.g, `${name}.g`),
    b: assertFinite(color.b, `${name}.b`),
    a: assertFinite(color.a, `${name}.a`),
  };
}

function copySizeRamp(
  ramp: ParticleLifetimeRamp<number>,
): ParticleLifetimeRamp<number> {
  const stops = ramp.stops;
  if (stops === undefined) {
    return { start: ramp.start, end: ramp.end };
  }
  const copied: ParticleLifetimeStop<number>[] = [];
  for (let i = 0; i < stops.length; i += 1) {
    const stop = stops[i];
    assertFinite(stop.t, `size.stops[${String(i)}].t`);
    if (stop.t <= 0 || stop.t >= 1) {
      throw new RangeError(
        `ParticleEmitter: size.stops[${String(i)}].t must be in (0, 1); received ${String(stop.t)}`,
      );
    }
    if (i > 0 && stop.t <= stops[i - 1].t) {
      throw new RangeError(
        `ParticleEmitter: size.stops must be sorted ascending by t`,
      );
    }
    copied.push({
      t: stop.t,
      value: assertFinite(stop.value, `size.stops[${String(i)}].value`),
    });
  }
  return { start: ramp.start, end: ramp.end, stops: copied };
}

function copyColorRamp(
  ramp: ParticleLifetimeRamp<ParticleColor> | undefined,
): ParticleLifetimeRamp<ParticleColor> {
  const start = copyColor(ramp?.start, "color.start");
  const end = copyColor(ramp?.end, "color.end");
  const stops = ramp?.stops;
  if (stops === undefined) {
    return { start, end };
  }
  const copied: ParticleLifetimeStop<ParticleColor>[] = [];
  for (let i = 0; i < stops.length; i += 1) {
    const stop = stops[i];
    assertFinite(stop.t, `color.stops[${String(i)}].t`);
    if (stop.t <= 0 || stop.t >= 1) {
      throw new RangeError(
        `ParticleEmitter: color.stops[${String(i)}].t must be in (0, 1); received ${String(stop.t)}`,
      );
    }
    if (i > 0 && stop.t <= stops[i - 1].t) {
      throw new RangeError(
        `ParticleEmitter: color.stops must be sorted ascending by t`,
      );
    }
    copied.push({
      t: stop.t,
      value: copyColor(stop.value, `color.stops[${String(i)}]`),
    });
  }
  return { start, end, stops: copied };
}

/** Package-internal accessor wired via `ParticleEmitter`'s static block. */
export function getEmitterRampInternals(
  emitter: ParticleEmitter,
): EmitterRampInternals {
  return extractEmitterRampInternals(emitter);
}

/**
 * Swap-removes expired slot `index` without `#assertLive` overhead.
 */
function expireSlot(
  positions: Float32Array,
  velocities: Float32Array,
  ages: Float32Array,
  lifetimes: Float32Array,
  sizes: Float32Array,
  colors: Float32Array,
  customValues: readonly Float32Array[],
  trail: ParticleTrailStore | undefined,
  index: number,
  alive: number,
): number {
  const last = alive - 1;
  if (index < last) {
    copyPoolSlot(
      positions,
      velocities,
      ages,
      lifetimes,
      sizes,
      colors,
      customValues,
      last,
      index,
    );
    if (trail !== undefined) {
      trail.copySlot(last, index);
    }
  }
  return last;
}

/**
 * Fused single-pass simulation for constant acceleration only (0 fields or
 * uniform gravity fields), no collision plane, no trail.
 */
function simulateZeroFieldSimple(
  positions: Float32Array,
  velocities: Float32Array,
  ages: Float32Array,
  lifetimes: Float32Array,
  sizes: Float32Array,
  colors: Float32Array,
  customValues: readonly Float32Array[],
  startAlive: number,
  dt: number,
  gx: number,
  gy: number,
  gz: number,
): number {
  const gxDt = gx * dt;
  const gyDt = gy * dt;
  const gzDt = gz * dt;
  let alive = startAlive;
  let index = 0;
  let base = 0;
  while (index < alive) {
    ages[index] = ages[index] + dt;
    if (ages[index] >= lifetimes[index]) {
      alive = expireSlot(
        positions,
        velocities,
        ages,
        lifetimes,
        sizes,
        colors,
        customValues,
        undefined,
        index,
        alive,
      );
      continue;
    }
    const vx = velocities[base] + gxDt;
    const vy = velocities[base + 1] + gyDt;
    const vz = velocities[base + 2] + gzDt;
    velocities[base] = vx;
    velocities[base + 1] = vy;
    velocities[base + 2] = vz;
    positions[base] = positions[base] + vx * dt;
    positions[base + 1] = positions[base + 1] + vy * dt;
    positions[base + 2] = positions[base + 2] + vz * dt;
    index += 1;
    base += 3;
  }
  return alive;
}

/**
 * Fused single-pass simulation for constant acceleration + linear drag,
 * no collision plane, no trail.
 */
function simulateDragSimple(
  positions: Float32Array,
  velocities: Float32Array,
  ages: Float32Array,
  lifetimes: Float32Array,
  sizes: Float32Array,
  colors: Float32Array,
  customValues: readonly Float32Array[],
  startAlive: number,
  dt: number,
  gx: number,
  gy: number,
  gz: number,
  negC: number,
): number {
  let alive = startAlive;
  let index = 0;
  let base = 0;
  while (index < alive) {
    ages[index] = ages[index] + dt;
    if (ages[index] >= lifetimes[index]) {
      alive = expireSlot(
        positions,
        velocities,
        ages,
        lifetimes,
        sizes,
        colors,
        customValues,
        undefined,
        index,
        alive,
      );
      continue;
    }
    const vx0 = velocities[base];
    const vx = vx0 + (gx + negC * vx0) * dt;
    velocities[base] = vx;
    positions[base] = positions[base] + vx * dt;

    const vy0 = velocities[base + 1];
    const vy = vy0 + (gy + negC * vy0) * dt;
    velocities[base + 1] = vy;
    positions[base + 1] = positions[base + 1] + vy * dt;

    const vz0 = velocities[base + 2];
    const vz = vz0 + (gz + negC * vz0) * dt;
    velocities[base + 2] = vz;
    positions[base + 2] = positions[base + 2] + vz * dt;
    index += 1;
    base += 3;
  }
  return alive;
}

/**
 * Fused single-pass simulation for constant acceleration + linear drag +
 * vortex, no collision plane, no trail (§112 headline & churn stack).
 */
function simulateDragVortexSimple(
  positions: Float32Array,
  velocities: Float32Array,
  ages: Float32Array,
  lifetimes: Float32Array,
  sizes: Float32Array,
  colors: Float32Array,
  customValues: readonly Float32Array[],
  startAlive: number,
  dt: number,
  gx: number,
  gy: number,
  gz: number,
  negC: number,
  vortex: BuiltinFieldDesc,
): number {
  const vcx = vortex.a;
  const vcy = vortex.b;
  const vcz = vortex.c;
  const vax = vortex.d;
  const vay = vortex.e;
  const vaz = vortex.f;
  const vs = vortex.g;
  const vminDist = vortex.h;
  let alive = startAlive;
  let index = 0;
  let base = 0;

  if (
    vax === 0 &&
    vaz === 0 &&
    vay === 1 &&
    !Object.is(gx, -0) &&
    !Object.is(gy, -0) &&
    !Object.is(gz, -0)
  ) {
    // Fast path for +Y vertical vortex (§7a Y-up default): eliminates 6 live
    // register constants so the loop stays completely in XMM registers while
    // remaining 100% bit-identical to the general cross product.
    while (index < alive) {
      ages[index] = ages[index] + dt;
      if (ages[index] >= lifetimes[index]) {
        alive = expireSlot(
          positions,
          velocities,
          ages,
          lifetimes,
          sizes,
          colors,
          customValues,
          undefined,
          index,
          alive,
        );
        continue;
      }
      const px0 = positions[base];
      const pz0 = positions[base + 2];
      const rx = px0 - vcx;
      const rz = pz0 - vcz;
      const distSq = rz * rz + rx * rx;
      let fx = 0;
      let fz = 0;
      if (distSq !== 0) {
        const distance = Math.sqrt(distSq);
        const clamped = distance < vminDist ? vminDist : distance;
        const scale = vs / (clamped * distance);
        fx = rz * scale;
        fz = -rx * scale;
      }

      const vx0 = velocities[base];
      const vx = vx0 + (gx + negC * vx0 + fx) * dt;
      velocities[base] = vx;
      positions[base] = px0 + vx * dt;

      const vy0 = velocities[base + 1];
      const vy = vy0 + (gy + negC * vy0) * dt;
      velocities[base + 1] = vy;
      positions[base + 1] = positions[base + 1] + vy * dt;

      const vz0 = velocities[base + 2];
      const vz = vz0 + (gz + negC * vz0 + fz) * dt;
      velocities[base + 2] = vz;
      positions[base + 2] = pz0 + vz * dt;
      index += 1;
      base += 3;
    }
    return alive;
  }

  while (index < alive) {
    ages[index] = ages[index] + dt;
    if (ages[index] >= lifetimes[index]) {
      alive = expireSlot(
        positions,
        velocities,
        ages,
        lifetimes,
        sizes,
        colors,
        customValues,
        undefined,
        index,
        alive,
      );
      continue;
    }
    const px0 = positions[base];
    const py0 = positions[base + 1];
    const pz0 = positions[base + 2];
    const rx = px0 - vcx;
    const ry = py0 - vcy;
    const rz = pz0 - vcz;
    const tx = vay * rz - vaz * ry;
    const ty = vaz * rx - vax * rz;
    const tz = vax * ry - vay * rx;
    const distSq = tx * tx + ty * ty + tz * tz;
    let fx = 0;
    let fy = 0;
    let fz = 0;
    if (distSq !== 0) {
      const distance = Math.sqrt(distSq);
      const clamped = distance < vminDist ? vminDist : distance;
      const scale = vs / (clamped * distance);
      fx = tx * scale;
      fy = ty * scale;
      fz = tz * scale;
    }

    const vx0 = velocities[base];
    const vx = vx0 + (gx + negC * vx0 + fx) * dt;
    velocities[base] = vx;
    positions[base] = px0 + vx * dt;

    const vy0 = velocities[base + 1];
    const vy = vy0 + (gy + negC * vy0 + fy) * dt;
    velocities[base + 1] = vy;
    positions[base + 1] = py0 + vy * dt;

    const vz0 = velocities[base + 2];
    const vz = vz0 + (gz + negC * vz0 + fz) * dt;
    velocities[base + 2] = vz;
    positions[base + 2] = pz0 + vz * dt;
    index += 1;
    base += 3;
  }
  return alive;
}

/**
 * General single-pass fused simulation for any stack of built-in §27 fields
 * (including volumes, turbulence, wind, radial, spring) with optional plane
 * collision, depth-buffer ground kill, and trails.
 */
function simulateFusedGeneral(
  positions: Float32Array,
  velocities: Float32Array,
  ages: Float32Array,
  lifetimes: Float32Array,
  sizes: Float32Array,
  colors: Float32Array,
  customValues: readonly Float32Array[],
  startAlive: number,
  dt: number,
  time: number,
  gx: number,
  gy: number,
  gz: number,
  fusedFields: readonly BuiltinFieldDesc[],
  hasDepthKill: boolean,
  hasPlane: boolean,
  planeY: number,
  restitution: number,
  trail: ParticleTrailStore | undefined,
  trailMinDistance: number,
  scratchForce: Vector3,
): number {
  const fLen = fusedFields.length;
  let alive = startAlive;
  let index = 0;
  let base = 0;
  while (index < alive) {
    ages[index] = ages[index] + dt;
    if (ages[index] >= lifetimes[index]) {
      alive = expireSlot(
        positions,
        velocities,
        ages,
        lifetimes,
        sizes,
        colors,
        customValues,
        trail,
        index,
        alive,
      );
      continue;
    }

    const px0 = positions[base];
    const py0 = positions[base + 1];
    const pz0 = positions[base + 2];
    const vx0 = velocities[base];
    const vy0 = velocities[base + 1];
    const vz0 = velocities[base + 2];

    let ax = gx;
    let ay = gy;
    let az = gz;
    for (let f = 0; f < fLen; f += 1) {
      evalBuiltinFieldInto(
        fusedFields[f],
        px0,
        py0,
        pz0,
        vx0,
        vy0,
        vz0,
        time,
        scratchForce,
      );
      ax += scratchForce.x;
      ay += scratchForce.y;
      az += scratchForce.z;
    }

    const vx = vx0 + ax * dt;
    let vy = vy0 + ay * dt;
    const vz = vz0 + az * dt;
    const px = px0 + vx * dt;
    let py = py0 + vy * dt;
    const pz = pz0 + vz * dt;

    if (hasDepthKill) {
      if (py < planeY) {
        const last = alive - 1;
        if (index !== last) {
          copyPoolSlot(
            positions,
            velocities,
            ages,
            lifetimes,
            sizes,
            colors,
            customValues,
            last,
            index,
          );
          if (trail !== undefined) {
            trail.copySlot(last, index);
          }
        }
        alive = last;
        continue;
      }
    } else if (hasPlane && py < planeY) {
      py = planeY;
      if (vy < 0) {
        vy = -vy * restitution;
      }
    }

    velocities[base] = vx;
    velocities[base + 1] = vy;
    velocities[base + 2] = vz;
    positions[base] = px;
    positions[base + 1] = py;
    positions[base + 2] = pz;
    if (trail !== undefined) {
      trail.pushSample(index, px, py, pz, trailMinDistance);
    }
    index += 1;
    base += 3;
  }
  return alive;
}
