# fourJS - Component Reference

Use the [package map](OVERVIEW.md#package-map) to open a package’s
README, source or tests. This page explains how the components work together.
See [public APIs](API.md), [frame order](DATAFLOW.md) and the
[dependency rules](ARCHITECTURE.md#layering-and-the-frozen-dependency-matrix).
Section numbers refer to the [specification](../SPECIFICATION.md).

## Table of Contents

1. [Overview](#overview)
2. [The §6a Component Model](#the-6a-component-model)
3. [Node Types](#node-types)
4. [Foundation Layer](#foundation-layer)
5. [Scene & Time Layer](#scene--time-layer)
6. [Motion & Animation Layer](#motion--animation-layer)
7. [Physics Layer](#physics-layer)
8. [Rendering Layer](#rendering-layer)
9. [Application Layer](#application-layer)
10. [Package Dependencies](#package-dependencies)

---

## Overview

fourJS is a Bun workspace of 26 packages (25 scoped packages and the `fourJS` umbrella), layered strictly by the §3.1 dependency matrix — never add or reverse an edge:

```
┌─────────────────────────────────────────────────────────────────────────┐
│  Application   │  fourJS · input · assets · text · ui · serialization · │
│                │  diagnostics                                           │
├─────────────────────────────────────────────────────────────────────────┤
│  Rendering     │  geometry · materials · render (interface) ·           │
│                │  render-webgl · render-webgpu · render-canvas ·        │
│                │  render-svg                                            │
├─────────────────────────────────────────────────────────────────────────┤
│  Physics       │  physics · physics-rapier · physics-physjs             │
│                │  particles · physics-box2d · physics-soft              │
├─────────────────────────────────────────────────────────────────────────┤
│  Motion &      │  motion (time, §10 loop, §39 registry, kinematics) ·   │
│  Animation     │  animation (tweens, timelines, clips, mixer)           │
├─────────────────────────────────────────────────────────────────────────┤
│  Scene & Time  │  scene (nodes, transforms, §42 authority, cameras,     │
│                │  lights, §43 pose buffer)                              │
├─────────────────────────────────────────────────────────────────────────┤
│  Foundation    │  core (components, events, errors, RNG) · math         │
│                │  wasm-kernels                                           │
└─────────────────────────────────────────────────────────────────────────┘
```

The [file inventory](repo-tools/FILE_INVENTORY.md) records the source and test census.
Use `bun run tools:deps:full` to regenerate the reports. All 26 workspace packages contain
implementations. The [package map](OVERVIEW.md#package-map)
summarizes their roles.

Conventions in force everywhere (§7a/§7b): right-handed **Y-up world in both 2D and 3D** (2D gravity is negative Y), radians, **all times in seconds**, mutable math types with `out`-parameter hot paths, deterministic iteration (insertion order, never hash-map order), no wall clocks or unseeded RNG in engine code (§33).

---

## The §6a Component Model

Behavior and state attach to nodes as **components**, keyed by class. The contract lives in `@fourjs/core` (`component.ts`) and `Node` delegates to a private `ComponentRegistry`:

```typescript
export interface ComponentHost {
  addComponent<T extends Component>(component: T): T;
  getComponent<T extends Component>(type: ComponentType<T>): T | undefined;
  removeComponent(component: Component): boolean;
}

export interface Component {
  readonly host: ComponentHost | null; // assigned only by the registry
  onAttach?(host: ComponentHost): void;
  onDetach?(host: ComponentHost): void;
  dispose?(): void;
}

export type ComponentType<T extends Component> = {
  readonly typeName: string; // registry key AND the §79 serialization name
  new (...args: never[]): T;
};
```

Rules (§6a, plan D2):

- **At most one component of a given type per host** — adding a second replaces the first with a development warning.
- Lifecycle is explicit: `onAttach` after registration, `onDetach` on removal or replacement; **detaching does not dispose**.
- Components are keyed by `static readonly typeName`, which doubles as the §79 serialization type name.

The components that ship today: `RigidBody` and `Collider` (`@fourjs/physics`), `MotionComponent` (`@fourjs/motion`), `PoseTarget` (`@fourjs/scene`, the §19 blending target). Joints are deliberately **not** components — they register on the world (`world.addJoint`, plan P6-3). Usage:

```typescript
const ball = new Group();
ball.transformAuthority = "physics"; // §42: the solver owns the pose
ball.addComponent(new RigidBody({ type: "dynamic" }));
ball.addComponent(new Collider({ shape: { type: "circle", radius: 0.5 } }));
world.addBody(ball);
```

---

## Node Types

Everything in the scene is a `Node` (single inheritance extending `EventEmitter<NodeEventMap>`, plan D1). The concrete node types, by owning package:

| Node type                                                      | Package             | Role                                                                                                             |
| -------------------------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `Node` / `Group` / `Scene`                                     | `@fourjs/scene`     | Hierarchy base, plain container, root (§6, §46)                                                                  |
| `Bone`                                                         | `@fourjs/scene`     | §54 joint — an ordinary node; `Skeleton` is shared palette state, not a node                                     |
| `Camera` (abstract), `OrthographicCamera`, `PerspectiveCamera` | `@fourjs/scene`     | §47 cameras — a camera is a node (spec rev 1.3 placement)                                                        |
| `DirectionalLight`                                             | `@fourjs/scene`     | §68 MVP lighting — shines along its node's −Z world axis; scene-wide ambient is `Scene.ambientLight`, not a node |
| `Renderable`                                                   | `@fourjs/render`    | §49 geometry + material drawable                                                                                 |
| `Sprite`                                                       | `@fourjs/render`    | §55 textured quad (implements `Disposable`)                                                                      |
| `ParticleRenderable`                                           | `@fourjs/particles` | One node per particle system; satisfies `@fourjs/render`'s duck-typed `ParticleDrawable` contract                |
| `UIWidget` (abstract), `Panel`, `Button`, `Label`              | `@fourjs/ui`        | §73 widgets — scene nodes with a box model and interaction state; visuals are app-supplied (`WidgetSkin`)        |

---

## Foundation Layer

### @fourjs/core

**Purpose**: Dependency-free foundation — §6a component model, §6b eventing, error model, disposal, and the shared utilities hoisted here by the 2026-08-04 zero-findings sweep.

**Spec**: §6a, §6b, §83/§85 (errors/disposal), §33 (seeded RNG). **Direct deps**: none (wave 1). **Status**: implemented.

Key exports:

- **Component model** — `Component`, `ComponentHost`, `ComponentHostBinding`, `ComponentRegistry`, `ComponentType` (see [above](#the-6a-component-model)).
- **Eventing (§6b)** — `EventEmitter`, `EventListener`, `Unsubscribe`: the one typed event API nodes and the application share. Re-entrant emission queues-and-defers.
- **Errors (§89 codes)** — `FourError`, `FourErrorCode` (closed union — a typo is a compile error), `FourErrorOptions`, `isFourError`.
- **Disposal (§83)** — `Disposable`, `disposeAll`.
- **Hoisted utilities** — `SeededRandom` (xorshift128 with splitmix32 seeding; motion and particles re-export it, streams bit-identical), `JsonValue` + `cloneJsonValue` (refuses `__proto__` own keys with a `TypeError`), `DEFAULT_GRAVITY_Y`.

---

### @fourjs/math

**Purpose**: Math primitives per the §7b conventions — mutable types, `out?`-optional allocation policy (plan D7), radians, right-handed Y-up.

**Spec**: §7, §7b. **Direct deps**: none (wave 1). **Status**: implemented.

Key exports:

- **Types** — `Vector2`, `Vector3`, `Vector4`, `Quaternion` (shortest-arc slerp, plan D8), `Matrix3`, `Matrix4`, `ColorRGBA`, `DepthRange` (depth-range-parameterized projections, plan D8).
- **Allocation accounting** — `constructionCount`, `noteConstruction`, `resetConstructionCount`: test instrumentation backing the "steady state allocates nothing" claims elsewhere.

---

### @fourjs/wasm-kernels

The [entry point](../../packages/wasm-kernels/src/index.ts) exposes runtimes and typed wrappers for WebAssembly kernels.
Callers can select a specific [subpath](../../packages/wasm-kernels/package.json) to load one kernel.
For example, [BufferGeometry](../../packages/geometry/src/buffer-geometry.ts) imports the vertex normal wrapper from `@fourjs/wasm-kernels/geometry-normals`.
See the [geometry parity tests](../../packages/geometry/tests/wasm-kernels-parity.test.ts).

## Scene & Time Layer

### @fourjs/scene

**Purpose**: The shared scene graph all four pillars act on — nodes, transforms with dirty tracking, world-transform resolution, §42 transform authority, cameras, viewports, the §68 directional light, and the engine's single §43 previous/current pose store.

**Spec**: §6–8, §42–43, §46–48, §68 (MVP tier), §19 (`PoseTarget`). **Direct deps**: `core`, `math`. **Status**: implemented.

Key exports:

- **Hierarchy** — `Node`, `Group`, `Scene`, `NodeType`, `NodeEventMap` (an `interface` so other packages widen it by declaration merging — `@fourjs/input` does), `NodeHierarchyEvent`. `Node.position/rotation/scale` alias getters return the live `Transform` members (§15/§97 idiom).
- **Transforms** — `Transform` (dirty via math change-hooks + `markDirty`, plan D3), `resolveWorldTransform`, `resolveWorldTransforms`, `WorldTransformStats`. World matrices are version-cached: a frame that moved nothing recomputes nothing.
- **Authority (§42)** — `TransformAuthority` (`"manual" | "animation" | "kinematic" | "physics" | "blended" | "constraint" | "network"`), `TRANSFORM_AUTHORITIES`, `DEFAULT_TRANSFORM_AUTHORITY`, `AuthorityNode`, `warnAuthorityConflict`: conflicts warn and refuse rather than silently overwrite.
- **Cameras & viewports (§47–48)** — `Camera`, `OrthographicCamera`, `PerspectiveCamera`, `Viewport`, `createFullscreenViewport`.
- **Lighting (§68–69)** — Scene ambient, hemisphere, directional, point, spot and rectangular lights. See [light definitions](../../packages/scene/src/light.ts) and the [materials guide](../guides/materials-and-render-graph.md).
- **Pose interpolation (§43)** — `PoseBuffer`, `PoseSnapshotSystem`, `createSnapshotSystem`, `POSE_SNAPSHOT_PRIORITY` (1000 — duplicated from motion's `PRIORITY_SNAPSHOT` because scene must not depend on motion; a test pins the two equal). `PoseTarget` is the §19 blending target component with one-step finite-difference history. `Skeleton.update(skinRoot, worldOf?)` is how a skinned palette reaches those poses: the interpolated list supplies a `worldOf` that composes locals, then the palette product — palettes are never matrix-lerped.
- **Bones (§54)** — `Bone`, `Skeleton`, `MorphWeights` / `MORPH_WEIGHTS_SERIALIZER`.

---

## Motion & Animation Layer

### @fourjs/motion

**Purpose**: The time pillar — §9 `TimeState`, the §10 fixed-step scheduler, the §39 system registry and priority constants, `MotionComponent` + integrators, trajectories, and the §111 advanced-motion tier (PID, springs, steering, IK, prediction).

**Spec**: §9–§13, §38–§39, §111. **Direct deps**: `core`, `math`, `scene`. **Status**: implemented.

Key exports:

```typescript
export class Scheduler {
  constructor(options?: SchedulerOptions); // fixedDeltaTime (1/60), maximumSubSteps (5)
  step(elapsedRealSeconds: number): void; // the §10 accumulator, verbatim
  onFixedStep?: SchedulerCallback;
  onUpdate?: SchedulerCallback;
  onRender?: SchedulerCallback;
  get time(): ReadonlyTimeState; // §9 — the live record, mutated in place
  timeScale: number; // preserved across pause/resume
  paused: boolean; // pause ≡ timeScale 0 for the frame
}

export class SystemRegistry {
  register(system: SimulationSystem): Unregister; // ascending priority, stable
  unregister(system: SimulationSystem): boolean;
  runFixedStep(time: ReadonlyTimeState): void; // re-entrancy throws (§34)
  attachToScheduler(scheduler: Scheduler): Detach; // D5's only seam
  dispose(): void; // reverse registry order
}

export interface SimulationSystem {
  priority: number; // read once, at registration
  initialize(context: SimulationContext): void;
  fixedUpdate(context: FixedUpdateContext): void;
  dispose(): void;
}
```

- **Time (§9)** — `TimeState`, `ReadonlyTimeState`, `createTimeState`, `copyTimeState`, `DEFAULT_FIXED_DELTA_TIME`, `DEFAULT_MAXIMUM_SUB_STEPS`: real, render, simulation, scaled and unscaled time plus `droppedTime` and `interpolationAlpha`.
- **§39 priority landmarks** (spaced by 100 for insertion): `PRIORITY_INPUT` 100, `PRIORITY_COMMANDS` 200, `PRIORITY_ANIMATION_TARGETS` 300, `PRIORITY_KINEMATICS` 400, `PRIORITY_FORCES` 500, `PRIORITY_PHYSICS_SOLVE` 600, `PRIORITY_CONSTRAINTS` 700, `PRIORITY_SENSOR_UPDATE` 800, `PRIORITY_EVENT_DISPATCH` 900, `PRIORITY_SNAPSHOT` 1000, `PRIORITY_RENDER_INTERPOLATION` 1100.
- **Kinematics** — `MotionComponent` (§11 verbatim: velocities, accelerations, damping, speed clamps) + `MotionSystem` (pinned semi-implicit Euler with damping and clamp between the half-updates; parent-frame angular premultiply); `KinematicController` + `KinematicSystem` (channel state machines; refused §42 writes freeze the command).
- **Integrators (§38)** — `explicitEuler`, `semiImplicitEuler`, `velocityVerlet`, `rk2`, `rk4`, `INTEGRATORS`, `DEFAULT_INTEGRATOR`.
- **Trajectories (§13)** — `LinearTrajectory`, `CircularTrajectory`, `EllipticalTrajectory`, `ParabolicTrajectory`, `BallisticTrajectory`, `CubicBezierTrajectory`, `CatmullRomTrajectory`, `DampedSpringTrajectory`, `ParametricTrajectory`.
- **§111 tier** — `PIDController` (conditional-integration anti-windup), `SpringDamper` (exact ZOH matrix-exponential step, unconditionally stable), steering (`seek`, `flee`, `arrive`, `pursue`, `evade`, `wander`, `separation`, `cohesion`, `alignment`, `SteeringAgent`), prediction (`predictLinear`, `predictBallistic`, `interceptTime`, `interceptPoint`), two-bone IK (`solveTwoBoneIK`, `createTwoBoneIKSolution`).

---

### @fourjs/animation

**Purpose**: The animation pillar — easing registry, property bindings, tweens, timelines, keyframe tracks/clips, and the clip mixer, all advanced on the fixed step by `AnimationSystem` (§39 step 3, priority 300 — deliberately before `MotionSystem` at 400 so the §19 pipeline order holds).

**Spec**: §14–§18, §39 step 3, §19 (feeds the blend). **Direct deps**: `core`, `math`, `scene`, `motion`. **Status**: implemented.

Key exports:

- **Easing (§15)** — 34 named easing functions (`linear`, `quadraticIn/Out/InOut` … `springIn/Out/InOut`), `EASINGS`, `EASING_NAMES`, `resolveEasing`, plus the pinned constants (`BACK_OVERSHOOT`, `ELASTIC_PERIOD`, `SPRING_DAMPING_RATIO`, …).
- **Bindings** — `PropertyBinding`, `createBinding`, `claimProperty` / `releaseProperty` (the writer-agnostic last-started-wins claim registry shared by tween and mixer), `ValueAdapter` + `numberAdapter`/`vector2Adapter`/`vector3Adapter`/`vector4Adapter`/`quaternionAdapter` (slerp)/`colorAdapter`/`booleanAdapter`/`discreteAdapter`/`detectAdapter`. Paths resolve once; in-place writes preserve identity so `Transform` change-hooks fire.
- **Players** — `Tween` + `tween`/`animate` builders (repeat = extra cycles), `Timeline` (elapsed-space markers, `(from, to]` crossing, seek suppression + `replayOnSeek`), `AnimationTrack`, `AnimationClip` (§17 shape; cubic = Catmull-Rom; quaternion cubic rejected), `AnimationMixer` (`prepare()` + `play()`, translation-only root motion), `AnimationSystem` (tracks anything `Advanceable`; auto-untracks finished players). Durations are **seconds** — no milliseconds anywhere.

---

## Physics Layer

### @fourjs/physics

**Purpose**: The stable, solver-independent physics API — the `PhysicsWorld` pipeline, `RigidBody`/`Collider` components, joints, §30 queries, §29 events, §33 checksums, §34 snapshots — phrased entirely over the §37 `PhysicsSolverAdapter` seam, never over a concrete solver.

**Spec**: §19–§34, §37, §39 steps 6+9, §42–43. **Direct deps**: `core`, `math`, `scene`, `motion`. **Status**: implemented.

Key exports:

```typescript
export class PhysicsWorld {
  constructor(options: PhysicsWorldOptions); // { dimension, adapter, poses? }
  initialize(): Promise<void>; // async: wasm solvers load here (§37)
  addBody(node: Node): void; // reads RigidBody + Collider components
  addJoint(descriptor: JointDescriptor): Joint; // joints register on the WORLD (P6-3)
  step(deltaSeconds: number): void; // pipeline steps 1–6 (see DATAFLOW.md)
  dispatchEvents(): void; // §39 step 9 — §29 events on node emitters
  capturePoseTargets(): void; // §19 history shift (priority 299 system)
  raycast(query: RaycastQuery): WorldRaycastHit[]; // §30, plus shapeCast/
  //   overlapSphere/overlapBox/pointQuery — filters via passesQueryFilter
  checksum(): number; // §33 uint32 FNV-1a, monotonic body-id order
  createSnapshot(): PhysicsSnapshot; // §34 { adapterName, adapterVersion, data }
  restoreSnapshot(snapshot: PhysicsSnapshot): void; // refuses foreign snapshots
}
```

- **Components (§6a)** — `RigidBody` (§22 `BodyType`, §19 `BlendWeights`, command buffer via `RigidBodyCommands`), `Collider` (`CollisionShape` unions per dimension: circle/rectangle/polygon in 2D, sphere/box/capsule in 3D; sensors; `PhysicsMaterial` with `combineFriction`/`combineRestitution`), plus descriptor validation (`validateRigidBodyDescriptor`, `validateColliderDescriptor`, …).
- **Systems** — `PhysicsSystem` (§39 step 6, `PRIORITY_PHYSICS_SOLVE` 600; steps every world, then dispatches every world's events), `createPoseTargetCaptureSystem` (`POSE_TARGET_CAPTURE_PRIORITY` 299 — **must** be registered by applications using §19 blending or velocity inheritance).
- **Joints (§28)** — `FixedJoint`, `RevoluteJoint`/`HingeJoint`, `PrismaticJoint`/`SliderJoint`, `SphericalJoint`/`BallJoint`, `RopeJoint`, `SpringJoint`, with `JointLimits`, `LinearJointMotor`/`AngularJointMotor`, breakage thresholds (`JointBreakEvent`), and `SHIPPED_JOINT_TYPES` vs `STAGED_JOINT_TYPES` (distance and gear use `PhysicsWorld.addProjectedJoint`).
- **Adapter seams (§37)** — `PhysicsSolverAdapter`, `PhysicsCapabilities`, `SolverBodyAccess` and `SolverJointAccess` (engine seams beyond §37's sketch — required of every adapter), `PhysicsSnapshot` + `PhysicsSnapshotConfiguration` (restore refuses configuration mismatches field-by-field when present).
- **Events (§29)** — `CollisionEvent`/`RigidBodyCollisionEvent` (`collisionstart`/`collisionstay`/`collisionend`), `TriggerEvent`/`ColliderTriggerEvent`, `SleepEvent`/`RigidBodySleepEvent`, `JointBreakEvent`, merged into `RigidBodyEventMap`/`ColliderEventMap`/`JointEventMap`.

---

### @fourjs/physics-rapier

**Purpose**: The first solver adapter (Phase 5, §108) — Rapier 2D and 3D via `@dimforge/rapier*-compat@0.21.0` WebAssembly, implementing `PhysicsSolverAdapter` plus the `SolverBodyAccess`/`SolverJointAccess` seams.

**Spec**: §37, §102, §108. **Direct deps**: `physics` (+ `core`, `math` declared directly per WP-5.4-fix1). **Status**: implemented.

Key exports: `Rapier2dAdapter`, `Rapier3dAdapter`, `RapierBodyAccess`, `initializeRapier2d`/`initializeRapier3d` (async wasm init inside `adapter.initialize()`), and the conversion helpers (`toRapierVector2/3`, `fromRapierVector2/3`, `toRapierRotation3`, `packInteractionGroups`, `resolveCcdMode`, …). Recorded capability facts: adapters own monotonic never-reused ids (§33 checksum order); `collisionstay` is adapter-derived from a touching-pair map; restitution combine forced to Max per Appendix A; `reportsJointReactions` is false (Rapier 0.21.0 has no reaction getters, so breakable joints are refused); motor `maxTorque`/`maxForce` is a force-based gain, not §28's hard cap (recorded deviation).

---

### @fourjs/physics-box2d

[`Box2dAdapter`](../../packages/physics-box2d/src/index.ts) supplies 2D simulation, queries, joints and snapshots. See [joint tests](../../packages/physics-box2d/tests/joints.test.ts).

### @fourjs/physics-physjs

[`PhysJSAdapter2D` and `PhysJSAdapter3D`](../../packages/physics-physjs/src/index.ts) expose their capabilities through `PHYSJS_CAPABILITIES`. See [adapter tests](../../packages/physics-physjs/tests/physjs.test.ts).

### @fourjs/physics-soft

[`SoftBody` and `SoftBodySystem`](../../packages/physics-soft/src/soft-body.ts) simulate ropes, cloth and pressure bodies. See [pressure and coupling tests](../../packages/physics-soft/tests/pressure-coupling.test.ts).

---

### @fourjs/particles

**Purpose**: Deterministic CPU particle simulation with force fields (§27, §36) — SoA `Float32Array` pools, seeded emission with a fixed RNG-draws-per-spawn contract, and a one-batched-render-item contract toward `@fourjs/render`.

**Spec**: §27, §36, §112 (100k target). **Direct deps**: `core`, `math`, `scene`, `wasm-kernels`. **Status**: implemented.

Key exports: `ParticleSystem` (structurally satisfies motion's `SimulationSystem` — the dependency matrix forbids the edge, so the contract is duck-typed with drift caught by tests), `PRIORITY_PARTICLES` (500), `ParticleEmitter` (bursts, ranges, lifetime ramps; `PARTICLE_DRAWS_PER_SPAWN` fixed at 4 — dropped spawns burn none), `ParticlePool` (swap-remove SoA layout — a deterministic function of history, not insertion-ordered), `ParticleRenderable` (the scene node; implements render's `ParticleDrawable` contract structurally), and the §27 field factories: `uniformGravityField`, `dragField`, `windField`, `radialField` (inverse-square), `vortexField`, `turbulenceField` (bounded hash-noise curl — honestly not divergence-free), `volumeField` with `BoxFieldVolume`/`SphereFieldVolume`.

---

## Rendering Layer

### @fourjs/geometry

**Purpose**: Vertex data — `BufferGeometry` (positions, optional index, optional per-face `normals` since the lighting packet; finite-validated) and the MVP primitive factories.

**Spec**: §50–53 MVP tier, §7a. **Direct deps**: `core`, `math`, `wasm-kernels`. **Status**: implemented.

Key exports: `BufferGeometry`, `GeometryBounds`, `GeometryDrawMode`, `GeometryIndexArray`, `boxGeometry` (24 vertices, per-face normals), `planeGeometry` (+Z normals), `circleGeometry2D` (position-only, unlit tier).

---

### @fourjs/materials

The render list chooses a pipeline from each material’s `kind`. The [materials package](../../packages/materials/README.md)
includes `UnlitMaterial`, `LitMaterial`, `SpriteMaterial`, metallic-roughness
`StandardMaterial` and shader graphs in `NodeMaterial`. Its direct workspace
dependencies are `core` and `math`.

---

### @fourjs/render

**Purpose**: The backend-independent renderer half — the §61 `Renderer` interface, §64 render-list construction (flat, sorted, pooled compact items), sprites and textures, §68 light collection, and the §43 interpolated list builder. The logical scene never depends on a concrete backend.

**Spec**: §61–66 MVP tier, §49, §55, §68, §43. **Direct deps**: `core`, `math`, `scene`, `geometry`, `materials`, `wasm-kernels`. **Status**: implemented.

Key exports:

- **Interface (§61–62)** — `Renderer`, `RendererBackend`, `RendererCapabilities`, `RendererOptions`, `RendererEventMap`, `NullRenderer` (headless tier), `RenderInterpolation` (`{ poseBuffer, alpha }`).
- **Render list (§64/§66)** — `buildRenderList`, `buildInterpolatedRenderList` (§43 poses **and** skinned palettes via `Skeleton.update(..., worldOf)` — composed locals, never a lerp of `jointMatrices`), `RenderItem` discriminated by `RenderItemKind` (unlit / lit / sprite / particles / node / skinned-unlit / skinned-lit), sorted by render layer → opaque/transparent → explicit `renderOrder` → scene-graph order (deterministic, §33).
- **Drawables** — `Renderable` (§49), `Mesh` (§54, optional `skeleton`), `Sprite` + `Texture`/`TextureSource` (§55).
- **Lights (§68)** — `collectSceneLights` packs light sources in scene order. `MAX_DIRECTIONAL_LIGHTS` bounds the directional array. `packStandardLightClusters` supports the optional clustered lighting path.
- **Viewports** — [`resolveViewRect`](../../packages/render/src/viewport-pixels.ts) rounds shared edges in drawing-buffer pixels for drawing and picking. Each backend handles its own Y orientation.
- **Particle contract** — `ParticleDrawable`, `isParticleDrawable`, `particleQuadGeometry`, `PARTICLE_INSTANCE_FLOATS` and offsets: the duck-typed seam `@fourjs/particles` satisfies (the matrix forbids the edge in either direction).

---

### @fourjs/render-webgl

**Purpose**: `WebglRenderer` manages WebGL 2 programs, vertex arrays and textures. Optional pipeline registration lets applications select skinning, shadows and other capabilities. See the [backend guide](../../packages/render-webgl/README.md).

**Spec**: §62 (backend 2), §86 (payload budget). **Direct deps**: `core`, `math`, `render`. **Status**: implemented.

Key exports: `WebglRenderer`, `WebglContext`/`WebglCanvas` (structural seams — no DOM types), `GeometryCache`, `TextureCache`, `ParticleBatchCache`, `UnlitProgram`/`LitProgram`/`SpriteProgram`/`ParticleProgram`, `createLinkedProgram`, `POSITION_ATTRIBUTE_LOCATION` (0), `NORMAL_ATTRIBUTE_LOCATION` (1), `PARTICLE_ATTRIBUTE_LOCATIONS`. Lit shading: `lightColor` premultiplied by intensity CPU-side (black when no light — one shader, no variants); normal matrix computed in the vertex shader; fragment guards zero-length normals (ambient-only, never NaN).

---

### @fourjs/render-webgpu

**Purpose**: `WebgpuRenderer` handles surface and particle rendering, shadows, effects and compute. Optional pipelines support [skinning](../../packages/render-webgpu/src/wgpu-skinning.ts) and [picking](../../packages/render-webgpu/src/wgpu-picking.ts). **Direct deps**: `core`, `math`, `render`.

---

### @fourjs/render-canvas

[`Canvas2dRenderer`](../../packages/render-canvas/src/index.ts) draws to a Canvas 2D surface. Register it with `registerCanvasRenderer`. See [renderer tests](../../packages/render-canvas/tests/canvas2d-renderer.test.ts).

### @fourjs/render-svg

[`SvgRenderer`](../../packages/render-svg/src/index.ts) projects a scene to vector output. Register it with `registerSvgRenderer`. See [depth-order tests](../../packages/render-svg/tests/depth-order.test.mjs).

---

## Application Layer

### fourJS (umbrella)

Use `fourJS/application` for the §45 `Application` lifecycle, including headless
simulation. The [umbrella](../../packages/fourjs/src/index.ts) also exports
native package namespaces such as `Four.scene` and helpers that combine
packages, such as `createPickProvider`. [Find an implementation](../../packages/fourjs/README.md#find-an-implementation)
lists the source files by feature.

Import `fourJS/physics-physjs` explicitly to load the PhysJS worker. Use
[Three.js aliases](../guides/three-compatibility.md) only for supported routes.

```typescript
export class Application extends EventEmitter<ApplicationEventMap> {
  constructor(options?: ApplicationOptions);
  readonly scene: Scene; // owned
  readonly scheduler: Scheduler; // §10; callbacks belong to Application
  readonly systems: SystemRegistry; // §39 — features register here (D5)
  readonly renderer: Renderer | null; // injected or selected during initialization
  readonly views: Viewport[]; // §48, drawn in order; empty = draws nothing
  readonly poses: PoseBuffer; // §43 — empty until something tracks a node
  initialize(): Promise<void>; // idempotent; awaits renderer.initialize
  start(): void;
  stop(): void;
  pause(): void;
  resume(): void; // pause ≡ timeScale 0
  step(elapsedSeconds: number): void; // the whole driver — host owns cadence
  dispose(): void; // terminal; renderer and scene NOT disposed (§83)
}
```

`ApplicationEventMap`: `fixedUpdate` (0..N per step, after systems ran), `update` (once, after world transforms resolve), `render` (once, last; the draw runs after the listeners). Recorded §45 departure: `renderer` takes an instance, not §45's string union — `"auto"` selection is deferred to a §62 registry so `four` never imports backends at runtime.

---

### @fourjs/input

**Purpose**: §71 picking and the §72 pointer subset — platform events in, `ScenePointerEvent`s propagated capture → target → bubble out. Never writes a transform (§42: input reports, the application decides).

**Spec**: §71, §72. **Direct deps**: `core`, `geometry`, `math`, `scene`. **Status**: implemented.

Key exports: `PointerInput` (NDC normalization with the +Y-up flip, picking, capture, click/enter/leave synthesis, `pointercancel` teardown), `KeyboardInput` (duck-typed `KeySurface`, injected `focusTarget(): Node | null` resolver — focus stays `@fourjs/ui`'s; §3.1 unchanged), `SceneKeyEvent`/`dispatchKeyEvent` (with `preventDefault()` forwarded via `KeyDefaultSuppressor`), the shared three-phase machinery in `propagation.ts` (`SceneInputEvent`, `dispatchThreePhase`), `pick` + `createPickRay` + `Pickable`/`PickHit` (ray/AABB/oriented-box, nearest hit wins), `ScenePointerEvent`, `dispatchPointerEvent`, `buildPropagationPath`, `CAPTURE_KEY_PREFIX` (`"capture:"`-prefixed keys select the capture phase on the propagating types), `DragManager` (world-delta handoff to app callbacks), `PointerSurface`/`SurfacePointerEvent` (structural DOM seams). Widens scene's `NodeEventMap` by declaration merging — importing `@fourjs/input` adds pointer and key events to every node.

---

### @fourjs/assets

[`AssetManager`](../../packages/assets/src/asset-manager.ts) caches by URL and loader identity,
shares in-flight work and tracks references. [Transport](../../packages/assets/src/asset-transport.ts)
handles fetch, cancellation and deadlines through the last response byte.
[Dependency loading](../../packages/assets/src/asset-dependencies.ts) tracks the URLs
acquired by a graph so a failed load can release its own references.

Use `textLoader`, `jsonLoader` or `binaryLoader` for basic data. For models,
start with the [glTF example](../../examples/gltf-model/main.ts). See the
[asset package](../../packages/assets/README.md) for loader options and formats.

---

### @fourjs/text

The [text package](../../packages/text/README.md) provides bitmap, SDF and MSDF
text layout and atlases. The umbrella combines these with scene nodes and
materials. Use `fourJS/text/native` for optional shaping.

**Spec**: §56 with optional TypeScript shaping (RFC 0008). **Direct deps**: `core`, `math`, `geometry`. **Status**: implemented.

Key exports: `BitmapFont`, `createBitmapFont`, `BUILTIN_FONT`, `glyphFor`, `glyphPixel`, `glyphToAscii`, `buildGlyphAtlas`/`GlyphAtlas`, `layoutText`/`TextLayout`/`TextQuad`.

---

### @fourjs/ui

The [editor entry point](../../packages/ui/src/editor/index.ts) exposes `SceneEditorSession`, `CodeEditor` and `DiffEditor`.
The [umbrella entry point](../../packages/fourjs/src/ui/editor.ts) forwards those names under `fourJS/ui/editor`.
The host owns scene item resources. The session owns the selection and revision history.

**Purpose**: Retained-mode UI at §113a's MVP tier — widgets are scene nodes with a box model, flex/stack/absolute layout, and §72-driven hover/press/focus state machines. **Widgets do not draw themselves**: the dependency matrix gives `ui` no `render`/`materials`/`geometry`, so visuals arrive through the app-supplied `WidgetSkin` seam.

**Spec**: §73–75 MVP tier. **Direct deps**: `core`, `math`, `scene`, `input`, `text`. **Status**: implemented (keyboard traversal, activation and `installAccessibilityMirror`).

Key exports: `UIWidget` (abstract `Node`), `Panel` + `PanelLayout` (`LayoutType` flex/stack/absolute, `LayoutDirection`, `LayoutAlign`, `LayoutJustify`, `Insets`/`applyInsets`), `Button`, `Label` (measures via `@fourjs/text`), `WidgetSkin` (four optional hooks), `collectPickables` (§71 candidates), `focusedWidget`, `isUIWidget`, `UI_LAYOUT_AUTHORITY` (`"constraint"` — layout writes under §42 constraint authority; a widget under other authority has its position write refused with a warning), events `WidgetActivateEvent` (`uiactivate`), `WidgetStateChangeEvent`, `UIFocusEvent`, `WidgetAccessibility`. Layout is explicit: `root.layout()` runs one measure + one arrange pass.

---

### @fourjs/serialization

**Purpose**: §79 scene documents — versioned, canonical, diff-friendly, byte-identical round trips — plus the §80 migration registry. Components cross the boundary through a serializer registry keyed by the component class's `typeName` (§6a's key is the §79 name).

**Spec**: §79–80 (§113a). **Direct deps**: `core`, `math`, `scene`. **Status**: implemented.

Key exports: `serializeScene`, `instantiateScene`, `instantiateSceneNodes`, `SceneDocument` + `SceneNodeDocument`/`TransformDocument`/`ComponentDocument`, `SCENE_FORMAT_VERSION` (1), `encodeSceneDocument`/`decodeSceneDocument`, `validateSceneDocument` (canonical validation, prototype-pollution-safe), `ComponentSerializer` + `ComponentSerializerRegistry` + `createDefaultComponentSerializers` (`POSE_TARGET_SERIALIZER` ships here — the one component this package can see), `SceneMigration`/`SceneMigrationRegistry`/`migrateSceneDocument`/`runSceneMigrations`, `applyTransformDocument`. Known boundaries (recorded): components with no registered serializer **throw** on save (`unknownComponents: "throw"`, A-15; `"skip"` is opt-in); restored ids can collide with the live counter. Node classes other than `Scene`/`Group` need `registerSceneNodeTypes()` from the umbrella (or an equivalent `nodeTypeOf` / `nodeFactory` pair).

---

### @fourjs/diagnostics

**Purpose**: Determinism checksums, §34 record/replay, and debug-draw data. Depends only on `core`/`math`/`scene`, so it reaches physics through the duck-typed `ReplayTarget` contract that `PhysicsWorld` satisfies structurally.

**Spec**: §33–34, §41/§84–85 (data side), §113. **Direct deps**: `core`, `math`, `scene`. **Status**: implemented.

Key exports:

- **Checksums (§33)** — `Checksum`, `createChecksum`, `hashFloats` (FNV-1a; golden vectors cross-checked in fresh processes).
- **Replay (§34)** — `ReplayRecorder` (`begin`/`recordInput`/`recordFrame`, `snapshotIntervalSteps`), `ReplayPlayer` (play/pause, `speed` slow motion, `advanceRealtime` with a sub-step clamp, `seekToStep` via nearest snapshot + re-simulation, `verifyChecksum`), `ReplayTarget`/`ReplaySnapshot` (duck-typed `PhysicsWorld` contract), `ReplayRecording` + `encodeReplayRecording`/`decodeReplayRecording` (versioned envelope — a document declares the lowest version that expresses it, canonical base64, `encode(decode(t)) === t`), `assertReplayCompatible`/`isReplayCompatible`, `LATEST_REPLAY_FORMAT_VERSION`/`MINIMUM_REPLAY_FORMAT_VERSION` (2026-08-07; `REPLAY_FORMAT_VERSION` is a deprecated alias).
- **Debug draw** — `DebugDrawBuffer` records colored line segments for body origins, velocities, centers of mass, contacts, impulses, joint anchors and applied forces. See [the overlay integration test](../../tests/integration/debug-overlay-render.test.ts).

---

## Package Dependencies

Direct workspace dependencies from the package manifests, grouped by build wave. The [original plan](../plans/IMPLEMENTATION_PLAN.md) predates the PhysJS adapters.

```
Wave 1   core ──────────── (none)          math ─────────── (none)
         wasm-kernels ──── (none)
Wave 2   scene ─────────── core, math
         geometry ──────── core, math, wasm-kernels
         materials ─────── core, math
         assets ────────── core, math
Wave 3   motion ────────── core, math, scene
         input ─────────── core, geometry, math, scene
         serialization ─── core, math, scene
         diagnostics ───── core, math, scene
         particles ─────── core, math, scene, wasm-kernels
         text ──────────── core, math, geometry
         render ────────── core, math, scene, geometry, materials, wasm-kernels
Wave 4   animation ─────── core, math, scene, motion
         physics ────────── core, math, scene, motion
         render-webgl ──── core, math, render     (same for -webgpu/-canvas/-svg)
         ui ─────────────── core, math, scene, input, text
Wave 5   physics-rapier ── physics (+ core, math direct, WP-5.4-fix1)
         physics-box2d ─── core, math, physics
         physics-physjs ── core, math, physics
         physics-soft ──── core, geometry, math, motion, scene, wasm-kernels
Wave 6   fourJS ─────────── all above except wasm-kernels (transitive)
```

Where the matrix forbids an edge the codebase needs, the standing pattern is a **duck-typed structural contract with drift pinned by tests**, never a new edge:

- `render` ↔ `particles`: `ParticleDrawable` + the `PARTICLE_INSTANCE_FLOATS` layout constant (defined in both packages).
- `diagnostics` → `physics`: `ReplayTarget`/`ReplaySnapshot` mirror `PhysicsWorld`'s checksum/snapshot surface; the `Debug*Access` provider shapes mirror the solver-access seams.
- `scene` → `motion`: `POSE_SNAPSHOT_PRIORITY` duplicates `PRIORITY_SNAPSHOT` (a test asserts equality).
- `particles`/`ui` → `motion`: `ParticleSystem` and the widgets satisfy `SimulationSystem`/`Pickable` structurally.
- `render` → `scene` lights: `collectSceneLights` duck-types `DirectionalLight` (`isDirectionalLightSource` brand) even though the edge exists, so fake-GL tests can double it — here drift **is** type-pinned.

Per-file dependency data lives in [`dependency-graph.json`](./dependency-graph.json) / [`dependency-reverse.json`](./dependency-reverse.json); the CI gates check browser entry points and compare duplicate names with a baseline.

---

## Verification

The graph counts declarations across the repository. Use [export surfaces](repo-tools/package-export-surfaces.json) to find names by package.

| Claim           | Value     | Source                                                    |
| --------------- | --------- | --------------------------------------------------------- |
| totalClasses    | generated | [dependency-graph.json](repo-tools/dependency-graph.json) |
| totalInterfaces | generated | [dependency-graph.json](repo-tools/dependency-graph.json) |
