# Finding class method comparisons for Three.js r187

At [fourJS revision 7b714e97](https://github.com/danielsimonjr/fourJS/commit/7b714e97cfe5095e781b68d0961e0c86cfc24666), tests contained **2,997 recognizable calls to 396 different original class methods** imported through `three` or `three/webgpu`. The scan considered 469 committed JavaScript and TypeScript test files that mention either route. Source locations help reviewers find an assertion, identify what the application can do through fourJS, and check its test result before recording functional parity.

## Reproduce the index

After `bun install --frozen-lockfile`, run the following commands. The first prints all 16 upstream source families at the revision above. The second writes searchable JSON for your current commit. Any locally available commit, tag or branch may be used with `--ref`. Both commands use the installed `three@0.187.0`.

```sh
node tools/docs/three-method-sites.mjs --ref 7b714e97cfe5095e781b68d0961e0c86cfc24666
node tools/docs/three-method-sites.mjs --ref HEAD --json > method-sites.json
```

In the JSON, `classes` gives each class’s source file, export routes and construction sites. `ownMethods` gives each recognized call’s file, one-based line and column, and the originally imported receiver class. For example, look up `three/webgpu:Renderer#copyFramebufferToTexture` to find calls through `WebGPURenderer`. The keys use `#` for prototype methods, `.` for statics and `@` for function-valued instance fields. Public subclasses share their declaring class’s row. Calls inherited from an unexported base appear separately under `externalBaseSites`. [Method index tool](../tools/docs/three-method-sites.mjs)

## Reading the counts

Of 407 distinct exported ES classes, 240 have an identifiable construction site. The catalog includes 4,952 string-named function properties on class objects and prototypes, plus 57 function-valued instance fields recognized in upstream source. Of those 5,009 methods, 396 have a call site and 4,613 remain unclassified by this scan. Objects exported on both routes count once. The two distinct `PMREMGenerator` implementations retain separate rows.

| Selected upstream source family | Classes constructed / exported | Methods with a recognizable call / catalogued |
| ------------------------------- | -----------------------------: | --------------------------------------------: |
| Math                            |                        20 / 27 |                                     120 / 515 |
| Core                            |                        20 / 27 |                                      70 / 199 |
| Renderers                       |                        14 / 35 |                                      40 / 496 |
| Cameras                         |                          5 / 6 |                                        8 / 25 |
| Geometries                      |                        21 / 21 |                                        0 / 38 |
| Nodes                           |                       55 / 137 |                                    21 / 3,113 |

The nodes count includes generated fluent method spellings such as `setXXXY` and `flipXXXY`. The renderer count includes 48 functions assigned directly by the r187 `WebGLRenderer` constructor. An inherited `BufferGeometry.dispose` call belongs to the core family. A geometry constructor may supply the entire vertex and UV output a test compares.

## Manually checked examples

| Original use                                                                 | fourJS behavior and what the assertion checks                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Vector3.addScaledVector` and static `SphericalHarmonics3.getBasisAt`        | The math tests compare scaled addition with an aliased input, and all nine harmonic coefficients for each sampled direction. In the same file, the loop over `getAt` and `getIrradianceAt` compares native RGB outputs through a computed property the scanner cannot name. [Math comparisons](../packages/math/tests/three-vector-arithmetic.test.ts)                                                                                                                                        |
| `StereoCamera.update`                                                        | Native left/right projection and world matrices and eye-layer masks are compared as focus changes. The camera guide maps all 25 methods on six camera prototypes to their native behavior. [Camera test](../packages/scene/tests/camera-family-ledger.test.mjs) · [Camera ledger](guides/three-camera-functions.md)                                                                                                                                                                           |
| `WebGLRenderer.copyTextureToTexture` and `Renderer.copyFramebufferToTexture` | The texture-region fixture compares native WebGL2 and WebGPU region copies against r187 WebGL texture subregions at selected mips and slices. A separate WebGPU fixture compares native framebuffer rectangle copies against the r187 WebGPU renderer. [Texture region fixture](../tests/browser/fixtures/texture-region-copy-page.mjs) · [WebGPU framebuffer fixture](../tests/browser/fixtures/webgpu-framebuffer-copy-page.mjs) · [WebGPU assertions](../tests/browser/webgpu/mrt.spec.ts) |
| `Renderer.readRenderTargetPixelsAsync` and `Renderer.dispose`                | The lighting fixture reads back a pixel and releases the reference renderer. Its assertions test seven surface-lighting conditions against the reference image and independently calculated pixel values. Seeing a readback or cleanup call alone says little about the range of those APIs. [Lighting fixture](../tests/browser/fixtures/surface-lighting-model-page.mjs) · [Lighting assertions](../tests/browser/fixtures/cube-background-check.ts)                                        |
| `new CircleGeometry(…)`                                                      | Native sector positions and UVs are compared for positive, negative and full-circle sweeps. This appears as a construction site even though the capability under test needs no `CircleGeometry` method call. [Circle sector comparison](../packages/geometry/tests/circle-sector.test.mjs)                                                                                                                                                                                                    |

## Limits

The scanner follows direct named and namespace imports, literal awaited dynamic imports, immutable local aliases and explicit construction. Method names must be identifiers or string literals. It cannot infer ownership through a factory, a fluent return value, a parameter, a mutable variable, an arbitrary object field or a runtime-selected name. A fourJS capability can also be exercised without importing the original implementation in that file.

Only string-named, non-underscore functions are catalogued on the two routes. Instance fields are recognized from literal function initializers or direct top-level assignments in the constructor. Accessors, symbol keys, other runtime-generated instance fields, namespace functions and constants require separate inspection. A prototype can be modified after import. A syntactic call may occur in setup, cleanup, an unexecuted branch or a skipped test. The index does not execute tests or determine expected behavior.

Use the [r187 status index](R187-PARITY-STATUS.md) for audited feature scopes and add-on families, the [published TSL inventory](R187-TSL-ENTRYPOINT.md) for the separate `three/tsl` route, and the [export inventory](../tools/docs/three-parity-inventory.mjs) for all named exports and authored add-on modules.
