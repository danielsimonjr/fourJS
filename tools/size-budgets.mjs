/**
 * Size-limit budget rationale for §86 example bundles (2026-09-07).
 *
 * Limits live in `.size-limit.json`. JSON has no comment field, so A/B
 * justification is recorded here and referenced from that file by path.
 *
 * SIMD kernels and JavaScript optimizations (#1866), gzip kB on Node 22.22,
 * Bun 1.4.2 and Vite 8.4.6 against 105e16e. First 3D 61.44 → 69.49,
 * particles 61.27 → 72.51, UI 69.69 → 80.23, Canvas 21.00 → 27.56 and
 * soft-body 59.52 → 71.13. These apps retain specialized JavaScript paths
 * and the embedded SIMD modules reachable from their geometry, particle
 * and solver APIs. The minimal 2D app grew from 82.52 to 96.34 kB,
 * within the unchanged 150 kB limit.
 *
 * Workbench optimizations (#1864), gzip kB against 9b87fe6 with Bun 1.4.2
 * and Vite 8.4.5. First 3D 61.12 → 61.81, particles 60.99 → 61.70,
 * UI 69.81 → 70.55, Canvas 20.43 → 21.14 and soft-body 59.15 → 59.83.
 * The examples retain the transform cache and specialized matrix and geometry
 * paths. Sharing culling, sprite state and triangle projection keeps growth
 * below 0.75 kB each. The five limits leave 0.15–0.20 kB of headroom.
 *
 * Security review limits (2026-12-23): CI A/B on the same toolchain, main
 * 8a5ab02e against the review branch, measured first-2d 82.09 → 82.31 kB,
 * first-3d 60.29 → 60.51, particles 60.38 → 60.55, UI 69.10 → 69.26,
 * canvas 19.90 → 20.07 and soft-body 58.28 → 58.44. The growth is input
 * checking every renderer now carries: surface sizes are validated on resize,
 * non-finite colours are clamped, and program caches release unused entries.
 * Particles rises from 60.5 to 60.8 kB and canvas from 20.0 to 20.3 kB. The
 * other limits hold.
 *
 * Security review limits, second part (2026-12-24): CI on the same toolchain,
 * main 8dbf01c4 against the branch, measured first-2d 82.31 → 82.66 kB,
 * first-3d 60.51 → 60.98, particles 60.55 → 60.90, UI 69.26 → 69.68,
 * canvas 20.07 → 20.37 and soft-body 58.44 → 59.02. Every bundle now carries
 * the scene depth check in `Node.add`, the shape count and shadow map maxima,
 * the shadow atlas clamp to the device limit and the work budgets of fills and
 * strokes. New limits: first-3d 61.2 kB, particles 61.1, UI 69.9, canvas 20.5
 * and soft-body 59.2, each 0.13–0.22 kB above the measurement.
 *
 * WebGL reversed depth: the selectable framebuffer format, clip convention,
 * projection and comparison state stay reachable through renderer initialization.
 * Against the shared depth foundation, first-3d measured 59.36 → 59.94 kB,
 * particles 59.38 → 59.92, UI 67.91 → 68.48 and soft-body 57.48 → 58.07.
 *
 * Triangle face selection: same-toolchain A/B against 88d3b324 measured
 * first-3d 60.51 → 60.91 kB, particles 60.45 → 60.78, UI 69.05 → 69.48,
 * canvas 19.86 → 19.97 and soft-body 58.64 → 59.06. The base material
 * includes live side validation. Native draws and casters retain winding
 * selection for reflected models, including batched geometry.
 * Tree-shakeable GL constants and shared draw snapshots retain all published limits.
 *
 * Selectable material depth predicates: same-toolchain A/B on b9749115 measured
 * first-3d 59.20 → 59.35 kB, UI 67.76 → 67.88, Canvas 19.75 → 19.83
 * and soft-body 57.34 → 57.48. The base material validates live changes,
 * and the GL color/ID passes share their comparison and stencil tables. Their
 * ceilings move to 59.4, 68.0, 19.9 and 57.6 kB respectively.
 *
 * Native bracket and composite animation bindings (#379): clean worktree A/B
 * against 6a12b80d measured first-3d at 58.49 → 58.69 kB gzip. Its clip
 * player retains the path parser and target hook. Consolidating parsing and
 * dispatch removed 84 B from the initial change. The 58.8 kB ceiling preserves
 * the previous 0.11 kB headroom; the normative first-2d ceiling remains 150 kB.
 *
 * Scene material overrides (#490), against b9749115. The shared list selects
 * a surface and its deformation pipeline per draw. First 3D, UI, Canvas and
 * soft-body moved from 59.20/67.76/19.75/57.34 kB to 59.27/67.84/19.81/
 * 57.42 kB. Integrating material depth functions at 661ea485 measures
 * 59.42/67.96/19.90/57.55 kB, requiring one additional 0.1 kB on first 3D.
 *
 * Combined reversed WebGL/WebGPU depth, scene overrides and main 3c5b3576
 * measure 68,601 B for UI. Sharing renderer options trimmed 30 B from the
 * initial combined build. A 68,610 B ceiling covers the measured example.
 *
 * Cube background controls, against c28a85e7. The camera draw carries
 * a cross-face GGX filter for raw cubes and a single explicit mip sample
 * for prefiltered cubes. Restricting the GGX samples to the visible hemisphere
 * trimmed 20–30 B and improved the r187 pixel agreement. First 3D, particles,
 * UI and soft-body move from 60.05/60.02/68.60/58.19 kB to
 * 60.48/60.42/69.06/58.61 kB. Main’s child events take first 3D to
 * 60,503 B in the combined build; its final ceiling is 60,510 B.
 *
 * Measure after `bun run examples:build` with `bun run size`. The numbers
 * below are the CI measurement from `cursor/browser-gate-after-76-8caa`
 * (run 34068239028) after #76 — that PR never reached the size step.
 *
 * | Example            | Measured (gzip) | Prior limit | New limit | Rationale |
 * |--------------------|-----------------|-------------|-----------|-----------|
 * | first-3d-scene     | 42.1 kB         | 39 kB       | 43 kB     | +3.1 kB — #76 production path (gpu-timer getter, resource-memory helpers that DCE, render/particle follow-ups). A: hold at 39 → red; B: 43 kB → ~2 % headroom. |
 * | particles-demo     | 42.21 kB        | 37.5 kB     | 43 kB     | +4.71 kB — R-32 wide instance layout + trail/appearance in the demo graph. B keeps ~1.8 % margin. |
 * | ui-demo            | 48.47 kB        | 46 kB       | 49.5 kB   | +2.47 kB — A-13 a11y mirror + A-5 stats seams already in the retained-mode graph. B avoids toolchain-flake on Vite 8.2. |
 * | flagship           | 1.98 MB         | 1.65 MB     | 2.05 MB   | +328 kB — Rapier 0.20.0 ships larger wasm; this site registers both 2d and 3d adapters. |
 * | motor-digital-twin | 1.22 MB         | 1.00 MB     | 1.25 MB   | +219 kB — one Rapier 0.20 wasm image (directly constructed 3d adapter). |
 * | character-controller | 1.15 MB       | 0.95 MB     | 1.20 MB   | +203 kB — same single 0.20 wasm image as the twin. |
 *
 * first-2d-scene (56.23 / 150 kB) unchanged — still well under §86's
 * minimal-2D-app gate. `__FOUR_DEV__: false` on every production example
 * except the twin; the wasm deltas are the solver bump, not DEV leftovers.
 *
 * **2026-09-11 (after the register seams + dispose/emitter/WebGPU packets merged):**
 * shadow / effect / particle programs now compile only after `register*()`,
 * so light-free bundles shed them: first-2d 58.08 → 56.20, first-3d 43.42 →
 * 41.45 (limit 44 → 42), ui-demo 50.25 → 48.23 (limit 51 → 49). particles-demo
 * keeps its programs (it registers them) and measured 43.42 after the dispose
 * flags and the allocation-free emitter landed — 80 B under the 43.5 kB limit
 * set on 2026-09-09, which is not headroom; 44 kB restores the ~1.3 % the
 * other rows keep. The seams packet's own table follows.
 *
 * **2026-09-11 (after #92, measured locally on the rebased RFC-audit branch):**
 * #92's `HemisphereLight` (§68) grew **every** example bundle by ~480–520 B
 * gzip, light-free ones included — the A/B at 07d4eab (pre-#92) vs 318e6bd:
 * first-2d 57.60 → 58.08, first-3d 42.93 → 43.42, particles-demo 43.20 → 43.72,
 * ui-demo 49.75 → 50.25. Traced in the built bundles: the node class does
 * **not** ride (it tree-shakes); what does is the structural collector branch
 * + three `SceneLights` fields in `@fourjs/render`, and the GLSL chunk +
 * `HemisphereLightUniforms` spliced into the lit / standard / skinned-lit
 * programs the WebGL renderer compiles at init (the 0.75 kB law). Collapsing
 * the two GLSL helpers into one and compacting the uploader recovered
 * ~20–30 B (58.06 / 43.41 / 43.70 / 50.22); the rest is the feature. Three
 * budgets rose to keep ~1.4–2 % headroom; first-2d stays far under §86's gate.
 *
 * | Example        | Measured (gzip) | Prior limit | New limit | Rationale |
 * |----------------|-----------------|-------------|-----------|-----------|
 * | first-3d-scene | 43.41 kB        | 43 kB       | 44 kB     | +0.48 kB hemisphere in lit/standard programs compiled at init |
 * | particles-demo | 43.70 kB        | 43.5 kB     | 44.5 kB   | same mechanism |
 * | ui-demo        | 50.22 kB        | 50 kB       | 51 kB     | same mechanism (no lights in the demo; the programs still ship) |
 *
 * **2026-09-09 (#86 squash on main, run 34339266079):** PickProvider,
 * WebGL `ParticleIdProgram`, 192-byte `DrawUniforms`, and the particles-demo
 * simulate/present split pushed two gzip bundles over the 2026-09-07
 * ceilings. Browser tests were green (107/107). first-3d 42.74/43 kB holds.
 *
 * | Example        | Measured (gzip) | Prior limit | New limit | Rationale |
 * |----------------|-----------------|-------------|-----------|-----------|
 * | particles-demo | 43.04 kB        | 43 kB       | 43.5 kB   | +38 B over — id-pass / appearance already in the demo graph. A: hold at 43 → red; B: 43.5 kB. |
 * | ui-demo        | 49.51 kB        | 49.5 kB     | 50 kB     | +11 B over — PickProvider on `@fourjs/input` rides the retained-mode graph. B: 50 kB. |
 *
 * **2026-09-11 RFC packets:** clean A/B builds on the same Bun 1.4.2 /
 * Vite 8.2.2 toolchain, baseline main 318e6bd vs this branch. Main already
 * exceeded all three old limits; the new production Mesh skinning/texture
 * lifecycle and shaped UI paths account for the additional branch growth.
 * Optional HarfBuzz WASM remains outside default bundles.
 *
 * | Example        | Main gzip | Branch gzip | Prior limit | New limit |
 * |----------------|-----------|-------------|-------------|-----------|
 * | first-3d-scene | 43.42 kB  | 45.05 kB    | 43 kB       | 46 kB     |
 * | particles-demo| 43.72 kB  | 45.33 kB    | 43.5 kB     | 46 kB     |
 * | ui-demo       | 50.25 kB  | 53.60 kB    | 50 kB       | 54.5 kB   |
 *
 * These retain ~1.5–2.1% headroom. The normative first-2d limit remains
 * 150 kB (61.29 kB measured); all solver-bearing example limits remain.
 * **2026-09-11 (registration seams for the shadow, effect and particle
 * pipelines):** `WebglRenderer` compiled eight programs at initialize, so
 * `ShadowProgram`, `EffectProgram`, `ParticleProgram` + `ParticleTrailProgram`
 * and both particle batch caches rode every bundle that carried the class.
 * They now sit behind `registerShadowPipeline()`, `registerEffectPipeline()`
 * and `registerParticlePipeline()` (the `registerSkinningPipeline()` shape:
 * a module `let`, resolved lazily on first use, fail-once, one dev warning)
 * and compile only in bundles that call them. Measured on this worktree
 * (`bun run examples:build && bun run size`, gzip), before → after:
 *
 * | Example              | Before   | After    | Delta    | Prior limit | New limit | Rationale |
 * |----------------------|----------|----------|----------|-------------|-----------|-----------|
 * | first-2d-scene       | 58.08 kB | 56.00 kB | −2.08 kB | 150 kB      | 150 kB    | §86's minimal-2D-app gate, not a measured ceiling — left alone. |
 * | first-3d-scene       | 43.42 kB | 41.28 kB | −2.14 kB | 43 kB       | 42 kB     | was 421 B over before this packet; 42 kB ≈ 1.7 % headroom. |
 * | particles-demo       | 43.72 kB | 43.24 kB | −0.48 kB | 43.5 kB     | 43.5 kB   | registers particles, so only shadows + effects left; was 220 B over, now 260 B under (0.6 %). Not lowered — 43.24 × 1.015 > 43.5. |
 * | ui-demo              | 50.25 kB | 48.16 kB | −2.09 kB | 50 kB       | 49 kB     | was 246 B over; 49 kB ≈ 1.7 % headroom. |
 * | flagship             | 1.98 MB  | 1.98 MB  | —        | 2.05 MB     | 2.05 MB   | registers particles; the wasm images dominate at this precision. |
 * | motor-digital-twin   | 1.22 MB  | 1.22 MB  | —        | 1.25 MB     | 1.25 MB   | unchanged at MB precision. |
 * | character-controller | 1.15 MB  | 1.15 MB  | —        | 1.20 MB     | 1.20 MB   | unchanged at MB precision. |
 *
 * No limit was raised. `StandardProgram` stayed compiled at initialize in
 * that packet — `StandardMaterial` is a core §57 family and making it opt-in
 * was an owner decision, taken the same day (below).
 *
 * **2026-09-11, follow-up (`registerStandardPipeline()` + audit A5/A6
 * mirrors):** the owner authorised moving `StandardProgram` behind the same
 * seam (init now compiles three programs: unlit, sprite, lit), and the WebGL
 * backend gained two CPU mirrors — a last-colour mirror in every
 * `setColor`/`setTint`/`setBaseColor` (skip an identical `uniform4fv`;
 * forgotten by `use()`) and a per-frame bound-texture mirror on the map unit
 * (skip a `bindTexture` of the handle unit 0 already holds under the same
 * pipeline). Measured on this worktree (same commands, gzip), the previous
 * row's "after" → this row's "after":
 *
 * | Example              | Before   | After    | Delta    | Prior limit | New limit | Rationale |
 * |----------------------|----------|----------|----------|-------------|-----------|-----------|
 * | first-2d-scene       | 56.00 kB | 55.03 kB | −0.97 kB | 150 kB      | 150 kB    | §86 gate, left alone. |
 * | first-3d-scene       | 41.28 kB | 40.23 kB | −1.05 kB | 42 kB       | 41 kB     | 40.23 × 1.015 = 40.83 → 41 kB (1.9 % headroom). |
 * | particles-demo       | 43.24 kB | 42.22 kB | −1.02 kB | 43.5 kB     | 43 kB     | 42.22 × 1.015 = 42.85 → 43 kB (1.8 % headroom). |
 * | ui-demo              | 48.16 kB | 47.05 kB | −1.11 kB | 49 kB       | 48 kB     | 47.05 × 1.015 = 47.76 → 48 kB (2.0 % headroom). |
 * | flagship             | 1.98 MB  | 1.98 MB  | —        | 2.05 MB     | 2.05 MB   | unchanged at MB precision. |
 * | motor-digital-twin   | 1.22 MB  | 1.22 MB  | —        | 1.25 MB     | 1.25 MB   | unchanged at MB precision. |
 * | character-controller | 1.15 MB  | 1.15 MB  | —        | 1.20 MB     | 1.20 MB   | unchanged at MB precision. |
 *
 * The ~1 kB per bundle is `StandardProgram` and its two shaders leaving
 * every example (none draws a `StandardMaterial`); the mirrors add a few
 * dozen bytes each. GL calls per frame on `benchmarks/render-batching.mjs`'s
 * scenes, through the counting-GL seam (`tests/integration/helpers/
 * recording-gl.ts`), steady-state second frame, before → after the mirrors:
 * 10 000 sprites over one atlas — `uniform4fv` 10 000 → 1, `bindTexture`
 * 10 001 → 2 (one bind, one end-of-frame unbind), all GL calls 50 015 →
 * 30 017; 5 000 rectangles over one `UnlitMaterial` — `uniform4fv` 5 000 → 1,
 * `bindTexture` 0 → 0, all GL calls 20 007 → 15 008. The first cut of the
 * colour mirror kept its four floats in a `Float32Array` and never matched a
 * double like `0.2` (5 000 → 5 000 on the shape row); the shipped mirror
 * holds doubles, and the unit test now uses `[0.2, 0.6, 1, 1]` for exactly
 * that reason. No limit was raised.
 *
 * **2026-11-04 (W3.1, `@fourjs/render-canvas` ships):** new row
 * `examples/canvas-backend` - `Canvas2dRenderer` plus two unlit meshes and no
 * GL program, measured 14.73 kB gzip. Limit 15.5 kB (~5 % headroom). The
 * backend pulls only core/math/render's list builder, so it is the smallest
 * rendering example by design; first-2d-scene's 150 kB gate is untouched.
 *
 * **2026-11-29, native math and geometry (#151).** Clean worktrees at
 * 0829d49 and the PR head used the same frozen Bun 1.4.2 install, Vite 8.3.8
 * example builds and size-limit gzip measurement. Matrix and quaternion
 * instance methods travel with the classes used by all five examples. Entries
 * that parse CSS colors also retain HSL and the 148 named colors. A plain
 * object for named colors avoids allocating 148 entry pairs during startup.
 * The last two columns preserve each example's prior absolute margin, rounded
 * up to 0.1 kB. The minimal 2D example measured 69.29 kB against §86's 150 kB.
 *
 * | Example | Base (kB) | PR (kB) | Prior limit (kB) | New limit (kB) |
 * | ------- | --------: | ------: | ---------------: | -------------: |
 * | first-3d-scene | 49.15 | 52.93 | 50.7 | 54.5 |
 * | particles-demo | 51.16 | 53.31 | 52.7 | 54.9 |
 * | ui-demo | 59.20 | 61.41 | 60.7 | 63.0 |
 * | canvas-backend | 15.02 | 16.73 | 15.5 | 17.3 |
 * | soft-body | 47.90 | 51.77 | 49.5 | 53.4 |
 *
 * **2026-11-29, per-viewport LOD (#158).** Frozen Bun 1.4.2, Vite 8.3.8 and
 * size-limit measured Canvas at 17.23 kB gzip on main f61f4fe and 17.73 kB
 * with LOD. Canvas now filters its render items by the view's distance gates.
 * A structural marker lets ordinary scenes omit the LOD authoring class.
 * The 17.3 kB limit increases to 17.9 kB, retaining 0.17 kB of headroom.
 * All eight other budgets held, including 70.39 kB for the 150 kB 2D gate.
 *
 * **2026-11-29, vector operations, bounds and segments (#152).** With the
 * frozen Bun 1.4.2 dependencies and Vite 8.3.8, the canvas example measured
 * 16.73 kB gzip on #151 and 17.59 kB with the added vector operations. The
 * example imports Vector3 directly, so it retains the extended prototype.
 * Box2 and Line3 remain independently tree-shakable. Sharing vector mutation
 * paths reduced the first-3D example by 134 bytes in the isolated vector change.
 *
 * After integrating #155 and the BufferGeometry operations in #156 (main
 * f61f4fe), four example bundles exceed their previous limits. Each new
 * limit rounds measured gzip size plus 1.5% headroom up to 0.1 kB.
 *
 * | Example | #151 + #152 (kB) | Integrated (kB) | Prior limit (kB) | New limit (kB) |
 * |---------|-----------------:|----------------:|-----------------:|---------------:|
 * | first-3d-scene | 54.33 | 54.86 | 54.5 | 55.7 |
 * | particles-demo | 54.66 | 55.14 | 54.9 | 56.0 |
 * | ui-demo | 62.52 | 63.06 | 63.0 | 64.1 |
 * | canvas-backend | 17.59 | 18.05 | 17.3 | 18.4 |
 *
 * The soft-body example measures 53.17 kB against its 53.4 kB budget.
 * The minimal 2D example measures 71.32 kB against the §86 150 kB ceiling.
 *
 * Repeating the build on main 70398a3 with #158 and #163 integrated measures
 * 55.27 kB first-3D, 55.52 kB particles and 63.59 kB UI, all inside the
 * limits above. Canvas reaches 18.56 kB and soft-body 53.54 kB; their limits
 * are 18.9 and 54.4 kB with the same measured plus 1.5% rule. The minimal
 * 2D example measures 71.80 kB.
 *
 * **2026-11-29, tiled camera views and projections (#153).** Production
 * builds before (5e65f21) and after integrating camera and matrix changes
 * measured 55.27 → 56.01 kB for first-3D, 55.52 → 56.32 kB for particles,
 * 63.59 → 64.48 kB for UI, and 18.56 → 19.23 kB for canvas. The new
 * limits allow 1.5% headroom rounded up to 0.1 kB. Soft-body measured
 * 54.31 kB and the minimal 2D example measured 72.61 kB.
 *
 * With transformed alpha masks (#172 and #173), soft-body measured 54.48 kB
 * versus 54.32 kB on the #153 merge tree. The other eight examples remain
 * within their previous budgets.
 *
 * **2026-11-29, camera-relative cube backgrounds (#171).** Building main
 * 4d53a00 and the integrated branch with the same frozen Bun toolchain
 * measures 54.32 → 54.84 kB for soft-body. The native WebGL cube draw and
 * shader are retained by applications that use this renderer. The 55.7 kB
 * limit provides 1.5% headroom rounded up to 0.1 kB. All eight other
 * examples fit their existing budgets.
 *
 * With HDR output, sharing format validation and removing temporary dimension
 * arrays keeps all nine examples under their existing limits. Against the
 * combined environment/UV tree, first-3D measures 56.77 → 56.73 kB, particles
 * 57.07 → 57.07 kB, UI 65.23 → 65.19 kB and soft-body 55.07 → 55.04 kB.
 *
 * **2026-11-29, per-view linear and exponential fog.** Building main 9ccc1dc
 * with environment lighting, and again with fog, measures first-3D 56.74 →
 * 57.33 kB, particles 57.04 → 57.69 kB, UI 65.20 → 65.80 kB and soft-body
 * 55.04 → 55.70 kB. The prospective UV-transform, clearcoat and HDR stack
 * measures 57.30, 57.71, 65.82 and 55.73 kB with fog respectively. Revised
 * gates use the higher of the two fog builds, plus 1.5% rounded up to
 * 0.1 kB. Canvas measures 19.21 kB in both A/B builds.
 */

export const SIZE_BUDGETS_DOC = "tools/size-budgets.mjs";

// 2026-11-29, authored vertex tangents (#291). Clean builds at 8b5f618 and
// on the feature branch measured first-3d 58.03 → 58.24 kB, particles
// 58.51 → 58.72, UI 66.88 → 67.09 and soft-body 56.44 → 56.65. Tangent
// stream versioning and GL buffer/VAO support travel with the geometry cache.
// The four example ceilings allow 0.11–0.18 kB above their measured sizes.
// The minimal 2D app measured 75.28 kB against its normative 150 kB gate.

// Tangent morph A/B, using the same lock and build on 8478047 and its child.
// The mesh-only CPU pose implementation tree-shakes from the small example
// bundles. BufferGeometry retains public morph-stream validation, accessors,
// copy/dispose and byte accounting in every backend. Measured gzip in kB:
// first 3D 58.28 → 58.45, particles 58.76 → 58.95, UI 67.07 → 67.26,
// Canvas 19.51 → 19.69, soft body 56.68 → 56.87. Add 0.2 kB to those five
// limits for these shared geometry operations. The other four retain theirs.

// Finite rectangular lighting, 2026-11-30. The collector and both GLSL lobes
// carry the one-sided rectangle integrator. Moving all data packing to the
// tree-shakable light class reduced the first implementation by ~0.12 kB.
// First 3D, particles, UI and soft-body measured 58.49/58.82/67.29/56.83 kB
// on 71a9d1e6 and 58.77/59.10/67.57/57.12 with the rectangular emitter.
// With native bounds queries and indirect drawing integrated, they measured
// 58.85/59.20/67.65/57.21. Four limits retain 0.15–0.30 kB of headroom.
// After scene animation bindings (#379), first 3D measures 59.04 kB with
// the same emitter; its 59.2 kB ceiling retains 0.16 kB of headroom.

// #1379 screen remainder parity (#1424): `screenDPR` and viewport helpers in
// `@fourjs/materials` plus the WebGL screen-block DPR uniform add 12 B gzip to
// ui-demo (69.09 → 69.11 kB measured). Limit 69.1 → 69.12 kB keeps 10 B margin.
