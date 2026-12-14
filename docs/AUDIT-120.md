# §120 MVP audit

All **43 requirements** in the specification’s MVP list have shipped. **42** have implemented and tested coverage for the audited requirement. Text ships at a narrower tier. Physics debug drawing moved to the first group when #1368 added joint anchors and applied-force vectors. The table counts each §120 bullet once. [§120 requirements](SPECIFICATION.md#120-mvp-requirements) · [Reviewed revision](https://github.com/danielsimonjr/fourJS/tree/c329fdf01814a8af2989c7f7d0a4103276919a40)

## Verdict

| Category                                                                               |  Items |       |
| -------------------------------------------------------------------------------------- | -----: | ----- |
| **Shipped** — implemented, exported and exercised by tests                             | **42** | of 43 |
| **Shipped at a pinned MVP tier** — usable with a specific wider capability outstanding |  **1** | of 43 |
| **Staged** — awaiting an initial implementation                                        |  **0** | of 43 |

The original August 2 audit recorded 42 shipped or scoped items. Lighting brought the total to 43 on August 4. The current recount promotes lighting and examples from scoped to shipped and revises the evidence for the other four. The original staging notes are retained below as implementation history. [Earlier audit](https://github.com/danielsimonjr/fourJS/blob/d7c4fbe49c20e177521e73f50cfe0f315b6c5b28/docs/AUDIT-120.md)

### Reading the item tables

“Shipped” means the named capability can be used and has test evidence. “Shipped (MVP tier)” identifies a usable implementation and links to the wider requirement still outstanding. The specification-wide performance targets and the separate Three.js comparison have their own evidence. [Benchmark results](../benchmarks/README.md) · [Three.js r187 functional parity](R187-PARITY-STATUS.md)

---

## Scene

| §120 item | status  | evidence                                                                                                       | note                                                                                        |
| --------- | ------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Node      | shipped | `packages/scene/src/node.ts`; `packages/scene/tests/node.test.ts`                                              | §6, D1: extends `EventEmitter`, single inheritance                                          |
| Group     | shipped | `packages/scene/src/group.ts`                                                                                  |                                                                                             |
| Scene     | shipped | `packages/scene/src/scene.ts`                                                                                  |                                                                                             |
| Transform | shipped | `packages/scene/src/transform.ts`, `world-transforms.ts`                                                       | §7; world matrices resolved per fixed step and before render-item generation                |
| Cameras   | shipped | `packages/scene/src/camera.ts` (`PerspectiveCamera`, `OrthographicCamera`), `viewport.ts`                      | §47–48; cameras and viewports live in `@fourjs/scene` per spec rev 1.3                      |
| Layers    | shipped | [Layer registry](../packages/scene/src/layers.ts), [view filtering](../tests/integration/scene-layers.test.ts) | Named masks control visibility, picking, collisions and effects. [§46 scope](#named-layers) |

## Time and Motion

| §120 item            | status  | evidence                                                                                              | note                                                                                                                                                        |
| -------------------- | ------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clock                | shipped | `packages/motion/src/clock.ts` (`TimeState`, `createTimeState`), `packages/fourjs/src/application.ts` | §9's five time domains. There is no class literally named `Clock`; §9's model is `TimeState` plus the application's own clock, and that is the shipped form |
| fixed-step scheduler | shipped | `packages/motion/src/scheduler.ts`, `packages/fourjs/src/application.ts`                              | §10; accumulator, `maximumSubSteps` clamp, `droppedTime`, `interpolationAlpha`                                                                              |
| MotionComponent      | shipped | `packages/motion/src/motion-component.ts`                                                             | §6a component, one per node                                                                                                                                 |
| velocity             | shipped | `packages/motion/src/motion-component.ts`                                                             | linear and angular                                                                                                                                          |
| acceleration         | shipped | `packages/motion/src/motion-component.ts`, `integrators.ts`                                           | semi-implicit Euler; acceleration callback                                                                                                                  |
| path motion          | shipped | `packages/motion/src/kinematic-controller.ts` (`PathFollowOptions`), `trajectories.ts`                | §14; nine trajectory types                                                                                                                                  |
| interpolation        | shipped | `packages/scene/src/interpolation.ts` (`PoseBuffer`, `createSnapshotSystem`)                          | §43; render interpolation never feeds back into physics state                                                                                               |

## Animation

| §120 item        | status  | evidence                                                 | note                                                                    |
| ---------------- | ------- | -------------------------------------------------------- | ----------------------------------------------------------------------- |
| Tween            | shipped | `packages/animation/src/tween.ts`                        | §15; seconds throughout (§7a)                                           |
| easing           | shipped | `packages/animation/src/easing.ts`                       | the full §15 table, plus spring/bounce/elastic                          |
| Timeline         | shipped | `packages/animation/src/timeline.ts`                     | §16 incl. markers and replay/restore semantics                          |
| transform tracks | shipped | `packages/animation/src/track.ts`, `clip.ts`, `mixer.ts` | §17; number/vector/quaternion/color/discrete adapters, §42-gated writes |

## Physics

| §120 item                             | status  | evidence                                                                                                                                    | note                                                                                                                                                          |
| ------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PhysicsWorld                          | shipped | `packages/physics/src/world.ts`                                                                                                             | §20                                                                                                                                                           |
| 2D and 3D world descriptors           | shipped | `packages/physics/src/descriptors.ts`                                                                                                       | §21; Y-up in both, 2D gravity is negative Y                                                                                                                   |
| static, dynamic, and kinematic bodies | shipped | `packages/physics/src/rigid-body.ts`                                                                                                        | §22–23 incl. both kinematic modes                                                                                                                             |
| basic colliders                       | shipped | `packages/physics/src/shapes.ts`, `collider.ts`                                                                                             | §24's remaining shapes SHIPPED 2026-08-02 (PH-22a) — **S-2 resolved**; re-verified 2026-09-07                                                                 |
| gravity                               | shipped | `packages/physics/src/descriptors.ts` (`resolveGravity`)                                                                                    | Appendix A default `(0, −9.81, 0)`                                                                                                                            |
| forces                                | shipped | `packages/physics/src/rigid-body.ts` (`applyForce`, `applyForceAtPoint`, `applyTorque`)                                                     | §26; commands buffered and drained at the top of the step                                                                                                     |
| impulses                              | shipped | `packages/physics/src/rigid-body.ts` (`applyImpulse`, `applyImpulseAtPoint`)                                                                | §26                                                                                                                                                           |
| collision events                      | shipped | `packages/physics/src/events.ts`, `world.ts` (`dispatchEvents`)                                                                             | §29; dispatched after each fixed step (§39 step 9)                                                                                                            |
| ray casting                           | shipped | `packages/physics/src/queries.ts`, `world.raycast`                                                                                          | §30; plus shape casts, overlaps and point queries                                                                                                             |
| one solver adapter                    | shipped | [Rapier](../packages/physics-rapier/src), [Box2D](../packages/physics-box2d/src/box2d-adapter.ts), [PhysJS](../packages/physics-physjs/src) | Rapier supplies both 2D and 3D adapters.                                                                                                                      |
| debug drawing                         | shipped | [Diagnostic streams](../packages/diagnostics/src/debug-draw.ts), [render integration](../tests/integration/debug-overlay-render.test.ts)    | The flagships draw the streams. Joint anchors and submitted linear force inputs are drawn from live solver data (#1368). [§113 scope](#physics-debug-drawing) |

## Rendering

| §120 item       | status             | evidence                                                                                                                                                                                                                           | note                                                                                                                                                                                                                                                                                                             |
| --------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WebGL 2         | shipped            | `packages/render-webgl/src/webgl-renderer.ts`; `tests/browser/*.spec.ts` under Chromium/SwiftShader                                                                                                                                | §62; the other four backends are scaffolds, per §120's "WebGL 2 only"                                                                                                                                                                                                                                            |
| 2D primitives   | shipped            | [Shape constructors](../packages/render/src/shape.ts), [shape tests](../packages/render/tests/shape.test.ts)                                                                                                                       | The §50 catalogue ships. [Path and stroke scope](#2d-shapes-paths-and-strokes)                                                                                                                                                                                                                                   |
| basic 3D meshes | shipped            | `packages/geometry/src/primitives.ts` (`boxGeometry`), `primitives-3d.ts` (`sphere`, `cylinder`, `cone`, `capsule`, `torus`, `lathe`, `extrude`, `tube`, `heightField`), `buffer-geometry.ts`, `packages/render/src/renderable.ts` | §53–54. Qualified 2026-09-07: this row read as box-only because the evidence column named only `boxGeometry`. Nine further 3D primitives ship in `primitives-3d.ts`; what remains staged is skinning/morph (RFC 0003) and §52 tessellation, which lifts the concave-extrude restriction — not the primitive set. |
| lighting        | shipped            | [Scene lights](../packages/scene/src/light.ts), [clustered lighting](../packages/render/src/standard-light-clusters.ts)                                                                                                            | The §68 light families, environment lighting, exposure, tone mapping and many-light extension ship. [Lighting scope](#lighting-and-shadows)                                                                                                                                                                      |
| sprites         | shipped            | `packages/render/src/sprite.ts`, `packages/materials/src/sprite-material.ts`                                                                                                                                                       | §55. Atlas cells are authored `geometry.uvs` from `Sprite.frame` (2026-09-09); there is no `quad` uniform. Default path is still one draw per sprite (`setModel`/`setTint` + `drawElements`); §65 sprite batching is **opt-in** (`renderer.batching = createGlBatching()`).                                      |
| text            | shipped (MVP tier) | [Bitmap atlas](../packages/text/src/glyph-atlas.ts), [HarfBuzz shaping](../packages/text/tests/harfbuzz.test.ts)                                                                                                                   | Rich spans, mixed scripts, path layout, vertical alignment and word spacing ship. [Typography scope](#text-and-typography)                                                                                                                                                                                       |

## Interaction

| §120 item      | status  | evidence                                                                | note                                                                      |
| -------------- | ------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| pointer events | shipped | `packages/input/src/pointer-events.ts`, `pointer-input.ts`              | §71–72                                                                    |
| 2D picking     | shipped | `packages/input/src/pick.ts`                                            | §72                                                                       |
| 3D ray casting | shipped | `packages/input/src/pick.ts` (`createPickRay`) + `PhysicsWorld.raycast` | picking ray and solver ray are separate paths, both shipped               |
| dragging       | shipped | `packages/input/src/drag.ts` (`DragManager`)                            | §120's own description: down on node → move deltas in world → up releases |

## Tooling — §113a's named exit clause

| §120 item                      | status  | evidence                                                                                                                                                                                              | note                                                                                                                                |
| ------------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| tests                          | shipped | [Package tests](../packages), [integration](../tests/integration), [browser](../tests/browser), [visual](../tests/visual)                                                                             | CI checks package tests and coverage, integration behavior and rendered results.                                                    |
| examples                       | shipped | **16** runnable example applications under `examples/`, with 13 directly built browser sites and three §93 guide entries that reuse a backing application. [Example catalogue](../examples/README.md) | The five §93 guide entries and both flagships exist. [Browser build coverage](../tests/integration/examples-build-coverage.test.ts) |
| API documentation              | shipped | [TypeDoc configuration](../typedoc.json) and `bun run docs`                                                                                                                                           | Builds the reference in `docs/api/`. [Guides](guides/README.md)                                                                     |
| benchmark harness              | shipped | `benchmarks/harness.mjs` + `math-ops`, `scene-propagation`, `physics-step`, `animation-sampling`, `particles-100k`; records in `benchmarks/results/`                                                  | §92's performance tests, §86's targets where honestly measurable. **Recorded, never gated** — see `benchmarks/README.md`            |
| deterministic simulation tests | shipped | `tests/determinism/*.test.ts` with 8 committed goldens (`golden/phase{1,2,4,5,6,7,9,10}.json`)                                                                                                        | §33–34 at the `same-runtime` tier; fresh-process double runs vs committed hashes                                                    |

---

## Current scope of the widened items

### Named layers

Scene nodes, cameras and viewports share a 32-bit layer registry. The renderer filters disjoint views and the scene raycaster applies a mask before testing intersections. For editor and debug views, set `node.layers = layerMask("debug")` to select membership and `node.renderLayer = defineLayer("debug")` to sort by registration order. A node may belong to multiple layers and still has one explicit sort key. Native scene documents preserve registered layer names when a receiving process assigns different bit positions. Older numeric masks and unnamed bits retain their positions. All-layer cameras continue to include newly registered layers. A collider can opt in to derive its membership and filter masks from a node's layer registry entry. Rapier packs 16 membership and 16 filter bits, so a shared 32-layer convention has a backend limit. The `pickablesOnLayers` helper filters the live candidate list for both pointer rays and GPU provider results. Capture continues until release. A §70 effect pass may name an inclusion mask so `RenderGraph` runs the effect only when `effectPassIncludesContent` is true for the OR of drawables the sampled scene pass would actually draw (r187 `Layers.test`); omitted means the pass is not layer-gated and always runs, which is not mask `0` and not `ALL_LAYERS`. [Registry](../packages/scene/src/layers.ts) · [View and physics tests](../tests/integration/scene-layers.test.ts) · [Effect inclusion checks](../packages/render/tests/effect-pass-layers.test.ts) · [Raycaster tests](../packages/fourjs/tests/scene-raycaster.test.ts) · [Scene document](../packages/serialization/src/serializer.ts) · [Layer serialization checks](https://github.com/danielsimonjr/fourJS/pull/1365) · [Collider groups](../packages/physics/src/collider.ts) · [Rapier packing](../packages/physics-rapier/src/conversions2d.ts) · [Pointer candidates](../packages/input/src/pointer-input.ts) · [Pointer filtering tests](../packages/input/tests/pointer.test.ts)

### Physics debug drawing

Contact and impulse markers, centers of mass and velocity vectors can be rendered as colored line geometry. The WebGL integration checks draws and buffer updates. Chromium checks that switching the overlay on changes pixels in the expected region. Joint anchors are read from the Rapier, Box2D and PhysJS constraints and drawn with their body links. Applied-force vectors show the linear force commands submitted in the last fixed step when `world.captureAppliedForces` is enabled (#1368). Gravity, torques and joint reactions are separate quantities. The motor demo identifies the forces it derives from its own model. [Diagnostic providers](../packages/diagnostics/src/debug-draw.ts) · [Line rendering](../tests/integration/debug-overlay-render.test.ts) · [Flagship pixels](../tests/browser/one-scene-everything-moves.spec.ts) · [Motor example](../examples/flagship/motor-digital-twin/main.ts)

### 2D shapes, paths and strokes

All 14 §50 shape names are available, including rounded rectangles and Bézier paths. Paths support line, quadratic, cubic and arc segments, sampling and polygonized Boolean operations. Native fills support holes and stroke generation handles joins, caps, dash patterns and alignment. **Shipped since the December 1 review:** `Path.offset` returns a native path with §58 joins and caps (#1413a, PR [#1502](https://github.com/danielsimonjr/fourJS/pull/1502)); `Path.fillRings` answers nonzero and even-odd rules for crossing and touching contours (#1413b, PR [#1506](https://github.com/danielsimonjr/fourJS/pull/1506)). [Antialias fringes](../packages/geometry/tests/path-fringe.test.ts) use a centred coverage ramp with [WebGL2](../tests/browser/path-fringe.spec.ts) and [WebGPU](../tests/browser/webgpu/path-fringe.spec.ts) pixel tests (#1413c, PR [#1540](https://github.com/danielsimonjr/fourJS/pull/1540)). [Segment-local stroke rebuilds](../packages/geometry/tests/path-segment-rebuild.test.ts) preserve unaffected vertex and index buffers through line and Bézier endpoint edits (#1413d, [paint test](../tests/browser/path-segment-rebuild.spec.ts)). The incremental API uses opaque round strokes. Fills and dashes still tessellate the whole path. [Shape API](../packages/render/src/shape.ts) · [Path operations](../packages/geometry/src/path.ts) · [Path offset tests](../packages/geometry/tests/path-offset.test.ts) · [Fill-rule tests](../packages/geometry/tests/path-bowtie.test.ts) · [Boolean operations](../packages/geometry/src/path-boolean.ts) · [Tessellation tests](../packages/geometry/tests/tessellation.test.ts) · [Stroke tests](../packages/geometry/tests/stroke.test.ts) · [Browser paint tests](../tests/browser/shape-paint.spec.ts)

### Lighting and shadows

The §68 light families include scene ambient, hemisphere, directional, point, spot and rectangular emitters. The engine supports environmental and image-based lighting, exposure, tone mapping and an opt-in clustered path for additional point and spot lights on WebGL2 and WebGPU. The regular forward light slots use the union of view masks. Clustered overflow uses each view’s mask and supplies unshadowed direct light. Directional cascades fit the first view. §69 has separate shadow requirements; r187 r0.187.0 ships no contact-shadow module (#1388 documents that absence rather than a fourJS gap). [Lights and masks](../packages/render/src/lights.ts) · [Clustered renderer comparison](../tests/browser/fixtures/clustered-lights-page.ts) · [Environment lighting](../tests/browser/fixtures/prefilter-environment-page.ts) · [Exposure and HDR](../tests/browser/fixtures/hdr-output-page.ts) · [Shadow scope](guides/three-light-functions.md)

### Text and typography

The default bitmap atlas draws world-space labels. The optional HarfBuzz engine shapes real fonts, including ligatures, Arabic glyph order with explicit direction, and TrueType and CFF outlines. The layout supports letter spacing, horizontal alignment and line wrapping. **Shipped since the December 1 review:** UAX #9 paragraph bidi when `layoutText` omits `direction` (#1411a, PR [#1531](https://github.com/danielsimonjr/fourJS/pull/1531)); ordered multi-font fallback on the shaping path (#1411b, PR [#1532](https://github.com/danielsimonjr/fourJS/pull/1532)). [Rich spans](../packages/text/tests/rich-span.test.ts) set size, spacing, baseline shift, font chain and recorded color on grapheme-aligned ranges (#1411c, PR [#1541](https://github.com/danielsimonjr/fourJS/pull/1541)). [Text on a path](../packages/text/tests/text-on-path.test.ts) places oriented glyph cells at accumulated advances along a baseline (#1411d). [Vertical alignment and word spacing](../packages/text/tests/vertical-alignment.test.ts) use the same layout pass for bitmap and shaped text. `verticalAlign` places the first baseline or the block’s top, center or bottom at y = 0. `wordSpacing` adjusts separator advances before wrapping and preserves no-break behavior. These options belong to `layoutText`. The single-style `Text` and `Label` nodes retain their existing baseline convention. §106a calls for both bitmap and SDF rendering. The default bitmap renderer covers the bitmap part; a prepared single-channel signed-distance atlas draws through `SdfTextMaterial` on WebGL 2 and WebGPU (#1372), and a multi-channel MSDF atlas draws through its median-of-three `"rgb"` path (#1410a). The application no longer supplies the distance field by hand: `createOpenTypeMsdfAtlas` rasterizes bounded TrueType and OpenType/CFF font bytes into the multi-channel atlas, refusing malformed or oversized fonts with `FourError` `UNTRUSTED_INPUT_REJECTED` (§96) (#1410b). [§106a](SPECIFICATION.md#106a-phase-3a---interaction-sprites-and-text-mvp-tier) · [Text layout](../packages/text/src/text-layout.ts) · [Bidi checks](../packages/text/tests/bidi-paragraph.test.ts) · [Font fallback checks](../packages/text/tests/font-fallback.test.ts) · [Font and shaping tests](../packages/text/tests/harfbuzz.test.ts) · [Glyph atlas](../packages/text/src/glyph-atlas.ts) · [OpenType atlas generator](../packages/text/src/opentype.ts)

### Examples and asset loading

The 16 example entries include all five §93 guides and the §118 and §119 flagships. Three guides reuse another example’s entry point and tests. The procedural motor remains an example design choice. The current asset pipeline supports importing glTF, creating native scene resources and running a dedicated browser example. [Example catalogue](../examples/README.md) · [glTF loader](../packages/assets/src/gltf.ts) · [Native scene creation](../packages/fourjs/src/gltf.ts) · [Browser example tests](../tests/browser/gltf-model.spec.ts)

## Historical staging notes

The following dated records describe the implementation available when each packet was written. The item tables and the current scope above give the December 9 review.

**S-1 — Named layers (§46). Staged 2026-08-02 — RESOLVED (#1412, 2026-12-05).**
The registry in `packages/scene/src/layers.ts` now backs render filtering, picking,
serialization, physics group derivation (#1412a, PR [#1501](https://github.com/danielsimonjr/fourJS/pull/1501)) and §70 effect-pass inclusion (#1412b, PR [#1530](https://github.com/danielsimonjr/fourJS/pull/1530)). The original staging record below is kept as history.
`Renderable.renderLayer` is a plain `number` and is the render list's primary sort key.
§46 requires human-readable layer _names_ that "compile to efficient masks internally",
shared between render, camera visibility, physics interaction groups and picking. That
shared mapping is a packet of its own and was never scheduled; the numeric field is the
slot it will resolve to. Recorded in `packages/render/src/renderable.ts`.

**S-2 — §24's remaining collider shapes. Staged 2026-08-02 — RESOLVED (PH-22a, 2026-08-02;
re-verified 2026-09-07).** The staging record below is kept as history; **its "Staged:" list
and its compile-error claim are no longer true.** All eight shipped: they are defined in
`packages/physics/src/shapes.ts` and wired into BOTH Rapier converters
(`physics-rapier/src/conversions3d.ts`, `conversions2d.ts`) — a type with no converter would
not have counted. `compound` was never a shape tag: it is multiple colliders by design.
(Original record, pre-existing; carried from the Phase 5 backlog, `TODO.md`.)
Shipped: `circle`, `rectangle`, `polygon` (convex, validated) and `capsule` in 2D;
`sphere`, `box` and `capsule` in 3D. Staged: polyline, chain, cylinder, cone, convex hull,
trimesh, heightfield, compound — `{ type: "cylinder" }` is deliberately a compile error
rather than a runtime surprise. Cut by plan P5-6 and never widened.

**S-3 — Debug-overlay render wiring. Staged 2026-08-02** (pre-existing; carried from the
Phase 10 backlog, `TODO.md`).
The §113 debug-draw _data_ path ships — `DebugDrawSource` providers emit line and point
primitives for contacts, joint anchors, centre of mass and velocity vectors, and the
determinism and unit suites cover them. Drawing them through the WebGL backend needs a
per-segment vertex-colour attribute that the `GL.LINES` path does not yet carry, so the
overlay is not demonstrated end-to-end in a browser. §120's "debug drawing" is therefore
honest as _data_, not yet as _pixels_.

**S-4 — §50's 2D shape catalogue and §51's `Path`. Staged 2026-08-02.**
Shipped: circle and rectangle geometry, and sprites — this line read "and the batching
that draws them" until 2026-08-05, which was wrong in both places it appeared (see the
Rendering table's sprites row): the WebGL backend draws one sprite per draw call. Staged:
ellipse, rounded rectangle, regular and arbitrary polygon, star, line, polyline, arc,
sector, ring, and the whole §51 path model (Bézier construction, flatten/subdivide/
simplify, offset, boolean operations) together with §52's stroke generation — joins, caps,
dashes, stroke alignment. Phase 3's pinned MVP tier is unlit colored geometry and no phase
scheduled §50–52; a tessellation packet is the natural home.

**S-5 — Lighting. Staged 2026-08-02; shipped at the MVP tier 2026-08-04
(owner-directed).** The tier decision the last paragraph below asked for was made: **one
directional light with Lambert shading plus a scene ambient term** — the small packet, not
§59's PBR. What shipped: `DirectionalLight` in `@fourjs/scene` (a node, like cameras; −Z
world-axis direction; `Scene.ambientLight` carries §68's "ambient" as a scene-wide term);
`LitMaterial` in `@fourjs/materials` (color-only, mirroring `UnlitMaterial`, with a `kind`
pipeline discriminant on both); an optional `normals` vertex attribute on `BufferGeometry`
with per-face normals generated by `boxGeometry` (now 24 vertices) and `planeGeometry`
(2D shapes stay unlit and position-only); a backend-independent `collectSceneLights` in
`@fourjs/render` plus the `"lit"` render-item kind; and a fourth GL program (`LitProgram`)
in `@fourjs/render-webgl`. Still staged, dated 2026-08-04 in `packages/scene/src/light.ts`:
point/spot/hemisphere/area lights and multi-light (needs uniform arrays and §68's
clustered path), shadows (§69), §59 PBR / `StandardMaterial`, §60a color management and
tone mapping, CSS color strings on lights, and light layers. The original staging record
follows, kept for the audit trail.

**(Original text, superseded 2026-08-04:)**
`@fourjs/materials` publishes `UnlitMaterial` and `SpriteMaterial` and nothing else: there
is no light type, no light list on the scene, no lit shading path in
`@fourjs/render-webgl`, and no §59 PBR tier. The cause is traceable and is not an oversight
in a packet — Phase 3's scope was pinned as _"MVP tier: unlit colored geometry, WebGL 2
only"_ (plan §6a, whose WP-3.3 and WP-3.5 pinned `UnlitMaterial` and one shader pair), and
Phases 4–11 never revisited it, so §120's "lighting" bullet was never assigned to a phase
at all. The seams a lighting packet would build on already exist — the material and
GL-program abstractions, the render list, `BufferGeometry`'s attribute model — but the
geometry primitives are **positions only** and generate no normals
(`packages/geometry/src/primitives.ts` says so explicitly, and a box with per-face normals
needs 24 vertices rather than 8), so a lighting packet has to widen the vertex layouts too.
It is a scheduling gap rather than a design one, but it is not a one-line gap. Shipping it
also needs a decision about the tier — a single directional light with Lambert shading is a
small packet; §57's unified material model and §59's PBR are not — and that decision is the
owner's, not this audit's.

**S-6 — Text beyond the bitmap tier (§56). Staged 2026-07-29** (pre-existing; spec
revision 1.5, for the shaping half).
`@fourjs/text` ships §56's MVP tier as a **bitmap** face: a dependency-free 6 × 12 monospace
ASCII font in source, a glyph atlas packed to one RGBA8 buffer, and world-space quad
layout. Two things are absent and are worth separating. **Shaping** — complex scripts,
bidi, ligatures, kerning from a real font file — is staged in the specification itself
behind a shaping-engine decision (HarfBuzz-wasm the likely route). **SDF** rendering, which
plan §7's phase table named as Phase 3a's likely seam, did not ship either: the atlas is
straight bitmap coverage, so text does not stay crisp when scaled up. Neither is a defect
against §56's MVP tier as written; both are what "MVP tier" costs here.

**S-7 — glTF asset pipeline (§76–78). Staged 2026-08-02 — RESOLVED (loader + example on `main`).**
Not a §120 row — §120's MVP asset list is silent on glTF — but it is the other dated
staged note Phase 11 produced, and a reader auditing MVP coverage will look for it. A real
glTF pipeline needs the §55 texture tier and materials beyond unlit (see **S-5**), so
`@fourjs/assets` ships JSON, text, binary and image loaders and stages glTF rather than
shipping a stub.

**S-8 — The §93 guide scenes. Staged 2026-08-05; partially closed twice on 2026-08-07,
closed for §118–119 on 2026-08-08, closed for the three remaining names on 2026-09-06.**
Until 2026-09-06 **three** directories under `examples/` contained a `.gitkeep` and
nothing else: `first-animated-scene`, `first-physics-scene` and `mixed-scene`. They were
created by the Phase 0 tree scaffold (see `CHANGELOG.md`, which announced them as if they
had content) and no packet in Phases 1–11 was scoped to write them; the plan's per-phase
demonstrations went to `physics-playground` (§108), `mechanism` (§109), `blending`
(§110), `particles-demo` (§112) and `ui-demo`, and `first-2d-scene` grew into the §93
quick-start scene.

This paragraph said "**Six** directories … and both §118–119 flagships have no
implementation" when it was written, "**Five** …" after `first-3d-scene` landed, and
"**Four** … and `flagship/motor-digital-twin`" until 2026-08-08.

**What changed on 2026-08-07.** This paragraph said "**Six** directories … `first-3d-scene`,
`first-animated-scene`, …" and closed on "one real hole: **no example exercises a
perspective camera or a lit 3D mesh end-to-end in a browser**". That hole is now filled:
`examples/first-3d-scene/` is a real example (a `PerspectiveCamera` over `LitMaterial`
meshes built from the §53 3D primitives, under a `DirectionalLight` plus scene ambient),
built by `pnpm examples:build`, previewed on the seventh Playwright web server and asserted
by `tests/browser/first-3d-scene.spec.ts` — which measures the projection in pixels (the
near sphere covers ≈ 4× the area of an identical far one; an orthographic camera would
score 1.0) and the Lambert gradient in luminance, rather than asserting a class name. The
examples row above moved 6 → 7 with it.

**What changed again on 2026-08-07: §118's flagship.**
`examples/flagship/one-scene-everything-moves` is now a real example, and the examples row
moved 7 → 8. It is the demonstration §118 specifies, item by item: a rotating textured 3D
cube, a 2D vector orbit, a spring-connected pendulum, a bouncing rigid body, world-space
labels, a screen-space control panel, a §16 timeline, a motorised hinge, §29 collision
events, and pause / slow-motion / single-step controls — in one scene graph, one
`Application`, one `PhysicsWorld` and one frame. `tests/browser/one-scene-everything-moves.spec.ts`
measures it on the eighth Playwright web server rather than asserting its parts by name:
six objects counted by hue in one screenshot, ~27 000 changed pixels while running against
**0** while paused, one single step advancing simulated time by exactly 1/60 s, and
simulated time accumulating 20× slower at the slider's minimum. It is also the first
example to take the §62 renderer and §37 solver registries' `"auto"` paths, and the first to
assemble the §113 debug overlay from `@fourjs/diagnostics` streams in a browser.

§118's _success criterion_ is a judgement ("it must feel like one motion-capable engine"),
and no gate can settle it; what the audit records is that the demonstration exists, builds,
and is measured.

**What changed on 2026-08-08: §119's flagship.**
`examples/flagship/motor-digital-twin` is now a real example, and the examples row moved
8 → 9. It is §119's engineering demonstration: a 3D motor model built from §53 primitives,
a rotor turned by a §28 hinge motor between **two coaxial bearing hinges**, a stator hung
on a §28 slider-and-spring mount so that a deliberate rotor unbalance (a second, offset
collider on the same body) produces real vibration, a `PIDController` closing the speed
loop, two physical fault injections — a bearing rub driven by a §28 _slider_ motor, and a
supply sag expressed as a derated actuator — a lumped thermal model with a trip, two
scrolling waveform charts, a §113 vector overlay, and pause / single-step / record / seek /
replay. `tests/browser/motor-digital-twin.spec.ts` measures it on the ninth Playwright web
server: the machine's rotation in changed pixels, the PID within 4 rpm of a 200 rpm
setpoint, **identical §33 checksums from two independent page loads at the same simulation
step**, a §34 seek that reproduces the live run's checksum bit for bit after re-simulating
fewer than 60 steps, a verified replay, and a §79 save/reload/re-save that is
byte-identical.

It is also the first example to read §84's `app.stats` (and therefore the only one built
with `__FOUR_DEV__` left at its default `true`, since A-4 gates that path on it), the first
to use §40's unit-conversion helpers, and the first to take the _cheaper_ solver path —
`new Rapier3dAdapter()` directly rather than §37's `"auto"` registry — which is one wasm
image instead of two: 0.93 MB gzip against the §118 flagship's 1.54 MB.

Three of §119's twelve features ship with a stated boundary rather than in full, each
against a row of `docs/GAP ANALYSIS v1.md`: the **waveform charts** are a `"lines"`
`BufferGeometry` with per-vertex colours because there is no `Path` or 2D shape node
(`R-24`/`R-23`), so they have no stroke, width, axis or grid primitive; the **instrument
column** draws through a second viewport under §47's `ScreenCamera` since 2026-08-21
(`R-37` closed; the camera-parenting workaround is retired); and the **torque and mount-reaction glyphs** are drawn
from the application's own model, because no `PhysicsSolverAdapter` here reports joint
reactions (both Rapier adapters declare `reportsJointReactions: false`) — the example says
so in its header rather than presenting an estimate as a measurement. The **motor model is
procedural** because glTF is staged (**S-7**).

**What changed on 2026-09-06: the three remaining §93 names.** Each directory now has a
`main.ts`, a Vite config and an `index.html`. They are **thin re-exports**, not
independently authored scenes: `first-animated-scene` imports `first-2d-scene` (tweens,
clip, timeline); `first-physics-scene` and `mixed-scene` import `physics-playground`
(gravity, collisions, impulses; 2D and 3D side by side). No packages were edited. They
are built onto Pages by `.github/workflows/docs.yml` and are **not** in
`examples:build` / the Playwright `webServer` list — they share the stand-in's browser
gate. `tools/check-docs.mjs` now counts them as real examples (a tracked `main.ts`).
This staged note is closed. Not a §120 row — §120's tooling bullet says "examples"
without a count — so no verdict above depends on it.

---

## Wider specification evidence

§120 lists MVP capabilities. §86 sets performance targets with specific hardware assumptions. The benchmark harness reports the measured host, workload and results, and CI enforces the example bundle budgets. Physical headset, input device and GPU measurements have separate verification records. [Benchmarks](../benchmarks/README.md) · [Hardware verification scope](../TODO.md#verification-scope) · [Specification](SPECIFICATION.md)
