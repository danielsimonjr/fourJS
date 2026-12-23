# ~~three.js r187 parity sprint plan~~

> **Archived 2026-12-14.** The first sprint ended with [the roadmap update](https://github.com/danielsimonjr/fourJS/pull/1547). The [live tracker](../../TODO.md#threejs-functional-parity) links Phase 2 and separates owner device checks.
> The original instructions below are historical. `three` is no longer a dependency, and
> [53d5c7b](https://github.com/danielsimonjr/fourJS/commit/53d5c7b42cff978994f8d763bad9331b85f93bf0) is the last revision whose tests imported it. The inventory commands below read a
> [recorded r187 surface](../../tools/docs/r187-surface.json).

> **For agentic workers:** implement one GitHub issue per PR. Use this file as the
> queue of record for wave 4. [#1373](https://github.com/danielsimonjr/fourJS/issues/1373)
> is **closed** and must not appear in a `Closes` line. File the remainder
> tracking issue from the template in this plan, then use that number.
> Do not write product code from this planning PR.
>
> Open packets below have a **Steps** list. Follow
> [PARITY-BUILDER-GUIDE.md](PARITY-BUILDER-GUIDE.md) before writing code. Copy a
> merged pull request named in the packet. Do not invent r187 signatures.

**Status 2026-12-04 (supersedes the 807 baseline below):** `main` is
`aa1c1e209`. `docs/parity-score.json` is **815/819** (526 inventory + 289
outside). The only uncredited `three/tsl` names are `glsl`, `glslFn`, `wgsl`,
and `wgslFn`. They stay **documented-unverifiable**. Do not plan a ledger row
for them. Merged the same day: #1478, #1479, #1480, #1481, #1482, #1483
(#1402a), #1484 (#1409d-b, `Part of #1409`), #1485 (`Closes #1428`). **#1402b
is in progress on its own branch. Do not plan it.** The paragraphs under this
status that still say 807/819 or list twelve uncredited names are the record of
how those packets were scoped. Do not reopen them.

**Goal:** Close the in-scope r187 gaps: named behavioral credit for the remaining
`three/tsl` bindings (819 tracked names; `docs/parity-score.json` on `main` at
`caf56447f` is **807/819** = 526 inventory + 281 outside) plus the
documentation and capability gaps in `TODO.md`, `docs/R187-*.md`, and
`docs/COMPATIBILITY.md`. `ToonOutlinePassNode` and `toonOutlinePass` are already
in that 807, with `PassNode`, `pass`, `passTexture`, and `depthPass`. Twelve
tracked names remain uncredited. Why they are still out of
`docs/parity-score.json` is below. **remainder-a** and **remainder-b** share
one tracking issue (template in this plan; file it, then substitute the
number). **`renderOutput` is owned by existing [#1428](https://github.com/danielsimonjr/fourJS/issues/1428)**
and is credited only after that DPR-2 comparison is non-black.

**Architecture:** Native fourJS APIs stay the application surface. r187 TSL names
are compared through dual-backend Chromium readbacks (WebGL2 and WebGPU,
SwiftShader) plus an independent CPU expected value. Credit a name only when a
test asserts that three-way agreement. Static imports in fixtures are not credit.

**Tech stack:** Bun workspace, Vitest, Playwright Chromium projects `chromium` and
`webgpu`, pinned `three@0.187.0` from `packages/math`, inventory CLIs in
`tools/docs/`.

**Baseline:** fourJS `main` at `caf56447f` (2026-12-03), score 807/819. Waves 1
through 3c are merged (#1380, #1382, #1385, #1389, #1394, #1395, #1397, #1398,
#1399, and the earlier display packets). Dependencies that used to say
“Wave 3” are satisfied. Constraints in older issue bodies that say “do not edit
files of #1368–#1372” no longer apply; those PRs are on main. The twelve
uncredited `three/tsl` names, checked by diffing `Object.keys` of
`three@0.187.0` `build/three.tsl.js` against `docs/parity-score.json`, are
`Fn`, `frontFacing`, `glsl`, `glslFn`, `renderOutput`, `screenCoordinate`,
`screenSize`, `screenUV`, `time`, `viewport`, `wgsl`, and `wgslFn`.

Why each is still uncredited (implementation is not the same as a ledger
row):

| Name                                                     | Already on main                                                                                                                                                                                | Why the JSON row is missing                                                                                                                                                                                                                                                                              | Packet                                                  |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `frontFacing`                                            | `FrontFacingNode` credited (#1377). Fixtures import `frontFacing`. Native `builder.builtin("frontFacing")`.                                                                                    | Factory never entered `parity-score.json`. Import is not credit.                                                                                                                                                                                                                                         | remainder-a                                             |
| `screenCoordinate`, `screenSize`, `screenUV`, `viewport` | `ScreenNode`, `screenDPR`, `viewportCoordinate`, `viewportSize`, `viewportUV` credited (#1379 / PR #1424). Native `builder.screenCoordinate()` / `screenSize()` / `screenUV()` / `viewport()`. | Those four factory/scope names were never added to the score. Changelog text that listed `screenUV` as shipped named the helper, not the JSON key.                                                                                                                                                       | remainder-a                                             |
| `renderOutput`                                           | `RenderOutputNode` credited at DPR 1. Native `shaderRenderOutput`.                                                                                                                             | Factory is absent from the JSON. [#1428](https://github.com/danielsimonjr/fourJS/issues/1428) records the class going black at pixel ratio 2. Do not credit the factory while that defect is open.                                                                                                       | **#1428** (not remainder-a)                             |
| `time`                                                   | `deltaTime`, `frameId`, `RTTNode` credited (#1394a / PR #1440). `ShaderFrameClock.time` exists.                                                                                                | No `shaderTime` graph helper and no score row. `deltaTime` / `frameId` must not be added again.                                                                                                                                                                                                          | remainder-b                                             |
| `Fn`                                                     | `shaderFn` stack helper exists. `If` / `Switch` / `Stack` are credited.                                                                                                                        | The r187 `Fn` factory was never compared as a named `three/tsl` export.                                                                                                                                                                                                                                  | remainder-b                                             |
| `glsl`, `glslFn`, `wgsl`, `wgslFn`                       | `code` / `CodeNode` / `FunctionNode` compile a **closed arithmetic subset** at authoring time (`shader-code-nodes.ts`). Offline `tools/transpile-glsl.mjs` is a developer tool.                | Not GPU injection of raw source. fourJS does **not** currently throw `UNTRUSTED_INPUT_REJECTED` from a TSL `glsl()` helper (that code is used for JSON, fonts, physics buffers, §89). §96 and RFC 0001 forbid source-string materials. **Documented-unverifiable.** Decision record is #1405 / RFC 0012. | remainder-b documents; #1405 owns the RFC and the throw |

**Out of scope:** [#1414](https://github.com/danielsimonjr/fourJS/issues/1414)
(owner-run hardware) and [#1415](https://github.com/danielsimonjr/fourJS/issues/1415)
(Phase 2: 1,332-name surface). Do not implement them in this sprint.

## Global constraints

- Branch `cursor/parity-<issue>-<slug>` (example: `cursor/parity-1374-viewport-depth`).
- The PR that finishes an issue contains `Closes #<issue>` as its own line.
  Every earlier sub-packet contains `Part of #<issue>` as its own line and
  does not contain `Closes`, `Fixes`, or `Resolves` anywhere in the body.
  GitHub auto-closes an issue when it sees those words next to the number.
  remainder-a and remainder-b each write `Part of #1464` until
  the other is on `main`; the PR that lands second writes
  `Closes #1464`. Do not write `Closes #1373`. #1428 writes
  `Closes #1428`.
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

| File                                                           | Owner in this sprint                                                |
| -------------------------------------------------------------- | ------------------------------------------------------------------- |
| `tests/browser/fixtures/shader-display-colors-page.mjs`        | Frozen after #1371. No concurrent edits.                            |
| `tests/browser/fixtures/shader-mat2-page.ts`                   | **#1378 only.**                                                     |
| `tests/browser/fixtures/shader-code-portion-page.mjs`          | Frozen. Unorm `glsl` / `wgsl` probe. #1395 does not edit it.        |
| `tests/browser/fixtures/texture-upload-check.ts`               | Frozen. Do not append new TSL cases.                                |
| `tests/browser/fixtures/cube-background-check.ts`              | Frozen.                                                             |
| `packages/materials/src/node-material-builder.ts`              | **#1391 only** among concurrent builders.                           |
| `.github/workflows/ci-work.yml`, `tools/ci/parity-ledgers.mjs` | **#1401 only.**                                                     |
| `tools/transpile-glsl.mjs`                                     | Frozen after #1385.                                                 |
| `docs/rfcs/0012-shader-source-compatibility.md`                | **#1405 only.**                                                     |
| `tests/browser/fixtures/shader-screen-bindings-page.mjs`       | **remainder-a only.**                                               |
| `tests/browser/fixtures/shader-code-wrappers-page.mjs`         | **remainder-b only.**                                               |
| `tests/browser/fixtures/shader-render-output-dpr-page.mjs`     | **#1428 only.**                                                     |
| `packages/fourjs/src/three-scene-writer.ts`                    | **one of #1383a–d, then #1402a/b after #1383d.** Never two at once. |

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

### Wave 4 — remaining TSL names, assets, shadows, doc gaps

Re-checked 2026-12-03 against `main` `caf56447f` (807/819) and `three@0.187.0`.
“Wave 3” dependencies are satisfied. At most four builders run at once inside
a flight. A later sub-packet branches from `main` after the earlier one has
merged. Do not stack.

**Flight 4a — first four (start now).** All from `main`. No exclusive-file
overlap. At most these four run together. Do not start a fifth 4a builder
until one of these has merged.

| Slot | Issue / packet | Size | Depends on | Exclusive / primary files                                                                                                                                                                                                                                                                              | Ledger                                                                                                                               | Closes vs Part of                                                            |
| ---- | -------------- | ---- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| A    | remainder-a    | M    | none       | `packages/materials/src/shader-screen-bindings.ts`; `tests/browser/fixtures/shader-screen-bindings-page.mjs` (and expected/check/specs). Do not edit `screen-coordinate-page.ts` or `shader-clip-distances-page.mjs`.                                                                                  | **+5**: `frontFacing`, `screenCoordinate`, `screenSize`, `screenUV`, `viewport`. Not `renderOutput`.                                 | `Part of #1464` unless remainder-b is already on `main`, then `Closes #1464` |
| B    | remainder-b    | M    | none       | `packages/materials/src/shader-code-wrappers.ts`; `tests/browser/fixtures/shader-code-wrappers-page.mjs` (and expected/check/specs); host test for `Fn`. Do not edit `shader-code-nodes.ts`, `shader-code-portion-page.mjs`, `shader-time-rtt.ts`, or `docs/rfcs/0012-shader-source-compatibility.md`. | **+2 credited** (`Fn`, `time`). `glsl`, `glslFn`, `wgsl`, `wgslFn` are **documented-unverifiable** (score unchanged for those four). | same last-merge `Closes` rule                                                |
| C    | #1405          | S    | none       | `docs/rfcs/0012-shader-source-compatibility.md`; `packages/materials/tests/shader-source-rejection.test.ts`. Ledger **0**.                                                                                                                                                                             | **0** (names stay out of `parity-score.json`)                                                                                        | `Closes #1405`                                                               |
| D    | #1457          | S    | none       | root `package.json` `lint` script and `tsconfig.base.json` paths.                                                                                                                                                                                                                                      | **0**                                                                                                                                | `Closes #1457`                                                               |

**Flight 4a rest (start from `main` when a first-four slot is free).** Do not
wait for every first-four PR. Do not run two packets that both edit
`three-scene-writer.ts`. #1383a–d are serial with each other. #1406b waits
for #1406a. #1402 stays in 4b until **#1383d** is on `main`.

| Slot | Issue                              | Size   | Depends on | Exclusive / primary files                                                                                                                                                             | Ledger |
| ---- | ---------------------------------- | ------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| E    | #1383a then #1383b, #1383c, #1383d | M each | none       | `three-object.ts`, `three-object-optics.ts`, `three-camera-writer.ts`, `three-light-writer.ts`, `three-scene-writer.ts`. One new test file per sub-packet. Only one of a–d at a time. | **0**  |
| F    | #1384                              | M      | none       | `tests/browser/fixtures/materialx-physical-sampled-page.mjs`. Do not edit `materialx-sampled-swatch.ts`.                                                                              | **0**  |
| G    | #1406a then #1406b                 | M each | none       | `docs/R187-CONSTANTS.md`. #1406b after #1406a on `main`.                                                                                                                              | **0**  |

**Flight 4b** (4a need not finish except where a row says so)

| Slot | Issue              | Size   | Depends on        | Exclusive / primary files                                                              |
| ---- | ------------------ | ------ | ----------------- | -------------------------------------------------------------------------------------- |
| A    | #1386              | S      | none              | `packages/fourjs/src/usdz-blend-shapes.ts`. Ledger delta **0**.                        |
| B    | #1387a then #1387b | M each | none              | shadow-map cutout. #1387b starts after #1387a is on `main`.                            |
| C    | #1402a then #1402b | M each | **#1383d merged** | `three-texture.ts`, `three-scene-writer.ts`. Ledger delta **0**.                       |
| D    | #1409a–d           | M each | none              | one new add-on fixture per family. Do not edit `dot-film-page.ts`. Ledger delta **0**. |

**Flight 4c** never landed. #1403a, #1404, #1408, #1386, and #1388 are
respecified with file-level steps under
[Final flights](#final-flights-2026-12-04). #1454 is already on `main`. Do
not start it again.

**Flight 4d / 4e / #1409e / #1486** are also under Final flights. #1428 is
merged (#1485). Do not start it again. Use those packets, not the one-line
rows that used to name #1403b / #1407 / #1410 / #1411 / #1412 / #1413.

---

## Final flights (2026-12-04)

Re-checked against `main` `aa1c1e209` (815/819) and `three@0.187.0` (npm
tarball and `src/Three.WebGPU.js`). Ledger delta is **0** for every packet
in this section. No packet adds `glsl`, `glslFn`, `wgsl`, or `wgslFn`.
Every sub-packet branches from `main`. Do not stack. A packet that says
"after X is on main" is branched from that later `main`. It is not
branched from X's head.

**#1414** (owner-run hardware) and **#1415** (Phase 2, 1,332-name surface)
stay out of this sprint. Do not implement them. #1402b is in review as PR
#1488 and is **not** planned here; do not start a second writer for it.

#1409e-1 through #1409e-8 no longer share `docs/R187-SHADER-ADDONS.md` or
`packages/fourjs/tests/r187-shader-addons-scope.test.mjs`. Each of those
eight owns a new page trio and a new per-packet Vitest file. Run two or
three of them at once after #1409e-0. Only **#1409e-9** rewrites the
seventeen table rows and the shared `SCENE_FAMILY` list, and only that
packet writes `Closes #1409`.

Shared ledgers (`TODO.md`, `CHANGELOG.md`, `MEMORY.md`,
`docs/R187-PARITY-STATUS.md`) still merge by union. Exclusive files are
the ones named on each packet.

### Parallel batches

Run at most four. A later batch starts when a slot frees and its "after"
line is satisfied. Batch 1 is startable on `aa1c1e209` right now.

| Batch | Together                                                                                          | Exclusive files / why they do not collide                                                                                                                |
| ----- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | **#1409e-0**, **#1486**, **#1407a**, **#1403a**                                                   | New harness. `screen-coordinate-page.ts` + graph guard. Compatibility generator + `four-binary.md`. New points/sprite page; point/sprite materials only. |
| 2     | **#1410a**, **#1412a**, **#1413a**, **#1404**                                                     | MSDF atlas. Layers + Rapier callers. `path.ts` offset. New volume-sampling page; do not edit `scalar-volume-page.ts`.                                    |
| 3     | **#1409e-1**, **#1409e-2**, **#1409e-3** (after #1409e-0), **#1408a**                             | Three add-on pages and three `r187-shader-addons-eN.test.mjs` files. MTL r187 test under `packages/assets`.                                              |
| 4     | **#1407b** (after #1407a), **#1388**, **#1408b**, **#1413b** (after #1413a)                       | Binary writer. Contact-shadow absence docs + inventory test. MDD clip. Bowtie fill.                                                                      |
| 5     | **#1409e-4**, **#1409e-5**, **#1409e-6** (after #1409e-0), **#1386**                              | Three more add-on pages. USDZ tangent non-goal docs.                                                                                                     |
| 6     | **#1403b** (after #1403a), **#1410b** (after #1410a), **#1408c**, **#1407c** (after #1407b)       | Line materials. OpenType + `AUDIT-120.md` (only this closer). TGA. Binary reader.                                                                        |
| 7     | **#1412b** (after #1412a), **#1411a**, **#1408d** (after #1408a–c), **#1409e-7** (after #1409e-0) | Effect-pass layers + `AUDIT-120.md` (only this closer). Bidi. OBJ round-trip. Lit add-on pair.                                                           |
| 8     | **#1411b** (after #1411a), **#1413c** (after #1413b), **#1409e-8** (after #1409e-0)               | `shaping.ts`. Fringe tessellation. Volume/water pair. Do not add #1409e-9 until e-8 is on `main`.                                                        |
| 9     | **#1409e-9** (after e-0 through e-8), then **#1411c**, **#1411d**, **#1413d** one at a time       | SMAA closer owns the shared add-on table. #1411d and #1413d each edit `AUDIT-120.md`; never two of #1410b / #1411d / #1412b / #1413d together.           |

Do not run #1413c beside #1403b (materials). Do not run #1411 beside
#1410b (`packages/text`). #1408a–d do not edit `three-scene-writer.ts`, so
they do not wait on #1383d and do not collide with PR #1488.

### #1409e — scene-input shader add-ons

#1409a–d are on `main` (#1478 is #1409c, #1482 is #1409d-a, #1484 is
#1409d-b). #1484 compared seven screen-space modules and listed these
seventeen in `SCENE_MODULES` inside
`tests/browser/fixtures/addon-rest-b-expected.mjs` without a per-uniform
pixel row. `packages/fourjs/tests/r187-shader-addons-scope.test.mjs` keeps
that list as `SCENE_FAMILY`. None of the seventeen is done.

Template for every #1409e packet: PR **#1484** (the
`addon-rest-b-page.mjs` / `addon-rest-b-expected.mjs` /
`addon-rest-b-check.ts` trio and both Playwright projects). Copy the
shape. Do not edit those three rest-b files, and do not edit
`dot-film-page.ts`. Import r187 only from `three/addons/shaders/...` for
the GLSL add-on objects, or from `three/tsl` / `three/webgpu` for
renderers. Do not import `three/src`. Do not import `SMAAPass` (it pulls
`three/src`).

**Shared harness (#1409e-0 must merge before any other #1409e branch).**
One scene, rendered by fourJS and by r187, produces the depth, normal, and
colour textures the later shaders sample. Later packets do not invent a
second scene. They import
`tests/browser/fixtures/addon-scene-inputs-expected.mjs`.

Scene, written in that expected file (no renderer import):

- Target 32×32, pixel ratio 1, set on the r187 WebGPU renderer before
  `init` returns to the first render.
- Perspective camera, fov 50°, aspect 1, near 0.1, far 20. View matrix is
  built in the expected file (eye `(0, 1.5, 4)`, target `(0, 0.5, 0)`,
  up `(0, 1, 0)`) and uploaded to both engines. Do not call each engine's
  `lookAt` separately.
- Unit box at the origin, unlit RGB `(1, 0, 0)`. Sphere radius 0.4 centered
  at `(0.8, 0.4, 0.2)`, unlit RGB `(0, 1, 0)`. Clear
  `(0.05, 0.05, 0.2, 1)`. Box and sphere sit at different depths and share
  a silhouette, so `tDepth` and `tNormal` are not a constant and not the
  clear colour.
- `tColor`: RGBA8 scene colour.
- `tDepth`: **window depth in the red channel.** Quote r187
  `GTAOShader.js` `getDepth`: `return textureLod(tDepth, uv.xy, 0.0).r`.
  Quote r187 `BokehShader.js` `getDepth` when `DEPTH_PACKING` is **not**
  1: `return texture2D( tDepth, screenPosition ).x`. The module default
  `'DEPTH_PACKING': 1` uses `unpackRGBAToDepth` instead. The harness does
  **not** write packed RGBA depth. Every Bokeh row in #1409e-1 must set
  `defines.DEPTH_PACKING = 0` so it reads `.x`. Do not leave the default.
- `tNormal`: **packed RGB normals.** Quote r187 `GTAOShader.js`
  `getViewNormal` for `NORMAL_VECTOR_TYPE == 1` (the module default):
  `return unpackRGBToNormal(textureLod(tNormal, uv, 0.).rgb)`. Quote
  `ShaderChunk/packing.glsl.js`: `packNormalToRGB` is
  `normalize(normal) * 0.5 + 0.5`; `unpackRGBToNormal` is
  `2.0 * rgb - 1.0`. Both engines write packed view-space normals that way.

CPU oracle rays the box and the sphere with those matrices. Gate texels are
a box-interior texel, a sphere-interior texel, and background texel
`(0, 0)`, per channel, fourJS equals r187 equals CPU. Silhouette texels are
printed and are not gates. Half-float tolerance is only for a float target.
WebGL2 and WebGPU both run (`tests/browser/addon-scene-inputs.spec.ts` and
`tests/browser/webgpu/addon-scene-inputs.spec.ts`).

**#1409e-0** — `Part of #1409`. Create
`addon-scene-inputs-expected.mjs`, `addon-scene-inputs-page.mjs`,
`addon-scene-inputs-check.ts`, `tests/browser/addon-scene-inputs.spec.ts`,
`tests/browser/webgpu/addon-scene-inputs.spec.ts`. Do **not** edit
`docs/R187-SHADER-ADDONS.md`. Do **not** edit
`packages/fourjs/tests/r187-shader-addons-scope.test.mjs`. The seventeen
rows stay on their pre-#1409e fixtures until #1409e-9.

**Per-packet scope file (e-1 through e-8).** Each of those packets adds
`packages/fourjs/tests/r187-shader-addons-eN.test.mjs` that (1) lists only
that packet's two module names, (2) reads its new page and asserts the
source contains both names, (3) does not touch `SCENE_FAMILY`. #1409e-9
is the only packet that edits the shared scope test and the seventeen
table rows.

**#1409e-1** — `Part of #1409`, after #1409e-0 is on `main`. `BokehShader`
and `DepthLimitedBlurShader`. New `addon-scene-dof-page.mjs` plus expected,
check, both specs, and `packages/fourjs/tests/r187-shader-addons-e1.test.mjs`.
Do not edit `docs/R187-SHADER-ADDONS.md` or the shared scope test. Uniforms
to vary, two values each, from the r187 files: Bokeh `focus`, `aperture`,
`maxblur`; depth-limited blur `sampleWeights` and `depthCutoff`. `tColor`
and `tDepth` are the harness textures. Set Bokeh `defines.DEPTH_PACKING`
to `0` so `getDepth` reads `.x` (the harness red channel). The file
default is `1`. `KERNEL_RADIUS` stays the shader's own default. A row
samples a box-interior texel the harness already proved, not a silhouette.

**#1409e-2** — `Part of #1409`, after #1409e-0 is on `main` (not stacked on
#1409e-1). `BokehShader2` and `DOFMipMapShader`. New
`addon-scene-dof2-page.mjs` plus expected, check, both specs, and
`r187-shader-addons-e2.test.mjs`. Do not edit the shared table or scope
test. Bokeh2 rows
set `dithering` to 0 and `noise` to a 1×1 texel `(0.5, 0.5, 0.5, 1)` from
the expected file. Vary `focalDepth` and `fstop`. Do not claim the dither
path. DOF mip rows vary `focus` and `maxblur` and require a mip chain on
the harness colour. State in the table which defines you left at the
shader default (`RINGS`, `SAMPLES`).

**#1409e-3** — `Part of #1409`, after #1409e-0. `GTAOShader` and
`SAOShader`. New `addon-scene-ao-page.mjs` plus expected, check, both
specs, and `r187-shader-addons-e3.test.mjs`. Do not edit the shared table
or scope test. Feed `tNormal`, `tDepth`, and
the harness camera matrices. `tNoise` is a 4×4 repeat from the expected
file, not `Math.random`. Vary `radius` and `scale`. SAO's `randomSeed` is
the constant `0` on the first row and `1` on the second. If seed `1` does
not match a float32 port of the shader's hash, quote the hash from
`SAOShader.js` and keep the row as a measured delta. Do not delete it.

**#1409e-4** — `Part of #1409`, after #1409e-0. `SSAOShader` and
`PoissonDenoiseShader`. New `addon-scene-ssao-page.mjs` plus expected,
check, both specs, and `r187-shader-addons-e4.test.mjs`. Do not edit the
shared table or scope test. SSAO `kernel` is a
length-8 array of constant vec3s in the expected file (`KERNEL_SIZE` 8).
Vary `kernelRadius` and `minDistance`. Poisson `SAMPLES` stays the shader
default. Vary `lumaPhi` and `depthPhi`. `SAMPLE_VECTORS` come from the
expected file.

**#1409e-5** — `Part of #1409`, after #1409e-0. `SSRShader` and
`FXAAShader`. New `addon-scene-trace-page.mjs` plus expected, check, both
specs, and `r187-shader-addons-e5.test.mjs`. Do not edit the shared table
or scope test. SSR reads `tDiffuse`,
`tNormal`, `tDepth`, and a constant `tMetalness` (1×1 white). Vary
`maxDistance` and `thickness`. FXAA's only uniforms are `tDiffuse` and
`resolution` (`FXAAShader.js`). Compare one harness edge texel against a
CPU port of that file's luma neighbourhood. The #1409d-b sentence that
fourJS FXAA diverges is not evidence. If the texel differs, cite
`packages/render/src/effect-pass.ts` and the r187 function, and write the
delta in the table. If it matches, say it matches.

**#1409e-6** — `Part of #1409`, after #1409e-0. `HalftoneShader` and
`VelocityShader`. New `addon-scene-motion-page.mjs` plus expected, check,
both specs, and `r187-shader-addons-e6.test.mjs`. Do not edit the shared
table or scope test. Halftone primary row
sets `scatter` to 0 (the `rand` in `HalftoneShader.js` is then off the
pixel) and varies `radius` and `rotateR`. Second row sets `scatter` to
`0.5` and ports `fract(sin(dot(seed, vec2(12.9898, 78.233))) * 43758.5453)`
in float32. Velocity is not a screen filter. Its uniforms are
`modelMatrixPrev`, `currentProjectionViewMatrix`, and
`previousProjectionViewMatrix` (`VelocityShader.js`). Draw the harness box
at two published matrices. The oracle is the NDC delta of one box-interior
vertex.

**#1409e-7** — `Part of #1409`, after #1409e-0. `SubsurfaceScatteringShader`
and `ToonShader`. New `addon-scene-lit-page.mjs` plus expected, check, both
specs, and `r187-shader-addons-e7.test.mjs`. Do not edit the shared table
or scope test. Subsurface merges Phong
uniforms with `thicknessMap`, `thicknessColor`, `thicknessDistortion`,
`thicknessAmbient`, `thicknessAttenuation`, `thicknessPower`,
`thicknessScale`. Use a 1×1 thickness map of 1 and vary `thicknessPower`
(`2` and `4`) on the harness sphere. Toon has no `rand`. Compare the
two-band style only, at two `uDirLightPos` values. The table names the
styles you did not draw.

**#1409e-8** — `Part of #1409`, after #1409e-0. `VolumeShader` and
`WaterRefractionShader`. New `addon-scene-volume-page.mjs` plus expected,
check, both specs, and `r187-shader-addons-e8.test.mjs`. Do not edit the
shared table or scope test. Volume
uniforms are `u_size`, `u_renderstyle`, `u_renderthreshold`, `u_clim`,
`u_data`, `u_cmdata`. `u_data` is a 4×4×4 constant the CPU ray-marches.
One row is MIP (`u_renderstyle` as the shader's MIP value — read the
file), one is the isosurface. The harness box sits in front of the volume
for an occlusion texel. Water uniforms are `color`, `time`, `tDiffuse`,
`tDudv`, `textureMatrix`. `tDiffuse` is the harness colour. `tDudv` is a
2×2 map in the expected file. `time` is `0.25`. Vary `time` (`0` and
`0.25`). Do not call `Date.now()`.

**#1409e-9** — `Closes #1409`, only after #1409e-0 through #1409e-8 are on
`main`. `SMAAShader` plus the table sweep. New `addon-scene-smaa-page.mjs`
plus expected, check, both specs. This is the only #1409 packet whose body
contains `Closes`. It is the only packet that edits
`docs/R187-SHADER-ADDONS.md` and
`packages/fourjs/tests/r187-shader-addons-scope.test.mjs`.

SMAA has three stages. Edges use `tDiffuse` and `resolution` only. Weights
sample `tArea` and `tSearch`. Those images are the data URLs returned by
`_getAreaTexture` and `_getSearchTexture` in
`examples/jsm/postprocessing/SMAAPass.js` (area is 160×560). Read that file
as text and decode the URLs in the expected module. Do not import
`SMAAPass`. Compare the edge stage on the harness colour, and one weights
texel against a CPU sample of the decoded area image. If a data URL is
missing, the test fails. Do not mark the weight stage done without that
texel. Then rewrite `SCENE_MODULES` / `SCENE_FAMILY` so none of the
seventeen is still "deferred", and point each regression cell at the page
that draws it. A module left on `bokeh-rings-page.ts`, `gtao-page.ts`,
`smaa-page.ts`, or any other pre-#1409e fixture fails the scope test.

**Challenger targets (every #1409e packet)**

- A default-uniform, single-pixel row fails review. Two values differ, and both differ from the clear colour.
- The harness silhouette is not a gate. A gate texel is one #1409e-0 already matched.
- Importing `three/src` fails the #1486 guard once that guard is on `main`. Do not add the import while the guard is still open either.
- `Math.random` or `Date.now` in the page fails a second run with the same seed.
- A module not in this packet's list is not marked done in the table.

### #1486 — one three module graph in browser fixtures

`Closes #1486`. Ledger delta **0**. Template: PR **#1485** (the page that
hit the stack overflow) and the specs that already drive
`tests/browser/fixtures/screen-coordinate-page.ts`. Do not edit
`shader-render-output-dpr-page.mjs`.

Verified on `aa1c1e209`: lines 34–35 are

```ts
import RenderOutputNode from "three/src/nodes/display/RenderOutputNode.js";
import ScreenNode from "three/src/nodes/display/ScreenNode.js";
```

next to `import * as T from "three/webgpu"` and a `three/tsl` import. Both
classes are exports of `three/tsl` (`RenderOutputNode`, `ScreenNode`).
Replace the two `three/src` lines with those named imports. Existing DPR-1
rows stay green on projects `chromium` and `webgpu`. Do not retune
tolerances. Do not add a `parity-score.json` key.

Guard: a new Vitest file `packages/fourjs/tests/browser-fixture-three-graph.test.mjs`
reads every file under `tests/browser/fixtures/`. It fails when a file
imports `three/src/` and also imports `three/tsl` or `three/webgpu`.
Allow `three/src/nodes/core/constants.js` only, and only in
`storage-image-page.mjs`, because that module has no further imports.
The guard fails if a second file uses the allowlist. Wire the test the
same way `r187-shader-addons-scope.test.mjs` is wired (package test, no
browser). Add the file to whatever list already runs that scope test. Do
not add a new required check name.

**Challenger targets**

- A fixture that imports `three/src/nodes/display/ScreenNode.js` and `three/tsl` fails the guard.
- `storage-image-page.mjs` still imports `constants.js` and the guard passes.
- A second fixture copying that constants import fails the guard.
- The screen-coordinate DPR-1 rows still match on both Playwright projects.
- `docs/parity-score.json` is unchanged.

### Coverage packets in these batches

#1403a, #1403b, #1404, #1408a–d, #1386, and #1388 were missing from the
previous final-flights table. Full steps are in the packet catalog below.
#1414 and #1415 stay out of scope.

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
`negateOnBackSide`. `frontFacing` is imported by `shader-clip-distances-page.mjs` but is absent from `docs/parity-score.json` on `caf56447f`. Remainder-a owns it. Do not reopen this merged packet to credit it.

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

**Names credited by the merged packet:** `ScreenNode`, `screenDPR`,
`viewportCoordinate`, `viewportSize`, `viewportUV`, `RenderOutputNode`.
**Not in `parity-score.json`:** `screenCoordinate`, `screenSize`, `screenUV`,
`viewport` (remainder-a) and `renderOutput` (#1428).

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
4. On `caf56447f` `screenCoordinate`, `screenSize`, `screenUV`, `viewport`, and `renderOutput` are still absent from `docs/parity-score.json`. This merged packet must not be reopened. Remainder-a owns the first four. #1428 owns `renderOutput`. Draw at least two different viewports so no row is a constant equal to the clear color.
5. Traps: `RenderOutputNode` argument order is color, then tone mapping, then output color space. A 1×1 target hides a wrong viewport origin. Update the ledger heading list in `tools/docs/parity-score-ledger.mjs` or the new names never enter `parity-score.json`.

### #1428 — RenderOutputNode black at pixel ratio 2, then credit `renderOutput` (S, flight 4d slot D)

Follow-up from #1424 / #1379. `RenderOutputNode` the class is already credited at pixel ratio 1 in `tests/browser/fixtures/screen-coordinate-page.ts`. The factory `renderOutput` is **not** in `docs/parity-score.json`. Expected ledger delta: **+1** (`renderOutput`) after the DPR-2 row is non-black on WebGL2 and WebGPU. Do not add `RenderOutputNode` again. Do not credit `renderOutput` if the DPR-2 result is still the clear color.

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

`deltaTime`, `frameId`, `RTTNode`, and `ReflectorNode` are credited on `caf56447f`. `rtt`, `reflector`, and `convertToTexture` stay inventory credit. Do not credit them again. `time` is still uncredited. Remainder-b owns it. Do not add it from this merged packet.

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

### #1383 — Three Object JSON type matrix (four PRs from `main`)

`docs/R187-PARITY-STATUS.md` still says the full JSON type matrix is open.
`ObjectLoader.parseObject` in `src/loaders/ObjectLoader.js` switches on these
types: `Scene`, `PerspectiveCamera`, `OrthographicCamera`, `AmbientLight`,
`DirectionalLight`, `PointLight`, `RectAreaLight`, `SpotLight`,
`HemisphereLight`, `LightProbe`, `SkinnedMesh`, `Mesh`, `InstancedMesh`,
`BatchedMesh`, `LOD`, `Line`, `LineLoop`, `LineSegments`, `PointCloud`,
`Points`, `Sprite`, `Group`, `Bone`. Cameras and lights already have native
classes in `three-object-optics.ts`, `three-camera-writer.ts`, and
`three-light-writer.ts`. `packages/fourjs/tests/three-scene-writing.test.mjs`
does not round-trip those camera and light types through r187 `toJSON` and
`ObjectLoader`.

Template: `packages/fourjs/tests/three-scene-writing.test.mjs`. Ledger delta
**0**. No `three/tsl` names.

Each sub-packet branches from `main`. They share `three-scene-writer.ts`, so
land them in order and merge `origin/main` before the next push. Do not stack.

**#1383a** — `Part of #1383`. Types: `PerspectiveCamera`, `OrthographicCamera`.
New file `packages/fourjs/tests/three-object-camera-json.test.mjs`. Edit only
the camera branches of `three-camera-writer.ts`, `three-object-optics.ts`, and
`three-scene-writer.ts`.

**#1383b** — `Part of #1383`. Types: `AmbientLight`, `DirectionalLight`,
`PointLight`, `SpotLight`, `HemisphereLight`, `RectAreaLight`, `LightProbe`.
New file `packages/fourjs/tests/three-object-light-json.test.mjs`. Edit
`three-light-writer.ts` and the light branch of `three-scene-writer.ts`.

**#1383c** — `Part of #1383`. Types: `BatchedMesh`, `InstancedMesh`, `LOD`,
`Bone`. New file `packages/fourjs/tests/three-object-batch-json.test.mjs`.

**#1383d** — `Closes #1383`, only after a, b, and c are on `main`. Types still
missing a field comparison: `Sprite`, `Line`, `LineLoop`, `LineSegments`,
`Points`, `PointCloud`, `Group`, `Scene`, `Mesh`, `SkinnedMesh`. New file
`packages/fourjs/tests/three-object-draw-json.test.mjs`. Delete the sentence
that the full JSON type matrix remains open. If a type already has a field
comparison in `three-scene-writing.test.mjs`, cite that test and do not write
a second one.

Steps for every sub-packet:

1. Build the object with r187, call `toJSON()`, parse with fourJS and with
   r187 `ObjectLoader`, and compare the fields below. Also write the same
   object from fourJS and parse that JSON with r187.
2. Camera fields: fov or the ortho frustum, aspect, near, far, zoom, film
   offset, focus, and all 16 local matrix elements. Light fields: color,
   intensity, decay or distance, angle and penumbra for a spot, width and
   height for a rect area, and the sh coefficients for `LightProbe`. Draw
   types: geometry uuid shared by two meshes, morph weights, and draw range.
3. A uuid-only match is a failure. Shared geometry must be one object after
   reload.

**Challenger targets**

- A child with a fixed matrix keeps the authored pivot after two rotation edits.
- Two meshes that shared a geometry uuid still share one geometry after reload.
- `LightProbe` sh length is not truncated.
- `OrthographicCamera` is not parsed as a perspective camera when `fov` is absent.
- A missing required field throws. It does not become a `Group`.

### #1384 — Physical MaterialX sampled arithmetic (M)

Ledger delta **0**. The 49 `mx_*` names are already credited. Do not add them
again. There is no new `three/tsl` export.

Template: `tests/browser/fixtures/materialx-sampled-swatch.ts` and its two
specs. Copy into new files. Do not edit the swatch file.

Files to create:

- `tests/browser/fixtures/materialx-physical-sampled-page.mjs`
- `tests/browser/fixtures/materialx-physical-sampled-expected.mjs` (no renderer import)
- `tests/browser/materialx-physical-sampled.spec.ts`
- `tests/browser/webgpu/materialx-physical-sampled.spec.ts`

Files to edit: `docs/guides/materialx-shader-functions.md`,
`docs/R187-PARITY-STATUS.md` (the physical sampled-arithmetic sentence),
`TODO.md`, `CHANGELOG.md`, `MEMORY.md`. `Closes #1384`.

Steps:

1. Sample roughness and metalness from images on a physical MaterialX surface.
   The unlit sampled swatch is already done. This page is lit.
2. CPU oracle, independent of both renderers: roughness texel 0.5 times factor
   0.5 is 0.25. Metalness texel 1 times factor 0.75 is 0.75. The lit RGBA uses
   the same direct-light formula the existing physical fixture uses at those
   two numbers. Compare fourJS, r187, and that formula on WebGL2 and WebGPU,
   at two texels.
3. A constant magenta quad is a failure. Re-listing `mx_add` fails
   `check-parity-score`.

**Challenger targets**

- Swap the two factors and require the products to swap.
- A metalness of 0 stays dielectric under the same light.
- The image sample is the texel under test, not the texture's average.
- Half-float readback is decoded with `DataUtils.fromHalfFloat`.
- Disposing the roughness texture before the metalness sample goes black. Keep both alive.

### Remainder tracking issue (#1464; do not use closed #1373)

Builders need a real `Closes` target. Issue #1464 was filed from this template
and is the `Closes` target for the packet that lands second; the placeholder
below is resolved to #1464.

**Title**

```
parity: remainder three/tsl names (screen factories, frontFacing, Fn, time; document glsl/wgsl wrappers)
```

**Body**

```
Parent: closed #1373 (do not Closes #1373).

twelve uncredited three/tsl names on main caf56447f (807/819):
frontFacing, screenCoordinate, screenSize, screenUV, viewport, renderOutput,
Fn, time, glsl, glslFn, wgsl, wgslFn.

Ownership:
- remainder-a (this issue): frontFacing, screenCoordinate, screenSize, screenUV, viewport. Ledger +5.
- remainder-b (this issue): credit Fn and time (+2). Document glsl, glslFn, wgsl, wgslFn as documented-unverifiable (not in parity-score.json; they do not count toward 819).
- #1428 owns renderOutput. Credit it only after the DPR-2 RenderOutputNode comparison is non-black. Do not credit it from remainder-a.

Why the names were left out: #1377 credited FrontFacingNode; #1379 credited ScreenNode / sibling aliases / RenderOutputNode; #1394a credited deltaTime and frameId; #1395a credited code/FunctionNode. Factory names and time/Fn were never added to docs/parity-score.json. Import is not credit.

glsl / glslFn / wgsl / wgslFn: fourJS does not inject raw shader source at runtime (§96, RFC 0001). UNTRUSTED_INPUT_REJECTED exists on FourError but is not currently thrown by a TSL glsl() helper. #1405 writes RFC 0012 and the guarded throw. remainder-b must not add a GPU bypass and must not credit those four.

Splits from main, not stacked. Each PR writes Part of this issue until the
other is on main; the second merge writes Closes this issue.

Plan: docs/plans/THREEJS-PARITY-PLAN.md remainder packets.
```

### Remainder — screen factories, `Fn`, `time` (two PRs from `main`)

Closed #1377, #1379, #1394, and #1395 left factory names out of the score.
Import is not credit. Use `#1464` after it is filed. Do not write
`Closes #1373`. `renderOutput` is **#1428**.

Template: merged PR #1420
(`tests/browser/fixtures/shader-viewport-depth-page.mjs`,
`viewport-depth-check.ts`, both Playwright projects). For `Fn`, also copy the
host-or-float pattern in
`tests/browser/fixtures/shader-code-nodes-page.mjs`. Do not edit that file,
`shader-code-portion-page.mjs`, `shader-clip-distances-page.mjs`, or
`screen-coordinate-page.ts`.

**remainder-a** names, and only these: `frontFacing`, `screenCoordinate`,
`screenSize`, `screenUV`, `viewport`. Expected ledger delta **+5**. Branch
`cursor/parity-remainder-screen-bindings`.

Files to create:

- `packages/materials/src/shader-screen-bindings.ts`
- `packages/materials/tests/shader-screen-bindings.test.ts`
- `tests/browser/fixtures/shader-screen-bindings-page.mjs`
- `tests/browser/fixtures/shader-screen-bindings-expected.mjs`
- `tests/browser/fixtures/shader-screen-bindings-check.ts`
- `tests/browser/shader-screen-bindings.spec.ts`
- `tests/browser/webgpu/shader-screen-bindings.spec.ts`

Append exports at the end of the matching block in
`packages/materials/src/index.ts`. Register the new heading in
`tools/docs/parity-score-ledger.mjs`.

Signatures, from `three@0.187.0`:

- `frontFacing` is `nodeImmutable(FrontFacingNode)`. `FrontFacingNode` has
  `constructor()` and no arguments. In the fragment stage, `BackSide` returns
  false and every other side returns `builder.getFrontFacing()`. The vertex
  stage returns true. Draw a front face and a back face.
- `screenCoordinate` is `ScreenNode` scope `coordinate`. `generate` uses
  `builder.getFragCoord()`. When `builder.isFlipY()` it rewrites y as
  `size.y - coord.y` (WebGPU-style window coordinates). WebGL and WebGPU do
  not share one CPU y. The CPU oracle takes the backend's flip flag.
- `screenSize` is scope `size`: render-target width and height, or
  `getDrawingBufferSize` when there is no target. It is a vec2.
- `viewport` is scope `viewport`: a vec4. On a render target it copies
  `renderTarget.viewport`. Otherwise it copies `renderer.getViewport` and
  multiplies by `getPixelRatio()`.
- `screenUV` is scope `uv`, and `setup` returns `screenCoordinate.div(screenSize)`.
- Wrap existing `ShaderGraphBuilder` methods (`screenCoordinate`, `screenSize`,
  `screenUV`, `viewport`, `builtin("frontFacing")`). Do not re-open `node-material-builder.ts`
  unless a compile break forces a one-line export. Do not construct
  `RenderOutputNode` here.

CPU: set pixel ratio 1 and 2, and two viewports whose origins differ. The
center fragment's `screenCoordinate` changes with the viewport origin.
`screenSize` is the target size in pixels. `viewport.zw` is width and height
in pixels after the pixel-ratio multiply when drawing to the canvas.
`screenUV` is coordinate divided by size, using the flipped y when the
backend flips. `frontFacing` is 1 on the front face and 0 on the back face
after you write it as a float.

**Challenger targets (remainder-a)**

- Pixel ratio 2 changes `viewport` and does not change a target-sized `screenSize` when the render target is 1×1 in texels.
- Flipping only the CPU y makes the WebGL row fail and the WebGPU row fail the other way. The oracle takes the backend flag.
- Two viewport origins change the center `screenCoordinate`; a 1×1 target with origin 0 hides that.
- Front face reads 1 and back face reads 0 after `float(frontFacing)`.
- `screenUV` is `screenCoordinate / screenSize`, not `viewportCoordinate / viewportSize`.
- Do not add `ScreenNode`, `screenDPR`, `viewportCoordinate`, `viewportSize`, `viewportUV`, or `RenderOutputNode` to the score again.

**remainder-b** names: credit **only** `Fn` and `time`. Document `glsl`,
`glslFn`, `wgsl`, `wgslFn` as documented-unverifiable. Branch
`cursor/parity-remainder-code-wrappers` from `main`, not from remainder-a.
Expected ledger delta **+2**. Those four language wrappers stay out of
`parity-score.json` and **do not count toward 819**.

Files to create:

- `packages/materials/src/shader-code-wrappers.ts`
- `packages/materials/tests/shader-code-wrappers.test.ts`
- `tests/browser/fixtures/shader-code-wrappers-page.mjs`
- `tests/browser/fixtures/shader-code-wrappers-expected.mjs`
- `tests/browser/fixtures/shader-code-wrappers-check.ts`
- `tests/browser/shader-code-wrappers.spec.ts`
- `tests/browser/webgpu/shader-code-wrappers.spec.ts`

Signatures:

- `time` is `uniform(0).setGroup(renderGroup).onRenderUpdate(frame => frame.time)`
  in `src/nodes/utils/Timer.js`. It is seconds. `deltaTime` and `frameId` are
  already credited. Do not add them. Drive both renderers from the same
  explicit clock. Frame 0 reads 0. After advancing 0.5 seconds, both read 0.5.
- `Fn(jsFunc, layout = null)` in `src/nodes/tsl/TSLCore.js`. Call it.
  `Fn(({ x }) => x.add(0.25))(float(0.5))` is 0.75. A declared `Fn` that is
  never called is not credit. Layout `null` is the default.
- `glsl(src, includes)` is r187 `code(src, includes, "glsl")`.
  `wgsl(src, includes)` is `code(src, includes, "wgsl")`.
  `glslFn(code, includes)` and `wgslFn(code, includes)` call `nativeFn` with
  that language (`src/nodes/code/CodeNode.js`, `FunctionNode.js`). Second
  argument is includes, not the language.
- `code` is already credited. Do not add it again.
- Add `shaderTime` next to `shaderDeltaTime` in a **new** file (do not edit
  `shader-time-rtt.ts`). Drive `ShaderFrameClock.time` (already accumulated)
  into that uniform. Argument: builder only, like `shaderDeltaTime`.

**Documented-unverifiable (must not be hidden):** `glsl`, `glslFn`, `wgsl`,
`wgslFn` are r187 runtime source injectors. fourJS compiles a closed
arithmetic subset through already-credited `code` / `FunctionNode` and keeps
the offline transpiler as a developer tool. Grep of the repo: materials
shader helpers do **not** throw `UNTRUSTED_INPUT_REJECTED`; that `FourError`
code is specified in §89 and used for JSON, fonts, and physics buffers.
remainder-b:

1. Writes one paragraph in `docs/R187-TSL-ENTRYPOINT.md` and
   `docs/R187-PARITY-STATUS.md` naming all four spellings, the RFC path
   `docs/rfcs/0012-shader-source-compatibility.md`, and issue #1405.
2. Adds `packages/materials/tests/shader-code-wrappers.test.ts` asserts that
   `@fourjs/materials` does not export `glslFn` / `wgslFn` / `glsl` / `wgsl`
   as GPU source injectors (the existing `glsl-tsl-module.test.mjs` already
   forbids those spellings in the offline TSL module).
3. Does **not** add a runtime GLSL/WGSL string path. Does **not** credit the
   four names. Does **not** edit #1405's RFC file.

#1405 is the packet that makes the material parser throw
`FourError` `UNTRUSTED_INPUT_REJECTED` for raw source, chunk includes, and
dynamic expression strings. remainder-b may land first and point at the
planned RFC path.

`Fn` and `time` are not foreign shader source. They stay in credited scope.

**Challenger targets (remainder-b)**

- `Fn` called with the default omitted is not the same pixels as `Fn` called with the value.
- A declared `Fn` that is never invoked is not credit; the fixture must call it.
- `time` still reads 0.5 when wall-clock time has moved and the test clock has not.
- `deltaTime` and `frameId` are not added to `parity-score.json` again.
- `parity-score.json` after `--write` does not contain `glsl`, `glslFn`, `wgsl`, or `wgslFn`.
- Layout `null` is the default second argument of `Fn`; swapping jsFunc and layout must fail.

### #1405 — Decide GLSL / shader-chunk / dynamic-node-expression (S)

Ledger delta **0**. This is a decision, not a credit. It owns the four
`three/tsl` names `glsl`, `glslFn`, `wgsl`, and `wgslFn` as
**documented-unverifiable**: they stay out of `parity-score.json` and do not
count toward 819. remainder-b must not credit them.

Acceptance:

- Document: `docs/rfcs/0012-shader-source-compatibility.md`, copied from
  `docs/rfcs/0000-template.md`. Header status **proposed**. Decision text:
  fourJS does not accept raw GLSL, `ShaderChunk` includes, or dynamic node
  expression strings as scene or material input. r187 `glsl` / `wgsl` /
  `glslFn` / `wgslFn` are therefore non-goals for the 819 ledger. The
  supported surface is the typed graph plus the offline transpiler. This
  matches §96. The owner accepts or rejects later. Do not mark the RFC
  accepted yourself.
- Also add one row to `docs/COMPATIBILITY.md` and a pointer in
  `docs/R187-MATERIALS.md`.
- Guard: `packages/materials/tests/shader-source-rejection.test.ts` feeds a
  raw GLSL string, a `ShaderChunk` include name, and a dynamic expression
  string to the material parser. Each throw is `FourError` with code
  `UNTRUSTED_INPUT_REJECTED` (already in `packages/core/src/errors.ts`).
  Assert `error.name`, `error.code`, and that no material was returned.

Template: `docs/rfcs/0000-template.md` and an existing `FourError` test in
`packages/core`. `Closes #1405`. Do not edit `tools/transpile-glsl.mjs`
(#1385 already merged). The offline compiler may keep accepting a source file
the developer passed on purpose. The rejection test is for the material and
scene parsers.

**Challenger targets**

- A typed graph that happens to contain the letters `void main` still compiles.
- The error code is not `SHADER_COMPILATION_FAILED`.
- A chunk include does not fall through to a default material.
- `check-spec` still passes. This RFC does not amend `SPECIFICATION.md`.
- The RFC is not marked accepted.

### #1406 — Constant-by-constant and legacy utility audit (two PRs from `main`)

Ledger delta **0**. `docs/parity-score.json` is the `three/tsl` route only.
`src/constants.js` in `three@0.187.0` has 211 `export const` bindings. The
first is `REVISION = "187"`.

Template: `packages/math` tests that already compare one r187 constant. Do
not hand-copy all 211 numbers from memory. Read them from
`node_modules/three/src/constants.js` inside the test, or generate the table
with a script the test re-runs.

**#1406a** — `Part of #1406`. Numeric and string constants. New
`docs/R187-CONSTANTS.md` with one row per `export const` in `constants.js`:
r187 name, r187 value, fourJS name, fourJS value, or "no equivalent". New
`packages/math/tests/r187-constants.test.ts` fails if a row is missing or the
numbers differ. `REVISION` is the string `187`.

**#1406b** — `Closes #1406` after #1406a is on `main`. Legacy helpers named by
`node tools/docs/three-parity-inventory.mjs --json` that are not in
`constants.js`. New `docs/R187-LEGACY-UTILS.md` and
`packages/core/tests/r187-legacy-utils.test.ts`. Deprecated names are listed.
The row says whether fourJS still accepts them. A missing export fails the
test.

**Challenger targets**

- Changing `RepeatWrapping` in the table without changing the fourJS constant fails.
- A constant that exists only on one side is a row, not a skip.
- `REVISION` compared as the number 187 fails the string assert.
- Adding a `three/tsl` backtick name to the table does not change `parity-score.json`.
- The generator and the test disagree when a new r187 export appears. The test fails.

### #1457 — Type-aware oxlint before a build (S)

Ledger delta **0**. Dev-experience only. `Closes #1457`.

On a clean checkout, `bun run lint` (`bunx oxlint --type-aware` in the root
`package.json`) fails because workspace imports resolve to missing `.d.ts`
output and type as `error`. CI runs `bun run build` first, so CI is green.

Preferred fix: point the type-aware project at workspace sources (`paths` or
a custom condition) so lint does not need `dist`. The fallback, only if paths
cannot see the sources, is a `lint` script that runs the declaration build
first and prints that it is doing so.

Files: root `package.json`, `tsconfig.base.json`, and any package `exports`
map you must add for the source condition. No fixture. No ledger files.

Acceptance: from a tree with package `dist` removed, `bun run lint` exits 0.
CI `lint` still exits 0 after the normal build. Do not lower an oxlint rule.

Template: none. This is not a parity packet. Do not copy a shader fixture.

**Challenger targets**

- Delete `packages/physics-box2d/dist` and lint again. `no-unsafe-*` must not return.
- A real type error in a package source still fails lint.
- The script does not hide failures behind `|| true`.
- `bun run lint` from a package directory is still the wrong place. The root script is the one that passes.
- Documentation checks do not start depending on a full example build because of this change.

### #1386 — Tangent morph streams (USD/USDZ) (S, documented non-goal)

Ledger delta **0**. `Closes #1386`. Depends on nothing.

Verified on `aa1c1e209`: this is **not** already closed in the r187
ledgers.

- Guard test **exists**: `packages/fourjs/tests/usdz-blend-shapes.test.ts`
  `"exports a normal-only target..."` assigns `g.tangents1` and expects
  `exportMeshSceneUsdz` to throw `"tangent offsets"`. Position and normal
  offsets still export. Keep that test. Do not weaken it.
- Decision **is not** in the r187 ledgers. `packages/fourjs/README.md`
  says "USD shape targets cannot encode native tangent morphs", but
  `docs/R187-EXPORTERS.md` and `docs/R187-PARITY-STATUS.md` have no
  non-goal row citing r187. Do not tell the owner to close the issue from
  the README alone.

r187 `examples/jsm/exporters/USDZExporter.js` writes mesh `normals` and
has no blend-shape tangent stream. `examples/jsm/loaders/usd` has no
`blendShape` token for tangents. Do not invent a USD attribute. Do not
edit `packages/assets/src/gltf.ts` or `packages/geometry/src/glb-export.ts`.

Template: the existing blend-shape test. This packet is docs plus one
source-pin in that test file.

Files: `docs/R187-EXPORTERS.md` (USDZ row: non-goal, cite those two r187
paths and the throw test), `docs/R187-PARITY-STATUS.md` (asset
interchange sentence), `TODO.md` (drop any "tangent morph streams remain"
wording). In `usdz-blend-shapes.test.ts`, add a read of the installed
`node_modules/three/examples/jsm/exporters/USDZExporter.js` that fails if
the file starts writing a tangent blend-shape attribute. Do not change
the throw in `usdz-blend-shapes.ts`.

**Challenger targets**

- A position-only morph still exports.
- A normal-only morph still exports.
- A tangent offset still throws `RangeError` with `"tangent offsets"`.
- The USDZExporter pin fails if a future three bump adds a tangent blend-shape write.
- `parity-score.json` is unchanged.

### #1387 — Transparent shadow masks (two PRs from `main`)

Ledger delta **0**. No new `three/tsl` name. This blocks #1454.

r187 `src/renderers/webgl/WebGLShadowMap.js` copies `material.alphaTest` onto
the depth material (about lines 447–495). `alphaToCoverage` is approximated
with alphaTest 0.5. A fragment below the test does not write depth.

Template: an existing shadow fixture under `tests/browser/fixtures/` that
draws a caster and a receiver. Copy it. Do not edit
`shader-shadow-basic-page.mjs` or `shader-shadow-pcf-page.mjs`.

**#1387a** — `Part of #1387`. WebGL2. New
`tests/browser/fixtures/shadow-cutout-page.mjs`,
`shadow-cutout-expected.mjs`, `tests/browser/shadow-cutout.spec.ts`. Edit
`packages/render/src/render-list.ts` and
`packages/render-webgl` shadow depth shaders. CPU: alpha 0.1 with alphaTest
0.5 leaves the receiver lit. Alpha 0.9 darkens it. An opaque control darkens
the full silhouette.

**#1387b** — `Closes #1387` after #1387a is on `main`. WebGPU. New
`tests/browser/webgpu/shadow-cutout.spec.ts` using the same page. Edit
`packages/render-webgpu` only, plus a merge of the shared list flag if #1387a
already added it.

**Challenger targets**

- alphaTest 0 still writes the whole caster.
- A transparent fragment that fails the test must not leave a depth hole in the wrong place (the receiver texel stays lit).
- The opaque control is darker than the cutout hole at the same receiver texel.
- Bias stays 0 in this packet. Nonzero bias is #1454.
- WebGPU is not claimed done by the WebGL2 spec file.

### #1402 — Field-complete Three texture JSON writer (two PRs from `main`)

Ledger delta **0**. Depends on **#1383d merged**, because both edit
`three-scene-writer.ts`.

r187 `Texture.toJSON(meta)` in `src/textures/Texture.js` writes `metadata`
(version 4.7, type `"Texture"`, generator `"Texture.toJSON"`), `uuid`,
`name`, `image` (source uuid), `mapping`, `channel`, `repeat`, `offset`,
`center`, `rotation`, `wrap` as `[wrapS, wrapT]`, `format`, `internalFormat`,
`type`, `normalized`, `colorSpace`, `minFilter`, `magFilter`, `anisotropy`,
`flipY`, `generateMipmaps`, `mipmapsAutoUpdate`, `premultiplyAlpha`,
`unpackAlignment`, and `userData` when non-empty. A root call is
`meta === undefined || typeof meta === "string"`. On `caf56447f`,
`three-scene-writer.ts` does not emit `mipmapsAutoUpdate` or `internalFormat`.

Template: `packages/fourjs/tests/three-scene-writing.test.mjs`.

**#1402a** — `Part of #1402`. Sampler and format fields. New
`packages/fourjs/tests/three-texture-json-sampler.test.mjs`. Edit
`packages/fourjs/src/three-texture.ts` and the texture branch of
`three-scene-writer.ts`. Deep-compare every field in the list except image
bytes.

**#1402b** — `Closes #1402` after #1402a and #1383d are on `main`. Image
source uuid and `userData`. New
`packages/fourjs/tests/three-texture-json-image.test.mjs`. The embedded source
uuid resolves to the same pixels in fourJS and r187. Document any field you
still omit in `docs/R187-TEXTURES.md` in this PR. Do not omit one to make the
test pass unless the doc names it and says why.

**Challenger targets**

- `wrap` is a two-element array, not two separate keys.
- A second `toJSON` with the same meta returns the cached texture object.
- Empty `userData` is omitted. Non-empty `userData` round-trips.
- `rotation` is radians.
- `internalFormat: null` is present if r187 writes null. Do not drop the key.

### #1409 — Shader add-on per-uniform pixels

#1409a, #1409b, #1409c, #1409d-a, and #1409d-b are on `main`. Do not reopen
them. The seventeen scene-input modules and the `Closes #1409` line are
**#1409e-0 through #1409e-9** in
[Final flights](#final-flights-2026-12-04). #1409e-9 is the only remaining
packet that writes `Closes #1409`. No earlier packet writes `Closes`.

### #1454 — Shadow bias and normalBias as raw addends (M)

Ledger delta **0**. `Closes #1454`. Depends on **#1387b merged** so the two
packets do not edit the shadow depth path at once. Branch from `main` after
that merge. Do not stack on the #1387 branch.

r187 `ShadowNode.js` does `coordZ.add(bias)` (or `sub` when
`reversedDepthBuffer`). `normalBias` is `normalWorld.mul(normalBias)`, a
world-space offset, not a fraction of far−near. Point shadows use
`getPointShadowDepthFn` in `PointShadowNode.js`, which adds `bias` in the
depth function. fourJS scales bias by the clip range in
`packages/render-webgl/src/gl-shadow-atlas.ts` (the issue cites line 61) and
in the WebGPU point-shadow depth path. #1450 credited only bias 0.

Files: those shadow depth paths, a new
`tests/browser/fixtures/shadow-bias-page.mjs`,
`shadow-bias-expected.mjs`, `tests/browser/shadow-bias.spec.ts`,
`tests/browser/webgpu/shadow-bias.spec.ts`, and a short migration note in
`docs/guides/three-light-functions.md`. Do not edit the #1380 or #1387
fixtures. Do not re-credit shadow-node names.

CPU: pick near, far, and a bias where `bias` and `bias / (far - near)` move
the shadow edge to different receiver texels. Assert the texel that matches
the raw addend. Include directional, spot, and point lights, and a non-zero
`normalBias`.

**Challenger targets**

- The scaled interpretation and the raw interpretation disagree on the chosen texel. The test fails if fourJS still scales.
- bias 0 still matches the old fixture's edge.
- Reversed depth subtracts bias. It does not add it.
- `normalBias` along the geometric normal moves the edge. A zero normal does not.
- Existing scenes that passed a fractional bias need the migration note. Do not silently reinterpret without the note.

### #1388 — Contact shadows (S, documented absence)

Ledger delta **0**. `Closes #1388`. Depends on nothing.

Verified on `aa1c1e209`: this is **not** already recorded.

- `docs/R187-POSTPROCESSING.md` lists the 30 r187 postprocessing modules
  and has no contact-shadow row.
- No package test lists `examples/jsm/postprocessing` for a `/contact/i`
  filename.
- `TODO.md` still says "contact shadows remain".

Searched `three@0.187.0` `examples/jsm/postprocessing` (30 files) and the
package tree for a filename containing `contact`. There is no
contact-shadow module and no `ContactShadows` export. Do not invent
`ContactShadowsNode`. Do not rename SSAO. Do not add a GPU pass.

Template: `docs/R187-POSTPROCESSING.md` table. Copy a row. Add one
"Absence" row after the last pass.

Files: `docs/R187-POSTPROCESSING.md`, new
`packages/render/tests/r187-contact-shadow-absence.test.ts` that
`readdirSync`s `node_modules/three/examples/jsm/postprocessing` and
fails if any filename matches `/contact/i`, and asserts the doc row
contains `0.187.0` and `not in r187`. `TODO.md` drops the open
contact-shadow claim. `docs/R187-PARITY-STATUS.md` one sentence.

**Challenger targets**

- The test fails if the directory check is deleted.
- SSAO's page is not linked as the contact-shadow comparison.
- The issue is not closed by a new pass with a made-up r187 name.
- WebGL and WebGPU pixels are not claimed.
- `parity-score.json` is unchanged.

### #1403 — Node-material customization (two PRs from `main`)

Ledger delta **0**. The class names `PointsNodeMaterial`,
`SpriteNodeMaterial`, and `Line2NodeMaterial` are **not** in the 819
`three/tsl` keys (`node tools/docs/three-tsl-inventory.mjs --json`). Do
not add them to `parity-score.json`.

Verified on `aa1c1e209`: `docs/R187-MATERIALS.md` still says point and
sprite per-node overrides are unverified and wide-line node customization
is open. There is no `node-points-sprite-page.mjs`. #1403a was never
built. Do not start #1403b until #1403a is on `main`.

r187 constructors take `(parameters)`. `positionNode` and `scaleNode` are
fields on `SpriteNodeMaterial.js`. `PointsNodeMaterial.js` extends
`SpriteNodeMaterial` and adds `sizeNode`. `colorNode` and `opacityNode`
are fields on `NodeMaterial`. Import the three classes from
`three/webgpu`. Confirmed in r187 `src/Three.WebGPU.js`
(`export * from './materials/nodes/NodeMaterials.js'`) and
`src/materials/nodes/NodeMaterials.js`
(`export { default as Line2NodeMaterial } from './Line2NodeMaterial.js'`
and the Points/Sprite lines). `tests/browser/fixtures/dashed-screen-lines-page.mjs`
already constructs `new Three.Line2NodeMaterial`. Do **not** import these
from `three/src`. `three/tsl` is the TSL factory bundle and does not
re-export the class; use `three/webgpu`.

Template: `tests/browser/fixtures/point-width-page.mjs` (already uses
`T.PointsNodeMaterial` from `three/webgpu`) and
`tests/browser/fixtures/camera-sprite-page.ts`. Copy. Do not edit them.

**#1403a** — `Part of #1403`. Ledger **0**. Points and sprites only. Do
not write `Closes`.

Files to create: `tests/browser/fixtures/node-points-sprite-page.mjs`,
`node-points-sprite-expected.mjs`, `node-points-sprite-check.ts`,
`tests/browser/node-points-sprite.spec.ts`,
`tests/browser/webgpu/node-points-sprite.spec.ts`. Edit point and sprite
paths under `packages/materials` (the builders `point-width-page.mjs` and
`camera-sprite-page.ts` already construct). Append exports in
`packages/materials/src/index.ts` only if a new symbol is required. Update
the `PointsNodeMaterial, SpriteNodeMaterial` row in
`docs/R187-MATERIALS.md`. Do not edit line materials, `wide-line-page.ts`,
or `dashed-screen-lines-page.mjs`.

CPU / pixels, both WebGL2 and WebGPU:

- Orthographic camera, 32×32, pixel ratio 1.
- Points: r187 `new PointsNodeMaterial({ positionNode, colorNode })` on a
  `Sprite` (r187 docs: size honors `sizeNode` only on Sprite, not on
  `Points` under WebGPU). `positionNode = vec3(0.25, 0, 0)` moves the
  coverage by 0.25 on X versus `positionNode` omitted. `colorNode =
vec3(0.2, 0.4, 0.6)` is that RGB at the new center. `opacityNode = 0.5`
  over clear `(1, 1, 1, 1)` is not opaque `0.2, 0.4, 0.6`.
- Sprites: r187 `new SpriteNodeMaterial({ scaleNode, colorNode })`.
  `scaleNode = 2` doubles coverage versus `scaleNode = 1` on the same
  `Object3D.scale`. A 1×1 white map is enough.

**Challenger targets (#1403a)**

- `positionNode` omitted and `positionNode = vec3(0.25, 0, 0)` disagree on
  the same texel.
- `scaleNode = 1` and `scaleNode = 2` disagree on coverage.
- `opacityNode = 0.5` is not identical to `opacityNode = 1`.
- Line materials and `wide-line-page.ts` are unchanged.
- The page imports `PointsNodeMaterial` and `SpriteNodeMaterial` from
  `three/webgpu`, not `three/src`.

**#1403b** — `Closes #1403` after #1403a is on `main`. Ledger **0**.

r187 `src/materials/nodes/Line2NodeMaterial.js`: `lineColorNode` getter
returns `colorNode`; the setter calls `warnOnce` and assigns `colorNode`
(deprecated since r185). Import `Line2NodeMaterial` from `three/webgpu`
(confirmed; see above). `blending` defaults to `NoBlending`.

Template: PR **#1485** for dual-backend readback. Camera from
`tests/browser/fixtures/wide-line-page.ts`. Do not edit that file, the
#1403a fixture, or `dashed-screen-lines-page.mjs`.

Files to create: `tests/browser/fixtures/node-wide-line-page.mjs`,
`node-wide-line-expected.mjs`, `node-wide-line-check.ts`,
`tests/browser/node-wide-line.spec.ts`,
`tests/browser/webgpu/node-wide-line.spec.ts`. Edit the wide-line material
under `packages/materials`. Append `index.ts` only if needed. Update the
`Line2NodeMaterial` row in `docs/R187-MATERIALS.md`. Leave the points row
to #1403a.

CPU: segment `(-0.5, 0, 0)` to `(0.5, 0, 0)`, pixel width 4, orthographic.
`colorNode = vec3(0.2, 0.4, 0.6)` matches the center texel on fourJS, r187,
and the CPU. The same segment with `material.color` red and no `colorNode`
does not match that texel. A host test in
`packages/materials/tests/line2-node-color.test.ts` assigns
`lineColorNode` and asserts the value is `colorNode`.

**Challenger targets (#1403b)**

- Setting `material.color` without `colorNode` fails the color row.
- `lineColorNode` writes through to `colorNode` and is not a second output.
- A default material with no overrides is not the test.
- The points fixture from #1403a is not edited.
- The page does not import `three/src`.

### #1404 — Volume node materials (M)

Ledger delta **0**. `Closes #1404`. Depends on nothing. `VolumeNodeMaterial`
is not one of the uncredited `three/tsl` names. Do not add it to the
score.

Verified on `aa1c1e209`: `docs/R187-MATERIALS.md` Volume row still says
"Arbitrary upstream volume sampling graphs remain open." The compared
fixture is `tests/browser/fixtures/scalar-volume-page.ts` against add-on
`VolumeRenderShader1`, **not** `VolumeNodeMaterial`. Do not edit that
page.

r187 `src/materials/nodes/VolumeNodeMaterial.js`: `constructor(parameters)`,
`this.steps = 25`, `this.offsetNode = null`, `this.scatteringNode = null`,
`this.lights = true`, `this.transparent = true`, `this.side = BackSide`,
`depthTest`/`depthWrite` false. `setupLightingModel()` returns
`VolumetricLightingModel`. Import `VolumeNodeMaterial` from
`three/webgpu` (`NodeMaterials.js` exports it).

Template: camera and 16³ field setup from `scalar-volume-page.ts`, rewritten
as a node-material page. Copy. Do not edit the original.

Files to create: `tests/browser/fixtures/volume-sampling-graph-page.mjs`,
`volume-sampling-graph-expected.mjs`, `volume-sampling-graph-check.ts`,
`tests/browser/volume-sampling-graph.spec.ts`,
`tests/browser/webgpu/volume-sampling-graph.spec.ts`. Edit the native
volume path that the new page constructs (`packages/render/src/scalar-volume.ts`
and/or a new helper next to it). Do not grow `scalar-volume-page.ts`.
Update the Volume row in `docs/R187-MATERIALS.md`.

CPU: a unit box of constant density `0.5`, camera looking down −Z, center
ray of length 1. Optical depth = `0.5 * (1 / steps) * steps` = `0.5`.
Transmittance = `exp(-0.5)`. Rows: `steps = 8` and `steps = 32` (not 25).
`scatteringNode = null` keeps transmittance grey. A non-null
`scatteringNode` (r187 `Fn` returning a constant `vec3(1, 0, 0)` times
density) tints the center red; the two center texels must differ. Density
`0` leaves the clear colour. Both WebGL2 and WebGPU.

**Challenger targets**

- `steps = 25` is not the only row. 8 and 32 both run.
- An opaque unlit cube is not a volume march.
- `scatteringNode` null and non-null disagree at the center.
- Density 0 equals the clear colour on both engines.
- `scalar-volume-page.ts` is byte-identical to `main`.

### #1408 — Additional loader and exporter fixtures (four PRs from `main`)

Ledger delta **0**. Distinct from #1386 (USDZ tangents) and from #1402
(texture JSON writer, PR #1488). These four packets do **not** edit
`three-scene-writer.ts` or `three-texture.ts`, so they do not wait on
#1383d and do not collide with #1402b.

Each PR moves one family from "native path, scoped fixture" to "compared
against r187" in `docs/guides/three-loader-modules.md` or
`docs/R187-EXPORTERS.md`. Do not write `Closes` except in #1408d after
the other three are on `main` and the TODO bullet no longer lists this
work.

Template: `packages/assets/tests/mtl.test.ts` (structure only; it does
**not** call r187 today).

**#1408a** — `Part of #1408`. Material extension: MTL. New
`packages/assets/tests/mtl-r187.test.mjs`. Import r187 `MTLLoader` from
`three/addons/loaders/MTLLoader.js` (that path is an add-on, not
`three/src` node core). Parse one `.mtl` string with `newmtl`, `Kd 0.9 0.2 0.1`,
`Ks 1 1 1`, `Ns 32`, `map_Kd -s 2 3 -o -0.5 1 red.png`. Deep-compare
fourJS `createMtlLoader()` diffuse, specular, shininess, and map scale /
offset against r187 `MTLLoader.parse`. Do not edit `mtl.test.ts`. Update
the `MTLLoader.js` row in `docs/guides/three-loader-modules.md`.

**#1408b** — `Part of #1408`. Animation clip: MDD. `xyz.test.ts` only
checks byte limits. There is no r187 MDD comparison. New
`packages/assets/tests/mdd-r187.test.mjs`. Do not edit `xyz.test.ts`. Import r187 `MDDLoader` from
`three/addons/loaders/MDDLoader.js`. Build a two-frame, one-point cache
(times `0` and `1`, positions `(0,0,0)` then `(2,0,0)`). Compare
`parseMdd` / `createMddLoader` duration, point count, sample at `t = 0`
and `t = 0.5` against r187. `t = 0.5` must be `(1,0,0)`, not a copy of
`t = 0`. Update the `MDDLoader.js` row in the loader guide.

**#1408c** — `Part of #1408`. External image: TGA. Native decoder is
`createTgaTextureLoader` in `packages/assets/src/tga.ts`.
`packages/assets/tests/texture.test.ts` already decodes TGA bytes but does
not call r187. New `packages/assets/tests/tga-r187.test.mjs`. Import r187
`TGALoader` from `three/addons/loaders/TGALoader.js`. Use a 2×1 uncompressed
24-bit TGA whose first pixel is `(255, 0, 0)` and last is `(0, 0, 255)`.
Compare decoded byte length, first RGBA, and last RGBA. Do not assert the
same pixel twice. Update the `TGALoader.js` row in the loader guide.

**#1408d** — `Closes #1408` after #1408a–c are on `main` and the TODO
bullet "Extend file-format and JSON fixtures" no longer lists remaining
families. Write-then-read round trip: OBJ. New
`packages/fourjs/tests/obj-roundtrip-r187.test.mjs`. Export one triangle
through native `exportMeshSceneObj`, reload with native OBJ loader and
with r187 `OBJLoader.parse` / `OBJExporter.parse`. Compare vertex count
and the three positions. Update `docs/R187-EXPORTERS.md` OBJ row. If that
TODO bullet still lists work, this PR body is only `Part of #1408` plus
what is left.

**Challenger targets**

- A non-null loader result is not a comparison; named fields must match r187.
- `t = 0` and `t = 0.5` differ for the MDD track.
- TGA first and last pixels are different asserts.
- `usdz-blend-shapes.ts` is not edited.
- `three-texture.ts` / `three-scene-writer.ts` stay with #1402.

### #1407 — `.four` binary package (three PRs from `main`)

Ledger delta **0**. #1405 is not a dependency. There is no r187 export.
Verified on `aa1c1e209`: `docs/COMPATIBILITY.md` still has the row
"`.four` binary package (§79) … not implemented (A-16)".
`packages/fourjs/src/scene-serializers.ts` is the JSON writer. Do not
replace it with the binary writer.

Read `docs/SPECIFICATION.md` §79–§80 before writing bytes. Version the
format independently of package semver. Template: the JSON round trip in
`packages/fourjs/src/scene-serializers.ts` and
`packages/fourjs/tests/three-scene-writing.test.mjs` (structure only; the
new tests are binary).

**Contract (owner decision, Tom):** the byte layout lives only in
[`docs/guides/four-binary.md`](../guides/four-binary.md) and in
`FOUR_BINARY_*` in `@fourjs/serialization`. It is a 16-byte little-endian
header (`FOUR`, format version, flags, `headerBytes`, chunk count,
`byteLength`), 8-byte chunk records (`SCEN` / `MANI` / `BLOB` / reserved ids),
and a `SCEN` payload that is exactly `encodeSceneDocument` bytes — not the
older numeric-tag sketch that used `uint32` section counts and tags `1`/`2`/`3`.
#1407b and #1407c implement that guide; do not invent a second layout.

**#1407a** — `Part of #1407`. Create `docs/guides/four-binary.md` with the
contract above. Change `tools/generate-compatibility.mjs` so the generated
compatibility row names version `1` instead of "not implemented (A-16)".
Regenerate `docs/COMPATIBILITY.md`. Do not hand-edit the generated block.
No writer. `bun run check-compat` stays green.

**#1407b** — `Part of #1407` after #1407a is on `main`. Writer in
`packages/serialization` (new `four-binary-writer.ts`, exported from that
package's index). Test
`packages/serialization/tests/four-binary-writer.test.ts`: one scene with
one child node. Assert the magic, version `1`, and that the `SCEN` payload
equals `encodeSceneDocument` for that document. Follow
`docs/guides/four-binary.md`; do not revive the retired numeric-tag sketch.
No reader in this PR.

**#1407c** — `Closes #1407` after #1407b is on `main`. Reader
`four-binary-reader.ts`, truncated and corrupt rejection (§96), and a
double round trip to the same bytes. A file truncated in the middle throws
`FourError` with the same code the JSON reader already uses for corrupt
input (search `scene-serializers.ts`; do not add a second code if one
exists). It does not return a partial scene. A length prefix larger than
the remaining bytes throws. Unknown tags are kept as opaque bytes and
written back unchanged (§80).

**Challenger targets**

- The same scene written twice is byte-identical.
- A JSON object is not accepted as the binary format.
- Truncation does not yield a one-node scene.
- The reader does not execute bytes from the file.
- `check-compat` fails if the version row is hand-edited out of sync with the generator.

### #1410 — Multi-channel SDF text (two PRs from `main`)

Ledger delta **0**. No r187 text SDF export. Verified on `aa1c1e209`:
`packages/text/src/sdf-atlas.ts`, `packages/fourjs/src/sdf-text-material.ts`,
and `tests/browser/fixtures/sdf-text-page.mjs` exist from #1372.
`packages/text/README.md` still says the application supplies the distance
field. `docs/AUDIT-120.md` still lists multi-channel fields and font
rasterization as remaining.

Template: `sdf-text-page.mjs` and `sdf-text-check.ts`. Copy. Do not edit
them.

**#1410a** — `Part of #1410`. MSDF atlas and a median-of-three shader.
Create `packages/text/src/msdf-atlas.ts` (do not grow `sdf-atlas.ts` past
the median helper it needs; if the median fits in `sdf-atlas.ts` under the
line budget, keep it there and say so). Append the export in
`packages/text/src/index.ts`. Extend
`packages/fourjs/src/sdf-text-material.ts` with a median sample path.
Create `tests/browser/fixtures/msdf-text-page.mjs`,
`msdf-text-expected.mjs`, `msdf-text-check.ts`,
`tests/browser/msdf-text.spec.ts`,
`tests/browser/webgpu/webgpu-msdf-text.spec.ts`, and
`packages/text/tests/msdf-atlas.test.ts`.

CPU: channels `0.2`, `0.8`, and `0.5` have median `0.5`. A second triple
`0.1`, `0.2`, `0.9` has median `0.2` (the mean is `0.4`, so a mean
implementation fails). A right-angle corner in a fixture glyph (an L of
known texels in the test, not a system font) stays a corner in the
coverage: the inner texel is 0 and the outer elbow texel is 1.

**#1410b** — `Closes #1410` after #1410a is on `main`. Bounded TrueType/CFF
decode in `packages/text/src/opentype.ts` that writes the atlas #1410a
reads, so the caller does not pass a distance field. Read the size limit
already enforced in that file and reject a font above it with the existing
error. Update `packages/text/README.md` and the MSDF sentences in
`docs/AUDIT-120.md` only in this PR. Do not edit `text-layout.ts` (that is
#1411). Do not start #1411's files.

**Challenger targets**

- The single-channel `sdf-text-page.mjs` is unchanged and does not satisfy the median assert.
- Median is not the mean. `0.1`, `0.2`, `0.9` must be `0.2`.
- The CFF path rejects a file over the size limit `opentype.ts` already documents.
- #1411 files (`text-layout.ts`, `shaping.ts`) are not edited.
- WebGL2 and WebGPU both read the median texel.

### #1428 — RenderOutputNode black at pixel ratio 2, then credit `renderOutput` (S)

Ledger delta **+1** (`renderOutput`) after a non-black DPR-2 row.
`Closes #1428`. `RenderOutputNode` the class is already in the score. Do not
add it again. Do not credit `renderOutput` while the DPR-2 result is the
clear color.

Template: the existing `RenderOutputNode` rows. New page
`tests/browser/fixtures/shader-render-output-dpr-page.mjs`,
`shader-render-output-dpr-expected.mjs`, `shader-render-output-dpr-check.ts`,
and both Playwright specs. Do not edit `screen-coordinate-page.ts` or
remainder-a files.

The page sets pixel ratio 2 on both renderers before the first render, draws
a known color through `renderOutput(color, toneMapping, outputColorSpace)`
and through `new RenderOutputNode(...)`, and matches fourJS, r187, and the
CPU tone curve. Pixel ratio 1 is a second row and must also match.
`renderOutput` argument order is color, then tone mapping, then output color
space (r187 `RenderOutputNode.js`).

**Challenger targets**

- Pixel ratio 2 is not skipped.
- A black clear with a black result fails; the tone-mapped color must differ from the clear on both engines.
- Argument order stays color, tone mapping, output color space. Reversed arguments must not match.
- The DPR is set before the first r187 WebGPU render.
- remainder-a's files are not edited.
- `RenderOutputNode` is not duplicated in `parity-score.json`.

### #1411 — Text layout (four PRs from `main`)

Ledger delta **0**. No r187 export. Verified on `aa1c1e209`:
`layoutText` is already exported from `packages/text/src/index.ts`.
`docs/AUDIT-120.md` still lists automatic mixed-direction paragraphs,
multiple-font fallback, rich spans, and text along a path as remaining.
HarfBuzz already shapes Arabic when the test passes an explicit direction.
That is not this issue.

Do not edit `sdf-atlas.ts`, `msdf-atlas.ts`, or `packages/text/src/index.ts`.
#1410a owns the index append. #1411 may run beside #1410a for that reason.
It still must not run beside #1410b or #1413d, because #1411d edits
`docs/AUDIT-120.md`.

Files: `packages/text/src/text-layout.ts`, `shaping.ts`,
`packages/text/src/harfbuzz/`, new tests under `packages/text/tests/`.
The reference is the Unicode Bidirectional Algorithm (UAX #9) and the font
files already committed next to `packages/text/tests/harfbuzz.test.ts`.
Land in this order, each branched from `main` after the previous merge,
because they share `text-layout.ts`. Not stacked.

Template: `packages/text/tests/harfbuzz.test.ts`. Copy the font loading.
Do not edit that file.

**#1411a** — `Part of #1411`. New
`packages/text/tests/bidi-paragraph.test.ts`. Arabic then Latin in one
paragraph, with a neutral ` ` between the runs, reorders to the visual
order UAX #9 specifies for a base direction of left-to-right. Assert glyph
ids and x positions, not a screenshot. An explicit-direction call that
#1372 already covers stays in the old test.

**#1411b** — `Part of #1411`. New
`packages/text/tests/font-fallback.test.ts`. Edit `shaping.ts`. The second
font is used only for code points missing from the first. A code point the
first font has keeps the first font's glyph id.

**#1411c** — `Part of #1411`. New
`packages/text/tests/rich-span.test.ts`. A span with a different size
changes only that span's advances. The previous span's x positions are
unchanged.

**#1411d** — `Closes #1411` after #1411c is on `main`. New
`packages/text/tests/text-on-path.test.ts`. Each glyph origin sits at the
path distance equal to the accumulated advance along a unit square's first
edge (a straight segment of length 1, so the expected x is the advance
sum). Update the layout sentences in `docs/AUDIT-120.md` only here.

**Challenger targets**

- Latin-only shaping does not close the issue.
- Fallback does not replace a code point the first font has.
- A span size change does not move the previous span.
- Path distance is the advance sum, not the glyph index.
- The bidi test includes a neutral character between the two runs.

### #1412 — Named layers (two PRs from `main`)

Ledger delta **0**. #1501 added collider group derivation and Rapier
packing tests. #1530 completed effect inclusion. The §120 audit also
links named pointer filtering and editor/debug ordering tests. Preserve
the explicit rejection of values above 65535 for each Rapier half.

**#1412a** — `Part of #1412`. Files: `packages/scene/src/layers.ts` (only if
a named layer does not already return a stable bit — read it first and
prefer not to edit it), `packages/physics/src/collider.ts`,
`packages/physics-rapier/src/conversions2d.ts` (callers only; do not change
the throw), `tests/integration/scene-layers.test.ts` (append; do not
replace). Template: that integration test.

A named layer maps to a stable bit. Two bodies whose membership bit and
filter bit overlap collide once. Two bodies on different bits do not
collide. Bit index 15 (value `32768`) round-trips through
`packInteractionGroups`. Bit index 16 (value `65536`) throws the existing
`FourError` (`INVALID_APPLICATION_STATE`), not a `RangeError`, and the test
asserts that class, code, and message. Document the 16-bit limit
next to the throw. Do not drop the high bit and continue.

**#1412b** — `Closes #1412` after #1412a is on `main`. Post-process
inclusion on the effect pass in `packages/render/src/effect-pass.ts` (a
new mask field). Do not edit `packages/render/src/batch.ts`; that mask is
the view filter. New `packages/render/tests/effect-pass-layers.test.ts`.
A pass included for layer A does not run on an object that is only on
layer B. Update the layers paragraph in `docs/AUDIT-120.md` only here.

**Challenger targets**

- Truncating bit 16 to 16 bits fails the test. The existing `FourError` is the expected result.
- A test that only checks the layer name string does not prove filtering.
- Bit 0 and bit 16 are different. Bit 15 is inside the Rapier half.
- Two bodies on the same bit collide once, not zero times.
- The post-process test uses a layer the physics test did not hard-code as "always included".

### #1413 — 2D paths (four PRs from `main`)

Ledger delta **0**. No r187 export is required. The four packets provide
`Path.offset` (#1502), crossing and touching contours through `Path.fillRings`
(#1506), centred coverage ramps through `triangulateFringe` (#1540) and
stable segment IDs through `PathStrokeSegments` (#1413d). The §120 audit
links the package and browser evidence for each capability.

The reference is §51 and §52 of `docs/SPECIFICATION.md`. Where you also
call three.js `Shape` or `ShapeUtils`, cite the method from
`src/extras/core/Shape.js` or `src/extras/ShapeUtils.js` in r187. Import
those from `three` only in a package test that does not also import
`three/tsl`. A browser fixture follows the #1486 rule.

They share `packages/geometry/src/path.ts` and `tessellation.ts`. Land in
order, each branched from `main` after the previous merge. Not stacked.
Each PR adds a package test and a new browser spec. Do not edit
`tests/browser/shape-paint.spec.ts`. Do not run #1413c beside #1403b
(both touch materials). Do not run #1413d beside #1410b or #1411d
(`docs/AUDIT-120.md`).

Template: `packages/geometry/tests/stroke.test.ts` and
`packages/geometry/tests/tessellation.test.ts`. Copy. Do not edit them.

**#1413a** — `Part of #1413`. `Path.offset` returns a `Path`. Joins and
caps follow §58. New `packages/geometry/tests/path-offset.test.ts` and
`tests/browser/fixtures/path-offset-page.mjs` plus
`tests/browser/path-offset.spec.ts` (WebGL2 is enough; add the webgpu
spec only if the page uses a GPU backend). Offset of a unit square
centered at the origin by `0.5` with miter joins is a square of side `2`
on the same center. A bevel join on the same square is a chamfer of
length `0.5 * sqrt(2)` at the corner, not the miter square. Returning a
mesh fails this packet. Edit `path.ts` only.

**#1413b** — `Part of #1413` after #1413a is on `main`. Crossing and
touching contours. New `packages/geometry/tests/path-bowtie.test.ts` and
`tests/browser/fixtures/path-bowtie-page.mjs` plus
`tests/browser/path-bowtie.spec.ts`. `fillRings` is the function under test.

**The bowtie is not a fill-rule discriminator, and an earlier draft of this
paragraph said it was.** For `(0,0)-(1,1)-(0,1)-(1,0)` closed, the upper lobe
has winding number `+1` and the lower lobe `−1`; the crossing itself is one
point. Neither rule reads the _sign_ of a winding number — nonzero asks for "not
zero", even-odd for "odd" — so **both rules fill both lobes** and a bowtie's
total area is `0.5` under either. Sample `(0.5, 0.8)` and `(0.5, 0.2)`, which
are inside the two lobes, are filled under both; `(0.2, 0.5)` and `(0.8, 0.5)`,
on the concave waists beside the crossing, are empty under both.

The fixtures that do separate the rules:

- a **pentagram** drawn as one self-crossing contour, whose centre pentagon
  winds **twice** — filled by nonzero, empty by even-odd. Its total area is
  `1.122570` under nonzero and `0.775677` under even-odd (the difference is the
  `0.346893` centre pentagon).
- two **overlapping same-direction squares** in one path: the overlap winds
  `+2`, so nonzero fills it (`7` total) and even-odd clears it (`6`).
- the **opposite-direction** pair: the overlap winds `0`, empty under both
  (`6` each).

Plus two **touching** cases — squares sharing one vertex, and squares sharing an
edge — which must each produce two regions, both triangulable, with total area
`2`. Every area and interior point is asserted from the **triangulated output**,
not from ring counts. r187 is the reference through `ShapeUtils.area` for the
pieces and `ShapePath.toShapes` for the nesting cases; r187's `triangulateShape`
refuses a self-crossing outline, so it is not the crossing reference.

If `fillRings` cannot answer these, fix it at the root — the arrangement a
crossing contour cuts the plane into is the only honest answer, and this packet
is where `path.ts` gains it. Ledger delta 0.

**#1413c** — `Part of #1413` after #1413b is on `main`. Antialias fringe
in `tessellation.ts` and `ShapeMaterial` coverage. New
`packages/geometry/tests/path-fringe.test.ts`,
`tests/browser/fixtures/path-fringe-page.mjs`,
`path-fringe-expected.mjs`, `tests/browser/path-fringe.spec.ts`, and
`tests/browser/webgpu/path-fringe.spec.ts`. A horizontal edge of a unit
square is coverage `0.5` at the pixel whose center lies on the edge, `1`
one pixel inside, and `0` one pixel outside. Edit the shape material that
already consumes tessellation output. Do not edit `shape-paint.spec.ts`.

**#1413d** — `Closes #1413` after #1413c is on `main`. Rebuilding segment
2 does not change segment 0's vertices. New
`packages/geometry/tests/path-segment-rebuild.test.ts`. Give each path
segment an id (the `R-24` gap in `tessellation.ts`). Edit segment 2's
endpoint and assert segment 0's vertex buffer is byte-identical. Update
`docs/AUDIT-120.md` only here.

**Challenger targets**

- A bevel join is not asserted with the miter expected path.
- A crossing contour's fill is asserted from its triangulated output, never from a ring count.
- Both fill rules paint a bowtie's two lobes; the pentagram's centre is where they differ.
- The boundary pixel is 0.5, not 0 or 1.
- Segment 0's vertex buffer is unchanged after a segment 2 edit.
- #1413a does not say `Closes`.

### #1414 / #1415 — not this sprint

Out of scope. #1414 is owner-run hardware. #1415 is Phase 2 (the 1,332-name
surface) and waits until the 819 TSL names and listed doc gaps are done,
then files child issues (do not pre-create hundreds). Do not implement
either in these batches.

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
