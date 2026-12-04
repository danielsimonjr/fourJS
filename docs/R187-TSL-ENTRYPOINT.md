# Three.js r187 public TSL inventory

The published `three/tsl` entry point exposes **819 names**. The documented lower bound is **815 of 819** public bindings credited through direct comparisons. The four existing inventories contain **526** of them. The remaining **293** fall outside those inventories. Some of the 293 already have native behavior or rendering comparisons. This partition measures which names the inventories cover.

| Existing inventory                                             | All names | Names on `three/tsl` |
| -------------------------------------------------------------- | --------: | -------------------: |
| [Core](R187-TSL-CORE.md)                                       |       120 |                  109 |
| [Accessors](R187-TSL-ACCESSORS.md)                             |       193 |                  193 |
| [Named math and utility functions](R187-TSL-MATH-UTILITIES.md) |       178 |                  178 |
| [Named compute operations](R187-TSL-COMPUTE.md)                |        46 |                   46 |
| **Distinct names**                                             |   **537** |              **526** |

The first three inventories supply the 491-name count used in the [parity status](R187-PARITY-STATUS.md). Eleven core names appear only on `three/webgpu`, including `LightingModel`, `NodeFrame` and `TempNode`. The four sets of TSL names are disjoint. A name’s membership in a set stays the same when a new behavior comparison passes.

## Declaring source

The paths below are relative to r187's `src` directory. The published bundle has 132 names beyond the 687 exports of the authored TSL barrel. The audit starts with runtime names, resolves original source declarations, and checks binding identities across the three public bundles. [Authored barrel](https://github.com/mrdoob/three.js/blob/r187/src/Three.TSL.js) · [Audit tool](../tools/docs/three-tsl-inventory.mjs)

| Source family      | Public names | In four inventories | Outside |
| ------------------ | -----------: | ------------------: | ------: |
| `nodes/display`    |           77 |                   0 |      77 |
| `nodes/materialx`  |           49 |                   0 |      49 |
| `nodes/tsl`        |           42 |                   0 |      42 |
| `nodes/lighting`   |           22 |                   0 |      22 |
| `nodes/utils`      |           72 |                  51 |      21 |
| `nodes/functions`  |           20 |                   0 |      20 |
| `nodes/math`       |          141 |                 127 |      14 |
| `nodes/code`       |           12 |                   0 |      12 |
| `renderers/common` |           10 |                   0 |      10 |
| `nodes/core`       |          115 |                 109 |       6 |
| `nodes/gpgpu`      |           52 |                  46 |       6 |
| `nodes/fog`        |            4 |                   0 |       4 |
| `materials/nodes`  |            2 |                   0 |       2 |
| `nodes/geometry`   |            2 |                   0 |       2 |
| `nodes/pmrem`      |            2 |                   0 |       2 |
| `entry namespace`  |            1 |                   0 |       1 |
| `nodes/accessors`  |          194 |                 193 |       1 |
| `nodes/procedural` |            1 |                   0 |       1 |
| `nodes/shapes`     |            1 |                   0 |       1 |
| **Total**          |      **819** |             **526** | **293** |

The release also exports six `NodeUtils` members at top level, namely `getTextureType`, `getTypeFromLength`, `hashArray`, `hashString`, `isArrayAsParameter` and `mergeContext`. The additional accessor `reference$1` constructs a `ReferenceBaseNode`. The ordinary `reference` constructs a `ReferenceNode`. The generated `Three_TSL` namespace is the same object as `three/webgpu.TSL`. [NodeUtils](https://github.com/mrdoob/three.js/blob/r187/src/nodes/core/NodeUtils.js) · [ReferenceBaseNode](https://github.com/mrdoob/three.js/blob/r187/src/nodes/accessors/ReferenceBaseNode.js)

Aliases count by exported spelling. `faceforward` and `faceForward` share one function, as do `inversesqrt` and `inverseSqrt`. TSL and WebGPU share 131 names and 130 corresponding bindings. Their `log` functions differ. TSL and `three` share two spellings, `log` and `PMREMGenerator`, with different bindings for both. [Entry-point inventory](R187-PARITY-STATUS.md#reading-and-reproducing-the-counts)

## Where to look for evidence

At [`3d4f60d1`](https://github.com/danielsimonjr/fourJS/commit/3d4f60d1d05b88af8f1de062ecf02db525335806), tests statically referenced 41 outside names through `three/tsl`. The scan found 17 display, 20 language and four code bindings. References include setup and shader inputs. Equivalent native APIs, computed property lookups and fluent calls can execute without a static reference.

- **Node utility functions.** The six top-level exports from `NodeUtils.js` have direct package comparisons for texture and literal types, ordered string and array hashing, named argument dispatch and nested input scope precedence. A shader fixture also exercises named function calls and overlapping replacements on a live uniform. [Type and graph comparisons](../packages/materials/tests/shader-node-utilities.test.mjs) · [Checksum comparisons](../packages/diagnostics/tests/shader-checksum-reference.test.mjs) · [Rendered comparison](../tests/browser/fixtures/shader-input-context-page.mjs)
- **Display blend and grading.** Each of `blendBurn`, `blendDodge`, `blendScreen`, `blendOverlay`, `blendColor`, `grayscale`, `saturation`, `vibrance`, `hue`, `posterize` and `cdl` has its own RGBA readback on WebGL2 and WebGPU, compared with r187 TSL and with closed-form formulas. Package tests lock those formulas to explicit channel values. [Blend and grading fixture](../tests/browser/fixtures/shader-mat2-page.ts) · [Formula checks](../packages/materials/tests/shader-display-reference.test.ts) · [Code fixture](../tests/browser/fixtures/shader-code-portion-page.mjs)
- **MaterialX.** WebGL2 and WebGPU compare `mx_rgbtohsv` and `mx_hsvtorgb` with native shader graphs and independently calculated colors. Separate arithmetic cases exercise `mx_add`, `mx_multiply` and `mx_divide` with scalar and vector operands, including their default second operands. File fixtures exercise constant and image-connected inputs through the r187 MaterialX loader. [Shader comparisons](../tests/browser/fixtures/materialx-hsv-page.mjs) · [File comparisons](../tests/browser/fixtures/materialx-vector-swatches.ts)
- **Shapes.** `shapeCircle` produces a hard circular mask for ordinary draws and smooths the edge using screen-space derivatives when alpha-to-coverage is active on a multisampled target. Both backends compare with r187, including a four-sample resolve. [Circle comparison](../tests/browser/fixtures/shader-circle-page.mjs)
- **Environment sampling.** `getParallaxCorrectNormal` adjusts the reflection direction for a surface inside an axis-aligned box. Both backends compare directions and sampled cube texels for positive, negative and axis-aligned rays. [Reflection comparison](../tests/browser/fixtures/cube-accessors-page.mjs)
- **Language and lighting.** For common constructors or `Fn`, identify which conversion or function return changes the native output. For shading, isolate a helper such as `getDistanceAttenuation` or `BRDF_Lambert` from the material that calls it. [Code comparison](../tests/browser/fixtures/shader-code-portion-page.mjs) · [Lighting comparison](../tests/browser/fixtures/selected-light-shadow-page.mjs)

The MaterialX, shape and environment comparisons above passed on WebGL2 and WebGPU for the seven r187 bindings at [`385daefe`](https://github.com/danielsimonjr/fourJS/commit/385daefec3387520d353720c2144c83b32f54dde). Together with the four inventories and seven earlier fog, checker and lighting bindings, the documented lower bound at that revision is **540 of 819**. [WebGL2 results](https://github.com/danielsimonjr/fourJS/actions/runs/46762637745/job/143055122638) · [WebGPU results](https://github.com/danielsimonjr/fourJS/actions/runs/46762637745/job/143055122722) · [Earlier seven comparisons](R187-PARITY-STATUS.md#public-shader-entry-point)

## Named comparisons through #1359

At [`d3310205`](https://github.com/danielsimonjr/fourJS/commit/d331020578ba91f137bc438cddecd208eb952997) the documented behavioral lower bound is **571 of 819**. Of the 293 outside the four inventories, 45 have individual behavioral comparisons in this count. The scan found 86 outside names in test sources. Only the behavioral comparisons contribute to the lower bound.

| Merged group           | Newly counted bindings                                                                                                                                                                            | Evidence                                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| #1356 MaterialX (14)   | `mx_subtract`, `mx_modulo`, `mx_power`, `mx_invert`, `mx_rotate2d`, `mx_rotate3d`, `mx_aastep`, `mx_ramplr`, `mx_ramptb`, `mx_ramp4`, `mx_splitlr`, `mx_splittb`, `mx_transform_uv`, `mx_place2d` | [Function and typed-file comparisons](guides/materialx-shader-functions.md)                             |
| #1356 display (8)      | `sRGBTransferEOTF`, `sRGBTransferOETF`, `convertColorSpace`, `workingToColorSpace`, `colorSpaceToWorking`, `ColorSpaceNode`, `premultiplyAlpha`, `unpremultiplyAlpha`                             | [Transfer, primaries and alpha comparisons](guides/shader-display-colors.md#eight-r187-display-exports) |
| #1359 tone mapping (9) | `linearToneMapping`, `reinhardToneMapping`, `cineonToneMapping`, `acesFilmicToneMapping`, `agxToneMapping`, `neutralToneMapping`, `toneMapping`, `ToneMappingNode`, `toneMappingExposure`         | [Signed, dark and HDR readbacks](../tests/browser/fixtures/shader-tone-mapping-page.mjs)                |

The five MaterialX bindings counted at #1353 bring its family subtotal to 19 of 49 at this revision. Together the new groups raised the lower bound from 540 to 562 at #1356, then to 571 at #1359. Both GPU API paths ran on Chromium’s software adapter. [Hosted project results and hardware scope](R187-PARITY-STATUS.md#public-shader-entry-point)

## Named comparisons through #1361

The merge order was #1364, then #1361. At [`eab9b0fe`](https://github.com/danielsimonjr/fourJS/commit/eab9b0fe493d6394e37cbea7decc0edc59e73c85), 63 of the 293 names outside the initial inventories have direct comparisons in the ledger, bringing the lower bound to **589 of 819**. The committed source scan identified 104 outside names across its 122 input files. [Package and renderer results](R187-PARITY-STATUS.md#public-shader-entry-point)

| Group                                     | Newly counted bindings                                                                                                    | Evidence                                                                                                                                                                        |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1364 node utilities (6)                  | `getTextureType`, `getTypeFromLength`, `hashArray`, `hashString`, `isArrayAsParameter`, `mergeContext`                    | [Type and input comparisons](../packages/materials/tests/shader-node-utilities.test.mjs) · [Hash comparisons](../packages/diagnostics/tests/shader-checksum-reference.test.mjs) |
| #1361 MaterialX numeric and selection (8) | `mx_atan2`, `mx_safepower`, `mx_contrast`, `mx_smoothstep`, `mx_ifgreater`, `mx_ifgreatereq`, `mx_ifequal`, `mx_separate` | [Numeric and typed-file comparisons](../tests/browser/fixtures/materialx-numeric-cases.mjs)                                                                                     |
| #1361 MaterialX time and conversion (4)   | `mx_timer`, `mx_frame`, `mx_heighttonormal`, `mx_srgb_texture_to_lin_rec709`                                              | [Clock, normals and transfer comparisons](../tests/browser/fixtures/materialx-time-conversion-page.mjs)                                                                         |

## Named comparisons through #1371

The merge order was #1367, then #1371. The test tree at [`c88396b5a`](https://github.com/danielsimonjr/fourJS/commit/c88396b5a2b45b3e949d9353cad869532cc13270) already contains those comparisons. This ledger credits 83 of the 293 names outside the initial inventories, so the documented lower bound is **609 of 819**. That tree’s source scan identified 124 outside names across its 124 input files. The lower bound is **526** names credited through the four inventories plus **83** outside names with direct behavioral comparisons (526 + 83 = 609). Reproduce the static scan with the JSON audit command in [Reproduce](#reproduce); behavioral credit follows the tables below. [Package and renderer results](R187-PARITY-STATUS.md#public-shader-entry-point)

| Group                                 | Newly counted bindings                                                                                                                                                                                                                                                                                                                                                                                                                     | Evidence                                                                                                                                                                                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #1367 MaterialX procedural noise (18) | `mx_noise_float`, `mx_noise_vec3`, `mx_noise_vec4`, `mx_cell_noise_float`, `mx_cell_noise_vec3`, `mx_fractal_noise_float`, `mx_fractal_noise_float_2d`, `mx_fractal_noise_vec2`, `mx_fractal_noise_vec3`, `mx_fractal_noise_vec4`, `mx_unifiednoise2d`, `mx_unifiednoise3d`, `mx_worley_noise_float`, `mx_worley_noise_float_2d`, `mx_worley_noise_float_3d`, `mx_worley_noise_vec2`, `mx_worley_noise_vec3`, `mx_worley_noise_vec3_style` | [Procedural noise comparisons](guides/materialx-shader-functions.md) · [Gradient, cell, fractal and unified fixture](../tests/browser/fixtures/materialx-noise-check.ts) · [Worley fixture](../tests/browser/fixtures/materialx-worley-check.ts) |
| #1371 working-space luminance (2)     | `luminance`, `workingLuminanceCoefficients`                                                                                                                                                                                                                                                                                                                                                                                                | [Working-space luminance](guides/shader-display-colors.md#working-space-luminance) · [Display color fixture](../tests/browser/fixtures/shader-display-colors-page.mjs)                                                                           |

The eighteen procedural bindings were not in the #1361 ledger. The two luminance bindings were outside the four inventories and had no behavioral credit in the 589 count. Together they raise the lower bound from 589 to 609 and bring the MaterialX family to **49 of 49** credited names. [#1367 hosted runtime](https://github.com/danielsimonjr/fourJS/actions/runs/46772140607/job/143088128295) · [#1367 second runtime shard](https://github.com/danielsimonjr/fourJS/actions/runs/46772140607/job/143088128179) · [#1371 hosted runtime](https://github.com/danielsimonjr/fourJS/actions/runs/46804320122/job/143198374798) · [#1371 second runtime shard](https://github.com/danielsimonjr/fourJS/actions/runs/46804320122/job/143198374504)

## Named comparisons through #1374

| Group                        | Newly counted bindings                                                                                                                                                                                                                                                                                                           | Evidence                                                                                                                                                                                                                                                      |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1374 ViewportDepthNode (13) | `ViewportDepthNode`, `depth`, `linearDepth`, `logarithmicDepthToViewZ`, `orthographicDepthToViewZ`, `perspectiveDepthToViewZ`, `projectionDepth`, `viewZToLogarithmicDepth`, `viewZToOrthographicDepth`, `viewZToPerspectiveDepth`, `viewZToReversedOrthographicDepth`, `viewZToReversedPerspectiveDepth`, `viewportLinearDepth` | [Viewport depth conversions](guides/shader-display-colors.md#viewport-depth-conversions) · [Viewport depth fixture](../tests/browser/fixtures/shader-viewport-depth-page.mjs) · [CPU reference](../tests/browser/fixtures/shader-viewport-depth-expected.mjs) |

## Named comparisons through #1375

| Group                      | Newly counted bindings                                                                                                                                                                               | Evidence                                                                                                                                                                                                                                                        |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1375 viewport texture (8) | `ViewportDepthTextureNode`, `ViewportSharedTextureNode`, `ViewportTextureNode`, `viewportDepthTexture`, `viewportMipTexture`, `viewportOpaqueMipTexture`, `viewportSharedTexture`, `viewportTexture` | [Viewport texture sampling](guides/shader-display-colors.md#viewport-texture-sampling) · [Viewport texture fixture](../tests/browser/fixtures/shader-viewport-textures-page.mjs) · [Package tests](../packages/materials/tests/shader-viewport-texture.test.ts) |

## Named comparisons through #1378

The blend and color-adjustment exports have direct framebuffer comparisons on both GPU backends. The eleven bindings below were referenced in test sources before #1378 but lacked per-operation behavioral credit.

| Group                                             | Newly counted bindings                                                                                                                   | Evidence                                                                                                                                                                                                                                     |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1378 display BlendModes and ColorAdjustment (11) | `blendBurn`, `blendColor`, `blendDodge`, `blendOverlay`, `blendScreen`, `cdl`, `grayscale`, `hue`, `posterize`, `saturation`, `vibrance` | [Blend and grading guide](guides/shader-display-colors.md#blend-modes-and-color-adjustment) · [RGBA fixture](../tests/browser/fixtures/shader-mat2-page.ts) · [Formula checks](../packages/materials/tests/shader-display-reference.test.ts) |

## Named comparisons through #1396

The eight `nodes/math` class bindings and six numeric constants below were the last uncredited exports in that family; the other 127 math callables remain in [R187-TSL-MATH-UTILITIES.md](R187-TSL-MATH-UTILITIES.md).

| Group                 | Newly counted bindings                                                                                                                                                                            | Evidence                                                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1396 math nodes (14) | `BitcastNode`, `BitcountNode`, `ConditionalNode`, `MathNode`, `OperatorNode`, `PackFloatNode`, `Packed4x8IntegerNode`, `UnpackFloatNode`, `EPSILON`, `HALF_PI`, `INFINITY`, `PI`, `PI2`, `TWO_PI` | [Math node class fixture](../tests/browser/fixtures/shader-math-nodes-page.mjs) · [Constant values](../packages/materials/tests/shader-math-nodes.test.mjs) |

Both GPU backends compare class-constructor graphs against the native `shader-math-nodes` helpers and independent CPU bytes for each row. Numeric constants are read back as the four bytes of their float32 bit pattern (exact match) and also match r187 scalar values in a package test. #1396's 14 names and #1374's 13 viewport-depth names are disjoint, so the outside-inventory count through #1396 is 108 + 13 = **121** (lower bound 647 of 819 before #1390). #1375 adds eight viewport texture names; with #1390 they raise the outside total to **153** and the documented lower bound to **679 of 819** (526 inventory + 153 outside). #1377 adds eight bump and normal names and #1391 adds seventeen control-flow and authoring names, raising the bound to **704 of 819** (526 + 178 outside).

## Named comparisons through #1377

Eight display bindings for bump, normal and front-facing helpers had material-render coverage without per-export three-way credit. Each name below is a fragment readback on WebGL2 and WebGPU against pinned three.js `0.187.0` with the same mesh, map and material side.

| Group                      | Newly counted bindings                                                                                                                     | Evidence                                                                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1377 bump, normal, facing | `BumpMapNode`, `bumpMap`, `NormalMapNode`, `normalMap`, `FrontFacingNode`, `directionToFaceDirection`, `faceDirection`, `negateOnBackSide` | [Display guide](guides/shader-display-colors.md) · [Bump and normal fixture](../tests/browser/fixtures/shader-bump-normal-page.mjs) · [Package graph checks](../packages/materials/tests/shader-bump-normal.test.ts) |

`frontFacing` stays credited in the clipping fixture. These eight names do not overlap the 153 outside names through #1375, so outside-inventory credit is **161** and the documented lower bound is **687 of 819** (526 + 161). Every browser row fills the viewport, varies, and stays off the clear color on both fourJS and r187.

## Named comparisons through #1381

The twelve uncredited `nodes/functions` BSDF names below are the helpers r187's physical lighting model calls per light. Each one is a fragment readback of a fourJS graph beside the same r187 `three/tsl` export on WebGL2 and WebGPU, checked pixel by pixel against a CPU implementation of the same arithmetic. `getParallaxCorrectNormal` was already credited through the environment-sampling comparison and is not counted again.

| Group                      | Newly counted bindings                                                                                                                                                                                               | Evidence                                                                                                                                  |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| #1381 BSDF GGX family (12) | `BRDF_GGX`, `BRDF_Lambert`, `BRDF_Sheen`, `D_GGX`, `D_GGX_Anisotropic`, `F_Schlick`, `Schlick_to_F0`, `V_GGX_SmithCorrelated`, `V_GGX_SmithCorrelated_Anisotropic`, `DFGLUT`, `getGeometryRoughness`, `getRoughness` | [BSDF fixture](../tests/browser/fixtures/shader-bsdf-ggx-page.mjs) · [CPU oracle](../tests/browser/fixtures/shader-bsdf-ggx-expected.mjs) |

`BRDF_GGX` runs twice: once on the isotropic branch and once with `USE_ANISOTROPY`, whose `V_GGX_SmithCorrelated_Anisotropic` and `D_GGX_Anisotropic` calls are the only path that reaches the two anisotropic helpers outside their own rows. `BRDF_Sheen` sets r187's `sheen` and `sheenRoughness` property nodes, and the fourJS helper takes the same pair as operands. `DFGLUT` samples a 16×16 RG16F table at texel centres, so both sides take one tap from the same binary16 words; [`ggx-energy.test.mjs`](../packages/render/tests/ggx-energy.test.mjs) proves those words are r187's `DFGLUTData`. `getGeometryRoughness` and `getRoughness` shade an authored bent quad so `dFdx` is non-zero, and the CPU value is the rasterisers' own 2×2 forward difference of the interpolated normal.

## Named comparisons through #1390

The 24 `nodes/tsl` constructor and conversion names below were uncredited. They do not overlap the 121 outside names through #1396, so outside-inventory credit is **145** before #1375 and the documented lower bound is **671 of 819** (526 inventory + 145 outside) at #1390. Each of the 23 GPU names is a fragment readback on WebGL2 and WebGPU against pinned three.js 0.187.0 and an independent CPU color. Integer lanes are affinely mapped into (0, 1) before the write. `defined` matches explicit host booleans and r187 `defined` on literals and constant shader nodes.

| Group                       | Newly counted bindings                                                                                                                                                                                             | Evidence                                                                                                                                                                         |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1390 TSL constructors (24) | `bool`, `bvec2`, `bvec3`, `bvec4`, `color`, `float`, `int`, `ivec2`, `ivec3`, `ivec4`, `mat2`, `mat3`, `mat4`, `uint`, `uvec2`, `uvec3`, `uvec4`, `vec2`, `vec3`, `vec4`, `convert`, `element`, `split`, `defined` | [Constructor fixture](../tests/browser/fixtures/shader-constructors-page.mjs) · [Defined and conversion package checks](../packages/materials/tests/shader-constructors.test.ts) |

## Named comparisons through #1379

The six remaining `ScreenNode` / `RenderOutputNode` exports below were referenced in fixtures but lacked per-binding behavioral credit until #1379. They do not overlap the 161 outside names through #1377, so outside-inventory credit is **167** and the documented lower bound is **693 of 819** (526 + 167).

| Group                           | Newly counted bindings                                                                            | Evidence                                                                                                                                                                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #1379 display screen/output (6) | `ScreenNode`, `screenDPR`, `viewportCoordinate`, `viewportSize`, `viewportUV`, `RenderOutputNode` | [Screen remainder fixture](../tests/browser/fixtures/screen-coordinate-page.ts) · [Screen helpers](../packages/materials/tests/shader-screen.test.ts) · [Render output](../packages/render/tests/shader-render-output.test.ts) |

Each of the six rows is a full RGBA readback on WebGL2 and WebGPU against pinned three.js `0.187.0`. The crop varies across the viewport and stays off the clear color on both fourJS and r187. `ScreenNode` is constructed at the size scope. `RenderOutputNode` is constructed directly (the `renderOutput` factory stays on its earlier grading credit).

## Named comparisons through #1391

The seventeen `nodes/tsl` control-flow and node-authoring names below were uncredited. They do not overlap the 167 outside names through #1379, so they raise outside-inventory credit to **184** and the documented lower bound to **710 of 819** (526 inventory + 184 outside). `If`, `Switch` and `Stack` use fragment readbacks on WebGL2 and WebGPU against pinned three.js 0.187.0 and independent CPU colors. Each of those three rows varies across the viewport and stays off the clear color on both fourJS and r187. The `nodeProxy` family, stack accessors, `ShaderNode` and related factories are compared in package tests by calling the r187 export and the fourJS helper on the same inputs.

| Group                                     | Newly counted bindings                                                                                                                                                                                                                                                                | Evidence                                                                                                                                                               |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1391 TSL control flow and authoring (17) | `If`, `Switch`, `Stack`, `ShaderNode`, `getCurrentStack`, `setCurrentStack`, `getConstNodeType`, `nodeArray`, `nodeImmutable`, `nodeObject`, `nodeObjectAssignable`, `nodeObjects`, `nodeProxy`, `nodeProxyAssignable`, `nodeProxyConstructor`, `addMethodChaining`, `addNodeElement` | [Control-flow fixture](../tests/browser/fixtures/shader-control-flow-page.mjs) · [Authoring package checks](../packages/materials/tests/shader-tsl-authoring.test.mjs) |

## Named comparisons through #1392a

The seven CPU-comparable `nodes/utils` structural class bindings below were uncredited. They do not overlap the 192 outside names through #1393, so they raise outside-inventory credit to **199** and the documented lower bound to **725 of 819** (526 inventory + 199 outside). Each has an individual fragment readback on WebGL2 and WebGPU against the pinned three.js 0.187.0 class constructor and an independent CPU color; each row is nonzero and off the clear color on both sides. The remaining family member, `StorageArrayElementNode`, is a WebGPU storage readback and lands with #1392b, which closes #1392.

| Group                                  | Newly counted bindings                                                                          | Evidence                                                                                                                                                         |
| -------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1392a TSL structural node classes (7) | `ArrayElementNode`, `ConvertNode`, `FlipNode`, `JoinNode`, `MemberNode`, `SetNode`, `SplitNode` | [Structural fixture](../tests/browser/fixtures/shader-structural-page.mjs) · [Structural package checks](../packages/materials/tests/shader-structural.test.mjs) |

## Named comparisons through #1392b

`StorageArrayElementNode` was uncredited after #1392a. It does not overlap the 211 outside names through #1381, so it raises outside-inventory credit to **212** and the documented lower bound to **738 of 819** (526 inventory + 212 outside). The three-way readback runs on WebGPU over a read-only `StorageBufferAttribute`. WebGL2 refuses that name — the fourJS backend skips the storage graph (§61) and r187's WebGL fallback interpolates the attribute instead of indexing it, so the WebGL2 project asserts that refusal rather than comparing pixels.

| Group                                     | Newly counted bindings    | Evidence                                                                                                                                                         |
| ----------------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1392b TSL storage element node class (1) | `StorageArrayElementNode` | [Structural fixture](../tests/browser/fixtures/shader-structural-page.mjs) · [Structural package checks](../packages/materials/tests/shader-structural.test.mjs) |

## Named comparisons through #1393

The eight `nodes/utils` loop, overloading, event, debug, sampling, rotation and
matcap names below were uncredited. They do not overlap the 184 outside names
through #1391, so outside-inventory credit is **192** and the documented lower
bound is **718 of 819** (526 inventory + 192 outside). Each of the seven GPU rows
is a full RGBA readback on WebGL2 and WebGPU against pinned three.js `0.187.0`
plus an independent CPU value from
`tests/browser/fixtures/shader-loop-utils-expected.mjs`. Every row varies across
the viewport and stays off the clear color on both fourJS and r187. `LoopNode` is
bounded: the fixture uses the native `shaderLoopNode` fold, and unbounded `while`
loops remain out of the offline transpiler. `FunctionOverloadingNode` is compared
through the native `ShaderFunction.overload` set. `EventNode` is host-only (it
has no GPU output). Credit covers the constructor's update-phase mapping
(`updateType` / `updateBeforeType` / `updateAfterType`) for every event type,
including that `beforeRenderPipeline` and `afterRenderPipeline` leave those
phases `none`. r187 `EventNode.setup` pipeline-callback registration
(`onBeforePipelineCallbacks` / `onAfterPipelineCallbacks`) is not compared.

| Group                                             | Newly counted bindings                                                                                                     | Evidence                                                                                                                                                    |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1393 TSL loop and utility nodes (7 GPU + 1 host) | `LoopNode`, `FunctionOverloadingNode`, `DebugNode`, `SampleNode`, `RotateNode`, `MaxMipLevelNode`, `matcapUV`, `EventNode` | [Loop and utility fixture](../tests/browser/fixtures/shader-loop-utils-page.mjs) · [Package checks](../packages/materials/tests/shader-loop-utils.test.mjs) |

## Named comparisons through #1395a

The seven `nodes/code` names below were uncredited. `js` is host-only and is
credited below with #1395b, which closes #1395. These seven do not overlap the 218 outside
names through #1376, so outside-inventory credit is **225** and the documented
lower bound is **751 of 819** (526 inventory + 225 outside).

| Group                     | Newly counted bindings                                                                         | Evidence                                                                                                                                                                                                                      |
| ------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1395a code nodes (7 GPU) | `CodeNode`, `ExpressionNode`, `FunctionNode`, `FunctionCallNode`, `call`, `code`, `expression` | [Code-node fixture](../tests/browser/fixtures/shader-code-nodes-page.mjs) · [CPU oracle](../tests/browser/fixtures/shader-code-nodes-expected.mjs) · [Package checks](../packages/materials/tests/shader-code-nodes.test.mjs) |

Each of the seven rows is a full RGBA readback on WebGL2 and WebGPU against pinned
three.js `0.187.0` and a closed-form CPU value. The GLSL row spells its vector
constructor in GLSL and the WGSL row in WGSL, with the `vec4` and `f32` type
names of each language, so the two backends do not share one source string. Every column is a distinct input, every row stays off the page's clear
colour on both sides, and fourJS matches r187 exactly after the CPU check.
`CodeNode` and `code` are exercised through an include the row's helper calls:
an empty include is a compile error, so the row cannot pass without it.

§60 (revision 1.11, RFC 0001 Q1) forbids a source-string material at every tier,
so these helpers compile the snippet into graph nodes while the application is
written; nothing downstream sees the text. The package checks prove that — the
serialized graph contains no fragment of the source. `expression` reports
`nodeType` as its second argument, `call` takes the function first, and
`FunctionCallNode` takes an object of parameters, all matching r187's own order.
`out`/`inout` parameters belong to #1385 and are refused here.

## Named comparisons through #1395b

The last `nodes/code` name, `js`, is host-only. In r187 the `js` factory calls
`code` with `js` as the language argument, and a `js` code node never compiles
as a WebGL or WebGPU fragment, so there is no GPU readback for it. The
comparison is the package test named below, which builds the r187 node through
the named `three/tsl` import and the fourJS helper `shaderJs` with the same
source and equivalent include lists, asserts the r187 node is a `CodeNode`
whose language is `js` and whose code and include sources match, and evaluates
the source on the CPU at `0.5` against the independent value `0.75`, exactly.
A second row evaluates a call into a named js include the same way. `js` does
not overlap the seven names through #1395a. After merged main at **760 of 819**
(234 outside through #1380a), this packet raises outside-inventory credit from
**234** to **235** and the documented lower bound to **761 of 819** (526
inventory + 235 outside).

| Group                     | Newly counted bindings | Evidence                                                                        |
| ------------------------- | ---------------------- | ------------------------------------------------------------------------------- |
| #1395b `js` (1 host-only) | `js`                   | [Host-only package checks](../packages/materials/tests/shader-js-host.test.mjs) |

The fourJS helper is the authoring-time evaluator r187 defers to the host: it
parses one closed arithmetic subset — decimal literals, parameters, unary plus
and minus, add, subtract, multiply and divide, parentheses, and calls to the
named declarations its includes carry — and evaluates the tree on the CPU
without a renderer. Control flow, assignment, member access and every other
JavaScript construct are refused rather than approximated, so no source text
is ever handed to `eval`, `Function` or a backend (§60, §96).

## Named comparisons through #1376

The four `nodes/display` pass scope and factory names below were credited in #1376 part 1. The two toon-outline names do not overlap those four or the 212 outside names through #1392b, so they raise outside-inventory credit from **216** to **218** and the documented lower bound to **744 of 819** (526 inventory + 218 outside). The color rows render a two-quad scene into each pass and compare all four channels per texel against r187 at an 8×8 target on WebGL2 and WebGPU, with an independent palette check on the native readback; the depth row compares the r187 `depthPass` linear-depth output texel by texel and requires every texel to equal the closed-form view-Z composition for one of the two subject depths or the cleared background; the two toon rows require nonempty interior, silhouette-ink and clear regions whose texel counts agree between fourJS and r187 within 12% (floor 48), a leftover (anti-aliased) band under a quarter of the frame, a center texel that matches the authored base colour on both engines, and a thicker factory thickness that paints more ink than the thinner constructor row.

| Group                            | Newly counted bindings                                                                   | Evidence                                                                                                                                             |
| -------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1376 TSL passes and outline (6) | `PassNode`, `depthPass`, `pass`, `passTexture`, `ToonOutlinePassNode`, `toonOutlinePass` | [Pass-node fixture](../tests/browser/fixtures/shader-pass-node-page.mjs) · [Native pass package checks](../packages/render/tests/pass-node.test.mjs) |

## Named comparisons through #1380a

The three r187 shadow-filter names below are credited in #1380a. They do not overlap the 231 outside names through #1394a, so they raise outside-inventory credit from **231** to **234** and the documented lower bound to **760 of 819** (526 inventory + 234 outside). Both renderers run with `reversedDepthBuffer` false before initialization. The planar `BasicShadowFilter` rows sample a rasterized `DepthTexture` whose every texel stores 0.75 under `LessEqualCompare`: the 0.25 reference returns exactly 1, the 0.75 reference returns 1 on the inclusive bound, and the 0.9 reference returns exactly 0 — the hardware `sampler2DShadow` predicate, which for nearest filtering equals the `step` fallback r187's `TextureNode` emits without compare support. `BasicPointShadowFilter` rasterizes distinct depths into the ±Y and ±Z cube faces (the ±X pair stays equal because r187's own WebGL and WebGPU builds disagree about which ±X face a +X direction reads). `VSMShadowFilter` reads colour moments textures whose mean and second moment differ so variance uses r187's second-moment-squared rule with a 1e-7 floor, not the textbook mean-squared-deviation formula; rows at or below the mean return exactly 1 with the Chebyshev branch skipped, spread rows exercise the remap clamps, and the off-mean rows return the remapped Chebyshev bound. Every row writes the result in red over 0.5 and 0.25 padding with alpha 1 against the clear colour 0.05, 0.1, 0.15, 1. Native helpers match the r187 readback exactly on WebGL2 and WebGPU. The array-texture `depthLayer` branch is package-test-only because the browser maps are 2D.

| Group                                   | Newly counted bindings                                           | Evidence                                                                                                                                                                  |
| --------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1380a basic and VSM shadow filters (3) | `BasicShadowFilter`, `BasicPointShadowFilter`, `VSMShadowFilter` | [Shadow filter fixture](../tests/browser/fixtures/shader-shadow-basic-page.mjs) · [Native filter package checks](../packages/materials/tests/shader-shadow-basic.test.ts) |

## Named comparisons through #1380c

The two r187 disk-filter names below are credited in #1380c. They do not overlap the 235 outside names through #1395b, so they raise outside-inventory credit from **235** to **237** and the documented lower bound to **763 of 819** (526 inventory + 237 outside). `PCFShadowFilter` sums five Vogel-disk taps around the shadow coordinate's xy pair, each a binary depth compare against its z, and divides the sum by five. The disk is rotated per fragment by `interleavedGradientNoise` of the screen coordinate times one full turn — r187's own primitive, already credited — and scaled by the radius over the map size. The rows draw four one-pixel-wide fragments on a 4×4 depth texture whose column depth is 0.25 on even and 0.75 on odd columns, so each fragment's own rotation lands on different texels and the four means differ. A zero-radius row collapses every tap onto the centre texel and must reproduce the single `BasicShadowFilter` compare in both directions, which a filter that still added neighbour taps would fail. `PointShadowFilter` displaces the same five taps in the tangent frame around r187's base direction, re-entering the cube map and recomputing each tap's reference depth with the maximum-absolute-component divide — the perspective divide a cube face applies. Dropping that divide makes every tap compare against depthA plus depthB (as if `maxAbs` were 1), which raises the reference and moves the fixture's one-and-a-half-unit point rows at nonzero radius from mixed means (0.2–0.6) to fully dark — the radius-zero row at one and a half units also moves (1 → 0) because the centre direction's largest component is 0.8, not 1; the radius-zero rows at three and four units stay zero because that centre reference is already beyond the stored cube depth. Both cube maps store one depth on every face so the rows are portable between r187's WebGL and WebGPU builds, which disagree about which face a near-diagonal direction reads; the point rows still exercise the divide through the tap spread. Every row writes its result in red over 0.5 and 0.25 padding with alpha 1 against the clear colour 0.05, 0.1, 0.15, 1, and native helpers match the r187 readback exactly on WebGL2 and WebGPU for the one-row targets. On r187's WebGL build, a two-row-tall planar block with an explicit y-flipped rotation checks that per-row kernels differ; that block stays off the WebGPU project because r187's own multi-row `interleavedGradientNoise` readback was observed flipping between page loads on WebGPU. The array-texture depth-layer branch and the point bias are package-test-only.

| Group                          | Newly counted bindings                 | Evidence                                                                                                                                                            |
| ------------------------------ | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1380c disk shadow filters (2) | `PCFShadowFilter`, `PointShadowFilter` | [Disk filter fixture](../tests/browser/fixtures/shader-shadow-pcf-page.mjs) · [Native filter package checks](../packages/materials/tests/shader-shadow-pcf.test.ts) |

## Named comparisons through #1382a

The three `nodes/functions` rectangular-area-light helpers below were credited in #1382a. They do not overlap the 225 outside names through #1395a, so they raise outside-inventory credit to **228** and the documented lower bound to **754 of 819** (526 inventory + 228 outside). Each row is a 16×16 `rgba16float` fragment readback on WebGL2 and WebGPU against the same r187 `three/tsl` export and an independent CPU implementation of `LTC_EdgeVectorFormFactor` and `LTC_ClippedSphereFormFactor`. `LTC_Uv` runs twice — once sweeping roughness against a fixed cosine of 0.36, once sweeping that cosine from 0.36 upward — so a missing `sqrt` moves the texel. `LTC_Evaluate` and `LTC_Evaluate_Volume` each shade the same tilted rectangle twice, counter-clockwise and clockwise; the counter-clockwise half writes the form factor and the clockwise half writes a non-black escape colour, so dropping the back-face gate puts the form factor where the escape should be. The `mInv` row passes a non-identity matrix whose columns differ from the basis, so an argument-order slip between `P` and `mInv` is a mismatch rather than a coincidence.

| Group                  | Newly counted bindings                          | Evidence                                                                                                                                                                                                |
| ---------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1382a LTC helpers (3) | `LTC_Uv`, `LTC_Evaluate`, `LTC_Evaluate_Volume` | [LTC fixture](../tests/browser/fixtures/shader-ltc-page.mjs) · [CPU oracle](../tests/browser/fixtures/shader-ltc-expected.mjs) · [Package graph checks](../packages/materials/tests/shader-ltc.test.ts) |

## Named comparisons through #1394a

The three `nodes/utils` time and render-to-texture names below were uncredited.
They do not overlap the 228 outside names through #1382a, so outside-inventory
credit is **231** and the documented lower bound is **757 of 819** (526
inventory + 231 outside). `time` and the `rtt` / `reflector` /
`convertToTexture` factories already have inventory or earlier credit and are
not counted again; `ReflectorNode` stays with #1394b. Each clock row renders a
vec4(value, 0.5, 0.25, 1) color once per measured frame into an `rgba16float`
target on WebGL2 and WebGPU, compared with the pinned three.js `0.187.0` node
and with an independent CPU value from
`tests/browser/fixtures/shader-time-rtt-expected.mjs`. The scripted clock
advances 250 ms per `performance.now` read and each engine reads its own
script, so a live clock cannot satisfy the rows; with initialization only, no
`compile`, and two render calls, the CPU frame ids are 1 then 2 and the CPU
deltas are 0.25 and 0.25 seconds. r187's node frame advances inside its
animation loop, so the probe owns the loop's scheduling the way the MaterialX
clock fixture does: the loop's `requestAnimationFrame` context is replaced by a
manual step, the first reference render starts the loop, and each later
measured frame ticks it once before the reference render. The fourJS side
couples the r187 clock semantics to the render loop through the new
`ShaderFrameClock` (the `shaderDeltaTime` / `shaderFrameId` uniforms refreshed
in the material's draw hook), and the RTT rows render a node into an internal
half-float target through the native `ShaderRenderTexture` and read the
rendered texture back: a constant fill, two sizes sampled at the fixed texel
(0.75, 0.25) so swapped width and height cannot match both, and an
autoUpdate:false row keeping its first color after the source value changes,
with a default-autoUpdate twin showing the changed color. The clock rows render
a vec4(value, 0.5, 0.25, 1) color — the clock value in the red channel with
fixed padding — so every row is off the clear color on both engines.

| Group                         | Newly counted bindings            | Evidence                                                                                                                                           |
| ----------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1394a TSL clocks and RTT (3) | `deltaTime`, `frameId`, `RTTNode` | [Time and RTT fixture](../tests/browser/fixtures/shader-time-rtt-page.mjs) · [Package checks](../packages/materials/tests/shader-time-rtt.test.ts) |

## Named comparisons through #1382b

The four `nodes/functions` EON, environment-BRDF and SH names below were credited in #1382b. They do not overlap the three shadow filters of #1380a, the three time and RTT names of #1394a, the three LTC names of #1382a or the outside names through #1395a already on this branch, so they raise outside-inventory credit from **235** to **239** and the documented lower bound to **765 of 819** (526 inventory + 239 outside). Every row is a 16×16 `rgba16float` fragment readback on WebGL2 and WebGPU against the same r187 `three/tsl` export and an independent CPU port of the r187 source. `BRDF_EON` and `EON_DirectionalAlbedo` each run twice: at roughness 0, where r187 returns the diffuse colour over pi and the raw albedo, and at 0.4 on the general multi-scatter path. The rough rows shade a frame whose view cosine is 0.526 while the light cosine sweeps from 0.35 to 1.0 and whose grazing term changes sign across the viewport, so the positive branch, its `max` divisor and a swapped cosine pair all move the texel. `EnvironmentBRDF` combines the RG16F DFG scale and bias with `specularF90` of 1 and a dim `specularColor`, so dropping the second term is a visible mismatch; the DFG table is the same one #1436 proves word-for-word. `getShIrradianceAt` runs at two axis normals with a coefficient table that sweeps the view, so exchanging the `y` band, element 1, and the `x` band, element 3, moves both rows.

| Group                       | Newly counted bindings                                                      | Evidence                                                                                                                                                                                                                |
| --------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1382b EON, BRDF and SH (4) | `BRDF_EON`, `EON_DirectionalAlbedo`, `EnvironmentBRDF`, `getShIrradianceAt` | [EON and SH fixture](../tests/browser/fixtures/shader-eon-sh-page.mjs) · [CPU oracle](../tests/browser/fixtures/shader-eon-sh-expected.mjs) · [Package graph checks](../packages/materials/tests/shader-eon-sh.test.ts) |

## Named comparisons through #1394b

The one `nodes/utils` name left from #1394, the `ReflectorNode` class, was
uncredited. It does not overlap the 239 outside names through #1382b, so
outside-inventory credit is **240** and the documented lower bound is **766 of
819** (526 inventory + 240 outside). The `reflector` factory and
`convertToTexture` keep their inventory credit and are not counted again. Both
engines render the same mirror-on-ground scene on WebGL2 and WebGPU: fourJS
through the new `ShaderReflector` (`packages/render/src/shader-reflector.ts`)
capturing the scene from the mirrored virtual camera into an `rgba16float`
target and sampling it with the mirror's projected local position, r187
through new ReflectorNode({ target, bounces: false }) on a
`MeshBasicNodeMaterial`, with the target `Object3D` added as a child of the
mirror mesh so the reflector plane faces world +Y. Two named texels — the one
whose reflected ray crosses the red sphere, and one ground texel behind the
mirror — are read from both engines' half-float targets and compared per
channel within three half-float ulps against each other and against the
geometry-derived colors from `tests/browser/fixtures/shader-reflector-expected.mjs`.
That oracle derives the texels from the scene alone and refuses to name a
texel that is not at least two output texels from every quad edge, one and a
half capture texels from the sphere's silhouette, or two output texels of
sightline clearance from the direct sphere image — so an empty scene or a
sphere beside the mirror cannot satisfy the rows. r187's
`readRenderTargetPixelsAsync` returns rows top-down on its WebGPU backend and
bottom-up (GL order) on its WebGL backend, while fourJS `readPixels` is
bottom-up on both (§61), so the probe indexes each engine's rows with its own
order and compares the same image row.

| Group                    | Newly counted bindings | Evidence                                                                                                                                                                                                               |
| ------------------------ | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1394b TSL reflector (1) | `ReflectorNode`        | [Reflector fixture](../tests/browser/fixtures/shader-reflector-page.mjs) · [CPU oracle](../tests/browser/fixtures/shader-reflector-expected.mjs) · [Package checks](../packages/render/tests/shader-reflector.test.ts) |

## Named comparisons through #1380b lighting contexts

The nine `nodes/lighting` constructor names below were uncredited. They do not
overlap the 252 outside names on `main` through #1397a, so they raise
outside-inventory credit from **252** to **261** and the documented lower bound
to **787 of 819** (526 inventory + 261 outside). Each row renders a quad through an explicit
lighting context on both engines: the r187 side builds the context with the
named `three/tsl` constructors on a `MeshBasicNodeMaterial` `fragmentNode`, and
the fourJS side builds the mirror the new @fourjs/render authoring layer
assembles — a `LightsNode` light array, material-lighting contributions and a
lighting model over `ShaderLightBindings`-bound lights. Every row is a sampled
`rgba16float` (fourJS) and half-float (r187) one-row readback on WebGL2 and
WebGPU against an independent CPU port of the same semantics in
`shader-lighting-nodes-expected.mjs`; fourJS and r187 agree within the same
per-value half-float unit the CPU check uses, because the mirror derives the
light vector from world-space positions while r187 derives it from view-space
accessors. The empty-lights row is purely indirect; the pair row differs from
the single row at every sample; the backdrop row blends through an alpha; the
base-contribution row adds r187's bare `LightingNode`, which contributes
nothing; and the sweep row re-authors the context after the light's intensity
and range move, with the host checks pinning r187's `AnalyticLightNode` and
`PointLightNode` per-frame uniform refresh against the mirror's per-draw light
bindings. The host package checks construct each r187
class through the named import and assert its constructor contract —
`AnalyticLightNode`'s frame-update color, `PointLightNode`'s distance and decay
uniforms, `LightsNode`'s chainable array, `LightingContextNode`'s five-argument
defaults, and the `LightingNode` base flags — against the mirror's binding and
class behavior on the same values.

| Group                                         | Newly counted bindings                                                                                                                              | Evidence                                                                                                                                                                                                                           |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1380b lighting-context node constructors (9) | `AONode`, `AnalyticLightNode`, `IrradianceNode`, `LightingContextNode`, `LightingNode`, `LightsNode`, `PointLightNode`, `lightingContext`, `lights` | [Package checks](../packages/render/tests/lighting-nodes.test.ts) · [Lighting-node fixture](../tests/browser/fixtures/shader-lighting-nodes-page.mjs) · [CPU oracle](../tests/browser/fixtures/shader-lighting-nodes-expected.mjs) |

## Named comparisons through #1398c

The five `renderers/common` host utilities below were uncredited. They do not
overlap the 242 outside names on this branch through the disk filters of
#1380c (768 of 819), so outside-inventory credit is **247** and the documented
lower bound is **773 of 819** (526 inventory + 247 outside). **All five are host-only**: none has a pixel, so each row is a package
test against the pinned r187 export rather than a browser readback, and there is
no WebGL2 or WebGPU fixture in this PR. The test builds the r187 value through
the named `three/tsl` import and the fourJS value from
`packages/render/src/renderer-common-host.ts`, calls both with the same input,
and asserts the same observable result with an independent expected value
written out in the test.

The host test's Color4 row stores four authored components (0.2, 0.4, 0.6, 0.8),
and an omitted fourth argument is alpha 1, not 0; copy takes the source's alpha
only when the source has one, so a three-component copy keeps the receiver's.
ChainMap returns 7 for a two-object path set then get and misses the reversed
path on both sides, keeps one-key and two-key paths apart, and throws
TypeError for a string key or an empty path while get and delete merely miss —
the split r187 relies on. BlendMode with AdditiveBlending (three's numeric value 2) changes blending alone and leaves blendSrc at SrcAlphaFactor (204),
blendDst at OneMinusSrcAlphaFactor (205) and blendEquation at AddEquation (100),
because the constructor has no factor switch. InspectorBase starts idle and
enabled, begin and finish toggle isRunning on both sides, setRenderer returns
this, and dispose finishes a running frame before its dispose listener sees it.
RendererUtils is a **frozen namespace** on both sides (Object.isFrozen is true),
so this is one credit and not nine; its nine functions are compared one by one
on a stub renderer and a stub scene: the saved record carries r187's eighteen
renderer keys, resetRendererState returns the saved state and sets an opaque
black clear with every auto-clear and both draw filters on (leaving exposure,
pixel ratio, scissor and the bound target alone), and the scene save/reset/
restore round-trips the background and override material.

| Group                                      | Newly counted bindings                                              | Evidence                                                                          |
| ------------------------------------------ | ------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| #1398c renderers/common host utilities (5) | `BlendMode`, `ChainMap`, `Color4`, `InspectorBase`, `RendererUtils` | [Host-only package checks](../packages/render/tests/renderer-common-host.test.ts) |

Two deliberate differences from r187 are stated rather than papered over.
fourJS's Color4 holds four **linear-light** components and does not parse hex
or CSS strings — §60a keeps authoring space (parseColor, sRGB) and working space
apart, and r187's Color4 subclasses Color and conflates them. And fourJS models
no scene backgroundNode: a background is one of three typed authored settings
(colour, screen texture, cube environment), so saveSceneState records the colour
slot plus the override material, and the test asserts that r187's record has the
extra backgroundNode key while fourJS's does not. RendererUtils itself takes a
structural RenderStateHost instead of a full Renderer, so any fourJS Renderer is
assignable and a backend adopts the state members it can actually report; the
test covers a host carrying only toneMappingExposure.

## Named comparisons through #1398a

The two `renderers/common` class names below were credited in #1398a. They do not overlap the 247 outside names credited through #1398c and earlier packets, so outside-inventory credit is **249** and the documented lower bound is **775 of 819** (526 inventory + 249 outside). Both comparisons run on WebGL2 and WebGPU against the same r187 `three/tsl` import and an independent CPU value. `QuadMesh` draws r187's fullscreen triangle — the shared flipY-false `QuadGeometry` attribute data, verbatim — with a node material whose colour is (uv.x, uv.y, 0.25, 1), into a 4×4 `rgba16float` target; two off-center texels, (1, 1) and (1, 2), match r187 exactly per channel and sit within three half-float ulps of the CPU interpolation (u, v, 0.25, 1) whose v is the texel's distance from the image top, so a vertically mirrored fullscreen triangle fails the green channel where a centred texel would still match. r187's `QuadMesh.render` temporarily replaces the material vertex stage with a clip-space triangle and draws with its module `OrthographicCamera` at (-1, 1, 1, -1, 0, 1); fourJS's `QuadMesh` (`packages/render/src/shader-quad-cube.ts`) owns the same triangle geometry and camera per instance because fourJS renderers take their destination explicitly. `CubeRenderTarget` at size 4 captures a box interior whose GL cube faces carry six distinct colours — face 0 is the +X hemisphere at (0.8, 0.2, 0.1, 1), face 1 the −X hemisphere at (0.1, 0.2, 0.8, 1) — and texel (1, 2) of every face matches r187 and the authored colour within three half-float ulps, differs from the clear colour (0.05, 0.1, 0.15, 1), and the +X and −X texels differ from each other. r187's own cube layout is backend-dependent — its `CubeCamera.updateCoordinateSystem` WebGL branch stores the +X hemisphere in face 0 (GL order) while its WebGPU branch stores −X in face 0 and swaps the two X faces — so the WebGPU rows compare fourJS face f against r187 face 1 − f for the two X faces and face f elsewhere, and fourJS keeps GL face order on both backends because its cube samplers read a native GL-convention `texture_cube`. Within-face orientation is exercised separately: a world-space ramp on every face is held to the CPU GL cube-map lookup on fourJS, and r187 maps onto that oracle as same after Y-normalization on WebGL and as rot180 with the X-face swap on WebGPU. r187's classic `WebGLRenderer` throws when asked to render `QuadMesh`; the chromium spec records and asserts that throw rather than treating the WebGPU-class `forceWebGL` path as classic WebGL. Readback row order also differs by engine and backend — fourJS `readPixels` is bottom-up everywhere, r187 `readRenderTargetPixelsAsync` is bottom-up on its WebGL backend and top-down on its WebGPU backend — so each side of a row is indexed with its own order and both are the same image texel.

| Group                                    | Newly counted bindings         | Evidence                                                                                                                                                                                                                   |
| ---------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1398a QuadMesh and CubeRenderTarget (2) | `CubeRenderTarget`, `QuadMesh` | [Quad and cube fixture](../tests/browser/fixtures/shader-quad-cube-page.mjs) · [CPU oracle](../tests/browser/fixtures/shader-quad-cube-expected.mjs) · [Package checks](../packages/render/tests/shader-quad-cube.test.ts) |

## Named comparisons through #1397a

The three `nodes/gpgpu` class exports below were uncredited: the 46 function
exports in the same six modules already have inventory credit in
`R187-TSL-COMPUTE.md`, and those six modules' default class declarations are
excluded from that inventory. They do not overlap the 249 outside names credited
on `main` through #1398a, so outside-inventory credit is **252** and the
documented lower bound is **778 of 819** (526 inventory + 252 outside). The
functions `atomicAdd`, `workgroupBarrier`, `workgroupArray` and `compute` keep
their inventory credit and are not counted again.

fourJS's compute tier takes trusted WGSL and a storage-buffer binding list
(`ComputePassDescriptor` from the render package), so the native counterpart of
these three classes is a statement emitter in `shader-compute-class.ts`:
`ShaderAtomicFunctionNode`, `ShaderBarrierNode` and `ShaderWorkgroupInfoNode`.
Each row builds the fourJS kernel out of the emitted text itself — the atomic
call statement, the workgroup buffer declaration with its element addresses, and
the barrier statement — and dispatches it through `WebgpuRenderer.compute`, so a
wrong spelling is a module that fails to compile and a readback of zeros. The
r187 side constructs the class directly and runs it through `ComputeNode` with
its count set, on WebGPU.

Every row is an unsigned-integer storage readback, never a normalized colour
target: the operands are 5 and 9 and the successors 6 and 10, which would clip
through a unorm channel. Each class runs at both operands, so no row can match by
being constant, and every buffer starts at zeros so a dispatch that silently did
nothing fails instead of agreeing. `AtomicFunctionNode` adds 5, then 9, to the
middle word of a buffer holding 1, 2 and 3, and expects a middle word of 7, then 11. `BarrierNode` has lane 0 store the operand, crosses one storage barrier, and
has lane 1 copy the value and write its successor, so the three words become 5,
5, 6 and then 9, 9, 10; there is deliberately no barrier-less row, because that
race is undefined on the GPU. `WorkgroupInfoNode` hands the value between lanes
through the workgroup buffer and lands on the same 5, 5, 6 and 9, 9, 10, which
it cannot do without reading lane 0's write.

For `BarrierNode`, the two-lane storage-barrier rows still assert the emitted
storageBarrier statement text because a kernel without that statement can still
read the right value on two lanes when dispatch order happens to serialize them.
A separate 64-lane workgroup-barrier row discriminates ordering: every lane reads
a neighbour's write only after the emitted workgroupBarrier call, so a
barrier-less kernel reads zeros on the lanes that get ahead of their writers. The
`WorkgroupInfoNode` rows still depend on the workgroup declaration and
workgroupBarrier emission text for the same two-lane reason. Two mutations
were run against the spec to show it is not vacuous — dropping the atomic
operand fails the word rows, and emptying the barrier statement or moving the
buffer out of the workgroup address space fails the emission rows.

WebGL 2 has no compute stage. fourJS states that structurally: the compute
capability is false and the renderer never declares the compute member at all
(§82's presence-is-the-capability rule), which the chromium spec asserts by
calling it and matching the absent-member error. r187's fallback is not one
mechanism, so the spec records each class. `WorkgroupInfoNode` throws because the
GLSL builder has no scoped-array method. `AtomicFunctionNode` does not throw: it
emits an address-of call into GLSL that does not compile, three reports the
shader error, and the buffer stays untouched. `BarrierNode` does not throw and
emits the barrier as a comment. None of the three produces a WebGL 2 compute
result, so the credit is the WebGPU comparison and the chromium spec is the
recorded rejection, not a pixel comparison.

| Group                          | Newly counted bindings                                   | Evidence                                                                                                                                                                                                                                      |
| ------------------------------ | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1397a TSL compute classes (3) | `AtomicFunctionNode`, `BarrierNode`, `WorkgroupInfoNode` | [Compute-class fixture](../tests/browser/fixtures/shader-compute-class-page.mjs) · [CPU oracle](../tests/browser/fixtures/shader-compute-class-expected.mjs) · [Package checks](../packages/render-webgpu/tests/shader-compute-class.test.ts) |

## Named comparisons through #1397b

The three remaining `nodes/gpgpu` class exports below complete the family of
six: the 46 function exports keep their inventory credit in
`R187-TSL-COMPUTE.md` and are not recounted. They do not overlap the outside
names credited on `main` through #1398d (`PMREMGenerator`, **794 of 819**),
so outside-inventory credit rises by three to **271** and the documented
lower bound is **797 of 819** (526 inventory + 271 outside).

fourJS's compute tier takes trusted WGSL and a storage-buffer binding list, so
the native counterpart of these three classes is a dispatch emitter in
`shader-compute-dispatch.ts`: `ShaderComputeBuiltinNode` (the builtin parameter
declaration with the WGSL attribute spellings and the component accesses the
r187 WGSL builder declares for each builtin), `ShaderComputeNode` (the
verbatim `workgroupSize` storage, the workgroup-size entry-point header, the
dispatch grid the r187 WebGPU backend derives from a numeric count, and the
numeric-count early return at the head of the kernel so padding lanes from the
ceil rule do not write), and `ShaderSubgroupFunctionNode` (the subgroup call and
the subgroups directive its module must carry). Each fourJS kernel is composed
out of the emitted text itself and dispatched, so a wrong spelling is a module
that fails to compile and a readback of zeros.

`ComputeBuiltinNode` is credited through its `localId` builtin at two
workgroup shapes: (2, 2, 2) over eight lanes, where the three components of
lane i are (i mod 2, floor(i/2) mod 2, floor(i/4)) — deliberately not the
scalar linearized series — and (2, 2, 1) over four lanes, where the third
component stays zero. Both engines write all three components per lane into
unsigned storage words and agree with the CPU oracle per word; a kernel that
read the linearized invocation index instead would fail the first shape at
lanes 2 through 7. Additional multi-workgroup rows for `numWorkgroups`,
`workgroupId`, `globalId` and `localId` distinguish the four vec3 builtins on
one grid. `ComputeNode` is credited at count 8 and count 16 over a workgroup
size of (8, 1, 1): both instances store the size verbatim, the native grid is
the documented ceil(count / lanes) rule computed independently in the check, and
the count-16 row dispatches two workgroups whose words are twice the local
component plus one, so unwritten lanes (zero) cannot pass. Rows at counts 9 and
10 over workgroups that do not divide the count assert the instanceIndex guard
and leave padding storage at zero. The `SubgroupFunctionNode` host half
constructs the class directly on both sides and asserts the method string and
operand identity; the GPU half runs when both devices report the subgroups
feature, which the SwiftShader stack does: two lanes holding 3 and 4 reduce to
7, and 5 and 9 to 14, with the dispatch validation error scope recorded as
empty. The rows dispatch through an explicit dispatch size because a numeric
count inserts a bounds-check early return and WGSL refuses a subgroup reduction
under possibly non-uniform control flow — recorded here because it is the reason
the r187 row cannot use the counted form.

WebGL 2 has no compute stage in fourJS (capability false, member absent, the
absent-member error asserted). r187's WebGL fallback dispatches compute
through transform feedback, but its GLSL builder declares no invocation-id
builtin and no subgroup functions, so both the builtin row and the dispatch
row emit GLSL that does not compile: three reports the shader error naming the
builtin identifier and both buffers stay untouched, which the chromium spec
asserts per class rather than as one blanket rejection. The subgroup feature
is not reported on that fallback, so no subgroup word runs there.

| Group                           | Newly counted bindings                                      | Evidence                                                                                                                                                                                                                                                  |
| ------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1397b TSL compute dispatch (3) | `ComputeBuiltinNode`, `ComputeNode`, `SubgroupFunctionNode` | [Compute-dispatch fixture](../tests/browser/fixtures/shader-compute-dispatch-page.mjs) · [CPU oracle](../tests/browser/fixtures/shader-compute-dispatch-expected.mjs) · [Package checks](../packages/render-webgpu/tests/shader-compute-dispatch.test.ts) |

## Named comparisons through #1380b shadow nodes

The six `nodes/lighting` shadow-node names below were uncredited. They do not
overlap the outside names already credited through #1380b lighting contexts,
so they raise outside-inventory credit from **261** to **267** and the
documented lower bound to **793 of 819** (526 inventory + 267 outside). Each
row evaluates a shadow
node as the receiver's fragment output on both engines: the r187 side builds the
receiver's `MeshBasicNodeMaterial` `fragmentNode` from the named `shadow` and
`pointShadow` factories — the light is the first argument and the shadow record
the second, with the light's own record by default — while r187's own shadow pass
rasterizes the casters into the map, and the fourJS side is the
`shaderShadowNode` mirror — the bound light's shadow-visibility node with the
fragment world position as the default lookup, mirroring r187's
`shadowPositionWorld` assignment in `ShadowBaseNode.setupShadowPosition`. Every
row is a one-row binary mask on WebGL2 and WebGPU held to an independent CPU
oracle: the planar rows evaluate r187's per-fragment compare against the stored
texel, and the point rows evaluate r187's `getPointShadowDepthFn` reference
depth against the stored cube texel's rasterized perspective depth (the hit
view Z from the texel-center ray's largest absolute component, not euclidean
length). An off-axis point light row catches an oracle that multiplies those
together. These rows set shadow bias to zero; they do not credit bias-dependent
behavior. When they landed, fourJS atlas shaders scaled punctual and directional
bias by the clip range (`shadowReceiverDepth` in `gl-shadow-atlas.ts`) while
r187's `getPointShadowDepthFn` adds the shadow record's bias as a raw depth
addend — a behavioral gap that needed a tracking issue before non-zero bias
could be compared. #1454 closed it: fourJS now applies the bias as the same raw
addend (and the normalBias as the same world-space offset), and the
`shadow-bias` fixture compares non-zero values for directional, spot and point
lights on both backends, so this is no longer a divergence. The fourJS engine's
punctual and directional visibility applies its
own tile tap filter, whose transition band around a shadow edge is
partial-valued and slightly displaced, so the fourJS equality asserts skip
samples within `EDGE_MARGIN` of a CPU mask edge and the band itself is an
explicit non-goal. The host package checks construct `shadow` and `pointShadow`
with both arguments through the named imports and pin the light-first argument
order, the stored shadow record, the `ShadowNode` / `ShadowBaseNode` /
`PointShadowNode` class relationships and the exported `shadowPositionWorld`
property node. r187's `shadow` factory with a custom record renders its map
with the custom record's camera while its lookup matrix still reads the light's
own shadow record, so a same-geometry custom record cannot move a planar mask;
the constructor's argument storage is host-asserted instead of pixel-claimed.

| Group                               | Newly counted bindings                                                                            | Evidence                                                                                                                                                                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1380b shadow-node constructors (6) | `PointShadowNode`, `ShadowBaseNode`, `ShadowNode`, `pointShadow`, `shadow`, `shadowPositionWorld` | [Shadow-node fixture](../tests/browser/fixtures/shader-shadow-nodes-page.mjs) · [CPU oracle](../tests/browser/fixtures/shader-shadow-nodes-expected.mjs) · [Package checks](../packages/render/tests/shadow-node.test.ts) |

## Reproduce

After `bun install --frozen-lockfile`, run the audit from the repository. The default table uses the committed test tree at `HEAD`. The JSON lists every exported name, its declaring file, ledger membership, overlapping routes and identifiable test files. Supply any locally available commit, tag or branch to `--ref` to inspect that revision’s fixtures.

```sh
node tools/docs/three-tsl-inventory.mjs
node tools/docs/three-tsl-inventory.mjs --ref 3d4f60d1 --json > tsl-audit.json
node tools/check-parity-score.mjs
```

The fixture scan follows named imports, static namespace properties and directly awaited literal imports from `three/tsl` in `tests/` and `packages/*/tests/`. Names used through other entry points, runtime-selected keys, and fluent chain syntax need separate inspection. The committed [parity score ledger](parity-score.json) lists every credited export with its evidence path.

## Named comparisons through #1398d

The `PMREMGenerator` binding below was uncredited on the `three/tsl` route. It
does not overlap the 267 outside names credited on `main` through #1380b shadow
nodes, so it raises outside-inventory credit from **267** to **268** and the
documented lower bound to **794 of 819** (526 inventory + 268 outside). The
ledger credits this spelling only:
`three` exports a different class from a different file, and the fixture asserts
the two functions are not the same object before it compares anything.

Three deliberate input guards on fourJS's counterpart are stated rather than
credited as r187 parity. After dispose, fromScene throws on a reused generator
where r187 does not guard reuse. Clipping pairs must satisfy 0 < near < far and
non-finite near or far reject before capture, where r187 may draw with invalid
pairs. Non-finite or negative sigma rejects before filtering, where r187 does not
validate sigma. The package test asserts these rejections; they are not counted
as matched behavior.

fourJS's native counterpart is `PmremGenerator` in
`packages/render/src/shader-pmrem-tsl.ts`, with `createPmremCube` as its
filtering step. The fixture builds a closed box six planes deep with a distinct
colour on each GL cube face and captures it through fourJS's cube render target,
then filters the six faces with r187's own arithmetic: VNDF GGX importance
sampling on a Hammersley set for the sharp levels and a full GGX integration of a
small source mip for the three roughest, with r187's roughness mapping, its
minimum face size and its last-level index. The comparison samples two
reflections of one off-centre texel of the +X face at every level from 0 to the
last r187 level, on WebGL2 and WebGPU, drawing through fourJS's cube sampler and
through the `three/tsl` cube node into half-float targets.

Level 0 has an independent CPU value because roughness 0 samples the unfiltered
capture, so the red wall reads 1, 0, 0, 1 on both engines and against the
expected file. Every higher level does not: r187's convolution samples the source
cubemap, so a CPU formula copied from it would be the implementation checking
itself. Those rows are fourJS against r187 at the same texel, held to the per-channel
gate max(2×10⁻⁴, three half-float ulps of the brighter of fourJS and r187) — the
2×10⁻⁴ floor is about four times the largest observed residual of 0.000046, and
three orders of magnitude below the 0.46 an unfiltered mip differs by, so the
gate cannot hide a filter that did nothing. Each row also
fails if level 0 and the last level agree, so a constant table is rejected on
both engines, and the two reflected texels must differ so a sampler that ignores
the sign of v cannot pass.

r187's own classic `WebGLRenderer` is recorded as a rejection rather than
skipped: the class guards on the renderer's own hasInitialized method, which that
renderer has no method for, so `three/tsl`'s generator throws before drawing. The
chromium spec asserts that rather than substituting the WebGPU-class renderer.
fourJS continues its chain past r187's last level at roughness 1 down to the 1×1
faces, because a fourJS cube texture's chain must reach them.

| Group                               | Newly counted binding | Evidence                                                                                                                                                                                                           |
| ----------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #1398d three/tsl PMREMGenerator (1) | `PMREMGenerator`      | [PMREM fixture](../tests/browser/fixtures/shader-pmrem-tsl-page.mjs) · [CPU oracle](../tests/browser/fixtures/shader-pmrem-tsl-expected.mjs) · [Package checks](../packages/render/tests/shader-pmrem-tsl.test.ts) |

## Named comparisons through #1399

Six `three/tsl` spellings that were uncredited on `main` at **797 of 819** are
compared here: `NodeMaterial`, `NodeMaterialObserver`, `RangeNode`, `range`,
`reference$1` and `Three_TSL`. None of them overlaps the 271 outside names
credited through #1397b, so outside-inventory credit rises from **271** to
**277** and the documented lower bound to **803 of 819** (526 inventory + 277
outside). The other two names the issue lists, `PMREMNode` and `pmremTexture`,
are the second half of the split and are not counted here.

Five of the six are host-only, because none of them has a pixel of its own: the
`NodeMaterial` constructor and its role as the base class of the concrete node
materials, its `NodeMaterialObserver`, the `three/tsl` `ReferenceBaseNode`
factory `reference$1`, the `RangeNode` class and its `range` factory, and the
`Three_TSL` namespace object.

`range` is a host row for a specific reason. Its r187 seed is the object id
multiplied by a fixed odd constant and exclusive-ored with a per-node salt, and
object ids are per-process counters, so an r187 mesh and a fourJS renderable
never share one and a GPU readback would compare two different random draws. The
comparable half is the mapping, and
`packages/materials/tests/shader-range-reference.test.ts` re-derives every
sampled value from the uint32 arithmetic with no shader and no engine, over four
instances plus a 64-instance range check that no value leaves the two bounds. The
combined object-hash and salt word is an argument to the fourJS helper, which is
how one row can state the same seed r187 would use.

`reference$1` is a separate credit from the already-inventoried `reference`:
`reference$1` constructs a `ReferenceBaseNode` while `reference` constructs a
`ReferenceNode`, and the test asserts the two constructors are different
functions before comparing anything. So is `Three_TSL`: the test compares the
namespace `three/tsl` exports against the one `three/webgpu` exports, with
strict identity, not a fresh module namespace, which is a different object by
construction. The namespace holds 687 keys and the authored barrel's ordinary
`reference` factory; `reference$1` sits beside it as a module export, which is
why the two names are counted separately.

`NodeMaterialObserver` is compared on the member list and on one write:
`NODE_MATERIAL_REFRESH_UNIFORMS` is asserted equal, element by element, to
r187's `refreshUniforms` (77 members), the fourJS observer reports exactly
`roughness` after a roughness write and nothing on a repeat pass, and r187's own
`equals` answers false then true for the same edit on a stub render object. The
plan's `reference$1` row is the material roughness read-back — 0.3, then 0.6
after a write — and it passes on both sides. fourJS's native counterparts are
`NodeMaterialObserver`, `shaderRange` and `shaderReference` in
`packages/materials/src/`, with `NODE_MATERIAL_REFRESH_UNIFORMS` as the shared
member list.

`NodeMaterial` in fourJS is the existing shader-graph material
(`packages/materials/src/node-material.ts`), not a new class: the host rows
compare r187's base-class constructor contract — the `isNodeMaterial`
discriminant, the `NodeMaterial` type name, fog on, lights off, and Material's
own defaults through the chain — against r187's base class, and the concrete
`MeshBasicNodeMaterial` against it as a subclass. fourJS's graph material
performs the same role at this tier with a frozen `ShaderGraph` in place of
r187's node properties, which its module header already states.

Two things are deliberately not claimed. r187's observer also folds world
matrices, geometry versions, instance buffers, lights and the output target into
its boolean; those belong to r187's render object and have no fourJS counterpart
at this seam, so the fourJS observer reports on the material alone and its module
header says so. r187's one-argument `range` call logs a parameter-length warning
and still builds a node with a zero upper bound; the fourJS mirror takes the same
default and the test states it rather than asserting a throw r187 does not
produce.

| Group                            | Newly counted bindings                              | Evidence                                                                               |
| -------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------- |
| #1399 material and namespace (3) | `NodeMaterial`, `NodeMaterialObserver`, `Three_TSL` | [Host-only package checks](../packages/materials/tests/node-material-observer.test.ts) |
| #1399 range and reference (3)    | `RangeNode`, `range`, `reference$1`                 | [Host-only package checks](../packages/materials/tests/shader-range-reference.test.ts) |

## Named comparisons through #1398b

The two storage-attribute classes below were uncredited on the `three/tsl`
route. Neither overlaps the 279 outside names credited through #1399 (including
the PMREM texture pair on `main` at **805 of 819**), so they raise
outside-inventory credit from **279** to **281** and the documented lower
bound to **807 of 819** (526 inventory + 281 outside).

Both classes take constructor(count, itemSize, typeClass = Float32Array),
where the first argument may be a typed array that becomes the buffer while
`itemSize` still follows it. The round trip runs on WebGPU only, as the plan
states: r187 documents storage attributes as WebGPU-only, and fourJS's WebGL 2
backend has no compute tier to bind one to. The package checks also assert one
stated guard divergence rather than counting it as matched behavior: fourJS
rejects a caller array whose element count is not a whole multiple of
`itemSize`, where r187 keeps the trailing words and reports the fractional
division (five words at itemSize 2 report count 2.5).

Each row is a full round trip on both engines: publish initial words, dispatch
a kernel that rewrites element i as a function of i (2v + (i+1)/8 per float
component; (v xor 0x6699cc33) + i for ints), read the GPU buffer back into
CPU words, then publish edited words and dispatch the same kernel again so the
upload direction is proved too. The float rows stay on dyadic rationals and
the int rows never leave the i32 range, so both readbacks are held to exact
equality against the renderer-independent oracle. The element-index dependence
is the catching row: the float lane multiplier must be evaluated in floating
point (r187 truncates a uint lane times 0.125 to zero unless the lane converts
first), and the int constant must be the same 0x6699cc33 the oracle uses —
both mistakes were caught by this check during development before being fixed.

| Group                         | Newly counted bindings                                      | Evidence                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1398b storage attributes (2) | `StorageBufferAttribute`, `StorageInstancedBufferAttribute` | [Storage-attribute fixture](../tests/browser/fixtures/storage-attribute-page.mjs) · [CPU oracle](../tests/browser/fixtures/storage-attribute-expected.mjs) · [Package checks](../packages/geometry/tests/storage-buffer-attribute.test.ts) · [Renderer option checks](../packages/render-webgpu/tests/wgpu-compute.test.ts) · [Challenger matrix](../tests/browser/webgpu/storage-attribute-matrix.spec.ts) |

Issue #1385 credits no TSL binding. The offline GLSL transpiler gained helper out and inout parameters, which lower to caller-scope writes in the native graph; the r187 GLSL transpiler emits by-value TSL Fn parameters whose writes do not reach the caller, so the comparison pins that divergence instead of crediting a name. [Out-parameter comparison](../tests/browser/fixtures/offline-glsl-outparam-check.ts) · [Package checks](../packages/materials/tests/glsl-offline.test.mjs)

## Named comparisons through #1399 pmrem texture

The last two `three/tsl` names #1399 lists are compared here: `PMREMNode` and its
`pmremTexture` factory. They do not overlap the six names the first half of the
split credits, so after merging `main` at **803 of 819** outside-inventory credit
rises from **277** to **279** and the documented lower bound to **805 of 819**
(526 inventory + 279 outside).

The r187 factory takes the source texture, an optional uv node and an optional
level node. It wraps the texture, generates a PMREM for it the first time it is
drawn, and samples the result at the level r187's roughness mapping computes. A
fourJS graph never generates anything at draw time, so the fourJS helper takes
the already-filtered cube #1398d's `PmremGenerator` published and emits the same
lookup: the sampler's cube direction, and the level the same roughness mapping
gives a roughness. The level mapping is `shaderPmremLevel`: the last level times
the clamped roughness times two minus that roughness. The host rows check it
against r187's own inverse by composing the two — six levels round trip.

The pixel rows sample one off-centre texel of one box face at a six-rung
roughness ladder on WebGL2 and WebGPU: mirror, four interior rungs and fully
rough. The box is a closed six-plane interior with a distinct colour per GL face,
so no clear colour leaks into any direction and the sampled direction is the
wall's own. The roughness-0 row has an independent CPU value — roughness 0
samples the unfiltered capture, so the red wall reads 1, 0, 0 on both engines and
against the expected file. Every rougher rung is fourJS against r187 at the same
texel and the same stated roughness, held to the same per-channel gate as #1398d
(max(2×10⁻⁴, three half-float ulps of the brighter of fourJS and r187)), for the
same reason: r187's convolution samples the source cubemap, so a CPU formula
copied from it would be the implementation checking itself. The ladder must move
away from the mirror row and consecutive rungs must differ, so a lookup stuck at
one level fails; mutating the level mapping makes the rough-level row red.
Equirectangular generation through r187's `fromEquirectangular` is not claimed:
the fourJS helper samples a prefiltered cube the caller binds, which matches the
fixture and the host row that r187's factory accepts a flat `Texture` while the
helper emits only a cube lookup.

Two argument-order traps are pinned rather than implied. The level is the third
argument, so a two-argument call leaves `levelNode` null and sets `uvNode`; a
call read as (value, level, uv) fails that row. And `three/webgpu` re-exports the
TSL generator, so the classic `three` generator is the distinct class and the
host rows assert that.

r187's own classic `WebGLRenderer` is recorded as a rejection rather than
skipped: the TSL generator guards on the renderer's own `hasInitialized`, which
the classic renderer has no method for, so it throws before drawing. The chromium
spec asserts that rather than substituting the WebGPU-class renderer.

| Group                   | Newly counted bindings      | Evidence                                                                                                                                                                                                                                  |
| ----------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1399 PMREM texture (2) | `PMREMNode`, `pmremTexture` | [PMREM texture fixture](../tests/browser/fixtures/shader-pmrem-texture-page.mjs) · [CPU oracle](../tests/browser/fixtures/shader-pmrem-texture-expected.mjs) · [Package checks](../packages/materials/tests/shader-pmrem-texture.test.ts) |

## Named comparisons through #1464 remainder-a

Five `three/tsl` factories that earlier merged packets shipped without a ledger
row are compared here: `frontFacing`, `screenCoordinate`, `screenSize`,
`screenUV` and `viewport`. None overlaps the 281 outside names credited through
#1398b (on `main` at **807 of 819**), so outside-inventory credit rises from
**281** to **286** and the documented lower bound to **812 of 819**
(526 inventory + 286 outside). `renderOutput` is deliberately absent: #1428
owns that factory until its pixel-ratio-2 comparison is non-black, and the four
language wrappers stay documented-unverifiable rather than credited.

The four screen metrics render on WebGL2 and WebGPU through four passes that
vary the destination size, the viewport rectangle and the pixel ratio, each
compared per texel on half-float targets against r187's named imports and a
geometry-only CPU oracle. Screen y counts from the top of the destination on
both engines: r187's GLSL builder rewrites the fragment coordinate onto a
top-left origin and its WGSL builder reads WebGPU's top-left position as is,
and fourJS emits the same top-left form on WebGL and reads WebGPU's position
directly. Readback rows are bottom-up on every path the fixture reads.
`writeEffectViewport` converts authored effect-rect y to r187's top-origin
viewport y before binding, so the viewport factory matches r187 for any
rectangle; the symmetric passes also satisfy two times y plus height equals
target height. The asymmetric sibling fixture varies rectangles where that
identity fails. Pixel ratio is asserted not to enter a target-bound screen
metric on either engine — the duplicate ratio-2 pass of the ratio-1 geometry
must match it exactly — while a second size and two moved origins make every
screen row change across passes. `screenUV` is coordinate over destination
size, and its row also carries the viewport-relative quotient in a spare
channel so the two quotients are provably different wherever the rectangle
sits off-center. Facing rows draw a double-sided quad wound toward and away
from the camera: the front face reads 1 and the back face reads 0, with a
half constant in the green channel keeping the back row off the clear color.

The catching rows were proved by mutation during development: an oracle that
reads screen y from the bottom fails every screen row on both projects, and
swapping the quad winding flips both facing rows.

| Group                                  | Newly counted bindings                                                  | Evidence                                                                                                                                                                                                                                          |
| -------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1464 remainder-a screen factories (5) | `frontFacing`, `screenCoordinate`, `screenSize`, `screenUV`, `viewport` | [Screen-bindings fixture](../tests/browser/fixtures/shader-screen-bindings-page.mjs) · [CPU oracle](../tests/browser/fixtures/shader-screen-bindings-expected.mjs) · [Package checks](../packages/materials/tests/shader-screen-bindings.test.ts) |

## Named comparisons through #1464 remainder-b

Two `three/tsl` names were uncredited after remainder-a at **812 of 819**: the
`Fn` factory in `nodes/tsl/TSLCore.js` and the `time` uniform in
`nodes/utils/Timer.js`. They raise outside-inventory credit from **286** to
**288** and the documented lower bound to **814 of 819** (526 inventory + 288
outside). A static import is not credit; neither name duplicates an existing
row.

`Fn` is a factory, not a value: r187 defers the body until a backend compiles a
call site, and `FnNode.generate` reports a declaration that nobody called. The
fourJS graph is data (§60), so `shaderTslFn` records a call and runs the body
when that value is first materialized into the graph. A declared function that
is never called adds no node, and its `generate` refuses with a named error,
which is the same contract r187 reports through the renderer's logger. Ten rows
cover the factory: the default layout, array-destructured parameters, the
abbreviated and full layout objects, the string layout, a body default that only
applies when the call omits the argument, named-argument record, a declared
layout whose input is omitted, a float into a vec2 layout parameter (splat),
and an extra record key the call ignores.

`time` is a uniform refreshed from the node frame's own accumulated value, so
it reports elapsed seconds, not a wall-clock reading. Both engines are
driven from an explicit schedule of `0.25`, `0.25`, `0.5` and `0.125` seconds —
every step is exact in float16 — plus a frozen frame, and a frame rendered
twice inside one animation tick (r187's node frame advances once per tick).
Lane 0 changes on every measured frame; the fixture asserts both engines
reproduce the CPU schedule exactly.

The four language wrappers — `glsl`, `glslFn`, `wgsl` and `wgslFn` — are
**documented-unverifiable**, not credited. They inject raw GLSL or WGSL source at
runtime, and §96 together with RFC 0001 forbids a source-string material at
every tier. Issue #1405 owns the decision record and the guard that refuses raw
source; the materials package exports none of the four spellings, which the
package test asserts. They stay out of `parity-score.json` and do not count
toward 819.

| Group                 | Newly counted bindings | Evidence                                                                                                                                                                                                                                                                                                                   |
| --------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1464 remainder-b (2) | `Fn`, `time`           | [Code-wrapper fixture](../tests/browser/fixtures/shader-code-wrappers-page.mjs) · [CPU oracle](../tests/browser/fixtures/shader-code-wrappers-expected.mjs) · [Package checks](../packages/materials/tests/shader-code-wrappers.test.ts) · [WebGL2 and WebGPU spec](../tests/browser/shader-code-wrappers.spec.ts)         |
| #1428 (1)             | `renderOutput`         | [Pixel-ratio fixture](../tests/browser/fixtures/shader-render-output-dpr-page.mjs) · [CPU oracle](../tests/browser/fixtures/shader-render-output-dpr-expected.mjs) · [WebGL2 and WebGPU spec](../tests/browser/shader-render-output-dpr.spec.ts) · [Package checks](../packages/render/tests/shader-render-output.test.ts) |

`glsl`, `glslFn`, `wgsl` and `wgslFn` remain uncredited and out of the score.
The decision record is
[RFC 0012 — shader source compatibility](rfcs/0012-shader-source-compatibility.md)
(#1405).

## Named comparisons through #1428

One `three/tsl` name was uncredited after #1464 remainder-b at **814 of 819**:
`renderOutput`, the factory in `nodes/display/RenderOutputNode.js`. It raises
outside-inventory credit from **288** to **289** and the documented lower bound
to **815 of 819** (526 inventory + 289 outside). `RenderOutputNode`, the class,
was already credited through #1379 and is not counted again; the factory is a
distinct export and a distinct spelling.

The comparison runs r187's factory and r187's class against fourJS
`shaderRenderOutput` and a renderer-free double-precision curve, at pixel ratio
2 and at pixel ratio 1, on WebGL2 and WebGPU. Each row draws two authored HDR
swatches — (0.75, 0.2, 0.1) on the left of the effect rectangle and (2, 0.5,
0.05) on the right — through Reinhard then the sRGB output transfer, so a row
that read one colour, or the clear colour, would not match. The CPU value is
`v/(1+v)` per channel followed by `1.055·c^0.41666 − 0.055` (or `12.92·c` below
0.0031308), evaluated in double precision. The r187 readback is a half-float
target decoded with `DataUtils.fromHalfFloat`; the fourJS readback is 8-bit and
carries half a quantisation step of extra budget.

Pixel ratio 2 is the point of the packet. #1424 could only credit the class at
ratio 1 because the r187 side read black on the second pass. The cause was the
harness, not r187: `screen-coordinate-page.ts` imported `RenderOutputNode` from
`three/src/nodes/display/RenderOutputNode.js`, and that specifier resolves to a
**second module graph** — `import { RenderOutputNode } from "three/tsl"` and that
file's default export are different classes, so the page carried two copies of
three's node core. Measured on the real page (WebGL2/SwiftShader), the second
pass then throws `THREE.TSL: RangeError: Maximum call stack size exceeded`
inside `Node.build()` and the readback is black; the identical draw importing
every r187 node from `three/tsl` matches the CPU curve at both ratios with no
console error. r187 therefore needed no change, and no divergence is recorded.
This page imports `renderOutput` and `RenderOutputNode` from `three/tsl`, the
entry point the pinned renderer is built from. The remaining `three/src/...`
imports in `screen-coordinate-page.ts` are left for their own follow-up; its
DPR-1 rows still pass.

The comparison also carries a negative control: the same page draws a third row
with the tone operator and the colour space swapped. r187 reads the second
argument as the tone operator, so the node cannot build and that row's covered
texels stay black — the check asserts exactly that mismatch against the CPU
curve, which is what fails if anyone ever swaps the arguments in the credited
rows.

| Group     | Newly counted bindings | Evidence                                                                                                                                                                                                                                                                                                                   |
| --------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1428 (1) | `renderOutput`         | [Pixel-ratio fixture](../tests/browser/fixtures/shader-render-output-dpr-page.mjs) · [CPU oracle](../tests/browser/fixtures/shader-render-output-dpr-expected.mjs) · [WebGL2 and WebGPU spec](../tests/browser/shader-render-output-dpr.spec.ts) · [Package checks](../packages/render/tests/shader-render-output.test.ts) |
