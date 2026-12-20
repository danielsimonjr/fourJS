# Babylon.js functional parity

[Tracking issue #1756](https://github.com/danielsimonjr/fourJS/issues/1756) · [Plan and acceptance tests](plans/BABYLON-PARITY-PLAN.md) · [Machine-readable inventory](babylon-surface.json)

The starting point is [fourJS 373be66](https://github.com/danielsimonjr/fourJS/tree/373be6693227e700dd96f59cb2145720fcc50027) and the published [Babylon.js 9.40.0 core](https://github.com/BabylonJS/Babylon.js/tree/b585b0e5d50531d419199d225f272a4cbd52b839/packages/dev/core/src). The first implementation adds native math, geometry and animation operations. Applications still need explicit porting. There is no Babylon import alias or general scene translator.

## What transfers today

| Workflow                                      | Verified in this change                                                                                                          | Boundary                                                                                                                                         |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Geodesy and sampling](BABYLON-MATH.md)       | WGS 84 constants, 7,203 angle and altitude combinations, 1,536 Halton pairs                                                      | 126 inverse cases and both local frame conventions. Deep interior points are excluded.                                                           |
| [Mesh construction](BABYLON-GEOMETRY.md)      | 81 tiled ground meshes with UV seams, normals and converted indices                                                              | fourJS returns geometry. Supply the material and mesh. Ribbon and extrusion closure tests compare topology. Other builders have a source review. |
| [Animation](BABYLON-ANIMATION.md)             | Include and exclude masks, name edits, 192 membership and retention assertions. Playback tests check ordered events and release. | Masked targets rejoin a shared clock. Independent animation clocks and events need separate comparisons.                                         |
| [Cameras and rendering](BABYLON-RENDERING.md) | 20 right-handed orbit poses and aim directions using NullEngine                                                                  | Projection and selected material samples compared on both backends. Broader lighting and shadow comparisons remain.                              |
| [Scene and runtime](BABYLON-RUNTIME.md)       | Duplicate-name lookup diverges when a transform precedes a mesh                                                                  | Track object identity across import. Physics adapters, navigation, device input, spatial audio and XR require lifecycle and device evidence.     |
| [Assets and tooling](BABYLON-ASSETS.md)       | Material selection and reset work for required and optional glTF variants. Export snapshots the active material.                 | Loader and writer names are inventoried separately. A successful parse can lose behavior.                                                        |

The first four rows include [native comparisons](../tools/babylon-native.test.mjs) or [camera comparisons](../tools/babylon-camera.test.mjs) in CI. Additional paired tests follow below. Source mappings elsewhere in the guides identify candidates for tests. The reference package is a root development dependency. The libraries have no runtime dependency on it.

## Shared scene comparisons (#1761–1764)

The [shared scene](../tools/babylon-scene.mjs) provides an asymmetric triangle, a nonuniform parent, two targets, two materials and three timestamps. The [GLB suite](../tools/babylon-assets.test.mjs) checks both required and optional variants and the [interaction suite](../tools/babylon-interaction.test.mjs) compares picking and event order. The [physics suite](../tools/babylon-physics.test.mjs) tests fixed steps, filtered queries, trigger changes and route clearance. Run these with the parity command below. The [browser checks](../tests/browser/fixtures/babylon-render-check.ts) compare view and projection matrices and seven linear pixel fixtures per backend. These run in the Chromium and WebGPU projects separately.

## Reading the inventory

The Node ESM root exposes **3,219 runtime names** across 47 contributing re-exports. Materials (704), meshes (394), FlowGraph (313), Misc (235) and post-processing (176) account for over half. A bulk name adapter would leave graph execution, lifecycle and data conventions unresolved. For example, a Babylon FlowGraph can dispatch events and keep state across frames. Translating that to a shader graph would lose both. Defer arbitrary graph execution until a trusted node registry, execution limits and cancellation have designs and tests.

The [inventory tool](../tools/check-babylon-parity.mjs) assigns each name to the first root re-export with identical binding value and reports all matching origins. The digest includes each name, its origins and its sorted own prototype method names. **11,035 method entries** count string-keyed function values per exported function prototype, including internals and aliases. This excludes inherited methods, accessors, instance fields, static methods, types and symbols. The method list is a review queue. It cannot detect a changed signature or body.

The initial build has **42 spelling matches** against the fourJS root and its module namespaces. These are search hints. For example, both engines expose a Scene, but lookup order differs. Conversely, a differently named builder can produce the same mesh. The inventory omits deep-only exports, optional registration, subpaths outside those namespaces and satellite packages such as loaders, serializers, GUI and inspector. Keep these denominators separate. No project-wide percentage follows from these counts.

## Reproduce and maintain

```sh
bun install --frozen-lockfile
bun run build
bun run check-babylon-parity
node tools/check-babylon-parity.mjs --json > /tmp/babylon-inventory.json
bun run check-parity-score
```

Inspect a row with `node -p 'require("/tmp/babylon-inventory.json").find(r => r.name === "Scene")'`. Candidate routes are properties on an ESM namespace imported as fourJS. After reviewing an intentional upgrade, regenerate with `node tools/check-babylon-parity.mjs --write`. A changed version, origin, name or method list fails the ordinary check. Native spelling changes are informational. The differential tests guard the behaviors above independently.

## Relationship to the Three.js review

[Issue #1373](https://github.com/danielsimonjr/fourJS/issues/1373) used a checklist as its plan of record. Its [ledger refresh](https://github.com/danielsimonjr/fourJS/issues/1400), [CI guard](https://github.com/danielsimonjr/fourJS/issues/1401), [public surface review](https://github.com/danielsimonjr/fourJS/issues/1415) and [physical evidence](https://github.com/danielsimonjr/fourJS/issues/1414) address different questions. All five issues were closed at review time. The [r187 status](R187-PARITY-STATUS.md) and [ledger](parity-score.json) supersede the opening estimates. The existing guard reports 815 of 819 TSL bindings credited and 482 reviewed comparisons among 513 non-TSL names, across 1,332 distinct names. Neither those counts nor a closed issue establishes device coverage.

This review keeps the same separation between inventories, behavioral evidence and device checks. It adds a checked-in plan and records differing behavior alongside positive comparisons. Babylon's root includes many engine internals, while the original TSL score tracked a selected shader entry point. Do not combine the scores.

## Lifecycle and migration evidence

- [Graph and effects](BABYLON-GRAPH.md) covers dependency checks, resize and pool accounting, render target resolve, compute capability and simulated device loss. The Babylon reference uses one sample. Its four-sample copy produced transparent black on the test host.
- [Particle simulation](BABYLON-PARTICLES.md) compares CPU lifetimes, GPU slot recycling, gradients and sprite sheet selection. Reusing a slot changes which particles count as alive.
- [Audio, XR and touch](BABYLON-HOSTS.md) covers simulated failures, orientation, gain, suspension and teardown. The maintainer deferred the physical checks in [#1767](https://github.com/danielsimonjr/fourJS/issues/1767). Headset, multitouch and live audio behavior remain unverified.
- [Application port](BABYLON-MIGRATION.md) exercises the built public entry points, inspects the production bundle and verifies debug panel teardown.
