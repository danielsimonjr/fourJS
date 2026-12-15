# r187 legacy utilities against fourJS

This table enumerates the **legacy and utility exports** of the `three@0.187.0`
core bundle — every `three`-route value export that is neither a
[`src/constants.js`](R187-CONSTANTS.md) binding nor a class — plus the core
bundle's deprecated names. It is the `#1406b` half of the constant-by-constant
and legacy utility audit; the constants half lives in
[R187-CONSTANTS.md](R187-CONSTANTS.md). The row set is read from the installed
package at test time:
[r187-legacy-utils.test.ts](../packages/core/tests/r187-legacy-utils.test.ts)
imports `node_modules/three/build/three.module.js` (the same runtime bundle
`node tools/docs/three-parity-inventory.mjs --json` enumerates for the `three`
route), subtracts the 211 `constants.js` bindings, classifies every remaining
export by its runtime shape, derives the deprecated names from the
`@deprecated` docblocks in the pinned `src` tree, and fails when a helper or
deprecated name is missing from this table, when a row names an export r187 no
longer has, when a recorded shape or deprecation release changes, or when a
`no equivalent` row's name turns up in the fourJS export scan. A helper that
exists on only one side is a row, not a skip.

That partition yields **16 module-level helpers** — 8 plain functions, 7
plain-object namespaces and 1 `LoadingManager` instance — plus the **2
deprecated class names** the core bundle still exports (`Clock`, `Source`),
for **18 rows**: **12** map to a real fourJS export and **6** record a
documented no-equivalent reason. Deprecated TSL helpers
(`directionToColor`, `label`, `cache`, …) belong to the `three/tsl` route
audit, not this table. No `three/tsl` name is credited here and
`docs/parity-score.json` stays at **815 of 819** (ledger delta 0).

## Module-level helpers

| r187 name               | r187 shape                                                   | fourJS name                                                    | fourJS surface                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------- | ------------------------------------------------------------ | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Cache`                 | `object · src/loaders/Cache.js`                              | no equivalent                                                  | r187's opt-in static cache behind `Cache.enabled`, keyed by loader and URL with add/get/remove/clear. fourJS keeps caching in `@fourjs/assets`' `AssetManager` (§76: per-loader dedup with reference counting, always on); no fourJS export carries this name.                                                                                                                                                                                                                                                                                                        |
| `Clock`                 | `class · src/core/Clock.js · deprecated r183`                | `packages/motion/src/clock.ts#Clock`                           | Deprecated upstream in favor of `Timer` — the constructor warns. fourJS accepts the name only as the `Clock` **type alias** of `TimeState` (PH-22l: there is no stateful clock class; the application owns the clock), so there is no runtime surface to accept and no deprecation shim.                                                                                                                                                                                                                                                                              |
| `ColorManagement`       | `object · src/math/ColorManagement.js`                       | `packages/math/src/color-management.ts#ColorManagement`        | r187's module singleton becomes a fourJS **class** whose instances scope conversions. Eight conversion/registry **functions** carry over (`convert`, `colorSpaceToWorking`, `workingToColorSpace`, `define`, `getPrimaries`, `getTransfer`, `getToneMappingMode`, `getLuminanceCoefficients` — fourJS takes and returns plain RGB arrays instead of `Color`-like objects). r187's public mutable `spaces` object is not exposed: fourJS keeps definitions in a private map behind `define` and `getSpace` (fourth divergence below). Spot-checked against r187 below. |
| `DefaultLoadingManager` | `instance of LoadingManager · src/loaders/LoadingManager.js` | no equivalent                                                  | fourJS has no global loader manager. `@fourjs/assets` constructs an `AssetLoadingLifecycle` per manager (`onStart`/`onProgress`/`onError`/`onLoad`) and injects it; nothing is shared implicitly.                                                                                                                                                                                                                                                                                                                                                                     |
| `MathUtils`             | `object · src/math/MathUtils.js`                             | `packages/math/src/math-utils.ts#MathUtils`                    | Member-by-member below. Divergence: r187's random members keep module-global state (`seededRandom` mutates a private `_seed`); fourJS randomness is explicit seeded streams (§33), so no fourJS member shares that hidden state.                                                                                                                                                                                                                                                                                                                                      |
| `ShaderChunk`           | `object · src/renderers/shaders/ShaderChunk.js`              | no equivalent                                                  | RFC 0012: fourJS does not accept shader-chunk includes or raw GLSL — the material and scene parsers reject them with `FourError` `UNTRUSTED_INPUT_REJECTED`.                                                                                                                                                                                                                                                                                                                                                                                                          |
| `ShaderLib`             | `object · src/renderers/shaders/ShaderLib.js`                | no equivalent                                                  | RFC 0012 again: there is no per-material-class shader program table; fourJS compiles backend programs from the typed graph.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `Source`                | `class · src/textures/TextureSource.js · deprecated r186`    | `packages/render/src/texture.ts#TextureSource`                 | Renamed to `TextureSource` upstream — the constructor warns and the alias exists only for compatibility. fourJS never accepted the `Source` spelling: the live surface is the structural, DOM-free `TextureSource` interface, and no fourJS export is named `Source`.                                                                                                                                                                                                                                                                                                 |
| `UniformsLib`           | `object · src/renderers/shaders/UniformsLib.js`              | no equivalent                                                  | fourJS materials declare typed uniform descriptors per material; there are no shared preset uniform tables to import.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `UniformsUtils`         | `object · src/renderers/shaders/UniformsUtils.js`            | `packages/materials/src/uniform-group.ts#MaterialUniformGroup` | The typed group clones and merges numeric scalar and vector snapshots. Later groups win. Arbitrary properties and textures are outside this operation.                                                                                                                                                                                                                                                                                                                                                                                                                |
| `WebGLUtils`            | `function · src/renderers/webgl/WebGLUtils.js`               | no equivalent                                                  | Internal to r187's `WebGLRenderer` (pixel-format and enum conversion). fourJS's format→GL mapping lives inside `packages/render-webgl/src/gl-constants.ts` and is not exported either.                                                                                                                                                                                                                                                                                                                                                                                |
| `createCanvasElement`   | `function · src/utils.js`                                    | `packages/fourjs/src/canvas-element.ts#createCanvasElement`    | Creates an XHTML canvas with block display using an explicit host document.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `error`                 | `function · src/utils.js`                                    | `packages/core/src/dev.ts#devError`                            | Reports an error to the development handler or host console. Runtime failures still use FourError.                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `getConsoleFunction`    | `function · src/utils.js`                                    | `packages/core/src/dev.ts#getDevConsoleFunction`               | Reads the current development handler. A null value selects the host console.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `log`                   | `function · src/utils.js`                                    | `packages/core/src/dev.ts#devLog`                              | Reports informational messages in development builds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `setConsoleFunction`    | `function · src/utils.js`                                    | `packages/core/src/dev.ts#setDevConsoleFunction`               | Routes development messages to a callback until replaced or cleared.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `warn`                  | `function · src/utils.js`                                    | `packages/core/src/dev.ts#devWarn`                             | Divergence: three's `warn` always logs with a `THREE.` prefix (routable through `setConsoleFunction`); fourJS routes author-facing warnings through the dev-only `devWarn` — `[fourJS]` prefix, silent in production builds (§85).                                                                                                                                                                                                                                                                                                                                    |
| `warnOnce`              | `function · src/utils.js`                                    | `packages/core/src/dev.ts#devWarnOnce`                         | Divergence: fourJS deduplicates by the caller's key (two nodes making the same mistake warn twice), not by message text; `resetDevWarnings()` is the test hook.                                                                                                                                                                                                                                                                                                                                                                                                       |

## MathUtils member by member

`MathUtils` is the one helper with a wide surface, so its 24 members get their
own rows (the inventory's member lists record functions and accessors only, so
the `DEG2RAD`/`RAD2DEG` data members are read from the module itself). **21**
map and **3** are documented no-equivalents; every mapped member is compared
against the r187 member at fixed inputs in the package test.

| r187 member                    | fourJS surface                                                   | check                                                                                                                        |
| ------------------------------ | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `DEG2RAD`                      | `packages/math/src/math-utils.ts#MathUtils`                      | exact value equality                                                                                                         |
| `RAD2DEG`                      | `packages/math/src/math-utils.ts#MathUtils`                      | exact value equality                                                                                                         |
| `ceilPowerOfTwo`               | `packages/math/src/math-utils.ts#MathUtils`                      | exact agreement at fixed inputs                                                                                              |
| `clamp`                        | `packages/math/src/math-utils.ts#MathUtils`                      | exact agreement at fixed inputs                                                                                              |
| `damp`                         | `packages/math/src/math-utils.ts#MathUtils`                      | exact agreement at fixed inputs                                                                                              |
| `degToRad`                     | `packages/math/src/math-utils.ts#MathUtils`                      | exact agreement at fixed inputs                                                                                              |
| `denormalize`                  | `packages/math/src/math-utils.ts#MathUtils`                      | exact agreement for normalized and float arrays                                                                              |
| `euclideanModulo`              | `packages/math/src/math-utils.ts#MathUtils`                      | exact agreement at fixed inputs                                                                                              |
| `floorPowerOfTwo`              | `packages/math/src/math-utils.ts#MathUtils`                      | exact agreement at fixed inputs                                                                                              |
| `generateUUID`                 | `packages/math/src/random-scalar.ts#sampleUuid`                  | both emit RFC-4122 v4-shaped strings; fourJS's is reproducible from a seeded stream while r187's draws `Math.random`         |
| `inverseLerp`                  | `packages/math/src/math-utils.ts#MathUtils`                      | exact agreement at fixed inputs                                                                                              |
| `isPowerOfTwo`                 | `packages/math/src/math-utils.ts#MathUtils`                      | exact agreement at fixed inputs                                                                                              |
| `lerp`                         | `packages/math/src/math-utils.ts#MathUtils`                      | exact agreement at fixed inputs                                                                                              |
| `mapLinear`                    | `packages/math/src/math-utils.ts#MathUtils`                      | exact agreement at fixed inputs                                                                                              |
| `normalize`                    | `packages/math/src/math-utils.ts#MathUtils`                      | exact agreement for normalized and float arrays                                                                              |
| `pingpong`                     | `packages/math/src/math-utils.ts#MathUtils`                      | exact agreement at fixed inputs                                                                                              |
| `radToDeg`                     | `packages/math/src/math-utils.ts#MathUtils`                      | exact agreement at fixed inputs                                                                                              |
| `randFloat`                    | no equivalent                                                    | fourJS composes ranges from seeded streams (`SeededRandom.nextRange`); there is no global random helper and no hidden stream |
| `randFloatSpread`              | no equivalent                                                    | same — range composition belongs to the caller's seeded stream                                                               |
| `randInt`                      | no equivalent                                                    | same — integer draws belong to the caller's seeded stream                                                                    |
| `seededRandom`                 | `packages/math/src/random-scalar.ts#createMulberry32`            | bit-identical Mulberry32: the r187 global-state stream and a fourJS stream from the same seed produce the same floats        |
| `setQuaternionFromProperEuler` | `packages/math/src/proper-euler.ts#setQuaternionFromProperEuler` | all six proper orders compared component-wise against r187                                                                   |
| `smootherstep`                 | `packages/math/src/math-utils.ts#MathUtils`                      | exact agreement at fixed inputs                                                                                              |
| `smoothstep`                   | `packages/math/src/math-utils.ts#MathUtils`                      | exact agreement at fixed inputs                                                                                              |

## Colour management spot check

The `ColorManagement` mapping is exercised against r187 member by member: all
eight members exist on the fourJS class, and the transfer, primaries, luminance
coefficients and tone-mapping mode of the two spaces both sides register by
default (`"srgb"`, and the working space) agree exactly, as do
`colorSpaceToWorking` / `workingToColorSpace` over a fixed input grid — the
r187 module spells the sRGB decode and encode with the same constants fourJS
uses (`0.0773993808`, `0.9478672986`, `0.41666`, thresholds `< 0.04045` and
`< 0.0031308`), so the comparison is exact. Four representational divergences
are recorded, not fixed:

- r187's working space is the module string `"srgb-linear"`
  (`LinearSRGBColorSpace`); fourJS spells it `"linear"` — the same divergence
  the [constants audit](R187-CONSTANTS.md) records for `LinearSRGBColorSpace`.
- r187 exposes one module-level singleton; fourJS exposes a class whose
  instances scope conversions, so the test constructs its own instance.
- fourJS registers `"display-p3"` (and more) out of the box, a superset of the
  two spaces r187's core module defines; the test asserts the superset exists
  without an r187 comparison.
- r187 exposes a mutable `spaces` registry object on the module singleton;
  fourJS registers spaces only through `define` and reads them through `getSpace`,
  with no public `spaces` handle.

## Native operations and their limits

The audit checks the six names without a direct counterpart against the fourJS export scan. The following probes distinguish the behaviors covered by native APIs from those specific to r187.

- `Cache` stores by key until `remove`/`clear`, and stays inert while
  `Cache.enabled` is `false`.
- `DefaultLoadingManager` fires `onStart` once per active batch, one
  `onProgress` per completed item and `onLoad` when the batch drains — the
  event order `@fourjs/assets`' `AssetLoadingLifecycle` mirrors without a
  global.
- `ShaderChunk` maps chunk names to GLSL strings and `ShaderLib` maps material
  names to uniform/program records — exactly the surface RFC 0012 declines.
- [Uniform snapshot checks](../packages/materials/tests/uniform-group.test.ts) compare `UniformsUtils.clone` and `UniformsUtils.merge` with independent typed scalar and vector values.
- `UniformsLib` supplies global templates. Each native graph declares its own uniforms.
- `Clock` warns on construction and still tracks time; `Source` warns on
  construction and still produces a texture source.
- `WebGLUtils` requires a live GL context. The [canvas comparison](../packages/fourjs/tests/core-host-r187.test.mjs) uses an injected document.
- [Diagnostic routing](../packages/core/tests/console-r187.test.mjs) compares callback identity, levels, parameters, repeated messages and restoring the host console. Development warnings keep their native prefix and caller-defined keys.
