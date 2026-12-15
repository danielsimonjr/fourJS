# fourJS compatibility tables

Check [browser support](#1-browser-and-runtime-support-90), [renderers](#2-render-backends-and-capability-tiers-62),
[physics solvers](#3-physics-solver-adapters-37-102), [file formats](#4-scene-replay-and-snapshot-format-versions-34-79-80)
or [plugins](#5-plugin-api-versions-81). These tables describe the current workspace.
`bun run check-compat` compares the generated renderer and solver tables with the capabilities reported by each implementation.

For Three.js r187, start with the [migration guide](guides/three-compatibility.md)
and [parity status](R187-PARITY-STATUS.md). See also the inventories for
[method reviews](R187-METHOD-REVIEW.md), [method evidence](R187-METHOD-EVIDENCE.md),
[shader add-ons](R187-SHADER-ADDONS.md)
and [TSL exports](R187-TSL-ENTRYPOINT.md). For build tooling, see the
[TypeScript and Bun migration notes](MIGRATION.md).

## 0. What a consumer's TypeScript needs

Use ES modules and set `moduleResolution` to `NodeNext` or `Bundler` so TypeScript
reads the package export map. Check your installed version with
`npm ls @danielsimonjr/fourjs`.

| Version                                                                      | TypeScript settings with `strict: true` and `skipLibCheck: false`                                                                                                                                |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Current workspace                                                            | The [consumer test](../packages/fourjs/tests/compat-types.test.mjs) checks the exported declarations with `target: "ES2022"`, `module: "NodeNext"` and `lib: ["ES2022", "DOM", "DOM.Iterable"]`. |
| [Release 0.1.0](https://github.com/danielsimonjr/fourJS/releases/tag/v0.1.0) | If the Rapier declarations report `TS2550` for `Symbol.dispose`, add `"ESNext.Disposable"` to the existing `lib` array. You can keep the ES2022 target.                                          |

The current [Rapier adapter](../packages/physics-rapier/src/index.ts) includes
the reference to `esnext.disposable` in its declarations. For available imports,
check the [workspace export map](../packages/fourjs/package.json) or run
`npm view @danielsimonjr/fourjs@0.1.0 exports --json` with your installed version.

## 1. Browser and runtime support (§90)

The [browser tests](../tests/README.md) use Chromium with software rendering.
Check hardware and browser combinations separately before deploying.

| Target                                       | Status                          | Evidence or limitation                                                                                                        |
| -------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Node.js 22.22                                | verified                        | [CI](../.github/workflows/ci-work.yml) runs the package, integration and determinism tests headlessly.                        |
| Headless Chromium with ANGLE and SwiftShader | verified                        | [Playwright](../playwright.config.ts) checks behavior in the browser suite and compares reference images in the visual suite. |
| Chromium on a real GPU                       | expected                        | Software rendering cannot verify driver behavior.                                                                             |
| Firefox, Safari and other evergreen browsers | untested                        | The browser suite runs in Chromium.                                                                                           |
| WebGL 1 alone                                | unsupported for GPU rendering   | The WebGL backend requires WebGL 2.                                                                                           |
| Deno, Bun and other non-Node runtimes        | unverified as application hosts | Bun runs workspace scripts. Check the APIs required by your application.                                                      |

What an application needs at runtime:

- **ES2022 and ESM.** `tsconfig.base.json` targets `ES2022` with
  `module: "NodeNext"`; every package declares `"type": "module"` and an
  `exports` map with an `import` condition and **no `require` condition**.
  There is no CommonJS entry point and no bundled UMD build.
- **Rendering** requires a backend that supports the scene features in use. WebGL 2 and WebGPU handle GPU rendering. Canvas 2D and SVG support the subsets in section 2. Headless simulation can use `NullRenderer` or omit rendering.
- **WebAssembly** is required by the Rapier adapters. The Box2D adapter uses TypeScript.
- **Cross-origin isolation** is required for shared memory in browsers. Main-thread and transferable-buffer paths can run without it. See [workers and isolation](guides/workers-and-cross-origin-isolation.md).
- **Bun 1.4.2** is pinned for building the workspace from source.

## 2. Render backends and capability tiers (§62)

Pass a renderer instance to `Application` or register the backends you want
and set `renderer: "auto"`. Automatic selection tries registered backends in
the order below. A named backend must initialize successfully. For simulation
without drawing, use `renderer: false`.

| Backend      | Implementation                                            | Registration               | Typical use                                                             |
| ------------ | --------------------------------------------------------- | -------------------------- | ----------------------------------------------------------------------- |
| `"webgpu"`   | [`WebgpuRenderer`](../packages/render-webgpu/README.md)   | `registerWebgpuRenderer()` | GPU drawing, compute, materials and effects                             |
| `"webgl2"`   | [`WebglRenderer`](../packages/render-webgl/README.md)     | `registerWebglRenderer()`  | GPU drawing, lighting and effects                                       |
| `"canvas2d"` | [`Canvas2dRenderer`](../packages/render-canvas/README.md) | `registerCanvasRenderer()` | Flat projected triangles and image sprites in paint order               |
| `"svg"`      | [`SvgRenderer`](../packages/render-svg/README.md)         | `registerSvgRenderer()`    | Retained vector shapes with viewport clipping and flat diffuse lighting |

[`NullRenderer`](../packages/render/README.md) provides the renderer interface
for headless tests. Automatic selection never chooses it.

### Optional GPU features

Register pipelines from the selected backend. Both GPU backends provide
`registerPickingPipeline()` for ID-based picking and `registerSkinningPipeline()`
for animated meshes. Use `registerWebgpuNodeMaterialPipeline()` on WebGPU and
`registerNodeMaterialPipeline()` on WebGL 2 for shader graphs.

WebGL 2 initializes the unlit, sprite and lit programs. Additional pipelines
are available through the following imports from `fourJS/render-webgl`.

| Feature                     | How to enable it                                                                                                 |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Metallic and rough surfaces | `registerStandardPipeline()` for `StandardMaterial`                                                              |
| Shadow maps                 | `registerShadowPipeline()` for depth casters and shadow receivers                                                |
| Post-processing             | `registerEffectPipeline()` for copy, color grading and the sRGB output transform                                 |
| Particles                   | `registerParticlePipeline()` for instanced particles, trails and emitter picking when picking is also registered |
| Sprite batching             | Assign `createGlBatching()` to `renderer.batching` to combine consecutive compatible items.                      |

The primary WebGL 2 directional light supports up to four shadow cascades.
Additional directional, point and spot lights share four shadow records.
Each secondary directional cascade or spot light uses one record and one tile.
A point light needs one record and six tiles. If all maps for a light cannot
fit, it contributes lighting without shadows.

### Reading the capability table

The generated table shows `RendererCapabilities` **before initialization**.
An absent value means the backend has yet to report it. Only an explicit
`true` satisfies a required capability. After initialization, check the actual
device limits before sizing resources. WebGL 2 queries anisotropy on first use.

<!-- BEGIN GENERATED: renderer-backends -->

<!-- Generated by tools/generate-compatibility.mjs from constructed renderer
     instances, before `initialize`. Do not edit by hand: run
     `node tools/generate-compatibility.mjs`, and
     `node tools/generate-compatibility.mjs --check` to verify.
     Device-derived members (`maxTextureSize` on both GPU backends; most
     WebGPU fields) stay at the construction-time floor until a context
     exists. Those floors mean "not yet queried", not "this backend cannot". -->

| Declaration                     | `null`           | `canvas2d`              | `svg`                | `webgl2`               | `webgpu`                |
| ------------------------------- | ---------------- | ----------------------- | -------------------- | ---------------------- | ----------------------- |
| Package (§98)                   | `@fourjs/render` | `@fourjs/render-canvas` | `@fourjs/render-svg` | `@fourjs/render-webgl` | `@fourjs/render-webgpu` |
| Exported class                  | `NullRenderer`   | `Canvas2dRenderer`      | `SvgRenderer`        | `WebglRenderer`        | `WebgpuRenderer`        |
| `backend`                       | `null`           | `canvas2d`              | `svg`                | `webgl2`               | `webgpu`                |
| `maxTextureSize`                | 0                | 4096                    | 0                    | 0                      | 0                       |
| `maxAnisotropy`                 | 1                | not reported            | not reported         | not reported           | not reported            |
| `textureFormats`                | none             | not reported            | not reported         | `rgba8`                | none                    |
| `multisampling`                 | no               | not reported            | no                   | yes                    | no                      |
| `canvasAntialias`               | not reported     | not reported            | not reported         | not reported           | not reported            |
| `maxSamples`                    | not reported     | not reported            | not reported         | 0                      | 0                       |
| `floatRenderTargets`            | no               | not reported            | no                   | no                     | no                      |
| `timestampQueries`              | no               | not reported            | not reported         | no                     | no                      |
| `storageBuffers`                | no               | not reported            | not reported         | no                     | no                      |
| `computeShaders`                | no               | not reported            | no                   | no                     | no                      |
| `indirectDraw`                  | no               | not reported            | not reported         | no                     | no                      |
| `particleDepthCollision`        | not reported     | not reported            | not reported         | no                     | not reported            |
| `compressedTextureFormats`      | none             | not reported            | not reported         | none                   | none                    |
| `shaderPrecision`               | `none`           | not reported            | `none`               | `highp`                | `none`                  |
| `maxUniformBufferBytes`         | 0                | not reported            | not reported         | not reported           | 0                       |
| `maxBindings`                   | 0                | not reported            | not reported         | not reported           | 0                       |
| `maximumSkinningJoints`         | 0                | not reported            | not reported         | 48                     | 48                      |
| `floatTextures`                 | no               | not reported            | not reported         | yes                    | no                      |
| `maximumTextureSkinningJoints`  | 0                | not reported            | not reported         | 65535                  | 0                       |
| `maximumShadowCascades`         | 0                | not reported            | not reported         | 4                      | 0                       |
| `maximumShadowedPunctualLights` | 0                | not reported            | not reported         | 4                      | 0                       |

<!-- END GENERATED: renderer-backends -->

### Selecting a backend by capability

On `Application`, set `rendererCapabilities.required` and
`rendererCapabilities.optional` to arrays of capability names. The
[registry](../packages/render/src/renderer-registry.ts) accepts `multisampling`,
`floatRenderTargets`, `timestampQueries`, `storageBuffers`, `computeShaders`
and `indirectDraw`. Check numeric limits and formats separately.

- `"auto"` skips a backend that lacks a required feature. Use `onRendererFallback` to see why it was skipped.
- An explicitly named backend fails with `RENDERER_INITIALIZATION_FAILED` when it cannot start.
- `onRendererCapabilityShortfall` reports missing features. Optional features never block selection.

These options apply to registry selection. With a renderer instance, the
application chooses the backend directly. See [custom renderer backends](guides/custom-renderer-backends.md).

### Shader source compatibility (§60, RFC 0012)

The supported shader surface is a typed shader graph (§60, revision 1.11,
RFC 0001); `@fourjs/materials` compiles the graphs and the two GPU backends
emit GLSL or WGSL from the closed IR. The following r187 source-text routes
are recorded non-goals (RFC 0012), refused with `FourError` code
`UNTRUSTED_INPUT_REJECTED` before anything parses them — the stable `reason`
in `error.context` names the category:

| Refused category          | What triggers it                                                                   | Migration path                                                              |
| ------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `shader-chunk-include`    | A `#include` / `#version` directive — the r187 `ShaderChunk` splice route          | Author a graph; the offline transpiler inlines the constructs it supports   |
| `glsl-program-source`     | Raw GLSL program text: a `void main` entry point or a `gl_` built-in               | The offline GLSL transpiler (`tools/transpile-glsl.mjs`) or authored graphs |
| `wgsl-program-source`     | Raw WGSL program text: entry-point or resource attributes                          | Authored graphs; backends emit WGSL from the compiled graph at render time  |
| `dynamic-node-expression` | An expression snippet referencing a name r187's node grammar would have to resolve | Bind a uniform or author the operation with graph operators                 |

The boundary is pinned by
[`packages/materials/tests/shader-source-boundary.test.mjs`](../packages/materials/tests/shader-source-boundary.test.mjs).
A malformed snippet inside the documented subset stays an authoring
`RangeError`, and comment text is stripped before marker detection. The r187
wrappers `glsl`, `glslFn`, `wgsl` and `wgslFn` pass native source through
verbatim, so they are documented-unverifiable and carry no parity credit.

## 3. Physics solver adapters (§37, §102)

For rigid bodies, choose [Box2D](../packages/physics-box2d/README.md) for 2D
or [Rapier](../packages/physics-rapier/README.md) or [PhysJS](../packages/physics-physjs/README.md)
for 2D and 3D. For ropes, cloth and pressure bodies, use the separate
[soft-body system](../packages/physics-soft/README.md).

The table reads each adapter’s `PhysicsCapabilities` before initialization.
The following sections cover body and joint access and limits that the
declarations cannot express. Run `node tools/generate-compatibility.mjs` to
refresh generated tables after an adapter change.

<!-- BEGIN GENERATED: solver-adapters -->

<!-- Generated by tools/generate-compatibility.mjs from the adapters' own §37
     capability declarations. Do not edit by hand: run
     `node tools/generate-compatibility.mjs`, and
     `node tools/generate-compatibility.mjs --check` to verify. -->

| Declaration                     | `box2d`                                            | `physjs2d`                                 | `physjs3d`                                 | `rapier2d`                                         | `rapier3d`                                                      |
| ------------------------------- | -------------------------------------------------- | ------------------------------------------ | ------------------------------------------ | -------------------------------------------------- | --------------------------------------------------------------- |
| Package (§98)                   | `@fourjs/physics-box2d`                            | `@fourjs/physics-physjs`                   | `@fourjs/physics-physjs`                   | `@fourjs/physics-rapier`                           | `@fourjs/physics-rapier`                                        |
| Exported class                  | `Box2dAdapter`                                     | `PhysJSAdapter2D`                          | `PhysJSAdapter3D`                          | `Rapier2dAdapter`                                  | `Rapier3dAdapter`                                               |
| Underlying solver               | `@box2d/core` 0.11.0                               | `@danielsimonjr/physjs` 0.5.0              | `@danielsimonjr/physjs` 0.5.0              | `@dimforge/rapier2d-compat` 0.21.0                 | `@dimforge/rapier3d-compat` 0.21.0                              |
| `dimensions` (§21)              | `2d`                                               | `2d`, `3d`                                 | `2d`, `3d`                                 | `2d`                                               | `3d`                                                            |
| `determinism` (§33)             | `same-runtime`                                     | `same-runtime`                             | `same-runtime`                             | `same-runtime`                                     | `same-runtime`                                                  |
| `snapshots` (§34)               | yes                                                | yes                                        | yes                                        | yes                                                | yes                                                             |
| `ccdModes` (§31)                | `disabled`, `swept`                                | `disabled`, `speculative`                  | `disabled`, `speculative`                  | `disabled`, `speculative`, `swept`                 | `disabled`, `speculative`, `swept`                              |
| `jointTypes` (§28)              | `fixed`, `spring`, `revolute`, `prismatic`, `rope` | `fixed`, `spring`, `revolute`, `spherical` | `fixed`, `spring`, `revolute`, `spherical` | `fixed`, `spring`, `revolute`, `prismatic`, `rope` | `fixed`, `spring`, `revolute`, `prismatic`, `spherical`, `rope` |
| `queries.raycast` (§30)         | yes                                                | yes                                        | yes                                        | yes                                                | yes                                                             |
| `queries.shapeCast` (§30)       | yes                                                | no                                         | no                                         | yes                                                | yes                                                             |
| `queries.overlap` (§30)         | yes                                                | yes                                        | yes                                        | yes                                                | yes                                                             |
| `queries.point` (§30)           | yes                                                | yes                                        | yes                                        | yes                                                | yes                                                             |
| `tuning.rollingFriction` (§25)  | no                                                 | no                                         | no                                         | no                                                 | no                                                              |
| `tuning.spinningFriction` (§25) | no                                                 | no                                         | no                                         | no                                                 | no                                                              |
| `tuning.sleepThresholds` (§32)  | no                                                 | no                                         | no                                         | yes                                                | yes                                                             |
| `reportsJointReactions` (§28)   | yes                                                | no                                         | no                                         | no                                                 | no                                                              |
| `SolverBodyAccess` implemented  | yes                                                | yes                                        | yes                                        | yes                                                | yes                                                             |
| `SolverJointAccess` implemented | yes                                                | yes                                        | yes                                        | yes                                                | yes                                                             |

Not a solver adapter: `@fourjs/physics-soft` ships §35 soft bodies (rope, cloth, pressure) as a
fixed-step `SoftBodySystem`; it declares no §37 capabilities and has no column above.

<!-- END GENERATED: solver-adapters -->

### The access seams (required engine surface beyond §37)

§37 sketches `PhysicsSolverAdapter`: identity, a `capabilities` record,
create/destroy, `step`, `drainEvents`, the two `sync*` hooks, the §30 query
set, optional snapshots, `dispose`. That is a contract about the **step**. It
has no per-body read and no per-joint command, so it cannot move a solved pose
onto a node or drive a motor. The engine therefore requires two further
interfaces, defined in `@fourjs/physics` and detected structurally (the
generated table's `SolverBodyAccess implemented` / `SolverJointAccess
implemented` rows are member-by-member probes against the emitted
declarations, not a capability flag):

- **`SolverBodyAccess`** — **required.** `PhysicsWorldAdapter` is
  `PhysicsSolverAdapter & SolverBodyAccess`; an adapter without it cannot back
  a world. Both shipped Rapier adapters implement the whole seam today:

  | Member                                                                                                                              | What Rapier does with it                                               |
  | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
  | `getBodyTransform` / `setBodyTransform`                                                                                             | solved pose onto the node under `"physics"` authority; teleports (§37) |
  | `getBodyVelocities` / `setBodyVelocities`                                                                                           | §23 reads; kinematic-velocity drive; §19 velocity inheritance          |
  | `applyForce` / `applyForceAtPoint` / `applyTorque` / `applyImpulse` / `applyImpulseAtPoint` / `applyAngularImpulse` / `resetForces` | §26 command buffer                                                     |
  | `setNextKinematicTransform`                                                                                                         | kinematic-position target; Rapier derives the motion                   |
  | `setBodyType`                                                                                                                       | in-place re-type (§19 / §22); handle, id, colliders and mass stay      |
  | `wakeBody` / `sleepBody` / `isBodySleeping`                                                                                         | §32 explicit sleep; `sleeping` is read-only on `RigidBody`             |
  | `getBodyCcdMode` / `getBodyMass` / `getBodyCenterOfMass`                                                                            | read-back after the solver resolves them                               |
  | `getBodyId` / `forEachBody` / `getColliderBody` / `getColliderId` / `forEachCollider`                                               | monotonic never-reused ids; §33 checksum visit order                   |

  A third, **optional** seam — `SolverBodyTuningAccess` — carries the rare
  post-registration writes (§23 mass/damping/gravityScale/CCD, §25 material,
  §24 filter). It is all-or-nothing and structurally detected; both Rapier
  adapters implement it. It is not a generated-table row because it is not
  required to construct a world.

- **`SolverJointAccess`** — required of any adapter that accepts `addJoint`.
  Live `setJointLimits` / `setJointMotor`, monotonic joint ids, and
  `getJointReaction` for §28 breakage. Its one _declared_ member is
  `reportsJointReactions`, which appears as a row in the table above. Both
  Rapier adapters implement the seam and declare that member `false`.

### Deviations the capability record cannot express

Honest differences that no field of `PhysicsCapabilities` can carry, recorded
here because §90 tables are where a user looks for them (each is documented at
its source in `packages/physics-rapier/src`):

- **Break thresholds do not work on either Rapier adapter.** Rapier 0.20.0
  exposes no joint reaction, so `reportsJointReactions` is `false` and
  `PhysicsWorld.addJoint` **refuses** a joint carrying `breakForce` or
  `breakTorque` rather than accepting a threshold that could never fire.
- **Motor effort depends on the adapter.** Rapier 0.20.0 uses `maxTorque` or `maxForce` as a force-based gain. Box2D [sets the joint motor limit](../packages/physics-box2d/src/box2d-adapter.ts) and clamps the accumulated impulse to the maximum effort multiplied by the time step.

- **`inheritVelocityFrom` is nearly a no-op on both Rapier adapters.** Rapier
  derives kinematic velocity itself from the pose it is given, so seeding
  velocities from a `PoseTarget` does not change what the solver already
  computes. Other solvers may need the seed; record it on their column when
  they land.
- **A 3D `spherical` joint ships without limit support.** A limited one is
  refused loudly rather than simulated unlimited.
- **Restitution combine is forced to `Max`.** Rapier's default is `Average`,
  which contradicts Appendix A.
- **Custom sleep thresholds** use a per-body timer in both Rapier adapters.
  Changing any §32 threshold disables native island sleeping. After each solve,
  dynamic bodies accumulate fixed seconds at or below both speed limits. Motion
  above either limit resets the timer. Snapshots preserve partial times.
  Default thresholds keep Rapier's native island policy for replay compatibility.
  `enabled: false` disables both automatic policies.
- **`shapeCast` has a multiplicity limit** on both adapters — see each
  adapter's `shapeCast` documentation for what `maxHits` and `sorted` can ask
  for. The capability stays `true` because the query is implemented.

`determinism: "same-runtime"` on both adapters is Appendix A's target and no
more: the same build on the same engine reproduces a run exactly (proven by
the §92 determinism goldens). Nothing stronger is claimed, because the
adapters' own conversions use `Math.atan2` / `Math.sin` / `Math.cos`, whose
results are not specified across JavaScript engines — which is exactly what
`"same-platform"` would forbid.

## 4. Scene, replay and snapshot format versions (§34, §79, §80)

§80 makes format versioning **independent of package semantic versioning**: a
number here moves only when a document's _shape_ changes, never because a
package released.

<!-- BEGIN GENERATED: format-versions -->

<!-- Generated by tools/generate-compatibility.mjs from the shipped format
     declarations: `SCENE_FORMAT_VERSION` and `FOUR_BINARY_STATUS` from
     `@fourjs/serialization`, the replay range from `@fourjs/diagnostics`.
     Do not edit by hand: run `node tools/generate-compatibility.mjs`, and
     `node tools/generate-compatibility.mjs --check` to verify. A `—` in
     Writes or Reads means this build neither writes nor reads that format;
     the `.four` layout is specified in `docs/guides/four-binary.md`, its
     writer is `encodeFourBinaryPackage` (#1407b) and its reader is
     `decodeFourBinaryPackage` (#1407c). -->

| Format                       | Constant                                                            | Writes | Reads    | Where                   |
| ---------------------------- | ------------------------------------------------------------------- | ------ | -------- | ----------------------- |
| Scene document (§79)         | `SCENE_FORMAT_VERSION`                                              | `1`    | `1`      | `@fourjs/serialization` |
| Replay recording (§34)       | `LATEST_REPLAY_FORMAT_VERSION` / `SUPPORTED_REPLAY_FORMAT_VERSIONS` | `2`    | `1`, `2` | `@fourjs/diagnostics`   |
| `.four` binary package (§79) | `FOUR_BINARY_FORMAT_VERSION`                                        | `1`    | `1`      | `@fourjs/serialization` |

The Rapier snapshot envelope (§34) keeps its version module-private, so it is
not a row above: both Rapier adapters are at `2` and `restoreSnapshot` refuses
anything else. A snapshot is opaque solver bytes plus that envelope — not
interchangeable between adapters, dimensions, or a Rapier version bump.

<!-- END GENERATED: format-versions -->

**The versioning rule, decided 2026-08-06 (PH-6): a document declares the
lowest version that can express its content**, not the version of the build
that wrote it. A replay recording carrying a `worldConfiguration` is a `2`; one
without is still a `1`, byte for byte the same text the format produced before
version 2 existed. That is what makes a bump safe in both directions — old
documents still run and re-encode identically, new documents are refused by old
builds _loudly_ (`SERIALIZATION_VERSION_MISMATCH` naming both numbers) instead
of being silently stripped, and downgrading is a real operation rather than a
hack: delete the field, re-validate, and the version is re-derived from the
content.

Notes per row:

- **Scene documents** are at version `1` and there is exactly one version, so
  `SceneMigrationRegistry` currently holds no steps. §80's requirements —
  explicit, testable, deterministic, warning-capable, composable migrations —
  are implemented in `migration.ts` and waiting for a first bump. A document
  declaring any other version is refused by `validateSceneDocument` and has to
  go through `runSceneMigrations` first.
- **Scene subclass state depends on registration.** Use [`registerSceneNodeTypes`](../packages/fourjs/src/scene-serializers.ts) to save and restore supported cameras, widgets, renderables and components. Provide resource bindings for external assets. The [round-trip tests](../packages/fourjs/tests/scene-serializers.test.ts) show which fields survive JSON encoding.

- **The Rapier snapshot envelope is adapter-private.** Its version is not
  exported, so it is not a generated row; both adapters are at `2`
  (raised from `1` in WP-6.2, when the metadata grew a joints table), and
  `restoreSnapshot` refuses anything else. A snapshot is opaque solver bytes
  plus that envelope — it is not interchangeable between adapters, between
  dimensions, or across a Rapier version bump.
- **The `.four` binary package is specified at version `1`, written, and read.**
  The generated Writes cell is `1` because
  `encodeFourBinaryPackage` (#1407b) emits a package; the Reads cell is `1`
  because `decodeFourBinaryPackage` (#1407c) reads one back under §96's
  bounded-decoding rules, preserving reserved and unknown chunks verbatim
  (§80). The layout is
  [`docs/guides/four-binary.md`](guides/four-binary.md), declared as constants by
  `FOUR_BINARY_*` in `@fourjs/serialization`. `FOUR_BINARY_STATUS` is the
  declaration the row is read from, so the cells change when code exists rather
  than when someone edits this table.
- **§34 replay documents pin an adapter identity**, so a recording made on one
  adapter is refused on another rather than replayed into a mismatched world.

## 5. Plugin API versions (§81)

**Implemented 2026-08-28 (RFC 0002, gap A-3 closed).** The §81 plugin host lives
in `@fourjs/core` (`FourPlugin`, `PluginContext`, `PluginHost`, `installPlugins`),
and the owning packages declare the capability tokens (the first six listed here; the umbrella `fourJS` re-exports them)
(`SIMULATION_SYSTEMS`, `RENDERER_REGISTRY`, `SOLVER_REGISTRY`,
`COMPONENT_SERIALIZERS`, `SCENE_MIGRATIONS`, `RENDER_GRAPH`).

| Surface              | Version | Governed by                                                                           |
| -------------------- | ------- | ------------------------------------------------------------------------------------- |
| `PLUGIN_API_VERSION` | `0.1.0` | this section — independent of package semver (§90), like the §79 scene format version |

A plugin's optional `engineRange` is matched against `PLUGIN_API_VERSION` with a
**deliberately restricted range grammar**: `*`, `X.Y.Z`, `^X.Y.Z`, `~X.Y.Z`, and
`>=X.Y.Z` only. Anything else is refused with a message saying so, rather than
taking a semver dependency into the package every other package depends on. One
consequence worth knowing before publishing a plugin: a caret range below
`1.0.0` is minor-locked, so `^0.1.0` accepts `0.1.z` and **refuses** `0.2.0` —
which is exactly the honesty starting at `0.1.0` buys.

**All eleven** §81 extension points now have a token (2026-09-06): the six
above plus `ASSET_LOADERS` (`@fourjs/assets`), `SHADER_OPERATORS`
(`@fourjs/materials`), `UI_CONTROLS` (`@fourjs/ui`), `COMPUTE_WORKLOADS`
(`@fourjs/render`) and `EDITOR_TOOLS` (the umbrella), each over a minimal
registry. Until that date the last five were absent by design (a plugin asking
for one was refused by name at install). Adding tokens was additive and did not
move `PLUGIN_API_VERSION`'s major. Tokens are declared in their owning packages
since 2026-08-29; the umbrella package (`fourJS`, directory `packages/fourjs`)
re-exports the same objects.

The registries the tokens hand over — `ComponentSerializerRegistry` (§79),
`SceneMigrationRegistry` (§80), `SystemRegistry` (§39), `RendererRegistry`
(§62), `SolverRegistry` (§37) — remain ordinary package APIs governed by
section 6's semantic versioning; the plugin API version covers the host's
contract (install lifecycle, capability acquisition, revocability), not the
shapes behind the tokens.

## 6. Package versioning (§90)

§90's contract for the packages themselves:

| Bump  | Means                        |
| ----- | ---------------------------- |
| patch | compatible defect correction |
| minor | backward-compatible feature  |
| major | breaking API change          |

The [release workflow](../.github/workflows/release.yml) uses Changesets.
The [publish mapping](../tools/apply-publish-names.mjs) renames `fourJS` to
`@danielsimonjr/fourjs` and `@fourjs/<name>` to `@danielsimonjr/fourjs-<name>`.
File format versions and solver capabilities are independent of package versions.

## Regenerating and checking this document

```sh
node tools/generate-compatibility.mjs           # refresh the generated block
node tools/generate-compatibility.mjs --check   # fail if the block is stale
```

The generator imports the built adapters from `dist/`, so run `bun run build`
first. Everything outside the `BEGIN GENERATED` / `END GENERATED` markers is
hand-written and has to be reviewed against the code the same way any other
document does; `tools/check-spec.mjs` and `tools/check-docs.mjs` are the
sibling checks and neither reads this file.
