# three.js r187 parity sprint plan

> **For agentic workers:** implement one GitHub issue per PR. Use this file as the
> queue of record for [#1373](https://github.com/danielsimonjr/fourJS/issues/1373).
> Do not write product code from this planning PR.

**Goal:** Close the in-scope r187 gaps: named behavioral credit for the remaining
`three/tsl` bindings (819 tracked names; documented lower bound **609/819** on
main after #1400, crediting #1367 MaterialX procedural noise and #1371 luminance)
plus the
documentation and capability gaps in `TODO.md`, `docs/R187-*.md`, and
`docs/COMPATIBILITY.md`.

**Architecture:** Native fourJS APIs stay the application surface. r187 TSL names
are compared through dual-backend Chromium readbacks (WebGL2 and WebGPU,
SwiftShader) plus an independent CPU expected value. Credit a name only when a
test asserts that three-way agreement. Static imports in fixtures are not credit.

**Tech stack:** Bun workspace, Vitest, Playwright Chromium projects `chromium` and
`webgpu`, pinned `three@0.187.0` from `packages/math`, inventory CLIs in
`tools/docs/`.

**Baseline:** fourJS `main` at `6e0d0a64` (2026-12-02). Merged immediately before
this plan: #1367, #1369, #1371, #1372, #1368, #1370. Constraints in older issue
bodies that say “do not edit files of #1368–#1372” no longer apply; those PRs are
on main.

**Out of scope:** [#1414](https://github.com/danielsimonjr/fourJS/issues/1414)
(owner-run hardware) and [#1415](https://github.com/danielsimonjr/fourJS/issues/1415)
(Phase 2: 1,332-name surface). Do not implement them in this sprint.

## Global constraints

- Branch `cursor/parity-<issue>-<slug>` (example: `cursor/parity-1374-viewport-depth`).
- PR body must contain `Closes #<issue>` as its own line.
- Target **under about 800 changed lines** per PR. If an issue is larger, land the
  splits listed below as sequential PRs on the same issue, only the last one
  saying `Closes #<issue>`.
- Never lower coverage, timeout, bundle, or lint thresholds. Never skip tests.
- Required checks that must be green before merge: **Documentation checks**,
  **work / Build and static checks**, **Runtime tests 1/2**, **Runtime tests 2/2**.
  Branch protection’s aggregate name is `Build, test, and checks`. Do not add a
  new required check name.
- Times are seconds. Radians. Y-up. No wall-clock in simulation. Transform writes
  go through §42 authority.
- Applications and tests target `@fourjs/physics` and `@fourjs/render`, never a
  concrete solver or GPU backend except inside adapter packages and dual-backend
  fixtures.
- Run `node tools/docs/three-tsl-inventory.mjs --json` when updating the TSL
  lower bound. A static `three/tsl` import is **not** a behavioral comparison.

## Conflict rules

Shared ledgers (every TSL and many doc-gap PRs touch some of these):

- `docs/R187-TSL-ENTRYPOINT.md`
- `docs/R187-PARITY-STATUS.md`
- `TODO.md`
- `CHANGELOG.md`
- `MEMORY.md`

**Merge `main` into the PR branch before merge. Do not rebase. Do not
force-push.** Resolve ledger conflicts by union: keep both named-comparison
groups, recompute the numeric lower bound from the machine-readable score after
#1401 exists (until then, add your names to the previous group’s total and show
the inventory JSON counts in the PR).

**Exclusive fixtures (one concurrent PR may edit):**

| File                                                           | Owner in this sprint                      |
| -------------------------------------------------------------- | ----------------------------------------- |
| `tests/browser/fixtures/shader-display-colors-page.mjs`        | Frozen after #1371. No concurrent edits.  |
| `tests/browser/fixtures/shader-mat2-page.ts`                   | **#1378 only.**                           |
| `tests/browser/fixtures/shader-code-portion-page.mjs`          | **#1395 only.**                           |
| `tests/browser/fixtures/texture-upload-check.ts`               | Frozen. Do not append new TSL cases.      |
| `tests/browser/fixtures/cube-background-check.ts`              | Frozen.                                   |
| `packages/materials/src/node-material-builder.ts`              | **#1391 only** among concurrent builders. |
| `.github/workflows/ci-work.yml`, `tools/ci/parity-ledgers.mjs` | **#1401 only.**                           |
| `tools/transpile-glsl.mjs`                                     | **#1385 only.**                           |

Every other TSL issue **creates a new fixture**
`tests/browser/fixtures/shader-<topic>-page.mjs` and a **new** Playwright spec
`tests/browser/<topic>.spec.ts` (plus `tests/browser/webgpu/webgpu-<topic>.spec.ts`
when the suite splits backends). Copy the probe pattern from
`shader-display-colors-page.mjs` + the `texture-upload-check.ts` display-colors
test, but do not edit those files.

`packages/materials/src/index.ts` is an append-only export list. Add only your
new named exports at the end of the relevant block, then merge `main`.

## Builder rules

1. Read this plan’s packet for the issue, then the issue body and comments
   (owner comments on #1378, #1386, #1389 supersede stale constraints).
2. Write the failing comparison first (package test and/or browser fixture).
3. Implement the smallest native helper that makes the comparison pass.
4. Update ledgers honestly: list the exact r187 spellings credited, the evidence
   path, and the new lower bound. Do not credit setup-only imports.
5. Run locally before push: `bun run check-docs`, the package tests you touched,
   and the new Playwright spec under both projects when the change is GPU.
6. After #1401 lands, run `node tools/check-parity-score.mjs` (final name as
   implemented there) and keep the score from dropping.

## How to credit a TSL name

Pattern already on main (`tests/browser/fixtures/shader-display-colors-page.mjs`):

1. Import the r187 name from `three/tsl` (named import, not a computed key).
2. Build the same operation with a fourJS `ShaderGraphBuilder` helper.
3. Draw both to an RGBA16F (or appropriate integer) target on WebGL2 and WebGPU.
4. Compare fourJS, r187, and an independent CPU formula per channel.
5. Add a named-comparison row in `docs/R187-TSL-ENTRYPOINT.md`.
6. After #1401, add the name to `docs/parity-score.json` with the evidence file.

Host-only names (`js`, `Three_TSL`, constants) may use package tests against
`three@0.187.0` instead of GPU readbacks. Record that choice in the ledger.

## Size key

- **S** — mostly docs or a small helper, well under 800 lines.
- **M** — one fixture family, typically one PR.
- **L** — must split; listed child PRs.

---

## Wave schedule

At most four concurrent builders after the serial ledger gate. A flight does
not start until the previous flight’s PRs are on `main`. Adjustments versus
the suggested grouping: **#1390 does not edit `shader-mat2-page.ts`** (that
file is #1378’s); **#1380, #1398, #1403, #1407, #1408, #1409, #1410, #1411,
#1413** are split; **#1380a then #1380b** (shared `lights.ts`); **#1398a then
#1399** (shared PMREM helpers); **#1403a then #1403b**; **#1383 then #1402**
and **#1408** (shared Three JSON writer and loader guide); **#1387 then
#1388** on shadow passes; **#1410 then #1411** on `packages/text`.

### Wave 0 — serial ledger (do first)

| Slot | Issue | Size | Depends on       | Exclusive / primary files                                                                                                |
| ---- | ----- | ---- | ---------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 0a   | #1400 | S    | none             | `docs/R187-TSL-ENTRYPOINT.md`, `docs/R187-PARITY-STATUS.md`, `TODO.md`                                                   |
| 0b   | #1401 | M    | **#1400 merged** | `docs/parity-score.json`, `tools/check-parity-score.mjs`, `.github/workflows/ci-work.yml`, `tools/ci/parity-ledgers.mjs` |

Do not start #1401 until #1400’s figure is on `main`. Wave 1 implementation PRs
may branch from `main` after #1400 if they only append a named-comparison group;
they must merge `main` again after #1401.

### Wave 1 — four builders (after #1400)

| Slot | Issue | Size | Depends on | Exclusive / primary files                                                           |
| ---- | ----- | ---- | ---------- | ----------------------------------------------------------------------------------- |
| A    | #1374 | M    | #1400      | new `shader-viewport-depth-page.mjs`; `packages/materials/src/shader-projection.ts` |
| B    | #1378 | M    | #1400      | **`shader-mat2-page.ts`**; `shader-blend.ts`; `shader-color-adjustment.ts`          |
| C    | #1390 | L    | #1400      | new `shader-constructors.ts` + `shader-constructors-page.mjs` (not mat2)            |
| D    | #1396 | M    | #1400      | new `shader-math-nodes.ts` + `shader-math-nodes-page.mjs`                           |

### Wave 2 — two flights of four

**Flight 2a**

| Slot | Issue | Size | Depends on    | Exclusive / primary files                                                                               |
| ---- | ----- | ---- | ------------- | ------------------------------------------------------------------------------------------------------- |
| A    | #1375 | M    | Wave 1 merged | new `shader-viewport-textures-page.mjs`                                                                 |
| B    | #1377 | M    | Wave 1 merged | `graph-surface-normal.ts`; new `shader-bump-normal-page.mjs` (do not edit `normal-material-page.mjs`)   |
| C    | #1379 | M    | Wave 1 merged | `tests/browser/fixtures/screen-coordinate-page.ts` **or** a new remainder page; do not share with #1375 |
| D    | #1391 | L    | Wave 1 merged | **`node-material-builder.ts`** and `shader-graph.ts` if the IR gains branches; new control-flow fixture |

**Flight 2b** (after 2a, so #1391’s IR is on `main`)

| Slot | Issue | Size | Depends on   | Exclusive / primary files                                                    |
| ---- | ----- | ---- | ------------ | ---------------------------------------------------------------------------- |
| A    | #1392 | M    | #1391 merged | new `shader-structural.ts` + fixture; do not edit `node-material-builder.ts` |
| B    | #1393 | M    | #1391 merged | new `shader-loop-utils-page.mjs`; `matcap-material.ts` only for `matcapUV`   |
| C    | #1376 | M    | Flight 2a    | `packages/render/src/mesh-outline.ts`; new pass fixture                      |
| D    | #1381 | M    | Flight 2a    | `packages/render/src/ggx-energy.ts`; new `shader-bsdf-ggx-page.mjs`          |

### Wave 3 — lighting / remaining TSL families

Three flights of four. #1380b does not run beside #1380a. #1399 does not run
beside #1398a.

**Flight 3a**

| Slot | Issue  | Size | Depends on | Exclusive / primary files                                                                |
| ---- | ------ | ---- | ---------- | ---------------------------------------------------------------------------------------- |
| A    | #1394  | M    | Wave 2     | new time/RTT/reflector fixture; `packages/render` planar reflection helpers              |
| B    | #1395  | M    | Wave 2     | **`shader-code-portion-page.mjs`**; `shader-function.ts`                                 |
| C    | #1380a | M    | Wave 2     | shadow filter names; `packages/render/src/variance-shadows.ts`; `shader-shadow-slots.ts` |
| D    | #1382  | M    | Wave 2     | LTC/EON; copy rect-area / probe pages into a **new** fixture                             |

**Flight 3b**

| Slot | Issue  | Size | Depends on        | Exclusive / primary files                                                           |
| ---- | ------ | ---- | ----------------- | ----------------------------------------------------------------------------------- |
| A    | #1380b | M    | **#1380a merged** | lighting node constructors; `packages/render/src/lights.ts`                         |
| B    | #1397  | M    | 3a                | `packages/render-webgpu` compute; `docs/R187-TSL-COMPUTE.md`                        |
| C    | #1398a | M    | 3a                | `QuadMesh`, `CubeRenderTarget`, `three/tsl` `PMREMGenerator`                        |
| D    | #1398c | S    | 3a                | `BlendMode`, `ChainMap`, `Color4`, `InspectorBase`, `RendererUtils` (package tests) |

**Flight 3c**

| Slot | Issue  | Size | Depends on        | Exclusive / primary files                                                    |
| ---- | ------ | ---- | ----------------- | ---------------------------------------------------------------------------- |
| A    | #1398b | M    | 3b                | `StorageBufferAttribute`, `StorageInstancedBufferAttribute`                  |
| B    | #1399  | M    | **#1398a merged** | `NodeMaterial` observer, `pmremTexture`, `range`, `reference$1`, `Three_TSL` |
| C    | #1385  | M    | **#1395 merged**  | `tools/transpile-glsl.mjs`; new `offline-glsl-outparam-check.ts`             |
| D    | #1389  | M    | none              | `packages/diagnostics`; `inspector-backend-memory-page.mjs`                  |

### Wave 4 — assets, shadows, inspector, doc gaps

**Flight 4a** (disjoint packages; #1385 and #1389 already ran in flight 3c)

| Slot | Issue | Size | Depends on | Exclusive / primary files                                                                            |
| ---- | ----- | ---- | ---------- | ---------------------------------------------------------------------------------------------------- |
| A    | #1383 | M    | Wave 3     | `packages/fourjs/src/three-object.ts`, `three-scene-writer.ts`                                       |
| B    | #1384 | M    | Wave 3     | new physical MaterialX fixture; do not rewrite credited `mx_*` names                                 |
| C    | #1405 | M    | none       | new decision record under `docs/` or `docs/rfcs/`; `docs/R187-MATERIALS.md`; `docs/COMPATIBILITY.md` |
| D    | #1406 | M    | none       | constants audit; `tools/docs/three-parity-inventory.mjs`                                             |

**Flight 4b**

| Slot | Issue | Size | Depends on       | Exclusive / primary files                                                                                          |
| ---- | ----- | ---- | ---------------- | ------------------------------------------------------------------------------------------------------------------ |
| A    | #1386 | M    | 4a               | `packages/fourjs/src/usdz-blend-shapes.ts`; USD import path                                                        |
| B    | #1387 | L    | 4a               | `packages/render/src/render-list.ts`, shadow map encoding in `render-webgl` / `render-webgpu`                      |
| C    | #1402 | M    | **#1383 merged** | `packages/fourjs/src/three-texture.ts`, `three-scene-writer.ts`                                                    |
| D    | #1409 | L    | none             | shader add-on pixel comparisons; one family per PR; do not edit `dot-film-page.ts` while another add-on PR is open |

**Flight 4c**

| Slot | Issue  | Size | Depends on       | Exclusive / primary files                                                |
| ---- | ------ | ---- | ---------------- | ------------------------------------------------------------------------ |
| A    | #1388  | L    | **#1387 merged** | new contact-shadow pass beside SSAO in `packages/render`                 |
| B    | #1403a | M    | 4b               | points/sprites node overrides                                            |
| C    | #1404  | M    | 4b               | volume node sampling graphs; **new** page                                |
| D    | #1408  | L    | **#1383 merged** | one loader/exporter family per PR; `docs/guides/three-loader-modules.md` |

**Flight 4d**

| Slot | Issue  | Size | Depends on        | Exclusive / primary files                                                                                     |
| ---- | ------ | ---- | ----------------- | ------------------------------------------------------------------------------------------------------------- |
| A    | #1403b | M    | **#1403a merged** | wide-line node overrides; do not edit the #1403a fixture                                                      |
| B    | #1407  | L    | #1405 helpful     | `.four` binary; `scene-serializers.ts`, `manifest-catalog.ts`, `packages/serialization`                       |
| C    | #1410  | L    | none              | `packages/text/src/sdf-atlas.ts`, `packages/fourjs/src/sdf-text-material.ts`; #1410a then #1410b on this slot |

**Flight 4e** (after #1410)

| Slot | Issue | Size | Depends on       | Exclusive / primary files                                                               |
| ---- | ----- | ---- | ---------------- | --------------------------------------------------------------------------------------- |
| A    | #1411 | L    | **#1410 merged** | `packages/text/src/text-layout.ts`, `shaping.ts`, `harfbuzz/`; four child PRs           |
| B    | #1412 | M    | none             | `packages/scene/src/layers.ts`, `packages/physics/src/collider.ts`, post-process passes |
| C    | #1413 | L    | none             | `packages/geometry/src/path.ts`, `tessellation.ts`; four child PRs                      |

---

## Packet catalog

Each packet lists files, approach, tests, acceptance, size, dependencies, and
splits. Shared ledger updates are implied for every TSL packet.

### #1400 — Refresh the r187 ledger (S)

**Files:** `docs/R187-TSL-ENTRYPOINT.md`, `docs/R187-PARITY-STATUS.md`, `TODO.md`
(parity section counts only). Optional `CHANGELOG.md` / `MEMORY.md` one-liners.

**Approach:** Reproduce
`node tools/docs/three-tsl-inventory.mjs --json` at `6e0d0a64`. List the 18
MaterialX procedural names from #1367 (`docs/guides/materialx-shader-functions.md`)
and `luminance`, `workingLuminanceCoefficients` from #1371. Confirm none of those
20 were already in the 589. Publish **Named comparisons through #1371** with CI
run links from those PRs. Simple arithmetic is 589+18+2=**609**; publish only the
verified number.

**Tests:** none beyond `bun run check-docs` (prose-only path if the branch
qualifies). Do not change `tools/ci/parity-ledgers.mjs`.

**Acceptance:** Status, entry-point, and TODO agree on the same lower bound and
MaterialX **49/49**. Lands before #1401.

**Depends on:** none. **Split:** no.

### #1401 — CI parity-score non-regression (M)

**Depends on:** #1400 merged.

**Files:**

- Create: `docs/parity-score.json` (credited `three/tsl` name → evidence path)
- Create: `tools/check-parity-score.mjs`
- Modify: `tools/docs/three-tsl-inventory.mjs` (optional generator hook)
- Modify: `.github/workflows/ci-work.yml` (prose job **and**
  `Build and static checks` “Check documentation truth” step)
- Modify: `tools/release-workflows.test.mjs` (and/or a sibling
  `tools/check-parity-score.test.mjs`)
- Modify: `tools/ci/parity-ledgers.mjs` only if the JSON must ride the prose
  path; a classifier/workflow edit **disables** prose classification for that
  PR (`ci-work.yml` `git diff` of `tools/ci/parity-ledgers.mjs` and
  `.github/workflows`), so expect **full CI**.

**Approach:** Fail when (1) credited count is lower than `main`, (2) a credited
name loses its evidence file, (3) prose “N of 819” disagrees with the JSON.
Raising the count must pass. Do not add a new required check name.

**Tests:** Fixture that deletes one credited name and asserts non-zero exit;
fixture that bumps the count and passes.

**Acceptance:** Baseline equals #1400’s figure. Thresholds untouched.

**Split:** no.

### #1374 — ViewportDepthNode conversions (M)

**Names:** `ViewportDepthNode`, `depth`, `linearDepth`,
`logarithmicDepthToViewZ`, `orthographicDepthToViewZ`, `perspectiveDepthToViewZ`,
`projectionDepth`, `viewZToLogarithmicDepth`, `viewZToOrthographicDepth`,
`viewZToPerspectiveDepth`, `viewZToReversedOrthographicDepth`,
`viewZToReversedPerspectiveDepth`, `viewportLinearDepth`.

**Files:** `packages/materials/src/shader-projection.ts` (extend), new helpers
if conversions do not fit; `packages/materials/src/index.ts` (append);
Create `tests/browser/fixtures/shader-viewport-depth-page.mjs`,
`tests/browser/viewport-depth.spec.ts`;
`docs/guides/shader-display-colors.md` ViewportDepthNode row.

**Approach:** Independent CPU conversions for perspective / ortho / log / reversed
clip ranges. Float-target readbacks vs r187 nodes on both backends. Do not edit
`shader-display-colors-page.mjs`.

**Acceptance:** All 13 names credited. **Depends on:** #1400. **Split:** if >800
lines, conversions first, then `ViewportDepthNode` + `viewportLinearDepth`.

### #1375 — Viewport color, depth and shared textures (M)

**Names:** `ViewportDepthTextureNode`, `viewportDepthTexture`,
`ViewportSharedTextureNode`, `viewportSharedTexture`, `ViewportTextureNode`,
`viewportMipTexture`, `viewportOpaqueMipTexture`, `viewportTexture`.

**Files:** new `shader-viewport-textures-page.mjs`; sampling helpers in
`packages/materials/src/shader-texture-accessors.ts` or a new
`shader-viewport-texture.ts`. Do not share a fixture with #1374 or #1379.

**Approach:** Scene with a known-color quad; sample viewport/depth/shared/mip
variants vs r187. **Depends on:** Wave 1. **Split:** mip variants as a second PR
if needed.

### #1376 — PassNode and toon outline pass (M)

**Names:** `PassNode`, `depthPass`, `pass`, `passTexture`, `ToonOutlinePassNode`,
`toonOutlinePass`.

**Files:** `packages/render/src/mesh-outline.ts`, `packages/materials/src/hull-outline-material.ts`,
`packages/materials/src/toon-shader-material.ts`; new
`shader-pass-node-page.mjs`. Existing `hull-outline` / selective-outline fixtures
are evidence for native passes; this issue needs **named TSL constructors**.

**Depends on:** Flight 2a. Update `docs/R187-POSTPROCESSING.md` only if wiring
changes. **Split:** `pass*` vs `toonOutlinePass` if >800.

### #1377 — Bump, normalMap, remaining frontFacing (M)

**Names:** `BumpMapNode`, `bumpMap`, `NormalMapNode`, `normalMap`,
`FrontFacingNode`, `directionToFaceDirection`, `faceDirection`,
`negateOnBackSide`. (`frontFacing` already compared in
`shader-clip-distances-page.mjs`.)

**Files:** `packages/materials/src/graph-surface-normal.ts` (`shaderBumpNormal`);
new `shader-bump-normal-page.mjs`. Prefer a new page over editing
`normal-material-page.mjs` while other PRs run.

**Depends on:** Wave 1. **Split:** bump/normal vs front-facing remainder.

### #1378 — Blend modes and color-adjustment except luminance (M)

**Names:** `blendBurn`, `blendColor`, `blendDodge`, `blendOverlay`, `blendScreen`,
`cdl`, `grayscale`, `hue`, `posterize`, `saturation`, `vibrance`.

**Files:** **`tests/browser/fixtures/shader-mat2-page.ts`** (exclusive),
`packages/materials/src/shader-blend.ts`,
`packages/materials/src/shader-color-adjustment.ts`,
`docs/guides/shader-display-colors.md` BlendModes / ColorAdjustment rows.

**Approach:** Promote existing swatches to per-op RGBA readbacks vs r187 and
closed-form formulas. Do **not** re-implement `luminance` /
`workingLuminanceCoefficients` (#1371 / owner comment). May edit mat2; no other
PR may.

**Depends on:** #1400. **Split:** blends vs grading if >800.

### #1379 — ScreenNode remainder and RenderOutputNode (M)

**Names:** `ScreenNode`, `screenDPR`, `viewportCoordinate`, `viewportSize`,
`viewportUV`, `RenderOutputNode`. Already credited:
`screenCoordinate`, `screenSize`, `screenUV`, `viewport`, `renderOutput`.

**Files:** `tests/browser/fixtures/screen-coordinate-page.ts` (this issue owns it
in Wave 2) **or** new `shader-screen-remainder-page.mjs`;
`inspector-grading-page.mjs` stays with #1389.

**Depends on:** Wave 1. **Split:** no unless DPR / RenderOutputNode needs a
second PR.

### #1380 — Lighting nodes and shadow filters (L — split)

**Names:** `AONode`, `AnalyticLightNode`, `BasicPointShadowFilter`,
`BasicShadowFilter`, `IrradianceNode`, `LightingContextNode`, `LightingNode`,
`LightsNode`, `PCFShadowFilter`, `PointLightNode`, `PointShadowFilter`,
`PointShadowNode`, `ShadowBaseNode`, `ShadowNode`, `VSMShadowFilter`,
`lightingContext`, `lights`, `pointShadow`, `shadow`, `shadowPositionWorld`.

**PR 1380a (filters):** `Basic*Filter`, `PCFShadowFilter`, `PointShadowFilter`,
`VSMShadowFilter` vs existing variance / PCF pages, new named TSL fixture.
Files: `packages/render/src/variance-shadows.ts`, `shader-shadow-slots.ts`.

**PR 1380b (nodes):** remaining constructors. Files: `packages/materials`
lighting graph, `packages/render/src/lights.ts` only if 1380a has merged.

**Docs:** `docs/guides/three-light-functions.md`. **Depends on:** Wave 2.
#1380a is flight 3a. #1380b is flight 3b and starts only after #1380a is on
`main` (both may touch `packages/render/src/lights.ts`). Last PR says
`Closes #1380`.

### #1381 — BSDF GGX family (M)

**Names:** `BRDF_GGX`, `BRDF_Lambert`, `BRDF_Sheen`, `D_GGX`, `D_GGX_Anisotropic`,
`F_Schlick`, `Schlick_to_F0`, `V_GGX_SmithCorrelated`,
`V_GGX_SmithCorrelated_Anisotropic`, `DFGLUT`, `getGeometryRoughness`,
`getRoughness`. (`getParallaxCorrectNormal` already credited.)

**Files:** `packages/render/src/ggx-energy.ts`, `packages/materials` BRDF helpers,
new `shader-bsdf-ggx-page.mjs`. Isolate each helper in a graph (fog/attenuation
pattern). **Depends on:** Flight 2a. **Split:** anisotropic + DFGLUT as 1381b if
needed.

### #1382 — LTC, EON, environment BRDF (M)

**Names:** `BRDF_EON`, `EON_DirectionalAlbedo`, `EnvironmentBRDF`, `LTC_Evaluate`,
`LTC_Evaluate_Volume`, `LTC_Uv`, `getShIrradianceAt`.

**Files:** new fixture (do not edit rect-area / probe-grid pages concurrently);
`packages/render` area-light / SH sampling. **Depends on:** Wave 2 (flight 3a). **Split:** LTC vs
EON/SH.

### #1390 — Constructors and conversion helpers (L — split)

**Names:** `bool`, `bvec2-4`, `color`, `float`, `int`, `ivec2-4`, `mat2-4`,
`uint`, `uvec2-4`, `vec2-4`, `convert`, `element`, `split`, `defined`.

**PR 1390a:** scalar/vector/matrix constructors. Create
`packages/materials/src/shader-constructors.ts` wrapping
`ShaderGraphBuilder.constant` / `.vec2` / `.mat2` (see
`node-material-builder.ts` around the `mat2` constant path). **Do not edit
`shader-mat2-page.ts`.** Create `shader-constructors-page.mjs`.

**PR 1390b:** `convert`, `element`, `split`, `defined`. Coordinate with #1392
(`SplitNode` / `ConvertNode` are the **class** exports; 1390b is the `nodes/tsl`
factories). If both are in flight, 1390b owns factories, 1392 owns classes, share
no fixture.

**Depends on:** #1400. Last PR `Closes #1390`.

### #1391 — Control flow and nodeProxy family (L — split)

**Names:** `If`, `Switch`, `Stack`, `ShaderNode`, `getCurrentStack`,
`setCurrentStack`, `getConstNodeType`, `nodeArray`, `nodeImmutable`,
`nodeObject`, `nodeObjectAssignable`, `nodeObjects`, `nodeProxy`,
`nodeProxyAssignable`, `nodeProxyConstructor`, `addMethodChaining`,
`addNodeElement`.

**PR 1391a:** `If`, `Switch`, `Stack`, current-stack getters. Exclusive editor of
`packages/materials/src/node-material-builder.ts` and `shader-graph.ts` if IR
gains branches.

**PR 1391b:** `nodeProxy*` / `nodeObject*` / `addMethodChaining` / `addNodeElement`
as package tests against graph construction vs r187 (GPU only where the proxy
changes pixels).

**Depends on:** Wave 1. Last PR `Closes #1391`.

### #1392 — Structural utility nodes (M)

**Names:** `ArrayElementNode`, `ConvertNode`, `FlipNode`, `JoinNode`,
`MemberNode`, `SetNode`, `SplitNode`, `StorageArrayElementNode`.

**Files:** new `packages/materials/src/shader-structural.ts`; new fixture. Zero
static references today. **Do not edit `node-material-builder.ts` if #1391 is
open.** **Depends on:** #1391 merged (flight 2b). **Split:** storage
element as 1392b if WebGPU-only work balloons.

### #1393 — Loop, overload, event, debug, sampling, rotation (M)

**Names:** `LoopNode`, `FunctionOverloadingNode`, `EventNode`, `DebugNode`,
`SampleNode`, `RotateNode`, `MaxMipLevelNode`, `matcapUV`.

**Files:** new `shader-loop-utils-page.mjs`; `packages/materials/src/matcap-material.ts`
only for `matcapUV`. Bounded `LoopNode` only (unbounded loops stay out of the
offline transpiler). Overload: compare with
`tests/browser/fixtures/shader-overload-reference.mjs` **without editing it** if
another PR might touch it — copy the pattern. **Depends on:** #1391 merged (flight 2b). **Split:**
`LoopNode` vs the rest.

### #1394 — Time, frame, RTT, reflector (M)

**Names:** `deltaTime`, `frameId`, `RTTNode`, `ReflectorNode`.

**Files:** new fixture; reuse clock ideas from
`materialx-time-conversion-page.mjs` without editing it; planar reflection in
`packages/render`. **Depends on:** Wave 2. **Split:** clocks vs RTT/reflector.

### #1395 — Code nodes (M)

**Names:** `CodeNode`, `ExpressionNode`, `FunctionCallNode`, `FunctionNode`,
`call`, `code`, `expression`, `js`. (`glsl` / `wgsl` / `*Fn` already compared.)

**Files:** exclusive `shader-code-portion-page.mjs`;
`packages/materials/src/shader-function.ts`. **`js` is host-side:** either a
package test vs r187 `js()` or an explicit non-goal in the ledger — do not skip
silently (issue text).

**Depends on:** Wave 2. **Split:** `js` decision as a docs-only follow-up if the
GPU names fill the budget.

### #1396 — Math nodes and numeric constants (M)

**Names:** `BitcastNode`, `BitcountNode`, `ConditionalNode`, `MathNode`,
`OperatorNode`, `PackFloatNode`, `Packed4x8IntegerNode`, `UnpackFloatNode`,
`EPSILON`, `HALF_PI`, `INFINITY`, `PI`, `PI2`, `TWO_PI`.

**Files:** new `shader-math-nodes.ts` / `shader-math-nodes-page.mjs`; constants as
package value-equality vs `three/tsl`. 127 other math names already live in
`docs/R187-TSL-MATH-UTILITIES.md`. **Depends on:** #1400. **Split:** integer pack
nodes vs constants.

### #1397 — Compute builtins, atomics, barriers, subgroups (M)

**Names:** `AtomicFunctionNode`, `BarrierNode`, `ComputeBuiltinNode`,
`ComputeNode`, `SubgroupFunctionNode`, `WorkgroupInfoNode`.

**Files:** `packages/render-webgpu` compute path; `docs/R187-TSL-COMPUTE.md`.
State WebGL2 behavior per name (supported, emulated, or rejected) in the ledger.
Reuse compute fixtures by **adding a new page**, not editing the 46-name
inventory fixtures concurrently. **Depends on:** 3a.

### #1398 — renderers/common exports (L — three PRs)

**Names:** `BlendMode`, `ChainMap`, `Color4`, `CubeRenderTarget`, `InspectorBase`,
`PMREMGenerator`, `QuadMesh`, `RendererUtils`, `StorageBufferAttribute`,
`StorageInstancedBufferAttribute`.

**1398a:** `QuadMesh`, `CubeRenderTarget`, **`three/tsl` `PMREMGenerator`**
(different binding from `three`’s — compare the TSL one explicitly). Flight 3b.
**1398b:** storage attributes (`packages/geometry` + WebGPU). Flight 3c, after
1398a.
**1398c:** remaining host utilities as package tests. Flight 3b; no PMREM edits.

**Depends on:** Wave 2. Last PR `Closes #1398`. Do not run #1399’s PMREM work
in the same flight as #1398a.

### #1399 — Material, PMREM, range, reference leftovers (M)

**Names:** `NodeMaterial`, `NodeMaterialObserver`, `PMREMNode`, `pmremTexture`,
`RangeNode`, `range`, `reference$1`, `Three_TSL`.

**Files:** `packages/materials/src/node-material.ts`; PMREM under
`packages/render`; package test that `Three_TSL` is the same object as
`three/webgpu.TSL`; `reference$1` vs already-inventoried `reference`. **Depends
on:** #1398a merged (flight 3c). **Split:** observer + range vs PMREM if the
PMREM helpers still conflict with #1398a’s diff.

### #1383 — Three Object JSON type matrix (M)

**Files:** `packages/fourjs/src/three-object.ts`, `three-scene-writer.ts`,
`packages/fourjs/tests/three-scene-*.test.mjs`, `docs/guides/three-loader-modules.md`.

**Approach:** Pick object types still unmarked in the loader guide; serialize in
r187, reload in fourJS and r187, compare fields/playback. **Depends on:** none
required. **Blocks:** #1402. **Split:** one type family per PR; last closes.

### #1384 — Physical MaterialX sampled arithmetic (M)

**Files:** new `tests/browser/fixtures/materialx-physical-sampled-page.mjs`
(do not pile onto `materialx-sampled-swatch.ts` if Wave 4 peers exist);
`docs/guides/materialx-shader-functions.md`. Do not re-credit the 49 `mx_*`
names. **Depends on:** none. **Split:** no.

### #1385 — Offline GLSL helper output parameters (M)

**Files:** `tools/transpile-glsl.mjs`, related materials IR, `docs/guides/custom-shaders.md`,
prefer a new `offline-glsl-outparam-check.ts` (do not edit
`offline-tsl-check.ts` or `shader-code-portion-page.mjs`). Unbounded loops
stay out of scope. **Do not touch `.github/workflows`.** Scheduled in flight
3c, after #1395. **Depends on:** #1395 merged.

### #1386 — Tangent morph streams (USD/USDZ) (M)

Owner comment: glTF import (`packages/assets/src/gltf.ts`) and GLB export
(`packages/geometry/src/glb-export.ts`) already handle morph `TANGENT`. Remaining
work is **USDZ/USD blend-shape tangent offsets**.

**Files:** `packages/fourjs/src/usdz-blend-shapes.ts` (today throws
“USD blend shapes cannot encode tangent offsets.”), USD import in
`packages/assets` / `packages/fourjs`, round-trip test vs r187. If USD has no
tangent blend-shape stream, document a non-goal in `TODO.md` and
`docs/R187-PARITY-STATUS.md` instead of inventing a format. **Depends on:** none.
**Split:** export vs import.

### #1387 — Transparent shadow masks (L)

**Files:** `packages/render/src/render-list.ts` (`castShadow`), shadow map
shaders in `packages/render-webgl` and `packages/render-webgpu`,
`packages/scene/src/light.ts` staging comments, new shadow-cutout fixture.

**Approach:** Alpha-cutout / sprite casters write coverage into the shadow map.
Compare vs r187: cutout caster vs opaque control. **Blocks:** #1388. **Split:**
WebGL2 encoding then WebGPU if >800.

### #1388 — Contact shadows (L)

**Depends on:** #1387 merged (same pass stack).

**Files:** new pass next to SSAO/GTAO under `packages/render/src/`; backend
wiring; new fixture; `docs/R187-POSTPROCESSING.md`. Pin the r187 example module
name from `three@0.187.0`. **Split:** CPU/algorithm vs GPU backends.

### #1389 — Inspector program counts and buffer/texture bytes (M)

Owner comment: #1368 already merged; branch from current main. Scope unchanged.

**Files:** `packages/diagnostics`;
`tests/browser/fixtures/inspector-backend-memory-page.mjs`;
`docs/guides/three-inspector.md`. **Not** driver residency, physical GPU, or
automatic pass breakdowns (#1414). Compare reported counts with independently
summed native resources. **Depends on:** none.

### #1402 — Field-complete Three texture JSON writer (M)

**Depends on:** #1383 (shared writer).

**Files:** `packages/fourjs/src/three-texture.ts`, `three-scene-writer.ts`,
`docs/R187-TEXTURES.md`. Compare every `Texture.toJSON` field listed in the
issue. Document intentional gaps. **Split:** image/source refs vs sampler fields.

### #1403 — Node-material customization (L — two PRs)

**1403a (flight 4c):** `PointsNodeMaterial` / `SpriteNodeMaterial` `positionNode`,
`scaleNode`, `colorNode`, `opacityNode`.
**1403b (flight 4d, after 1403a is on `main`):** `Line2NodeMaterial` overrides.

**Files:** `packages/materials` point/sprite materials in 1403a and line
materials in 1403b; new fixtures (do not edit existing line2 pages, and do not
edit the other child’s fixture). **Depends on:** flight 4b. Last PR closes.

### #1404 — Volume node materials, arbitrary sampling graphs (M)

**Files:** volume material in `packages/materials`; fixture named from
`docs/R187-MATERIALS.md` Volume row — **new page** if that fixture is shared.
Compare custom `scatteringNode`, step count, boundaries vs r187 and an
independent raymarch. **Depends on:** 4b.

### #1405 — Decide GLSL / shader-chunk / dynamic-node-expression (M)

**Files:** new short decision record (`docs/rfcs/` if it is an ADR, else
`docs/R187-SHADER-COMPAT.md`); `docs/R187-MATERIALS.md`; `docs/COMPATIBILITY.md`;
boundary tests that rejected GLSL/chunks/dynamic expressions throw named
`FourError`s. fourJS typed graphs and closed IR (§96) make full GLSL
compatibility a likely **non-goal**; say so explicitly. **Depends on:** none.
Helpful before #1407.

### #1406 — Constant-by-constant and legacy utility audit (M)

**Files:** generated table (test-checked) of `src/constants.js` and legacy
utils from `node tools/docs/three-parity-inventory.mjs --json`; value-equality
tests in `packages/core` / `packages/math` / `packages/materials`;
`docs/R187-PARITY-STATUS.md` core-directory row. **Depends on:** none. **Split:**
constants vs deprecated utils.

### #1407 — `.four` binary package (§79, A-16) (L — three PRs)

**1407a:** format spec + version row in `docs/COMPATIBILITY.md`
(`tools/generate-compatibility.mjs`).
**1407b:** writer.
**1407c:** reader, truncated/corrupt rejection (§96), round-trips.

**Files:** `packages/fourjs/src/scene-serializers.ts`,
`packages/fourjs/src/manifest-catalog.ts`, `packages/serialization`. **Depends
on:** #1405 helpful, not required. Last PR closes.

### #1408 — Additional loader/exporter fixtures (L — n PRs)

Distinct from #1383 and #1386. Each PR moves **one** least-covered family in
`docs/guides/three-loader-modules.md` / `docs/R187-EXPORTERS.md` from scoped to
compared (material extension, animation clip, external resource, or
write-then-read). **Depends on:** #1383 merged (shared `docs/guides/three-loader-modules.md` and
`three-scene-writer.ts`). Last remaining family PR
closes the issue, or leave the issue open until the TODO bullet is honestly
done — do not close after a single family if the bullet still lists work.

### #1409 — Shader add-on per-uniform pixel comparisons (L — n PRs)

`docs/R187-SHADER-ADDONS.md`: Native ≠ per-uniform r187 pixels. Batch by
module family (film, blur, color, etc.). New fixtures; do not expand
`dot-film-page.ts` while another add-on PR is open. **Depends on:** none.

### #1410 — Multi-channel SDF text and font rasterization (L — two PRs)

#1372 shipped `createSdfGlyphAtlas` in `packages/text/src/sdf-atlas.ts` and
`packages/fourjs/src/sdf-text-material.ts` with
`tests/browser/fixtures/sdf-text-page.mjs`.

**1410a:** MSDF atlas + median-of-three shader next to those files;
extend `sdf-text-check.ts` / new MSDF spec; sharp corners.
**1410b:** bounded TrueType/CFF → distance field from
`packages/text/src/opentype.ts` so callers need not supply a field.

**Docs:** `packages/text/README.md`, `docs/AUDIT-120.md`. Last PR closes.

### #1411 — Text layout: bidi, fallback, spans, path (L — four PRs)

**Depends on:** #1410 merged (flight 4e). Do not run beside #1410.

Files: `packages/text/src/text-layout.ts`, `shaping.ts`,
`packages/text/src/harfbuzz/`, `packages/text/tests/`. One PR each:
mixed-direction paragraphs; ordered font
fallback; rich spans; text on a path. Arabic/Latin fixtures. Update
`docs/AUDIT-120.md` only when all four land; last PR closes.

### #1412 — Named layers → collision + post-processing (M)

**Files:** `packages/scene/src/layers.ts`, `packages/physics/src/collider.ts`,
`packages/physics-rapier` 16-bit packing (`conversions2d.ts`), post-process
inclusion in `packages/render`. Tests like `tests/integration/scene-layers.test.ts`.
Document and test Rapier layers above 15. **Depends on:** none. **Split:**
physics vs post-process.

### #1413 — 2D paths: offset, crossings, AA fringe, segment rebuild (L — four PRs)

Staged in `packages/geometry/src/path.ts` (offset path) and
`packages/geometry/src/tessellation.ts` (AA fringe, incremental rebuild,
self-intersections).

**1413a:** `Path` offset returning a path (joins/caps via §58).
**1413b:** general crossing / touching contours + fill rules.
**1413c:** antialias fringe geometry + ShapeMaterial coverage.
**1413d:** segment-local mesh rebuilds.

Each PR: package tests + a browser paint test (`tests/browser/shape-paint.spec.ts`
pattern, **new spec** rather than editing the shared one concurrently). Last PR
updates `docs/AUDIT-120.md` and closes.

### #1414 / #1415 — not this sprint

Record only: #1414 stays assigned to the owner; #1415 waits until the 819 TSL
names and listed doc gaps are done, then files child issues (do not pre-create
hundreds).

---

## Local commands

```sh
node tools/docs/three-tsl-inventory.mjs
node tools/docs/three-tsl-inventory.mjs --json
bun run check-docs
bun run check-spec
# after #1401:
node tools/check-parity-score.mjs
```

Package tests: `bun test` in the touched package. Browser: the new spec file
under Playwright projects `chromium` and `webgpu`.

## Tracking

Update [#1373](https://github.com/danielsimonjr/fourJS/issues/1373) checkboxes
only by merging PRs that `Closes #<issue>`. This file is the build queue; do not
leave a second contradictory plan in issue comments.
