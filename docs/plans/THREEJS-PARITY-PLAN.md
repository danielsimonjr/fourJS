# three.js r187 parity sprint plan

> **For agentic workers:** implement one GitHub issue per PR. Use this file as the
> queue of record for [#1373](https://github.com/danielsimonjr/fourJS/issues/1373).
> Do not write product code from this planning PR.
>
> Open packets below have a **Steps** list. Follow
> [PARITY-BUILDER-GUIDE.md](PARITY-BUILDER-GUIDE.md) before writing code. Copy a
> merged pull request named in the packet. Do not invent r187 signatures.

**Goal:** Close the in-scope r187 gaps: named behavioral credit for the remaining
`three/tsl` bindings (819 tracked names; `docs/parity-score.json` on `main` at
`fcabc01c` is **768/819** = 526 inventory + 242 outside) plus the
documentation and capability gaps in `TODO.md`, `docs/R187-*.md`, and
`docs/COMPATIBILITY.md`. `ToonOutlinePassNode` and `toonOutlinePass` are already
in that 768, with `PassNode`, `pass`, `passTexture`, and `depthPass`. Fifty-one
tracked names remain uncredited.

**Architecture:** Native fourJS APIs stay the application surface. r187 TSL names
are compared through dual-backend Chromium readbacks (WebGL2 and WebGPU,
SwiftShader) plus an independent CPU expected value. Credit a name only when a
test asserts that three-way agreement. Static imports in fixtures are not credit.

**Tech stack:** Bun workspace, Vitest, Playwright Chromium projects `chromium` and
`webgpu`, pinned `three@0.187.0` from `packages/math`, inventory CLIs in
`tools/docs/`.

**Baseline:** fourJS `main` at `fcabc01c` (2026-12-03), score 768/819. Wave 3a
is merged (#1394a/b, #1395a/b, #1382a/b, #1380a, #1380c). Wave 3b packets below
were re-checked against
`three@0.187.0` (`node_modules/three/build/three.tsl.js`, the `three/tsl` entry)
and that score. #1380b is in progress on another branch; this plan does not
edit its packet. Constraints in older issue bodies that say “do not edit files
of #1368–#1372” no longer apply; those PRs are on main.

**Out of scope:** [#1414](https://github.com/danielsimonjr/fourJS/issues/1414)
(owner-run hardware) and [#1415](https://github.com/danielsimonjr/fourJS/issues/1415)
(Phase 2: 1,332-name surface). Do not implement them in this sprint.

## Global constraints

- Branch `cursor/parity-<issue>-<slug>` (example: `cursor/parity-1374-viewport-depth`).
- PR body must contain `Closes #<issue>` as its own line.
- Target **under about 800 changed lines** per PR. If an issue is larger, land the
  splits listed below as **separate branches from `main`**. Do not stack one
  packet on another packet's branch. Only the PR that merges last says
  `Closes #<issue>`, and only after the other parts are already on `main`.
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

| File                                                           | Owner in this sprint                                         |
| -------------------------------------------------------------- | ------------------------------------------------------------ |
| `tests/browser/fixtures/shader-display-colors-page.mjs`        | Frozen after #1371. No concurrent edits.                     |
| `tests/browser/fixtures/shader-mat2-page.ts`                   | **#1378 only.**                                              |
| `tests/browser/fixtures/shader-code-portion-page.mjs`          | Frozen. Unorm `glsl` / `wgsl` probe. #1395 does not edit it. |
| `tests/browser/fixtures/texture-upload-check.ts`               | Frozen. Do not append new TSL cases.                         |
| `tests/browser/fixtures/cube-background-check.ts`              | Frozen.                                                      |
| `packages/materials/src/node-material-builder.ts`              | **#1391 only** among concurrent builders.                    |
| `.github/workflows/ci-work.yml`, `tools/ci/parity-ledgers.mjs` | **#1401 only.**                                              |
| `tools/transpile-glsl.mjs`                                     | **#1385 only.**                                              |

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
#1413** are split; **#1380a and #1380c from `main`, then #1380b** (shared
`lights.ts`; wait until both filter PRs are on `main`); **#1398d then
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

Three flights of four, plus a second 3a flight and a second 3b flight so the
four-slot cap still holds. Every sub-packet branches from `main`. Do not stack.
#1380b does not run beside the filter packets. #1399 does not run beside #1398d.

**Flight 3a** (first four; all from `main`)

| Slot | Issue  | Size | Depends on | Exclusive / primary files                                                                                                      |
| ---- | ------ | ---- | ---------- | ------------------------------------------------------------------------------------------------------------------------------ |
| A    | #1394a | S    | Wave 2     | `shader-time-rtt-page.mjs`. Clocks and `RTTNode`. Not the reflector.                                                           |
| B    | #1395a | M    | Wave 2     | new `shader-code-nodes.ts` + `shader-code-nodes-page.mjs`. Do not edit `shader-function.ts` or `shader-code-portion-page.mjs`. |
| C    | #1380a | M    | Wave 2     | `shader-shadow-basic-page.mjs`. Basic and VSM filters. Not `variance-shadows.ts`.                                              |
| D    | #1382a | M    | Wave 2     | `shader-ltc-page.mjs`. LTC only.                                                                                               |

**Flight 3a-2** (also from `main`; no file overlap with 3a)

| Slot | Issue  | Size | Depends on | Exclusive / primary files                                                           |
| ---- | ------ | ---- | ---------- | ----------------------------------------------------------------------------------- |
| A    | #1394b | M    | Wave 2     | `shader-reflector-page.mjs`. `ReflectorNode` only.                                  |
| B    | #1395b | S    | Wave 2     | host-only `js` in `shader-js.ts`. No GPU fixture. Do not edit `shader-function.ts`. |
| C    | #1380c | M    | Wave 2     | `shader-shadow-pcf-page.mjs`. PCF and point disk filters.                           |
| D    | #1382b | M    | Wave 2     | `shader-eon-sh-page.mjs`. EON, `EnvironmentBRDF`, `getShIrradianceAt`.              |

**Flight 3b**

| Slot | Issue  | Size | Depends on                   | Exclusive / primary files                                                                                                                 |
| ---- | ------ | ---- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| A    | #1380b | M    | **#1380a and #1380c merged** | lighting node constructors; `packages/render/src/lights.ts`. Branch from `main`. Another agent is building this. Do not edit this packet. |
| B    | #1397a | M    | 3a                           | new `shader-compute-class-page.mjs`. `AtomicFunctionNode`, `BarrierNode`, `WorkgroupInfoNode`. Not the 46-name compute fixtures.          |
| C    | #1398a | M    | 3a                           | `QuadMesh`, `CubeRenderTarget`. Not `PMREMGenerator`. Do not edit `cube-background-check.ts`.                                             |
| D    | #1398c | S    | 3a                           | host tests: `BlendMode`, `ChainMap`, `Color4`, `InspectorBase`, `RendererUtils`. No GPU fixture.                                          |

**Flight 3b-2** (from `main`; no file overlap with 3b)

| Slot | Issue  | Size | Depends on | Exclusive / primary files                                                                            |
| ---- | ------ | ---- | ---------- | ---------------------------------------------------------------------------------------------------- |
| A    | #1397b | M    | none       | new `shader-compute-dispatch-page.mjs`. `ComputeBuiltinNode`, `ComputeNode`, `SubgroupFunctionNode`. |
| B    | #1398d | M    | none       | `three/tsl` `PMREMGenerator` only. Split out of #1398a so the quad/cube PR stays under 800 lines.    |

**Flight 3c**

| Slot | Issue  | Size | Depends on        | Exclusive / primary files                                                    |
| ---- | ------ | ---- | ----------------- | ---------------------------------------------------------------------------- |
| A    | #1398b | M    | 3b and 3b-2       | `StorageBufferAttribute`, `StorageInstancedBufferAttribute`                  |
| B    | #1399  | M    | **#1398d merged** | `NodeMaterial` observer, `pmremTexture`, `range`, `reference$1`, `Three_TSL` |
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
| D    | #1428  | S    | none              | `RenderOutputNode` at pixel ratio 2. New page. Do not edit `screen-coordinate-page.ts`. Ledger delta 0.       |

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

**Steps**

1. Copy the scene-then-sample pattern from #1426 (`shader-viewport-textures-page.mjs`). Create `tests/browser/fixtures/shader-pass-node-page.mjs` and both specs. Wire named constructors through `packages/render/src/mesh-outline.ts`, `packages/materials/src/hull-outline-material.ts`, and `toon-shader-material.ts` only as far as the TSL names need.
2. Signatures:
   - `class PassNode` `constructor(scope, scene, camera, options = {})` in `src/nodes/display/PassNode.js`
   - `pass(scene, camera, options)` uses `PassNode.COLOR`
   - `depthPass(scene, camera, options)` uses `PassNode.DEPTH`
   - `passTexture(pass, texture)` builds `PassTextureNode`
   - `class ToonOutlinePassNode` `constructor(scene, camera, colorNode, thicknessNode, alphaNode)`
   - `toonOutlinePass(scene, camera, color = black, thickness = 0.003, alpha = 1)`
3. CPU: render a known red quad into `pass`. The sampled texel is red, not the clear color. `depthPass` matches the view-Z to depth formula from `shader-viewport-depth-expected.mjs` for the quad's view Z. `toonOutlinePass` with thickness 0.003 paints the silhouette near black and the interior the object's color. Compare those two regions.
4. Traps: existing hull-outline fixtures are not credit for these names. `passTexture` is `(pass, texture)`, not `(texture, pass)`. Dispose the pass's render target after both materials have finished sampling it.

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

**Steps**

1. Copy the float-target readback from merged PR #1420 (`tests/browser/fixtures/shader-viewport-depth-page.mjs`, `viewport-depth-check.ts`, both Playwright specs). Create `tests/browser/fixtures/shader-screen-remainder-page.mjs`, `tests/browser/screen-remainder.spec.ts`, and `tests/browser/webgpu/screen-remainder.spec.ts`. Do not edit `inspector-grading-page.mjs`. `screen-coordinate-page.ts` is this issue's only if no other open PR is editing it; otherwise use the new page.
2. Compare these exports from `node_modules/three/src/nodes/display/ScreenNode.js` and `RenderOutputNode.js` (package `three@0.187.0`):
   - `class ScreenNode` `constructor(scope)`
   - `screenDPR` is `uniform(1).onRenderUpdate(({ renderer }) => renderer.getPixelRatio())`
   - `viewportCoordinate = screenCoordinate.sub(viewport.xy)`
   - `viewportSize = viewport.zw`
   - `viewportUV = viewportCoordinate.div(viewportSize)`
   - `class RenderOutputNode` `constructor(colorNode, toneMapping, outputColorSpace)`
3. CPU: `screenDPR` equals the pixel ratio you set on both renderers (use 1 and 2). `viewportCoordinate` is window coordinate minus viewport origin. `viewportSize` is viewport width and height. `viewportUV` is that coordinate divided by that size. For `RenderOutputNode`, pick one tone operator already credited in `shader-tone-mapping-page.mjs` and apply the same closed-form curve, then the output transfer, in the CPU value.
4. Do not credit `screenCoordinate`, `screenSize`, `screenUV`, `viewport`, or `renderOutput`. They are already credited. Draw at least two different viewports so no row is a constant equal to the clear color.
5. Traps: `RenderOutputNode` argument order is color, then tone mapping, then output color space. A 1×1 target hides a wrong viewport origin. Update the ledger heading list in `tools/docs/parity-score-ledger.mjs` or the new names never enter `parity-score.json`.

### #1428 — RenderOutputNode black at pixel ratio 2 (S, flight 4d slot D)

Follow-up from #1424 / #1379. `RenderOutputNode` is already credited at pixel ratio 1 in `tests/browser/fixtures/screen-coordinate-page.ts`. Expected ledger delta: **0**. Do not add the name again.

Branch `cursor/parity-1428-render-output-dpr` from `main`. Template: merged PR #1420 for the float readback. Create `tests/browser/fixtures/shader-render-output-dpr-page.mjs`, `shader-render-output-dpr-expected.mjs`, `shader-render-output-dpr-check.ts`, `tests/browser/shader-render-output-dpr.spec.ts`, and `tests/browser/webgpu/shader-render-output-dpr.spec.ts`. Do not edit `screen-coordinate-page.ts`.

`setPixelRatio(2)` on both renderers. The screen-metric rows already match at DPR 2. This packet only asks why `RenderOutputNode` writes black on the r187 class after that call.

- If the black output is a harness gap, fix the page and compare DPR 2 on WebGL2 and WebGPU. The texel is off-center, not the clear color, and matches the same closed-form tone curve plus output transfer used at DPR 1.
- If the black output is r187 behavior on this path, document that in `docs/R187-PARITY-STATUS.md` with the smallest reproduction and leave the DPR 1 credit unchanged.

PR body says `Closes #1428`. Parent issue #1373 is not closed by this PR.

**Challenger targets (#1428):**

1. Editing `screen-coordinate-page.ts`. This packet owns a new page.
2. Adding `RenderOutputNode` to `parity-score.json` again. Delta is 0.
3. A 1×1 target or a center-only sample. The texel is off-center.
4. Treating a black r187 texel as a pass because the clear color is also black.
5. Running only one Playwright project.
6. Leaving r187 black undocumented. If the class stays black at DPR 2, the ledger says so and the DPR 1 credit is unchanged.

### #1380 — Lighting nodes and shadow filters (L — three PRs from `main`)

All five filter names and all fifteen node names are runtime exports of `three/tsl` in `three@0.187.0`. None are in `docs/parity-score.json` on `60f69970c`. Do not credit `getDistanceAttenuation` or `directPointLight`.

**#1380a — basic and VSM filters. Expected ledger delta: +3 outside.**

Credit only `BasicShadowFilter`, `BasicPointShadowFilter`, `VSMShadowFilter`.

Template: merged PR #1420 (`tests/browser/fixtures/shader-viewport-depth-page.mjs`, `viewport-depth-check.ts`, both Playwright specs). Branch `cursor/parity-1380a-shadow-basic` from `main`.

Create:

- `packages/materials/src/shader-shadow-basic.ts`
- append those exports in `packages/materials/src/index.ts`
- `packages/materials/tests/shader-shadow-basic.test.ts`
- `tests/browser/fixtures/shader-shadow-basic-page.mjs`
- `tests/browser/fixtures/shader-shadow-basic-expected.mjs` (no renderer import)
- `tests/browser/fixtures/shader-shadow-basic-check.ts`
- `tests/browser/shadow-basic.spec.ts`
- `tests/browser/webgpu/shadow-basic.spec.ts`

Do not edit `packages/render/src/variance-shadows.ts`, `packages/render/src/shader-shadow-slots.ts`, `packages/render/src/lights.ts`, or `tests/browser/fixtures/variance-shadow-page.ts`.

Signatures, verified in r187:

- `BasicShadowFilter({ depthTexture, shadowCoord, depthLayer })` in `src/nodes/lighting/ShadowFilterNode.js`. It samples `texture(depthTexture, shadowCoord.xy)` and returns `basic.compare(shadowCoord.z)`. It does not return the stored depth.
- `BasicPointShadowFilter({ depthTexture, bd3D, dp })` in `PointShadowNode.js`. It is `cubeTexture(depthTexture, bd3D).compare(dp)`. Arguments are `bd3D` and `dp`, not uv.
- `VSMShadowFilter({ depthTexture, shadowCoord, depthLayer }, builder)` in `ShadowFilterNode.js`. It samples `.rg`. `mean` is `distribution.x`. `variance` is `max(1e-7, distribution.y * distribution.y)` (the second moment squared, as written). Hard shadow is `step(shadowCoord.z, mean)` when `builder.renderer.reversedDepthBuffer` is false, and `step(mean, shadowCoord.z)` when it is true. The Chebyshev term is `variance / (variance + d*d)`, then `clamp((p_max - 0.3) / 0.65)`, then `max(hardShadow, p_max)` only when the hard shadow is not 1.

CPU file: set `reversedDepthBuffer` false on both renderers before `initialize` / `init`. Use a 2D depth texture (so the array `.depth(depthLayer)` branch is not taken) with stored depth `0.75`. `BasicShadowFilter` rows: `shadowCoord.z = 0.25` returns 1 and `shadowCoord.z = 0.9` returns 0 when the compare function is LessEqual (`step(ref, stored)` in `TextureNode.js` when hardware compare is absent). Set the r187 depth texture `compareFunction` to `LessEqualCompare`. Expect exact 0 and 1. `BasicPointShadowFilter` uses a cube depth texture, `bd3D = (0, 0, 1)`, and the same two `dp` values. `VSMShadowFilter` uses a color texture, not a depth texture. One row is fully lit (`shadowCoord.z` on the lit side of `mean`). One row is in the Chebyshev band. Copy the formula above; do not replace it with `E[x^2] - mean^2`.

**Challenger targets (#1380a):**

1. Swap `shadowCoord.z` with the stored depth and require the 0/1 rows to flip.
2. Run WebGL2 and WebGPU. A hardware `sampler2DShadow` path and the `step` fallback must both match the CPU 0/1 predicate.
3. Pass an RGBA color texture into `BasicShadowFilter` and show the row is not treated as a raw red channel.
4. Set `reversedDepthBuffer` true on one renderer only and show the VSM hard step disagrees. The fixture must set it false on both before init.
5. Feed VSM moments `(0.5, 0.5)` and a ref equal to the mean. The row must be fully lit (the `If(hardShadow != 1)` body must not run). A second ref far from the mean must hit the Chebyshev remap, not stay at 1.
6. Clear color is `(0.05, 0.1, 0.15, 1)`. A row of exact 0 or 1 still writes `vec4(result, 0.5, 0.25, 1)` so it is not the clear color.

**#1380c — disk filters. Expected ledger delta: +2 outside.**

Credit only `PCFShadowFilter`, `PointShadowFilter`. Branch `cursor/parity-1380c-shadow-pcf` from `main`. Do not edit #1380a files or `lights.ts`.

Template: #1420. Create `packages/materials/src/shader-shadow-pcf.ts`, append exports, `packages/materials/tests/shader-shadow-pcf.test.ts`, `tests/browser/fixtures/shader-shadow-pcf-page.mjs`, `shader-shadow-pcf-expected.mjs`, `shader-shadow-pcf-check.ts`, `tests/browser/shadow-pcf.spec.ts`, `tests/browser/webgpu/shadow-pcf.spec.ts`.

Signatures:

- `PCFShadowFilter({ depthTexture, shadowCoord, shadow, depthLayer })`. Five Vogel taps, `radius` and `mapSize` from the shadow, `phi = interleavedGradientNoise(screenCoordinate.xy) * 2π`, mean of the five compares. `vogelDiskSample` and `interleavedGradientNoise` live in `src/nodes/utils/PostProcessingUtils.js`.
- `PointShadowFilter({ depthTexture, bd3D, distance, shadow }, builder)`. Radius, map size, near, far, and bias come from `shadow`. Depth is `getPointShadowDepthFn` in `PointShadowNode.js` (the function that starts with `logarithmicDepthBuffer`). Keep `logarithmicDepthBuffer` false so the linear branch runs. Reversed depth false uses `depthA = far / (far - near) + bias` and `depthB = -(near * far) / ((far - near) * distance)`. Each tap compares against `depthA + depthB / maxAbs`, where `maxAbs` is the largest absolute component of that tap's direction. Do not drop the `maxAbs` divide. Five taps in the tangent frame. Not uv.

CPU: one row per filter with `radius = 0`, so every tap shares the center texel and the result equals the single LessEqual compare. A second row uses a nonzero radius on a 4×4 depth map whose center texel and neighbor texel differ (0.25 vs 0.75). Copy `vogelDiskSample` and `interleavedGradientNoise` into the expected file and evaluate them at the fragment coordinate of the target. Do not describe PCF as a 3×3 box blur. Tolerance for the 0/1 radius-zero row is exact. The mixed row is per channel, at most 3 half-float ulps, and fourJS must match r187 inside that same bound.

This PR does not say `Closes #1380`.

**Challenger targets (#1380c):**

1. `radius = 0` must equal the center compare. A builder who still adds neighbor taps fails.
2. Nonzero radius with a checker depth map: swapping Vogel sample index 0 with index 4 changes the mean. Assert the CPU mean, not "greater than zero".
3. `PointShadowFilter` called with uv instead of `bd3D` / `distance` must not be the credited call. The fixture passes `bd3D`, `distance`, then `shadow`.
4. Reverse near and far inside `getPointShadowDepthFn` and show the point-filter row moves.
5. Both backends. `screenCoordinate` on a 1×1 target is a defined pixel; do not skip IGN because the target is small.
6. Clear color `(0.05, 0.1, 0.15, 1)` and padding channels `0.5, 0.25, 1` as in #1380a.

**#1380b — node constructors. Not flight 3a.**

Starts only after #1380a and #1380c are on `main`, because this PR is the one that says `Closes #1380`. Branch from `main` at that time. Do not stack on either filter branch. Do not edit the filter fixtures. Files: `packages/render/src/lights.ts` and a new lighting-node fixture. Names and only these names: `AONode`, `AnalyticLightNode`, `IrradianceNode`, `LightingContextNode`, `LightingNode`, `LightsNode`, `PointLightNode`, `PointShadowNode`, `ShadowBaseNode`, `ShadowNode`, `lightingContext`, `lights`, `pointShadow`, `shadow`, `shadowPositionWorld`. Copy each constructor from `node_modules/three/src/nodes/lighting/` (`AONode.js`, `AnalyticLightNode.js`, `IrradianceNode.js`, `LightingContextNode.js`, `LightingNode.js`, `LightsNode.js`, `PointLightNode.js`, `PointShadowNode.js`, `ShadowBaseNode.js`, `ShadowNode.js`). `lights(lights = [])` takes an array. `shadow(light, shadow)` and `pointShadow(light, shadow)` are light first. `lightingContext` is `nodeProxy(LightingContextNode)` with `constructor(lightsNode, lightingModel = null, materialLightings = [], backdropNode = null, backdropAlphaNode = null)`. Update `docs/guides/three-light-functions.md`.

### #1381 — BSDF GGX family (M)

**Names:** `BRDF_GGX`, `BRDF_Lambert`, `BRDF_Sheen`, `D_GGX`, `D_GGX_Anisotropic`,
`F_Schlick`, `Schlick_to_F0`, `V_GGX_SmithCorrelated`,
`V_GGX_SmithCorrelated_Anisotropic`, `DFGLUT`, `getGeometryRoughness`,
`getRoughness`. (`getParallaxCorrectNormal` already credited.)

**Files:** `packages/render/src/ggx-energy.ts`, `packages/materials` BRDF helpers,
new `shader-bsdf-ggx-page.mjs`. Isolate each helper in a graph (fog/attenuation
pattern). **Depends on:** Flight 2a. **Split:** anisotropic + DFGLUT as 1381b if
needed.

**Steps**

1. Copy one-helper-per-row from #1420. Create `tests/browser/fixtures/shader-bsdf-ggx-page.mjs` and both specs. Put helpers next to `packages/render/src/ggx-energy.ts`. Do not re-credit `getParallaxCorrectNormal`.
2. Each name is a default-exported `Fn` (parameter object unless noted). Files under `src/nodes/functions/`:
   - `BRDF_Lambert(inputs)` returns `inputs.diffuseColor * (1/π)` (`BSDF/BRDF_Lambert.js`)
   - `D_GGX({ alpha, dotNH })` returns `alpha² / ((dotNH² * (alpha² - 1) + 1)²) / π` (`D_GGX.js`)
   - `F_Schlick({ f0, f90, dotVH })` uses `exp2(dotVH * (-5.55473 * dotVH - 6.98316))` then `f0 * (1 - fresnel) + f90 * fresnel`
   - `V_GGX_SmithCorrelated({ alpha, dotNL, dotNV })` returns `0.5 / max(gv + gl, EPSILON)` with `gv` and `gl` as written in `V_GGX_SmithCorrelated.js`
   - `Schlick_to_F0({ f, f90, dotVH })` in `Schlick_to_F0.js`
   - `D_GGX_Anisotropic({ alphaT, alphaB, dotNH, dotTH, dotBH })`
   - `V_GGX_SmithCorrelated_Anisotropic({ alphaT, alphaB, dotTV, dotBV, dotTL, dotBL, dotNV, dotNL })`
   - `BRDF_GGX({ lightDirection, f0, f90, roughness, f, normalView = NormalView, viewDirection = positionViewDirection, USE_IRIDESCENCE, USE_ANISOTROPY })`
   - `BRDF_Sheen({ lightDirection })` reads `sheen`, `sheenRoughness`, `normalView`, and `positionViewDirection`
   - `DFGLUT({ roughness, dotNV })` samples the 16×16 RG16F table `DATA` in `DFGLUT.js`. CPU expected value is the decoded half-float texel at `uv = (roughness, dotNV)`, not a second analytic fit.
   - `getRoughness({ roughness })` is `min(max(roughness, 0.045) + getGeometryRoughness(), 1)`
   - `getGeometryRoughness(builder)` is 0 when the geometry has no normal attribute; otherwise the max absolute screen derivative of the geometric normal
3. Drive each row with explicit numbers (roughness 0.25 and 0.7, dotNH 0.3 and 1). Write the analytic expression in a `.mjs` expected file and call it from the spec.
4. Traps: `F_Schlick` is Epic's exp2 form, not `pow(1 - dotVH, 5)`. `BRDF_Lambert` reads `inputs.diffuseColor`, not a bare vec3 argument. `DFGLUT` is a texture lookup. A tolerance wider than a few half-float ulps hides a swapped `dotNL` / `dotNV`.

### #1382 — LTC, EON, environment BRDF (two PRs from `main`)

All seven names are runtime exports of `three/tsl` in `three@0.187.0`. None are in `docs/parity-score.json` on `60f69970c`. `DFGLUT` is already credited by #1436. `FON_DirectionalAlbedo` is not exported. Do not credit it.

**#1382a — LTC. Expected ledger delta: +3 outside.**

Credit only `LTC_Uv`, `LTC_Evaluate`, `LTC_Evaluate_Volume`.

Template: #1420. Branch `cursor/parity-1382a-ltc` from `main`.

Create `packages/materials/src/shader-ltc.ts` and append `packages/materials/src/index.ts`. Do not edit `rect-area-light-page.ts`, `probe-grid-page.ts`, or `packages/render`. Plus:

- `packages/materials/tests/shader-ltc.test.ts`
- `tests/browser/fixtures/shader-ltc-page.mjs`
- `tests/browser/fixtures/shader-ltc-expected.mjs`
- `tests/browser/fixtures/shader-ltc-check.ts`
- `tests/browser/shader-ltc.spec.ts`
- `tests/browser/webgpu/shader-ltc.spec.ts`

Signatures in `src/nodes/functions/BSDF/LTC.js`:

- `LTC_Uv({ N, V, roughness })` returns `vec2(roughness, sqrt(1 - saturate(dot(N, V)))) * ((64 - 1) / 64) + (0.5 / 64)`.
- `LTC_Evaluate({ N, V, P, mInv, p0, p1, p2, p3 })`. Back face (`lightNormal.dot(P - p0) < 0`, CCW winding `p0,p1,p2,p3`) returns 0. Front face runs `LTC_EdgeVectorFormFactor` then `LTC_ClippedSphereFormFactor` on the un-absolutized vector.
- `LTC_Evaluate_Volume({ P, p0, p1, p2, p3 })`. No `N`, `V`, or `mInv`. The clipped factor receives `vectorFormFactor.abs()`.

CPU: two `LTC_Uv` rows with `dot(N,V) = 0.36` (so `sqrt(1-0.36) = 0.8`, not zero) and roughness `0.25` and `0.75`. One front-facing rectangle and one back-facing rectangle for each evaluate function. Copy `LTC_EdgeVectorFormFactor` and `LTC_ClippedSphereFormFactor` into the expected file, including the rational polynomial constants. Clear color `(0.05, 0.1, 0.15, 1)`. Write `vec4(result.x, result.y, result.z, 1)` when the result is a vec3 that is not that clear color; for the back-face 0 vector write `vec4(0, 0.5, 0.25, 1)`. Tolerance is per channel, at most 3 half-float ulps, and fourJS must match r187 inside that bound.

This PR does not say `Closes #1382`.

**Challenger targets (#1382a):**

1. `dot(N,V) = 1` hides a missing `sqrt`. The credited rows use `0.36`.
2. Swap `LTC_Evaluate` and `LTC_Evaluate_Volume` on the same rectangle. Volume applies `.abs()` before the clipped factor; evaluate does not. The rows must differ.
3. CW winding returns 0. A builder who drops the back-face test fails the second row.
4. `mInv` argument order is `N, V, P, mInv, p0, p1, p2, p3`. Pass `mInv` in the `P` slot and require a mismatch against the CPU value.
5. Both backends, rgba16float / `HalfFloatType`, `DataUtils.fromHalfFloat` on the r187 readback.
6. A tolerance of `toBeCloseTo(expected, 1)` or a fraction of the row peak must not be what the spec uses.

**#1382b — EON, environment BRDF, SH. Expected ledger delta: +4 outside.**

Credit only `BRDF_EON`, `EON_DirectionalAlbedo`, `EnvironmentBRDF`, `getShIrradianceAt`. Branch `cursor/parity-1382b-eon-sh` from `main`. Do not edit #1382a files, `shader-bsdf-ggx-expected.mjs`, or `shader-bsdf-ggx-page.mjs`. You may import `expectedDfgLut` from `shader-bsdf-ggx-expected.mjs`.

Template: #1420 for the harness, #1436 for the DFG texel (`expectedDfgLut(halves, roughness, dotNV)`).

Create `packages/materials/src/shader-eon-sh.ts`, append `packages/materials/src/index.ts`, `packages/materials/tests/shader-eon-sh.test.ts`, `tests/browser/fixtures/shader-eon-sh-page.mjs`, `shader-eon-sh-expected.mjs`, `shader-eon-sh-check.ts`, `tests/browser/shader-eon-sh.spec.ts`, `tests/browser/webgpu/shader-eon-sh.spec.ts`.

Signatures:

- `BRDF_EON({ lightDirection, diffuseColor, roughness, normalView = NormalView, viewDirection = positionViewDirection })` in `BSDF/BRDF_EON.js`. Roughness `<= 1e-7` returns `diffuseColor / π`. Otherwise the Portsmouth single-scatter plus multi-scatter in that file. Pass explicit `normalView` and `viewDirection`. Do not rely on the defaults.
- `EON_DirectionalAlbedo({ diffuseColor, roughness, dotNV })`. Roughness `<= 1e-7` returns `diffuseColor`.
- `EnvironmentBRDF(inputs)` reads `dotNV`, `specularColor`, `specularF90`, `roughness` and returns `specularColor * fab.x + specularF90 * fab.y` where `fab` is `DFGLUT({ dotNV, roughness })`.
- `getShIrradianceAt([normal, shCoefficients])` in `material/getShIrradianceAt.js`. The argument is a two-element array, not an object. Copy that file into the expected module. Nine coefficients: element 0 uses `0.886227`; 1–3 use `2 * 0.511664` on `y`, `z`, `x` in that order; 4, 5, 7 use `2 * 0.429043`; element 6 uses `z*z*0.743125 - 0.247708`; element 8 uses `0.429043 * (x*x - y*y)` with no extra 2.

CPU: roughness `0` and `0.4` for both EON functions, with `diffuseColor = (0.5, 0.25, 0.125)`, `dotNV = 0.5`, and a light direction that is not the normal. `EnvironmentBRDF` uses the same half-float table words as #1436 (`packages/render/tests/ggx-energy.test.mjs` proves those words). `getShIrradianceAt` uses a unit normal `(0, 1, 0)` and a second normal `(1, 0, 0)` so the `y` band and the `x` band cannot be swapped. Same clear color and 3-ulp rule as #1382a.

The PR that merges last of #1382a and #1382b says `Closes #1382`, and only if the other is already on `main`.

**Challenger targets (#1382b):**

1. Roughness `0` must hit `diffuse/π` (BRDF) and the raw diffuse color (albedo). A builder who always runs the multi-scatter polynomial fails.
2. Swap `dotNL` and `dotNV` inside `BRDF_EON`. The two EON rows use a light direction that is not the view direction, so the swap moves the pixel.
3. `EnvironmentBRDF` called as `DFGLUT` alone (dropping `specularF90 * fab.y`) fails a row where `specularColor` and `specularF90` differ.
4. `getShIrradianceAt({ normal, shCoefficients })` object form is the wrong call. The fixture passes a two-element array. Swapping coefficients 1 and 3 (y band vs x band) must fail the `(0,1,0)` row.
5. Both backends. DFG rows compare per channel within 3 half ulps of `expectedDfgLut`, and fourJS equals r187 inside that bound.
6. Do not credit `DFGLUT` again.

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

**Steps**

1. Split into two PRs. Only the last says `Closes #1391`. Copy host assertions from #1419 (`packages/materials/tests/shader-constructors.test.ts`) and one GPU `If` row from the #1420 float-target pattern.
2. PR 1391a owns `packages/materials/src/node-material-builder.ts` and `shader-graph.ts` if the IR gains branches. Create `tests/browser/fixtures/shader-control-flow-page.mjs` plus both specs. Names: `If`, `Switch`, `Stack`, `getCurrentStack`, `setCurrentStack`. Signatures in `src/nodes/tsl/TSLCore.js`: `If(...params)` calls `currentStack.If`; `Switch(...params)` calls `currentStack.Switch`; `export function Stack(node)`; `getCurrentStack()` returns `currentStack`; `setCurrentStack(stack)` assigns it.
3. PR 1391b is package tests against r187 for `ShaderNode`, `getConstNodeType`, `nodeArray`, `nodeImmutable`, `nodeObject`, `nodeObjectAssignable`, `nodeObjects`, `nodeProxy`, `nodeProxyAssignable`, `nodeProxyConstructor`, `addMethodChaining`, `addNodeElement`. Add a GPU row only when the helper changes a pixel. Signatures, same file except `addNodeElement` in `TSLBase.js`:
   - `class ShaderNode` `constructor(jsFunc, nodeType)` and `export function ShaderNode(jsFunc, nodeType)`
   - `getConstNodeType(value)` returns `value.nodeType`, else `value.convertTo`, else the string itself, else null
   - `nodeArray(val, altType = null)`
   - `nodeImmutable(NodeClass, ...params)`
   - `nodeObject(val, altType = null)`
   - `nodeObjectAssignable(val, altType = null)`
   - `nodeObjects(val, altType = null)`
   - `nodeProxy(NodeClass, scope = null, factor = null, settings = null)`
   - `nodeProxyAssignable(NodeClass, scope = null, factor = null, settings = {})` sets `assignable: true`
   - `nodeProxyConstructor(constructorFunction, nodeInstance)`
   - `export function addMethodChaining(name, nodeElement)`
   - `export function addNodeElement(name)`
4. CPU: `If(condition, whenTrue, whenFalse)` returns `whenTrue` when the condition is true and `whenFalse` otherwise. `Switch` returns the matching case. `nodeObject(0.25)` builds a float constant whose GPU readback is 0.25. `getConstNodeType(1)` is null; `getConstNodeType("vec3")` is `"vec3"`.
5. Traps: do not edit `node-material-builder.ts` from any other packet. `nodeProxy` argument order is class, then scope, then factor, then settings. Host-only names still need a real assertion against the r187 function, not `expect.any`.

### #1392 — Structural utility nodes (M)

**Names:** `ArrayElementNode`, `ConvertNode`, `FlipNode`, `JoinNode`,
`MemberNode`, `SetNode`, `SplitNode`, `StorageArrayElementNode`.

**Files:** new `packages/materials/src/shader-structural.ts`; new fixture. Zero
static references today. **Do not edit `node-material-builder.ts` if #1391 is
open.** **Depends on:** #1391 merged (flight 2b). **Split:** storage
element as 1392b if WebGPU-only work balloons.

**Steps**

1. Copy the per-name GPU rows from #1419 (`shader-constructors-page.mjs`). Create `packages/materials/src/shader-structural.ts`, append exports in `packages/materials/src/index.ts`, and create `tests/browser/fixtures/shader-structural-page.mjs` plus both specs. Do not edit `node-material-builder.ts`.
2. r187 classes (constructors verified in `node_modules/three`):
   - `ArrayElementNode(node, indexNode)` in `src/nodes/utils/ArrayElementNode.js`
   - `ConvertNode(node, convertTo)` in `ConvertNode.js`
   - `FlipNode(sourceNode, components)` in `FlipNode.js`
   - `JoinNode(nodes = [], nodeType = null)` in `JoinNode.js`
   - `MemberNode(structNode, property)` in `MemberNode.js`
   - `SetNode(sourceNode, components, targetNode)` in `SetNode.js`
   - `SplitNode(node, components = "x")` in `SplitNode.js`
   - `StorageArrayElementNode(storageBufferNode, indexNode)` in `StorageArrayElementNode.js` (WebGPU storage; state the WebGL2 result in the ledger)
3. CPU: `SplitNode(vec4(0.2, 0.4, 0.6, 0.8), "y")` is 0.4. `JoinNode` concatenates the supplied lanes in order. `ConvertNode` casts with the same numeric conversion as #1419 `convert`. `FlipNode(vec3(0.2, 0.4, 0.6), "zyx")` is `(0.6, 0.4, 0.2)`. `SetNode` writes only the named lanes and leaves the others. `ArrayElementNode` returns index 1 of `[0.2, 0.5, 0.9]`, which is 0.5. Map integer lanes into (0, 1) before an unorm write, as #1419 does.
4. Traps: `SplitNode` is `(node, components)`, not `(components, node)`. `SetNode` is source, components, then target. These factories are not the #1390 `split` / `convert` functions. Do not double-count those names.

### #1393 — Loop, overload, event, debug, sampling, rotation (M)

**Names:** `LoopNode`, `FunctionOverloadingNode`, `EventNode`, `DebugNode`,
`SampleNode`, `RotateNode`, `MaxMipLevelNode`, `matcapUV`.

**Files:** new `shader-loop-utils-page.mjs`; `packages/materials/src/matcap-material.ts`
only for `matcapUV`. Bounded `LoopNode` only (unbounded loops stay out of the
offline transpiler). Overload: compare with
`tests/browser/fixtures/shader-overload-reference.mjs` **without editing it** if
another PR might touch it — copy the pattern. **Depends on:** #1391 merged (flight 2b). **Split:**
`LoopNode` vs the rest.

**Steps**

1. Copy the #1420 float readback for GPU rows and the #1419 package test for host callbacks. Create `tests/browser/fixtures/shader-loop-utils-page.mjs` and both specs. Touch `packages/materials/src/matcap-material.ts` only to expose `matcapUV`. Do not edit `tests/browser/fixtures/shader-overload-reference.mjs`.
2. Constructors in `src/nodes/utils/`:
   - `LoopNode(params = [])`
   - `FunctionOverloadingNode(functionNodes = [], ...parametersNodes)`
   - `EventNode(eventType, callback)`
   - `DebugNode(node, callback = null)`
   - `SampleNode(callback, uvNode = null)`
   - `RotateNode(positionNode, rotationNode, order = "XYZ")`
   - `MaxMipLevelNode(textureNode)`
   - `matcapUV` is a `Fn` in `MatcapUV.js` with no parameters; it uses `positionViewDirection`
3. CPU: a bounded loop that adds 0.1 three times starts at 0.2 and ends at 0.5. `RotateNode` applies Euler order XYZ (three.js `Euler` default) to the position. `MaxMipLevelNode` on a 256×64 texture is `log2(256) = 8`. `matcapUV` follows the expression in `MatcapUV.js`: normalize `(viewDirection.z, 0, -viewDirection.x)` and the matching second axis in that file. Read the file and copy that expression into the CPU function. Do not invent a different projection.
4. Traps: unbounded loops stay out of scope. `RotateNode` argument order is position, then rotation, then order. `SampleNode` is callback first, uv second. A loop that runs zero times and returns the clear color is not a comparison.

### #1394 — Time, frame, RTT, reflector (two PRs from `main`)

`deltaTime`, `frameId`, `RTTNode`, and `ReflectorNode` are runtime exports of `three/tsl` in `three@0.187.0`. None of those four strings are keys in `docs/parity-score.json` on `60f69970c`. `time`, `rtt`, `reflector`, and `convertToTexture` are different exports. `rtt`, `reflector`, and `convertToTexture` are already inventory credit. Do not credit them. Do not credit `time`.

**#1394a — clocks and RTT. Expected ledger delta: +3 outside.**

Credit only `deltaTime`, `frameId`, `RTTNode`.

Template: #1420. Branch `cursor/parity-1394a-time-rtt` from `main`.

Create:

- `packages/materials/src/shader-time-rtt.ts`
- append exports in `packages/materials/src/index.ts`
- `packages/materials/tests/shader-time-rtt.test.ts`
- `tests/browser/fixtures/shader-time-rtt-page.mjs`
- `tests/browser/fixtures/shader-time-rtt-expected.mjs`
- `tests/browser/fixtures/shader-time-rtt-check.ts`
- `tests/browser/shader-time-rtt.spec.ts`
- `tests/browser/webgpu/shader-time-rtt.spec.ts`

Do not edit `tests/browser/fixtures/materialx-time-conversion-page.mjs`.

Signatures in r187:

- `deltaTime` in `src/nodes/utils/Timer.js` is `uniform(0).onRenderUpdate((frame) => frame.deltaTime)`.
- `frameId` is `uniform(0, "uint").onRenderUpdate((frame) => frame.frameId)`.
- `class RTTNode` `constructor(node, width = null, height = null, options = {})` in `RTTNode.js`. Options used by the constructor are `autoUpdate` (default true) and `resolutionScale` (default 1). The internal target is `new RenderTarget(width ?? 1, height ?? 1, { type: HalfFloatType, ...options })`, so `options.type` overrides `HalfFloatType`.

`NodeFrame.update` (`src/nodes/core/NodeFrame.js`) increments `frameId` from 0 and sets `deltaTime` from `performance.now()` in seconds. `Renderer.render` calls `nodeFrame.update()`. `Renderer.init` does not render and does not call `update()`. `compile` / `compileAsync` do call `nodeFrame.update()` (search `nodeFrame.update()` in `Renderer.js`). Do not `compile` before the measured renders, or count those updates in the CPU ids. Stub `performance.now` so the two renders see 0 ms then 250 ms then 500 ms. CPU deltas are `0.25` and `0.25` (exact in float16). With init only, then two `render` calls and no compile, CPU frame ids are 1 then 2. Write that count next to the expected file. Do not paste a GPU readback into the CPU file. `frameId` is a uint uniform stored through rgba16float; values 1 and 2 are exact. Do not use `1/60`.

`RTTNode` rows: constant fill `new RTTNode(vec4(0.25, 0.5, 0.75, 1), 1, 1)` for the first row. Size rows must not use a constant node. Use source `vec4(uv().x, uv().y, 0.25, 1)` with `new RTTNode(source, 2, 1)` and `new RTTNode(source, 1, 2)`, and sample the texel at UV `(0.75, 0.25)` so a swapped width/height cannot match both. Read the rendered texture back, not the node pointer. `autoUpdate: false` on a fourth row (constant source is fine here) must keep the first color after the source node changes; that is the options object, the fourth argument.

Clear color `(0.05, 0.1, 0.15, 1)`. Channels that are the clock value go in `.r` with padding `(value, 0.5, 0.25, 1)`.

This PR does not say `Closes #1394`.

**Challenger targets (#1394a):**

1. Wall-clock `deltaTime` without a `performance.now` stub. The two rows must be the scripted `0.25`, so a live clock fails.
2. `frameId` left at 0 because `update()` was not counted. First rendered id is 1 unless init also updates.
3. `RTTNode` argument order `(width, height, node)` instead of `(node, width, height, options)`.
4. `options` passed as the second argument (a number slot). `resolutionScale` must not be read from a width.
5. Both backends. Half-float decode with `DataUtils.fromHalfFloat`. An unorm target makes `0.25` and a clipped clock look alike.
6. `autoUpdate: false` still changes after the source changes. That fails the fourth RTT row.

**#1394b — reflector. Expected ledger delta: +1 outside.**

Credit only `ReflectorNode`. Branch `cursor/parity-1394b-reflector` from `main`. Do not edit #1394a files.

Template: #1420 for the float readback. The scene is new.

Create `packages/render/src/shader-reflector.ts` (planar reflection helper), `packages/render/tests/shader-reflector.test.ts`, `tests/browser/fixtures/shader-reflector-page.mjs`, `shader-reflector-expected.mjs`, `shader-reflector-check.ts`, `tests/browser/shader-reflector.spec.ts`, `tests/browser/webgpu/shader-reflector.spec.ts`.

Signature: `class ReflectorNode` `constructor(parameters = {})` in `ReflectorNode.js`. One object, not positional arguments. Fields: `target` (default `new Object3D()`), `resolutionScale = 1`, `generateMipmaps = false`, `bounces = true`, `depth = false`, `samples`, `defaultTexture`, `reflector`. The factory `reflector(parameters)` is already inventory-credited. Construct `new ReflectorNode({ target, bounces: false })`. Add `target` as a child of the mirror mesh (`mesh.add(target)`), the same pattern as the comment at the top of `ReflectorNode.js`. A default `Object3D` left at identity does not share the ground quad's rotation, so the reflector plane would face +Z instead of +Y.

Scene: a mirror quad on the XZ ground (rotated so its +Z local axis is world +Y), a red sphere at `(0, 1, 0)` with color `(1, 0, 0, 1)`, camera looking at the mirror so one texel is the reflection and a second texel is the ground `(0, 0.5, 0.25, 1)`. Clear color `(0.05, 0.1, 0.15, 1)`, which is neither red nor the ground. Compare those two texels per channel within 3 half-float ulps, fourJS against r187 inside the same bound. Do not average the framebuffer. Dispose the internal target only after the sampling material has finished.

The PR that merges last of #1394a and #1394b says `Closes #1394`, and only if the other is already on `main`.

**Challenger targets (#1394b):**

1. Empty scene: both texels match the clear color. That is not a comparison.
2. Sphere beside the mirror instead of above it, so the "reflection" texel is ground. The red texel must actually be the mirrored position.
3. `bounces: true` with a second reflector in frame. This packet sets `bounces: false` and still shows red. A black bounce loop fails.
4. Positional `new ReflectorNode(target)` instead of `{ target }`.
5. Both backends. WebGPU `reversedDepthBuffer` is not required for this color readback; do not turn it on after init.
6. A region mean of the mirror quad. The spec names the center texel and one ground texel.

### #1395 — Code nodes (two PRs from `main`)

`CodeNode`, `ExpressionNode`, `FunctionCallNode`, `FunctionNode`, `call`, `code`, `expression`, and `js` are runtime exports of `three/tsl` in `three@0.187.0`. None are in `docs/parity-score.json` on `60f69970c`. `glsl`, `wgsl`, `glslFn`, and `wgslFn` are also exports and are also absent from the score, but they are not this issue's names. Do not credit them here, and do not edit `tests/browser/fixtures/shader-code-portion-page.mjs` (unorm probe; frozen). Do not edit `tools/transpile-glsl.mjs` (#1385).

**#1395a — GPU code nodes. Expected ledger delta: +7 outside.**

Credit only `CodeNode`, `code`, `ExpressionNode`, `expression`, `FunctionNode`, `FunctionCallNode`, `call`.

Template: #1420 (rgba16float), not the unorm path in `shader-code-portion-page.mjs`. Branch `cursor/parity-1395a-code-nodes` from `main`.

Create:

- `packages/materials/src/shader-code-nodes.ts` (new file; do not edit `shader-function.ts`)
- append exports in `packages/materials/src/index.ts`
- `packages/materials/tests/shader-code-nodes.test.ts`
- `tests/browser/fixtures/shader-code-nodes-page.mjs`
- `tests/browser/fixtures/shader-code-nodes-expected.mjs`
- `tests/browser/fixtures/shader-code-nodes-check.ts`
- `tests/browser/shader-code-nodes.spec.ts`
- `tests/browser/webgpu/shader-code-nodes.spec.ts`

Signatures in `src/nodes/code/`:

- `class CodeNode` `constructor(code = "", includes = [], language = "")`.
- `code` is `nodeProxy(CodeNode).setParameterLength(1, 3)`, so `(src, includes?, language?)`.
- `class ExpressionNode` `constructor(snippet = "", nodeType = "void")`.
- `expression` is `nodeProxy(ExpressionNode).setParameterLength(1, 2)`, so snippet then node type.
- `class FunctionNode` `constructor(code = "", includes = [], language = "")`.
- `class FunctionCallNode` `constructor(functionNode = null, parameters = {})`. The parameters argument is an object, not rest args.
- `call(func, ...params)` in `FunctionCallNode.js`: if there are multiple params or the first param is a node, wrap with `nodeArray`; otherwise `nodeObjects(params[0])`. Function first.

Snippets are native. WebGL and WebGPU do not share one source string. WebGL expression: `expression("vec4(0.25, 0.5, 0.75, 1.0)", "vec4")`. WebGPU expression: `expression("vec4<f32>(0.25, 0.5, 0.75, 1.0)", "vec4")`. CPU value is that vec4 on both.

`FunctionNode` language is the third constructor argument. WebGL:

```
new FunctionNode(
  "float addQuarter(float x) { return x + 0.25; }",
  [],
  "glsl",
)
```

WebGPU:

```
new FunctionNode(
  "fn addQuarter(x: f32) -> f32 { return x + 0.25; }",
  [],
  "wgsl",
)
```

Then `call(fn, float(0.5))` returns `0.75`. A second `call` passes the named object form `call(fn, { x: float(0.5) })` (the native parameter name is `x`), same CPU `0.75`. `FunctionCallNode` is constructed as `new FunctionCallNode(fn, { x: float(0.5) })`, not as rest arguments. `CodeNode` / `code` are an include of that function: pass the `FunctionNode` in the includes array, the pixel still moves to `0.75`, and the test fails if the include string is empty. A void `expression("discard")` does not change a pixel and is not credit. Do not call `glslFn` / `wgslFn` in this packet.

Clear color `(0.05, 0.1, 0.15, 1)`. Exact match on these dyadic channels after half-float decode.

This PR does not say `Closes #1395`.

**Challenger targets (#1395a):**

1. One GLSL snippet on the WebGPU project. The WebGPU row must use the WGSL spelling.
2. `expression(nodeType, snippet)` swapped. Type is the second argument.
3. `call(float(0.5), fn)` swapped. Function is first.
4. `new FunctionCallNode(fn, float(0.5))` instead of a parameters object.
5. `code(src, "glsl")` with the language in the includes slot (second argument is includes, third is language).
6. Both backends, rgba16float. An unorm write of these colors can match while a later non-dyadic row is clipped. Keep the float target.

**#1395b — `js`. Expected ledger delta: +1 outside. Host-only.**

Credit only `js`. Branch `cursor/parity-1395b-js` from `main`. No browser fixture.

`js(src, includes)` in `CodeNode.js` is `code(src, includes, "js")`. It does not compile as a WebGL or WebGPU fragment.

Template for the host assertion style: #1419 (`packages/materials/tests/shader-constructors.test.ts`).

Create the fourJS helper in `packages/materials/src/shader-js.ts` (new file; do not edit `shader-function.ts` or #1395a's `shader-code-nodes.ts`) and `packages/materials/tests/shader-js-host.test.mjs`. Append the export in `packages/materials/src/index.ts`. The test imports `js` from `three/tsl` and the fourJS helper, calls both with the same source `(x) => x + 0.25` and the same includes array, and asserts the r187 node is a `CodeNode` whose language is `"js"`. Evaluate the function on the CPU at `0.5` and expect `0.75`. That evaluation is the independent number. Asserting `expect.any(Object)` is not credit.

Ledger: the row in `docs/R187-TSL-ENTRYPOINT.md` and the bullet in `docs/R187-PARITY-STATUS.md` must say host-only, name `packages/materials/tests/shader-js-host.test.mjs`, and say there is no GPU readback. Register the heading in `tools/docs/parity-score-ledger.mjs`.

The PR that merges last of #1395a and #1395b says `Closes #1395`, and only if the other is already on `main`.

**Challenger targets (#1395b):**

1. `js(src)` with no includes versus `js(src, includes)`. The r187 function takes `(src, includes)`.
2. Language left as `""` because the helper called `code(src, includes)` with two arguments.
3. A GPU readback of a JS string. This packet must not add one, and the ledger must say host-only.
4. Includes mutated by one side. Pass a fresh array to each call.
5. The evaluated number asserted with `toBeCloseTo(0.75, 1)` instead of `0.75` exactly.
6. Crediting `code` again in this PR. `code` belongs to #1395a.

### #1396 — Math nodes and numeric constants (M)

**Names:** `BitcastNode`, `BitcountNode`, `ConditionalNode`, `MathNode`,
`OperatorNode`, `PackFloatNode`, `Packed4x8IntegerNode`, `UnpackFloatNode`,
`EPSILON`, `HALF_PI`, `INFINITY`, `PI`, `PI2`, `TWO_PI`.

**Files:** new `shader-math-nodes.ts` / `shader-math-nodes-page.mjs`; constants as
package value-equality vs `three/tsl`. 127 other math names already live in
`docs/R187-TSL-MATH-UTILITIES.md`. **Depends on:** #1400. **Split:** integer pack
nodes vs constants.

### #1397 — Compute class exports (two PRs from `main`)

The six class names are runtime exports of `three/tsl` in `three@0.187.0` and are absent from `docs/parity-score.json` on `fcabc01c`. The 46 function exports in the same six files are already inventory credit via `docs/R187-TSL-COMPUTE.md` (`atomicAdd`, `workgroupBarrier`, `workgroupArray`, `localId`, `compute`, `computeKernel`, `subgroupAdd`, `invocationLocalIndex`, and the rest of that inventory). Do not credit those functions again. `invocationLocalIndex` is an `IndexNode`, not a `ComputeBuiltinNode`.

`docs/R187-TSL-COMPUTE.md` says the six-module inventory excludes the default class declarations. This packet credits the classes. Appending a class section to that file is allowed. Do not edit `compute-atomics-page.mjs`, `compute-subgroups-page.mjs`, `integer-storage-page.mjs`, `counted-compute-page.mjs`, or `compute-readback-page.mjs`.

WebGL2: these classes are compute. A name search of `packages/render-webgl` found no compute dispatch. Do not invent an error code. Constructing `new AtomicFunctionNode(...)` on the CPU does not throw. Wrap the class in a `ComputeNode`, then call fourJS compute and r187 `WebGLRenderer.compute` with that node. Assert both throw, and quote both messages in the test. If either side does not throw, stop and do not write "rejected" in the ledger. The WebGPU project does the storage readback.

**#1397a — atomic, barrier, workgroup classes. Expected ledger delta: +3 outside.**

Credit only `AtomicFunctionNode`, `BarrierNode`, `WorkgroupInfoNode`. Flight 3b slot B.

Template: merged PR #1322 (`tests/browser/fixtures/integer-storage-page.mjs`, `tests/browser/webgpu/integer-storage.spec.ts`). Copy the dispatch and storage-readback skeleton only. That page is 285 lines; do not copy the integer-type matrix. Branch `cursor/parity-1397a-compute-class` from `main`.

Create:

- `packages/render-webgpu/src/shader-compute-class.ts`
- `packages/render-webgpu/tests/shader-compute-class.test.ts`
- `tests/browser/fixtures/shader-compute-class-page.mjs`
- `tests/browser/fixtures/shader-compute-class-expected.mjs` (no renderer import)
- `tests/browser/fixtures/shader-compute-class-check.ts`
- `tests/browser/webgpu/shader-compute-class.spec.ts`
- `tests/browser/shader-compute-class-webgl.spec.ts` (rejection only; project `chromium`)

Signatures in r187 `src/nodes/gpgpu/`:

- `class AtomicFunctionNode` `constructor(method, pointerNode, valueNode)`. `AtomicFunctionNode.ATOMIC_ADD` is the string `atomicAdd`. One lane. Storage words `[1, 2, 3]`, add `5` at index 1, CPU result `[1, 7, 3]`.
- `class BarrierNode` `constructor(scope)`. The credited function is `workgroupBarrier = () => barrier('workgroup').toStack()`. Construct `new BarrierNode('workgroup')` and call `.toStack()` the same way. Do not credit `workgroupBarrier`.
- `class WorkgroupInfoNode` `constructor(scope, bufferType, bufferCount = 0)`. The credited function is `workgroupArray(type, count) => new WorkgroupInfoNode('Workgroup', type, count)`. Construct `new WorkgroupInfoNode('Workgroup', 'uint', 4)`. Scope is the string `Workgroup`, then type, then count.

CPU barrier and workgroup: one workgroup of two lanes. Lane 0 writes `5` into workgroup element 0. With `new BarrierNode('workgroup')` then `.toStack()`, lane 1 reads `5`. Compare fourJS, r187, and the integer `5`. Unsigned words stay in an integer storage buffer. Do not write them to an unorm target. Do not add a fixture row that omits the barrier and expects `0`: that race is undefined on the GPU and can still read `5`.

PR body says `Part of #1397` on its own line. It does not contain `Closes`.

**Challenger targets (#1397a):**

1. Construct `atomicAdd(...)` and claim `AtomicFunctionNode`. The function is already credited. The test must call `new AtomicFunctionNode`.
2. Swap method and pointer (`new AtomicFunctionNode(pointer, 'atomicAdd', 5)`). The method string on the node is `atomicAdd`.
3. `WorkgroupInfoNode` argument order `(type, count)` with no scope, matching `workgroupArray` instead of the class.
4. A barrier test with one lane. The read must come from the other lane.
5. WebGL2 covered by deleting the spec file. The chromium spec has to assert the throw.
6. Crediting `workgroupArray` or `workgroupBarrier` in the new ledger rows.

**#1397b — builtin, compute node, subgroup class. Expected ledger delta: +3 outside.**

Credit only `ComputeBuiltinNode`, `ComputeNode`, `SubgroupFunctionNode`. Flight 3b-2 slot A. Branch `cursor/parity-1397b-compute-dispatch` from `main`. Do not edit #1397a files.

Template: #1322, same skeleton rule. Create `packages/render-webgpu/src/shader-compute-dispatch.ts`, `packages/render-webgpu/tests/shader-compute-dispatch.test.ts`, `tests/browser/fixtures/shader-compute-dispatch-page.mjs`, `shader-compute-dispatch-expected.mjs`, `shader-compute-dispatch-check.ts`, `tests/browser/webgpu/shader-compute-dispatch.spec.ts`, and `tests/browser/shader-compute-dispatch-webgl.spec.ts`.

Signatures:

- `class ComputeBuiltinNode` `constructor(builtinName, nodeType)` in `ComputeBuiltinNode.js`. The class exports used by the five credited builtins are `numWorkgroups`, `workgroupId`, `globalId`, `localId` (`uvec3`), and `subgroupSize` (`uint`). There is no scalar local-invocation-index builtin on this class. Construct `new ComputeBuiltinNode('localId', 'uvec3')`. Workgroup size `[2, 2, 2]`. For linear lane `i` in `0..7`, CPU `localId` is `(i % 2, Math.floor(i / 2) % 2, Math.floor(i / 4))`. Write the three components. Do not expect the scalar series `0..7`.
- `class ComputeNode` `constructor(computeNode, workgroupSize)`. It does not take a count, and it does not pad `workgroupSize` to three elements. `new ComputeNode(node, [8])` leaves `.workgroupSize` as `[8]`, not `[8, 1, 1]`. `computeKernel` does that padding, and `compute(node, count, workgroupSize)` sets `.count` or `.dispatchSize`. Both functions are already credited. Pass `[8, 1, 1]` into the constructor and assert `.workgroupSize` deep-equals `[8, 1, 1]` on the r187 instance and on the fourJS helper. Then set `.count = 8` the way `compute()` does when count is a number, and dispatch. CPU: eight lanes in one workgroup of size `[8, 1, 1]` write `localId.x` as `0,1,2,3,4,5,6,7`. That is not `0` or `1`.
- `class SubgroupFunctionNode` `constructor(method, aNode = null, bNode = null)`. `SubgroupFunctionNode.SUBGROUP_ADD` is the string `subgroupAdd`. Always assert `node.method === 'subgroupAdd'` and that `aNode` is the node you passed, on both the r187 instance and the fourJS helper. That host check is the credit if the adapter has no subgroups. If both the fourJS device and the r187 device report subgroups, also write one storage word: two active lanes holding `3` and `4` reduce to `7`. If either device lacks subgroups, do not invent that word and say so in the ledger. Do not credit `subgroupAdd`.

The PR that merges last of #1397a and #1397b says `Closes #1397`, and only if the other is already on `main`. Until then the body says `Part of #1397` and does not contain `Closes`.

**Challenger targets (#1397b):**

1. Treating `localId` as `gl_LocalInvocationIndex` and expecting `0,1,2,3,4,5,6,7`.
2. `new ComputeNode(node, 8)` with a number, or `new ComputeNode(node, [8])` asserted as `[8, 1, 1]`. The class does not pad.
3. Calling `compute()` and crediting `ComputeNode`. `compute` is already credited.
4. Skipping `SubgroupFunctionNode` when SwiftShader has no subgroups. The method string check still runs.
5. `SubgroupFunctionNode` argument order `(aNode, method)`.
6. A WebGL2 spec that only skips. It must assert the throw.

### #1398 — renderers/common exports (L — four PRs from `main`)

None of these ten names are keys in `docs/parity-score.json` on `fcabc01c`. `blendBurn` and the other display blend functions are different exports and are already credited. Do not credit them here.

Four PRs, each from `main`. #1398a, #1398c, and #1398d write `Part of #1398` and do not contain `Closes`. #1398b (flight 3c, unchanged scope) writes `Closes #1398` only when #1398a, #1398c, and #1398d are already on `main`. If #1398b merges earlier, it also says `Part of #1398` and the last remaining child writes `Closes #1398`.

**#1398a — QuadMesh and CubeRenderTarget. Expected ledger delta: +2 outside.**

Credit only `QuadMesh` and `CubeRenderTarget`. Flight 3b slot C. PMREM is #1398d.

Template: merged PR #1420 (`tests/browser/fixtures/shader-viewport-depth-page.mjs`, `viewport-depth-check.ts`, both Playwright specs). Branch `cursor/parity-1398a-quad-cube` from `main`.

`tests/browser/fixtures/cube-background-check.ts` is 4390 lines and is frozen. Do not copy that file. Copy the float-target readback from #1420.

Create:

- `packages/render/src/shader-quad-cube.ts`
- `packages/render/tests/shader-quad-cube.test.ts`
- `tests/browser/fixtures/shader-quad-cube-page.mjs`
- `tests/browser/fixtures/shader-quad-cube-expected.mjs` (no renderer import)
- `tests/browser/fixtures/shader-quad-cube-check.ts`
- `tests/browser/shader-quad-cube.spec.ts`
- `tests/browser/webgpu/shader-quad-cube.spec.ts`

Signatures, verified in r187:

- `class QuadMesh` `constructor(material)` in `src/renderers/common/QuadMesh.js`. One argument. `render(renderer)` assigns a clip-space `vertexNode` fullscreen triangle, then calls `renderer.render(this, camera)` with the module camera `OrthographicCamera(-1, 1, 1, -1, 0, 1)`. The shared geometry is also a fullscreen triangle. `flipY` is an argument of the unexported `QuadGeometry`, not of `QuadMesh`. The r187 file comment says the module is for `WebGPURenderer`. Run both Playwright projects. If r187 `WebGLRenderer` throws or stays at the clear color, assert that in the chromium spec and still compare WebGPU pixels. Do not skip the chromium spec.
- `class CubeRenderTarget` `constructor(size = 1, options = {})` in `src/renderers/common/CubeRenderTarget.js`. It calls `super(size, size, options)` and sets `isCubeRenderTarget` true.

CPU and readback. Clear color `(0.05, 0.1, 0.15, 1)`.

- `QuadMesh`: material color from UV, `(uv.x, uv.y, 0.25, 1)`. Read the texel at UV `(0.25, 0.75)`, not the center. A mirrored UV (the `flipY` triangle) fails that texel and can still pass a center sample. Compare fourJS, r187, and the CPU UV value within 3 half-float ulps per channel.
- `CubeRenderTarget(4)`: `width` and `height` are 4. Render a box whose +X face is `(0.8, 0.2, 0.1, 1)` and whose -X face is `(0.1, 0.2, 0.8, 1)`. Read one texel on each of those faces, off-center on the face. Both texels differ from the clear color and from each other. `new CubeRenderTarget()` is size 1. Do not pass size as the second argument.

Both Playwright projects. Declare the readback rectangle in the check file and use that same rectangle when sampling. An unused margin constant is a bug.

**Challenger targets (#1398a):**

1. A centered texel only. The mirrored fullscreen triangle still matches the center.
2. `CubeRenderTarget` constructed as `(options, size)` or as `(width, height)`.
3. Both faces the same color, so a swapped cube face still passes.
4. The declared crop is larger than the samples the spec reads.
5. Copying `cube-background-check.ts` into the PR (4390 lines, over the 800 line cap, and that file is frozen).
6. Crediting `PMREMGenerator` in this PR. That name is #1398d.

**#1398d — three/tsl PMREMGenerator. Expected ledger delta: +1 outside.**

Credit only the `PMREMGenerator` binding on `three/tsl`. Flight 3b-2 slot B. Branch `cursor/parity-1398d-pmrem` from `main`. Do not edit #1398a files. #1399 waits for this PR, not for #1398a.

Template: #1420 for the float readback. Read `tests/browser/fixtures/ldr-prefilter-reference.mjs` (154 lines) for the cube-face sample shape. Do not edit it.

Create `packages/render/src/shader-pmrem-tsl.ts`, `packages/render/tests/shader-pmrem-tsl.test.ts`, `tests/browser/fixtures/shader-pmrem-tsl-page.mjs`, `shader-pmrem-tsl-expected.mjs`, `shader-pmrem-tsl-check.ts`, `tests/browser/shader-pmrem-tsl.spec.ts`, and `tests/browser/webgpu/shader-pmrem-tsl.spec.ts`.

Signatures. `import { PMREMGenerator } from "three/tsl"` is `src/renderers/common/extras/PMREMGenerator.js`, `constructor(renderer)`. `fromScene(scene, sigma = 0, near = 0.1, far = 100, options = {})`. Call `await renderer.init()` before `fromScene`. The `three` entry is a different class, `src/extras/PMREMGenerator.js`. Importing that class does not credit this name. Assert `PMREMGenerator` from `three/tsl` is not the same function as `PMREMGenerator` from `three`.

Scene: a closed box, emissive red `(1, 0, 0)`, camera inside, sigma 0. Sample mip 0 at an off-center texel of one face, and one higher lod at that same texel. The two mip texels are different. CPU file: mip 0 at roughness 0 is the unfiltered capture, so that texel is `(1, 0, 0, 1)` within 3 half-float ulps per channel against fourJS and r187. The higher lod is fourJS versus r187 at the same texel, not an independent one-direction GGX. `_getGGXMaterial` calls `ggxConvolution`, which samples the cubemap; copying that function is not a CPU oracle. Do not replace mip 0 with "approximately red". If the TSL class throws on `WebGLRenderer`, assert that error in the WebGL2 spec, do not substitute the `three` class, and state the rejection in the ledger. WebGPU still does the texel comparison. This WebGL path was not executed while planning.

**Challenger targets (#1398d):**

1. Importing `PMREMGenerator` from `three` and listing the `three/tsl` spelling in the ledger.
2. A constant red quad with no roughness mip. Mip 0 and the next mip must differ.
3. `fromScene` called before `renderer.init()`. r187 throws.
4. `fromScene` argument order `(sigma, scene)`.
5. Averaging a whole face. Sample the declared texel.
6. Treating `ggxConvolution` as a CPU formula of one direction times red. The higher lod is a cubemap filter.

**#1398c — host renderer utilities. Expected ledger delta: +5 outside.**

Credit only `BlendMode`, `ChainMap`, `Color4`, `InspectorBase`, `RendererUtils`. Flight 3b slot D. No GPU fixture. These values are visible on the CPU.

Template: merged PR #1419 (`packages/materials/tests/shader-constructors.test.ts`) for the host assertion style. The code lives in render, not materials. Branch `cursor/parity-1398c-renderer-host` from `main`.

Create `packages/render/src/renderer-common-host.ts`, append exports from `packages/render/src/index.ts`, and `packages/render/tests/renderer-common-host.test.ts`. The test imports `BlendMode`, `ChainMap`, `Color4`, `InspectorBase`, and `RendererUtils` from `three/tsl`. `NormalBlending`, `AdditiveBlending`, `SrcAlphaFactor`, `OneMinusSrcAlphaFactor`, and `AddEquation` are not on `three/tsl`. Import those constants from `three`.

Signatures in `src/renderers/common/`:

- `class BlendMode` `constructor(blending = NormalBlending)`. The constructor assigns `.blending` and then always sets `.blendSrc` to `SrcAlphaFactor`, `.blendDst` to `OneMinusSrcAlphaFactor`, and `.blendEquation` to `AddEquation` (those numeric constants come from `three`, not `three/tsl`). Passing `AdditiveBlending` from `three` changes `.blending` only. There is no factor switch in the constructor. This is the class, not `blendBurn`.
- `class ChainMap` `constructor()`. Methods `get(keys)`, `set(keys, value)`, `delete(keys)`. Keys are objects. The maps are `WeakMap`s. String or number keys throw `TypeError`.
- `class Color4` `constructor(r, g, b, a = 1)` extends `Color`. Alpha default is 1.
- `class InspectorBase` `constructor()`. `getRenderer()` is null until `setRenderer`. `begin()` sets `isRunning` true. `finish()` sets `isRunning` false. They are not no-ops. The file comment says the inspector is for `WebGPURenderer`. The constructor itself does not touch a device. Host test only.
- `RendererUtils` is the frozen module namespace on `three/tsl` (`Object.isFrozen(RendererUtils)` is true), not nine extra credits. Compare these functions, each one, against the r187 function on a stub renderer and a stub scene (no browser): `saveRendererState(renderer, state = {})`, `resetRendererState(renderer, state)`, `restoreRendererState(renderer, state)`, `saveSceneState(scene, state = {})`, `resetSceneState(scene, state)`, `restoreSceneState(scene, state)`, `saveRendererAndSceneState(renderer, scene, state = {})`, `resetRendererAndSceneState(renderer, scene, state)`, `restoreRendererAndSceneState(renderer, scene, state)`. `resetRendererState` also nulls MRT and the render-object function, sets the clear color to `0x000000`, clear alpha to 1, `autoClear` / `autoClearColor` / `autoClearDepth` / `autoClearStencil` to true, and `opaque` / `transparent` to true, and returns the saved state. `saveSceneState` stores `background`, `backgroundNode`, and `overrideMaterial`.

CPU: `new Color4(0.2, 0.4, 0.6, 0.8)` stores those four components. `new Color4(0.2, 0.4, 0.6)` stores alpha 1. `const keyA = {}; const keyB = {};` then `new ChainMap().set([keyA, keyB], 7)` returns 7 from `get([keyA, keyB])` and undefined from `get([keyB, keyA])`. `new BlendMode(NormalBlending).blending` equals `NormalBlending` from `three`, and `.blendSrc` equals `SrcAlphaFactor` from `three`. `new InspectorBase().getRenderer()` is null and `isRunning` is false; after `begin()` `isRunning` is true; after `setRenderer(marker)` `getRenderer()` is `marker`.

Ledger rows name `packages/render/tests/renderer-common-host.test.ts` and say host-only. The evidence file contains each export name as text.

**Challenger targets (#1398c):**

1. Importing `AdditiveBlending` from `three/tsl` (it is undefined) or asserting that `AdditiveBlending` changes `blendSrc`. The constructor does not.
2. `ChainMap` keys that are strings, or `get` with the keys reversed. String keys throw. Reversed object keys must miss.
3. `Color4` alpha left at 0 when the fourth argument is omitted.
4. A GPU readback of `RendererUtils`. This packet must not add one.
5. Crediting `saveRendererState` as its own `three/tsl` name. The binding is `RendererUtils`.
6. Crediting `blendBurn` again.

**#1398b — storage attributes. Expected ledger delta: +2 outside.** Flight 3c slot A. Not refreshed in this planning pass. Credit only `StorageBufferAttribute` and `StorageInstancedBufferAttribute`, both `constructor(count, itemSize, typeClass = Float32Array)` in `src/renderers/common/`. The first argument may be a typed array, in which case `itemSize` still follows it and the array is the buffer. Round-trip a float buffer and an int buffer on WebGPU against r187. Files: `packages/geometry` and the WebGPU renderer. Do not edit the #1397 or #1398a fixtures. Argument order is count, itemSize, typeClass.

### #1399 — Material, PMREM, range, reference leftovers (M)

**Names:** `NodeMaterial`, `NodeMaterialObserver`, `PMREMNode`, `pmremTexture`,
`RangeNode`, `range`, `reference$1`, `Three_TSL`.

**Files:** `packages/materials/src/node-material.ts`; PMREM under
`packages/render`; package test that `Three_TSL` is the same object as
`three/webgpu.TSL`; `reference$1` vs already-inventoried `reference`. **Depends
on:** #1398d merged (flight 3c). **Split:** observer + range vs PMREM if the
PMREM helpers still conflict with #1398d’s diff.

**Steps**

1. Start only after #1398d is on `main`. Copy the PMREM sample row from 1398d into a new fixture rather than editing 1398d's files. Package test for `Three_TSL`.
2. Signatures:
   - `class NodeMaterial` `constructor()` in `src/materials/nodes/NodeMaterial.js`
   - `class NodeMaterialObserver` `constructor(builder)` in `manager/NodeMaterialObserver.js`
   - `class PMREMNode` `constructor(value, uvNode = null, levelNode = null)`
   - `pmremTexture` is `nodeProxy(PMREMNode).setParameterLength(1, 3)` so value, optional uv, optional level
   - `class RangeNode` `constructor(minNode = float(), maxNode = float())`
   - `range` is `nodeProxy(RangeNode).setParameterLength(2)` so `(min, max)`
   - In `node_modules/three/build/three.tsl.js`, `reference$1 = (name, type, object) => new ReferenceBaseNode(name, type, object)`. The ordinary `reference` constructs `ReferenceNode`. Compare both. Do not treat them as one credit.
   - `Three_TSL` is the frozen namespace object. `import * as Three_TSL from "three/tsl"` is not the test. The test is `three/tsl`'s exported `Three_TSL` equals `three/webgpu`'s `TSL` object (`===`).
3. CPU: `range(0.25, 0.75)` on an instanced mesh stays inside [0.25, 0.75] for every instance and is not a single repeated value. `reference$1("roughness", "float", material)` reads back the material's roughness (0.3) and updates when you set 0.6. `NodeMaterialObserver` reports the same changed uniform names as r187 after one uniform write.
4. Traps: `reference$1` argument order is name, type, object. `range` is min then max. `pmremTexture` level is the third argument. This packet must not run beside #1398d.

### #1383 — Three Object JSON type matrix (M)

**Files:** `packages/fourjs/src/three-object.ts`, `three-scene-writer.ts`,
`packages/fourjs/tests/three-scene-*.test.mjs`, `docs/guides/three-loader-modules.md`.

**Approach:** Pick object types still unmarked in the loader guide; serialize in
r187, reload in fourJS and r187, compare fields/playback. **Depends on:** none
required. **Blocks:** #1402. **Split:** one type family per PR; last closes.

**Steps**

1. Copy an existing round trip in `packages/fourjs/tests/three-scene-writing.test.mjs`. Files: `packages/fourjs/src/three-object.ts`, `three-scene-writer.ts`, `docs/guides/three-loader-modules.md`. One object-type family per PR. The last PR says `Closes #1383`. This blocks #1402 and #1408.
2. Pick types the loader guide still marks open. Serialize with r187 `Object3D.toJSON`, parse with fourJS and with r187 `ObjectLoader`, and compare the fields. There is no TSL export. Use the r187 class `toJSON` that the type actually implements (read that class in `node_modules/three/src`).
3. CPU: for a perspective camera, compare fov, aspect, near, far, zoom, film offset, and the 16 local matrix elements. For a light, compare color, intensity, and decay. For a mesh with a morph, compare weights and dictionary keys.
4. Traps: do not mark a type compared when only the uuid survived. Shared geometry must stay one object after reload. Update the loader guide row in the same PR.

### #1384 — Physical MaterialX sampled arithmetic (M)

**Files:** new `tests/browser/fixtures/materialx-physical-sampled-page.mjs`
(do not pile onto `materialx-sampled-swatch.ts` if Wave 4 peers exist);
`docs/guides/materialx-shader-functions.md`. Do not re-credit the 49 `mx_*`
names. **Depends on:** none. **Split:** no.

**Steps**

1. Copy `tests/browser/fixtures/materialx-sampled-swatch.ts` into a new file `tests/browser/fixtures/materialx-physical-sampled-page.mjs` and both specs. Do not edit the swatch file if another Wave 4 PR is open. Do not add the 49 `mx_*` names to the ledger again.
2. There is no new r187 export. The reference is r187's physical MaterialX surface sampling the same images the existing swatch uses, with roughness and metalness factors from textures.
3. CPU: roughness texel 0.5 times factor 0.5 is 0.25. Metalness texel 1 times factor 0.75 is 0.75. The lit RGBA comes from the same direct-lighting formula the physical fixture already uses at those two numbers. Compare fourJS, r187, and that formula on WebGL2 and WebGPU.
4. Traps: re-listing `mx_add` in the new ledger section double-counts and fails `check-parity-score`. A constant magenta quad is not sampled arithmetic.

### #1385 — Offline GLSL helper output parameters (M)

**Files:** `tools/transpile-glsl.mjs`, related materials IR, `docs/guides/custom-shaders.md`,
prefer a new `offline-glsl-outparam-check.ts` (do not edit
`offline-tsl-check.ts` or `shader-code-portion-page.mjs`). Unbounded loops
stay out of scope. **Do not touch `.github/workflows`.** Scheduled in flight
3c, after #1395. **Depends on:** #1395 merged.

**Steps**

1. Start only after #1395 is on `main`. Copy the offline emission comparison in `tests/browser/fixtures/offline-tsl-check.ts` into a new file `tests/browser/fixtures/offline-glsl-outparam-check.ts`. Do not edit `offline-tsl-check.ts`, `shader-code-portion-page.mjs`, or `.github/workflows`.
2. Change `tools/transpile-glsl.mjs` so a GLSL function output parameter is a written output of the graph. There is no r187 TSL export named for this packet. The reference is the r187 GLSL transpiler output on the same snippet, imported and drawn the way `offline-tsl-check.ts` already draws emitted TSL.
3. CPU: `void f(out float x) { x = 0.25; }` then `f(y)` yields y = 0.25. A second parameter `inout float z` starting at 0.5 and incremented by 0.25 yields 0.75. Draw both as vec4 lanes.
4. Traps: unbounded loops stay out of scope. An `out` that is never read back is not a comparison. Do not claim a new `three/tsl` name in `parity-score.json` for this packet.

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

**Steps**

1. Read the owner comment on issue #1386. glTF import (`packages/assets/src/gltf.ts`) and GLB export (`packages/geometry/src/glb-export.ts`) already handle morph `TANGENT`. Do not reopen that work. The open file is `packages/fourjs/src/usdz-blend-shapes.ts`, which throws `RangeError("USD blend shapes cannot encode tangent offsets.")`.
2. Read the USD blend-shape writer in r187 (search `node_modules/three/examples/jsm/exporters` and `addons` for blend shape / USDZ). If the pinned r187 writer has no tangent offset stream, do not invent one. Document the non-goal in `TODO.md` and `docs/R187-PARITY-STATUS.md` and add a test that the throw remains for tangent offsets while positions still round-trip.
3. If r187 does write tangent offsets, encode the same deltas and compare every tangent frame after import on both sides. CPU expected value is the authored base tangent plus the morph delta times the weight.
4. Traps: a passing position morph is not tangent credit. Do not change glTF tangent tests in this PR unless a shared helper forces it.

### #1387 — Transparent shadow masks (L)

**Files:** `packages/render/src/render-list.ts` (`castShadow`), shadow map
shaders in `packages/render-webgl` and `packages/render-webgpu`,
`packages/scene/src/light.ts` staging comments, new shadow-cutout fixture.

**Approach:** Alpha-cutout / sprite casters write coverage into the shadow map.
Compare vs r187: cutout caster vs opaque control. **Blocks:** #1388. **Split:**
WebGL2 encoding then WebGPU if >800.

**Steps**

1. Copy a shadow fixture that already draws a caster and a receiver. Create a new `shadow-cutout-page` fixture and both specs. Files: `packages/render/src/render-list.ts` (`castShadow`), shadow map shaders in `packages/render-webgl` and `packages/render-webgpu`, comments in `packages/scene/src/light.ts`. This blocks #1388. Split WebGL2 encoding and WebGPU if the diff would pass 800 lines. The last PR closes the issue.
2. r187 reference is a material with `alphaTest` (or a node equivalent) casting a shadow. Read `src/materials/Material.js` shadow side and the shadow chunk r187 selects when `alphaTest` is set. Compare a cutout caster against an opaque control of the same silhouette.
3. CPU: a caster texel with alpha 0.1 and `alphaTest` 0.5 does not darken the receiver. A texel with alpha 0.9 does. The opaque control darkens the full silhouette.
4. Traps: writing depth for every fragment, including transparent ones, fails the cutout case. Do not start #1388 in the same PR.

### #1388 — Contact shadows (L)

**Depends on:** #1387 merged (same pass stack).

**Files:** new pass next to SSAO/GTAO under `packages/render/src/`; backend
wiring; new fixture; `docs/R187-POSTPROCESSING.md`. Pin the r187 example module
name from `three@0.187.0`. **Split:** CPU/algorithm vs GPU backends.

**Steps**

1. Start only after #1387 is on `main`. Add a pass next to the existing SSAO/GTAO passes under `packages/render/src/`. New fixture and both specs. Update `docs/R187-POSTPROCESSING.md`.
2. The issue text says to use the pinned `three@0.187.0` contact-shadow module name. Searched `node_modules/three` 0.187.0, including `examples/jsm/postprocessing` (30 files). There is no `ContactShadow` export or filename. Do not invent `ContactShadowsNode`. The postprocessing files that do exist and are related are `SSAOPass.js` and `GTAOPass.js`. In the PR, quote the search and either (a) compare against the r187 example file you actually find on this install, or (b) stop and document the absence rather than shipping a lookalike under a made-up r187 name.
3. If you implement the screen-space contact darkening described in the issue, the CPU value for a test scene is: a red box on a white ground darkens the ground only inside the contact radius and leaves a far texel white. Compare that pattern to whatever r187 module you cited.
4. Traps: calling SSAO a contact-shadow credit is wrong. Do not close the issue with a renamed SSAO pass.

### #1389 — Inspector program counts and buffer/texture bytes (M)

Owner comment: #1368 already merged; branch from current main. Scope unchanged.

**Files:** `packages/diagnostics`;
`tests/browser/fixtures/inspector-backend-memory-page.mjs`;
`docs/guides/three-inspector.md`. **Not** driver residency, physical GPU, or
automatic pass breakdowns (#1414). Compare reported counts with independently
summed native resources. **Depends on:** none.

**Steps**

1. Copy the counting style of `tests/browser/fixtures/inspector-backend-memory-page.mjs`. Extend that fixture. This issue owns it in this sprint. Update `packages/diagnostics` and `docs/guides/three-inspector.md`.
2. There is no single r187 function that returns "program count". Compare fourJS inspector numbers to a sum you compute by walking the same scene: one program per compiled material variant you created, buffer bytes equal to `byteLength` of each uploaded buffer, texture bytes equal to width × height × bytes per pixel × sample count, including an MSAA resolve when the target has one. Do the same walk against the r187 renderer info where r187 exposes `renderer.info.programs`, `renderer.info.memory.geometries`, and `renderer.info.memory.textures`.
3. CPU: create 2 programs, 1 geometry of known byte length, and 1 4×4 RGBA8 texture (64 bytes, or 256 if you count RGBA8 incorrectly — assert the real byte size). The inspector reports those integers. Change one texture to 8×8 and assert the new total.
4. Traps: driver residency, physical GPU totals, and automatic pass breakdowns belong to #1414. Do not report them as done. A test that only checks `expect.any(Number)` does not count.

### #1402 — Field-complete Three texture JSON writer (M)

**Depends on:** #1383 (shared writer).

**Files:** `packages/fourjs/src/three-texture.ts`, `three-scene-writer.ts`,
`docs/R187-TEXTURES.md`. Compare every `Texture.toJSON` field listed in the
issue. Document intentional gaps. **Split:** image/source refs vs sampler fields.

**Steps**

1. Start after #1383 is on `main` (shared `three-scene-writer.ts`). Copy `packages/fourjs/tests/three-scene-writing.test.mjs`. Files: `packages/fourjs/src/three-texture.ts`, `three-scene-writer.ts`, `docs/R187-TEXTURES.md`.
2. r187 `Texture.toJSON(meta)` in `src/textures/Texture.js` writes: `metadata` (`version` 4.7, `type` `"Texture"`, `generator` `"Texture.toJSON"`), `uuid`, `name`, `image` (source uuid), `mapping`, `channel`, `repeat`, `offset`, `center`, `rotation`, `wrap` as `[wrapS, wrapT]`, `format`, `internalFormat`, `type`, `normalized`, `colorSpace`, `minFilter`, `magFilter`, `anisotropy`, `flipY`, `generateMipmaps`, `mipmapsAutoUpdate`, `premultiplyAlpha`, `unpackAlignment`, and `userData` when non-empty. A root call uses `meta === undefined || typeof meta === "string"`.
3. CPU: construct one texture, call fourJS's writer and r187 `toJSON`, and deep-compare those fields. Image bytes compare by the embedded source uuid resolving to the same pixels.
4. Traps: skipping `internalFormat`, `normalized`, or `mipmapsAutoUpdate` fails the issue's field list. Document a field you intentionally omit in `docs/R187-TEXTURES.md` in the same PR. Do not drop sampler fields to make the test pass.

### #1403 — Node-material customization (L — two PRs)

**1403a (flight 4c):** `PointsNodeMaterial` / `SpriteNodeMaterial` `positionNode`,
`scaleNode`, `colorNode`, `opacityNode`.
**1403b (flight 4d, after 1403a is on `main`):** `Line2NodeMaterial` overrides.

**Files:** `packages/materials` point/sprite materials in 1403a and line
materials in 1403b; new fixtures (do not edit existing line2 pages, and do not
edit the other child’s fixture). **Depends on:** flight 4b. Last PR closes.

**Steps**

1. Two PRs. 1403a (points and sprites) lands before 1403b (wide lines). Do not edit the other child's fixture. Do not edit existing `line2` pages. Last PR says `Closes #1403`.
2. r187 classes in `node_modules/three/src/materials/nodes/`. Each constructor is `constructor(parameters)`. `positionNode` and `scaleNode` are fields on `SpriteNodeMaterial` (and `PointsNodeMaterial` extends it). `colorNode` and `opacityNode` are fields on `NodeMaterial`. `Line2NodeMaterial` uses `colorNode` (its `lineColorNode` setter is deprecated and writes `colorNode`).
   - `PointsNodeMaterial` and `SpriteNodeMaterial` for 1403a
   - `Line2NodeMaterial` for 1403b
     Assign each node override a constant or a simple function of `position`, draw, and read back.
3. CPU: `positionNode = position + vec3(0.25, 0, 0)` moves the point by 0.25 on X. `scaleNode = 2` doubles the sprite size in pixels versus scale 1. `colorNode = vec3(0.2, 0.4, 0.6)` is that color. `opacityNode = 0.5` blends halfway with a known background. Compute the blend yourself.
4. Traps: setting the material `color` property is not the same as `colorNode`. A test that only checks the default material does not credit the overrides.

### #1404 — Volume node materials, arbitrary sampling graphs (M)

**Files:** volume material in `packages/materials`; fixture named from
`docs/R187-MATERIALS.md` Volume row — **new page** if that fixture is shared.
Compare custom `scatteringNode`, step count, boundaries vs r187 and an
independent raymarch. **Depends on:** 4b.

**Steps**

1. Read the Volume row in `docs/R187-MATERIALS.md`. The current fixture is `tests/browser/fixtures/scalar-volume-page.ts`. Create a new page `volume-sampling-graph-page.mjs` and both specs. Do not rewrite the scalar-volume page while another PR might be on it.
2. r187 `class VolumeNodeMaterial` is in `src/materials/nodes/VolumeNodeMaterial.js`. `constructor(parameters)`. The file sets `this.steps = 25` and `this.scatteringNode = null`. Compare fourJS to that class, including a non-null `scatteringNode` and a step count other than the default.
3. CPU: a ray through a box of constant density 0.5 with a known step count accumulates optical depth = density × step length × steps. The transmittance is `exp(-opticalDepth)`. Assert the center pixel against that number and against r187.
4. Traps: the existing scalar-volume fixture does not credit arbitrary `scatteringNode` graphs. A single opaque cube is not a volume march.

### #1405 — Decide GLSL / shader-chunk / dynamic-node-expression (M)

**Files:** new short decision record (`docs/rfcs/` if it is an ADR, else
`docs/R187-SHADER-COMPAT.md`); `docs/R187-MATERIALS.md`; `docs/COMPATIBILITY.md`;
boundary tests that rejected GLSL/chunks/dynamic expressions throw named
`FourError`s. fourJS typed graphs and closed IR (§96) make full GLSL
compatibility a likely **non-goal**; say so explicitly. **Depends on:** none.
Helpful before #1407.

**Steps**

1. Read `docs/R187-MATERIALS.md` and `docs/COMPATIBILITY.md`. Add a short decision record. Use `docs/rfcs/` when it is an ADR; otherwise add `docs/R187-SHADER-COMPAT.md`. fourJS typed graphs are the supported surface. Full GLSL shader-chunk and dynamic-node-expression compatibility is a non-goal unless you find an owner decision that says otherwise. Say that in the record.
2. There is no parity export to credit. Boundary tests in the package that parses materials must throw a `FourError` with a stable `code` when given a raw GLSL string, a `shader/chunk` include, or a dynamic node expression string. Assert `error.code` and `error` name.
3. CPU: none. The tests are rejection tests.
4. Traps: do not delete existing graph tests. Do not weaken §96. Do not add a `three/tsl` credit. This record is useful before #1407 but #1407 does not wait on it.

### #1406 — Constant-by-constant and legacy utility audit (M)

**Files:** generated table (test-checked) of `src/constants.js` and legacy
utils from `node tools/docs/three-parity-inventory.mjs --json`; value-equality
tests in `packages/core` / `packages/math` / `packages/materials`;
`docs/R187-PARITY-STATUS.md` core-directory row. **Depends on:** none. **Split:**
constants vs deprecated utils.

**Steps**

1. Run `node tools/docs/three-parity-inventory.mjs --json` and list every export of `node_modules/three/src/constants.js` plus the legacy helpers the inventory names. Add a generated table checked by a package test. Value-equality tests live in `packages/core`, `packages/math`, or `packages/materials`, matching where fourJS already stores that constant.
2. There is no single function signature. `src/constants.js` starts with `export const REVISION = "187"`. Compare each numeric export to the fourJS constant of the same meaning. Where fourJS uses a different name, the table must show both names and both numbers.
3. CPU: equality of numbers. `REVISION` is the string `187`. Wrapping constants such as `RepeatWrapping` must match the integer r187 assigns, which you read from `constants.js`, not from memory.
4. Traps: do not put these constants into `docs/parity-score.json`. That file is the `three/tsl` route only. A missing export in the table fails the test. Do not skip deprecated names; list them and say whether fourJS still accepts them.

### #1407 — `.four` binary package (§79, A-16) (L — three PRs)

**1407a:** format spec + version row in `docs/COMPATIBILITY.md`
(`tools/generate-compatibility.mjs`).
**1407b:** writer.
**1407c:** reader, truncated/corrupt rejection (§96), round-trips.

**Files:** `packages/fourjs/src/scene-serializers.ts`,
`packages/fourjs/src/manifest-catalog.ts`, `packages/serialization`. **Depends
on:** #1405 helpful, not required. Last PR closes.

**Steps**

1. Three PRs on `packages/serialization`, `packages/fourjs/src/scene-serializers.ts`, and `manifest-catalog.ts`. 1407a is the format spec and a version row in `docs/COMPATIBILITY.md` via `tools/generate-compatibility.mjs`. 1407b is the writer. 1407c is the reader, truncated and corrupt rejection (§96), and round trips. The last PR closes #1407. #1405 helps but is not required.
2. There is no r187 export. The spec is fourJS §79. Read `docs/SPECIFICATION.md` section 79 and Appendix A-16 before writing bytes. Version the format independently of package semver.
3. CPU: write a scene with one node, one transform, and one mesh. Read it back. Positions match exactly. A file truncated in the middle throws `FourError` and does not return a partial scene. A length prefix larger than the remaining bytes throws. The same bytes round-trip twice to the same bytes.
4. Traps: do not execute code from the file. Do not add a JSON field and call it the binary format. Update the compatibility generator so `bun run check-compat` stays green.

### #1408 — Additional loader/exporter fixtures (L — n PRs)

Distinct from #1383 and #1386. Each PR moves **one** least-covered family in
`docs/guides/three-loader-modules.md` / `docs/R187-EXPORTERS.md` from scoped to
compared (material extension, animation clip, external resource, or
write-then-read). **Depends on:** #1383 merged (shared `docs/guides/three-loader-modules.md` and
`three-scene-writer.ts`). Last remaining family PR
closes the issue, or leave the issue open until the TODO bullet is honestly
done — do not close after a single family if the bullet still lists work.

**Steps**

1. Start after #1383 is on `main`. Each PR moves one family in `docs/guides/three-loader-modules.md` or `docs/R187-EXPORTERS.md` from scoped to compared. Do not close #1408 after a single family if the TODO bullet still lists other families.
2. Pick the least-covered family still marked partial. Read the r187 loader or exporter class in `node_modules/three/examples/jsm/loaders` or `exporters` and compare the fields that class actually writes. One of: material extension, animation clip, external resource, or write-then-read.
3. CPU: for an animation clip, compare duration, track count, and interpolated values at t = 0 and t = duration / 2. For an external resource, compare the decoded byte length and the first and last pixels.
4. Traps: a loader that returns a non-null object is not a comparison. Do not edit `usdz-blend-shapes.ts` (that is #1386) or the texture JSON writer beyond what #1402 owns.

### #1409 — Shader add-on per-uniform pixel comparisons (L — n PRs)

`docs/R187-SHADER-ADDONS.md`: Native ≠ per-uniform r187 pixels. Batch by
module family (film, blur, color, etc.). New fixtures; do not expand
`dot-film-page.ts` while another add-on PR is open. **Depends on:** none.

**Steps**

1. Read `docs/R187-SHADER-ADDONS.md`. Each PR covers one module family (film, blur, color, and so on). Create a new fixture per family. Do not edit `dot-film-page.ts` while another add-on PR is open. The last family PR closes the issue only when the ledger no longer lists that family as missing per-uniform pixels.
2. For each uniform in the r187 shader file under `examples/jsm/shaders/` or the add-on module the ledger names, set two different values and read a pixel. Example shape: `FilmShader` uniforms `nIntensity`, `sIntensity`, `sCount`, `grayscale` — read the actual uniform names from the file before writing the test.
3. CPU: evaluate the shader's formula at those two uniform values for one known input color. Film grain that depends on time must use a seeded time you pass in, not `Date.now()`.
4. Traps: one screenshot of the default uniforms does not cover the family. Do not credit a module whose test only checks that the page loaded.

### #1410 — Multi-channel SDF text and font rasterization (L — two PRs)

#1372 shipped `createSdfGlyphAtlas` in `packages/text/src/sdf-atlas.ts` and
`packages/fourjs/src/sdf-text-material.ts` with
`tests/browser/fixtures/sdf-text-page.mjs`.

**1410a:** MSDF atlas + median-of-three shader next to those files;
extend `sdf-text-check.ts` / new MSDF spec; sharp corners.
**1410b:** bounded TrueType/CFF → distance field from
`packages/text/src/opentype.ts` so callers need not supply a field.

**Docs:** `packages/text/README.md`, `docs/AUDIT-120.md`. Last PR closes.

**Steps**

1. Two PRs on the files #1372 already added: `packages/text/src/sdf-atlas.ts` and `packages/fourjs/src/sdf-text-material.ts`, with `tests/browser/fixtures/sdf-text-page.mjs`. 1410a is an MSDF atlas and a median-of-three shader. 1410b is a bounded TrueType/CFF decode in `packages/text/src/opentype.ts` so the caller does not have to supply a distance field. Update `packages/text/README.md`. Update `docs/AUDIT-120.md` only in the last PR, which says `Closes #1410`.
2. There is no r187 text SDF export to credit. The comparison is the atlas and the shader against a CPU median of three distance channels.
3. CPU: for a texel whose three channel distances are 0.2, 0.8, and 0.5, the median is 0.5. A sharp corner (a right angle in the glyph outline) stays a corner in the rendered coverage, which you check with a small browser paint of a known glyph.
4. Traps: a single-channel SDF test does not credit MSDF. Do not start #1411 until #1410 is on `main`.

### #1411 — Text layout: bidi, fallback, spans, path (L — four PRs)

**Depends on:** #1410 merged (flight 4e). Do not run beside #1410.

Files: `packages/text/src/text-layout.ts`, `shaping.ts`,
`packages/text/src/harfbuzz/`, `packages/text/tests/`. One PR each:
mixed-direction paragraphs; ordered font
fallback; rich spans; text on a path. Arabic/Latin fixtures. Update
`docs/AUDIT-120.md` only when all four land; last PR closes.

**Steps**

1. Start only after #1410 is on `main`. Four PRs, one each: mixed-direction paragraphs; ordered font fallback; rich spans; text on a path. Files: `packages/text/src/text-layout.ts`, `shaping.ts`, `packages/text/src/harfbuzz/`, and `packages/text/tests/`. Arabic and Latin fixtures. Update `docs/AUDIT-120.md` only when all four have landed. The last PR closes #1411.
2. There is no r187 export. The reference is the Unicode bidirectional algorithm for the paragraph tests and the font files you commit under the test fixtures. Read `text-layout.ts` before adding a second layout entry point.
3. CPU: an Arabic word followed by a Latin word reorders into the visual order the bidi algorithm specifies. Fallback uses the second font only for code points missing from the first. A span with a different size changes only that span's advances. Text on a path places each glyph's origin at the path distance equal to the accumulated advance.
4. Traps: shaping only Latin does not close the issue. Do not edit `sdf-atlas.ts` in these PRs unless a compile break forces a one-line import.

### #1412 — Named layers → collision + post-processing (M)

**Files:** `packages/scene/src/layers.ts`, `packages/physics/src/collider.ts`,
`packages/physics-rapier` 16-bit packing (`conversions2d.ts`), post-process
inclusion in `packages/render`. Tests like `tests/integration/scene-layers.test.ts`.
Document and test Rapier layers above 15. **Depends on:** none. **Split:**
physics vs post-process.

**Steps**

1. Files: `packages/scene/src/layers.ts`, `packages/physics/src/collider.ts`, `packages/physics-rapier` 16-bit packing (`conversions2d.ts`), and post-process inclusion in `packages/render`. Add tests beside `tests/integration/scene-layers.test.ts`. Split physics and post-process if needed. The last PR closes the issue.
2. There is no r187 TSL name. The scene layer mask is fourJS's named layers. Rapier group bits are what the collider writes. Read `conversions2d.ts` for the current packing before widening it.
3. CPU: a layer named in the scene maps to a stable bit. Two bodies on different bits do not collide. Two bodies on the same bit do. A bit above 15 is preserved in the 16-bit mask and documented. A post-process pass included for layer A does not run on an object that is only on layer B.
4. Traps: silently truncating to 15 bits fails the issue. A test that only checks the layer name string does not prove collision filtering.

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

**Steps**

1. Four PRs. Files: `packages/geometry/src/path.ts` and `tessellation.ts`. 1413a: `Path` offset returns a path, with joins and caps from §58. 1413b: crossing and touching contours and both fill rules. 1413c: antialias fringe plus `ShapeMaterial` coverage. 1413d: rebuild one segment without rebuilding the whole mesh. Each PR adds package tests and a new browser spec patterned on `tests/browser/shape-paint.spec.ts`. Do not edit the shared shape-paint spec while another geometry PR is open. The last PR updates `docs/AUDIT-120.md` and closes #1413.
2. There is no r187 export required. The reference is the path math in §51 and §52 of `docs/SPECIFICATION.md`. Where you compare to three.js `ShapeUtils` or `Shape`, read that class in `node_modules/three/src/extras/` and cite the method you called.
3. CPU: offset of a unit square by 0.5 is a square of side 2 centered on the same center, for miter joins. A self-crossing bowtie fills differently under nonzero and even-odd. Fringe coverage on a horizontal edge is 0.5 at the exact boundary pixel. Rebuilding segment 2 does not change the vertices of segment 0.
4. Traps: returning a tessellated mesh from the offset API fails 1413a, which asks for a path. Do not close the issue from 1413a.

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
