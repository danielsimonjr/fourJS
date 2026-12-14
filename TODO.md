# TODO

Task tracker for four.js. Keep entries short and actionable; move finished items to **Done**
(newest first) with the date. Larger context and decisions belong in `MEMORY.md`; released
changes in `CHANGELOG.md`.

## Three.js functional parity

Compare against Three.js r187. Count a capability when a fourJS application can
use it through the native API. Existing behavior can differ where fourJS
provides the same functionality. For example, ray picking needs the magnitude
of a transformed direction, so retain the fourJS transform contract.

The [sprint plan](docs/plans/THREEJS-PARITY-PLAN.md) records the original scope. See the [roadmap](ROADMAP.md) for merged comparisons.
[#1373](https://github.com/danielsimonjr/fourJS/issues/1373) is closed; the
remaining `three/tsl` names were resolved in
[#1464](https://github.com/danielsimonjr/fourJS/issues/1464) (do not `Closes #1373`).
TSL parity packets should keep `docs/parity-score.json` in sync via
`node tools/check-parity-score.mjs --write` after crediting new bindings (ledger
at **815 of 819** after #1380a, #1380b lighting contexts, #1380b shadow nodes,
#1380c, #1382a, #1382b, #1394a, #1394b, #1395a, #1395b, #1397a, #1397b, #1398a,
#1398c, #1398d, both halves of #1399, #1398b, the #1464 remainder-a screen
factories, the `Fn` / `time` pair of #1464 remainder-b, and `renderOutput` of
#1428; CI guard #1401).
`glsl`, `glslFn`, `wgsl` and `wgslFn` are documented-unverifiable under §96 and
RFC 0001 (#1405) and stay out of the score. [#1414](https://github.com/danielsimonjr/fourJS/issues/1414)
tracks the [owner-run hardware checks](docs/R187-PARITY-STATUS.md#physical-device-evidence).
[#1415](https://github.com/danielsimonjr/fourJS/issues/1415) indexes Phase 2 work on the wider public surface.

### 2026-12-01 progress and remaining work

Both geometry features are on main. ShapeGeometry landed in #903. ExtrudeGeometry spans the hole and bevel builders (#262 and #282), custom UVs and curve sweeps (#904 and #905), multiple profiles (#930) and the joint shape/extrusion audit (#1153). The §120 audit records all 43 MVP requirements shipped, with narrower coverage for named layers and text. The r187 progress ledger tracks the separate function and feature comparisons. [Merged evidence and open cases](docs/R187-PARITY-STATUS.md#progress-on-2026-12-01) · [§120 audit](docs/AUDIT-120.md#verdict)

The six public NodeUtils helpers have direct comparisons for input types, hashing, argument routing and graph scopes. Both renderers compare named arguments and nested overrides. [Public TSL evidence](docs/R187-TSL-ENTRYPOINT.md#where-to-look-for-evidence)

- [x] Implement **#1411c rich spans** (Part of #1411). [Span tests](packages/text/tests/rich-span.test.ts) cover the shared bitmap and shaped pen, fallback and mixed-direction layout.
- [x] Implement **#1411d text on a path**. [Baseline tests](packages/text/tests/text-on-path.test.ts) cover glyph advances, overhang, rotation and mixed Arabic/Latin text.

- The offline GLSL compiler emits graph JSON and r187 TSL modules. Helper out and inout parameters write back in the caller's scope (#1385); unbounded loops remain outside its supported language. [Authoring guide](docs/guides/custom-shaders.md#compile-a-glsl-screen-effect-offline)
- [x] Rebuild only affected stroke sections on endpoint edits (#1413d). [Buffer and geometry assertions](packages/geometry/tests/path-segment-rebuild.test.ts) · [Paint](tests/browser/path-segment-rebuild.spec.ts)
- [x] Add centred fill fringes with half coverage at the boundary on WebGL2 and WebGPU (#1413c). [Geometry](packages/geometry/tests/path-fringe.test.ts) · [Paint](tests/browser/path-fringe.spec.ts)
- [x] Land crossing and touching contour fills — `Path.fillRings` answers §51's nonzero and even-odd rules for a contour whose edges cross or touch, by dissolving the y-banded painted set into maximal simple outlines and holes (nesting unchanged for non-crossing input); the pentagram's centre pentagon winds twice (nonzero: one decagon, no hole; even-odd: five tip triangles), the bowtie's `±1` lobes are filled by both rules (total area `0.5`), same-direction overlapping squares fill `7` under nonzero (one octagon) and `6` under even-odd (two L hexagons) while the opposite-direction pair is two L hexagons under both, vertex-sharing squares stay two regions, and edge-sharing squares cancel the shared edge into one rectangle of area `2` — all asserted from the triangulated output and painted per-pixel on WebGL 2, with r187 `ShapeUtils.area` and `ShapePath.toShapes` as the anchors (#1413b, Part of #1413; ledger delta 0). [Fill tests](packages/geometry/tests/path-bowtie.test.ts) · [Browser paint test](tests/browser/path-bowtie.spec.ts)
- [x] Land `Path.offset` — the §51 offset path as a native `Path` of straight segments (never a mesh), with §58's miter/bevel/round joins and the stroke band's miter-limit fallback, §58's butt/round/square caps on the closed ribbon an open subpath offsets to, and crossing corners taken at the offset lines' intersection; a centred unit square offsets by 0.5 into a side-2 miter square and into a bevel ring of 0.5·√2 chamfers, asserted vertex-exact on the CPU and painted per-pixel on WebGL 2 (#1413a, Part of #1413; ledger delta 0 — r187 `Shape` has no offset, and the winding anchor is r187 `ShapeUtils.isClockWise`). [Offset tests](packages/geometry/tests/path-offset.test.ts) · [Browser paint test](tests/browser/path-offset.spec.ts)
- [x] Specify the `.four` binary package layout (§79) — fixed 16-byte header, 8-byte chunk records, canonical section order, version negotiation and §96 byte/chunk bounds — as `FOUR_BINARY_*` in `@fourjs/serialization`, with the §90 format-version row **generated** from `FOUR_BINARY_STATUS` rather than hand-written (#1407a, part of #1407; the writer is #1407b and the reader #1407c). [Layout guide](docs/guides/four-binary.md) · [Layout checks](packages/serialization/tests/binary-format.test.ts) · [Generator checks](tools/generate-compatibility.test.mjs)
- [x] Write the `.four` binary package (§79) — `encodeFourBinaryPackage` emits the 16-byte little-endian header, the `SCEN` payload as exactly `encodeSceneDocument`'s bytes, an optional canonical `MANI` and one `BLOB` per embedded asset in ascending key order, refusing a package its own reader must reject (#1407b, part of #1407). [Writer](packages/serialization/src/four-binary-writer.ts) · [Writer checks](packages/serialization/tests/four-binary-writer.test.ts)
- [x] Read the `.four` binary package (§79) — `decodeFourBinaryPackage` walks the same layout under §96's bounded-decoding rules (length before allocation, `byteLength` agreement, every chunk bounded, walk ending exactly at the last byte, strict UTF-8), refuses truncation, corrupt input, a bad magic, non-zero `flags` and an unsupported version with the JSON reader's own `UNTRUSTED_INPUT_REJECTED` / `SERIALIZATION_VERSION_MISMATCH` codes without ever returning a partial scene, decodes `SCEN` through `decodeSceneDocument`, and preserves reserved and unknown chunks as opaque bytes a re-save puts back verbatim (§80) — write, read, write is byte-identical twice over (#1407c, closes #1407; ledger delta 0). [Reader](packages/serialization/src/four-binary-reader.ts) · [Reader checks](packages/serialization/tests/four-binary-reader.test.ts)
- [x] Map every `export const` of r187 `src/constants.js` (211 bindings, `REVISION` first) to a fourJS constant, string-union member or documented no-equivalent in a generated table checked by a package test that reads the pinned source at test time (#1406a). [Constants table](docs/R187-CONSTANTS.md) · [Package checks](packages/math/tests/r187-constants.test.ts)
- [x] Audit every legacy utility export of the r187 core bundle that is not a `constants.js` binding: 16 module-level helpers plus the deprecated `Clock`/`Source` names in an 18-row table (6 mapped, 12 documented no-equivalents) checked by a package test that derives the row set from the installed bundle at test time, resolves mapped rows through a fourJS export scan and spot-checks mapped behaviour against r187 (#1406b, closes #1406). [Legacy utilities table](docs/R187-LEGACY-UTILS.md) · [Package checks](packages/core/tests/r187-legacy-utils.test.ts)
- [x] Decide and document Three GLSL, shader-chunk and dynamic-node-expression compatibility (RFC 0012): all three are recorded non-goals, the glsl/glslFn/wgsl/wgslFn wrappers are documented-unverifiable with no parity credit, and raw source strings are refused with FourError UNTRUSTED_INPUT_REJECTED (#1405). [Decision record](docs/rfcs/0012-shader-source-compatibility.md) · [Boundary checks](packages/materials/tests/shader-source-boundary.test.mjs)
- [x] Compare viewport depth and linear-depth conversions with r187 (#1374). [Viewport depth fixture](tests/browser/fixtures/shader-viewport-depth-page.mjs) · [Guide](docs/guides/shader-display-colors.md#viewport-depth-conversions)
- [x] Compare viewport color, depth and shared texture nodes with r187 (#1375). [Viewport texture fixture](tests/browser/fixtures/shader-viewport-textures-page.mjs) · [Guide](docs/guides/shader-display-colors.md#viewport-texture-sampling)
- [x] Compare bump, normal and front-facing display helpers with r187 (#1377). [Bump and normal fixture](tests/browser/fixtures/shader-bump-normal-page.mjs) · [Guide](docs/guides/shader-display-colors.md)
- [x] Compare the structural utility node classes with r187 (#1392). [Structural fixture](tests/browser/fixtures/shader-structural-page.mjs) · [Package checks](packages/materials/tests/shader-structural.test.mjs)
- [x] Compare loop, overloading, event, debug, sampling, rotation, mip-level and matcap utility nodes with r187 (#1393). [Loop and utility fixture](tests/browser/fixtures/shader-loop-utils-page.mjs) · [Package checks](packages/materials/tests/shader-loop-utils.test.mjs)
- [x] Compare sampled roughness and metalness on lit physical MaterialX surfaces with r187 (#1384). [Physical sampled fixture](tests/browser/fixtures/materialx-physical-sampled-page.mjs) · [CPU oracle](tests/browser/fixtures/materialx-physical-sampled-expected.mjs) · [Guide](docs/guides/materialx-shader-functions.md#sampled-roughness-and-metalness-on-a-physical-surface)
- [x] Apply r187's raw shadow-bias addend on every receiver branch and compare non-zero bias and normalBias for directional, spot and point lights with r187 (#1454). [Bias fixture](tests/browser/fixtures/shadow-bias-page.mjs) · [CPU oracle](tests/browser/fixtures/shadow-bias-expected.mjs) · [Package checks](packages/render-webgl/tests/gl-shadow-bias.test.ts) · [Guide](docs/guides/three-light-functions.md#shadow-bias-and-normalbias-units-r187-parity)
- [x] Compare the TSL pass scope and factory constructors with r187 (#1376, part 1). [Pass-node fixture](tests/browser/fixtures/shader-pass-node-page.mjs) · [Guide](docs/guides/shader-display-colors.md#scene-render-passes)
- [x] Compare the TSL toon outline constructors with r187 (#1376, part 2). [Pass-node fixture](tests/browser/fixtures/shader-pass-node-page.mjs) · [Guide](docs/guides/shader-display-colors.md#scene-render-passes)
- [x] Compare the TSL code-node exports with r187 (#1395a). [Code-node fixture](tests/browser/fixtures/shader-code-nodes-page.mjs) · [CPU oracle](tests/browser/fixtures/shader-code-nodes-expected.mjs) · [Package checks](packages/materials/tests/shader-code-nodes.test.mjs)
- [x] Compare the five host-only renderer utilities (`BlendMode`, `ChainMap`, `Color4`, `InspectorBase`, `RendererUtils`) with r187 (#1398c). [Host-only package checks](packages/render/tests/renderer-common-host.test.ts)
- [x] Compare the host-only TSL `js` export with r187 (#1395b). [Host-only package checks](packages/materials/tests/shader-js-host.test.mjs)
- [x] Compare the TSL clock and RTT nodes with r187 (#1394a). [Time and RTT fixture](tests/browser/fixtures/shader-time-rtt-page.mjs) · [Package checks](packages/materials/tests/shader-time-rtt.test.ts)
- [x] Compare the TSL `ReflectorNode` class with r187 (#1394b). [Reflector fixture](tests/browser/fixtures/shader-reflector-page.mjs) · [CPU oracle](tests/browser/fixtures/shader-reflector-expected.mjs) · [Package checks](packages/render/tests/shader-reflector.test.ts)
- [x] Compare the r187 `QuadMesh` and `CubeRenderTarget` classes with r187 (#1398a). [Quad and cube fixture](tests/browser/fixtures/shader-quad-cube-page.mjs) · [CPU oracle](tests/browser/fixtures/shader-quad-cube-expected.mjs) · [Package checks](packages/render/tests/shader-quad-cube.test.ts)
- [x] Compare the `three/tsl` `PMREMGenerator` class with r187 (#1398d). [PMREM fixture](tests/browser/fixtures/shader-pmrem-tsl-page.mjs) · [CPU oracle](tests/browser/fixtures/shader-pmrem-tsl-expected.mjs) · [Package checks](packages/render/tests/shader-pmrem-tsl.test.ts)
- [x] Compare the r187 screen factories `frontFacing`, `screenCoordinate`, `screenSize`, `screenUV` and `viewport` with r187 (#1464, remainder-a; Fn and time stay with remainder-b, `renderOutput` with #1428). [Screen-bindings fixture](tests/browser/fixtures/shader-screen-bindings-page.mjs) · [CPU oracle](tests/browser/fixtures/shader-screen-bindings-expected.mjs) · [Package checks](packages/materials/tests/shader-screen-bindings.test.ts)
- [x] Credit the r187 `renderOutput` factory after the `RenderOutputNode` pixel-ratio-2 comparison stopped reading black, and fix the cause (a second copy of three's node core loaded through `three/src/.../RenderOutputNode.js`) (#1428). [Pixel-ratio fixture](tests/browser/fixtures/shader-render-output-dpr-page.mjs) · [CPU oracle](tests/browser/fixtures/shader-render-output-dpr-expected.mjs) · [Package checks](packages/render/tests/shader-render-output.test.ts)
- [x] Close the remaining `three/src` harness imports so every browser fixture loads one three module graph, and guard it with a package test that fails any fixture importing `three/src/` beside `three/tsl` or `three/webgpu` (one named allowlist entry for the import-free `constants.js` in `storage-image-page.mjs`, plus a negative self-test) (#1486). Ledger delta 0. [Guard](packages/fourjs/tests/browser-fixture-three-graph.test.mjs) · [Screen fixture](tests/browser/fixtures/screen-coordinate-page.ts)
- [x] Compare the r187 `Fn` factory and `time` uniform with r187 (#1464, remainder-b). Document `glsl`, `glslFn`, `wgsl` and `wgslFn` as documented-unverifiable. [Code-wrappers fixture](tests/browser/fixtures/shader-code-wrappers-page.mjs) · [CPU oracle](tests/browser/fixtures/shader-code-wrappers-expected.mjs) · [Package checks](packages/materials/tests/shader-code-wrappers.test.ts)
- [x] Compare the r187 `PointsNodeMaterial` and `SpriteNodeMaterial` per-node overrides — `positionNode` (a 0.25-unit shift), `scaleNode` (point size and sprite scale at 1 and 2), `colorNode` and `opacityNode`, plus the `material.color` control that fails the color row — texel by texel on WebGL 2 and WebGPU against a renderer-free CPU oracle (#1403a, Part of #1403; `Line2NodeMaterial` stays with #1403b). [Points/sprite fixture](tests/browser/fixtures/node-points-sprite-page.mjs) · [CPU oracle](tests/browser/fixtures/node-points-sprite-expected.mjs) · [Package checks](packages/materials/tests/shader-point-sprite-node.test.ts)
- [x] Compare the r187 `Line2NodeMaterial` wide-line node overrides — `colorNode` and `opacityNode` on a 4-pixel solid segment behind an orthographic camera, plus the plain `material.color` control that fails the color row — texel by texel on WebGL 2 and WebGPU against a renderer-free CPU oracle, with the deprecated `lineColorNode` alias pinned to write through to `colorNode` in a host check and r187's circular screen-space endcaps compared as the same half-disc fourJS tessellates with `cap: "round"` (#1403b, closes #1403; ledger delta 0). Multisampled (`alphaToCoverage`) edges remain unverified because the fixture renders to a single-sample `rgba16float` target. [Wide-line node fixture](tests/browser/fixtures/node-wide-line-page.mjs) · [CPU oracle](tests/browser/fixtures/node-wide-line-expected.mjs) · [Host check](packages/materials/tests/line2-node-color.test.ts)
- [x] Compare `PMREMNode` and `pmremTexture` with r187 (#1399 part two). [Package checks](packages/materials/tests/shader-pmrem-texture.test.ts) · [PMREM texture fixture](tests/browser/fixtures/shader-pmrem-texture-page.mjs) · [CPU oracle](tests/browser/fixtures/shader-pmrem-texture-expected.mjs)
- [x] Compare `NodeMaterial`, `NodeMaterialObserver`, `RangeNode`, `range`, `reference$1` and `Three_TSL` with r187 (#1399 part one). [Material and namespace package checks](packages/materials/tests/node-material-observer.test.ts) · [Range and reference package checks](packages/materials/tests/shader-range-reference.test.ts)
- [x] Compare the r187 storage attribute classes on WebGPU with r187 (#1398b). [Storage-attribute fixture](tests/browser/fixtures/storage-attribute-page.mjs) · [CPU oracle](tests/browser/fixtures/storage-attribute-expected.mjs) · [Package checks](packages/geometry/tests/storage-buffer-attribute.test.ts)
- [x] Compare the twelve BSDF GGX helpers for physical materials with r187 (#1381). [BSDF fixture](tests/browser/fixtures/shader-bsdf-ggx-page.mjs) · [CPU oracle](tests/browser/fixtures/shader-bsdf-ggx-expected.mjs) · [Guide](docs/guides/shader-display-colors.md#bsdf-helpers-for-physical-materials)
- [x] Compare the r187 PCF and point disk shadow filters with r187 (#1380c). [Disk filter fixture](tests/browser/fixtures/shader-shadow-pcf-page.mjs) · [Package checks](packages/materials/tests/shader-shadow-pcf.test.ts) · [Guide](docs/guides/three-light-functions.md)
- [x] Compare the r187 basic and VSM shadow filters with r187 (#1380a). [Shadow filter fixture](tests/browser/fixtures/shader-shadow-basic-page.mjs) · [Package checks](packages/materials/tests/shader-shadow-basic.test.ts) · [Guide](docs/guides/three-light-functions.md)
- [x] Compare the r187 lighting-node constructors with r187 (#1380b, part 1). [Lighting-node fixture](tests/browser/fixtures/shader-lighting-nodes-page.mjs) · [CPU oracle](tests/browser/fixtures/shader-lighting-nodes-expected.mjs) · [Package checks](packages/render/tests/lighting-nodes.test.ts) · [Guide](docs/guides/three-light-functions.md)
- [x] Compare the r187 shadow-node constructors with r187 and close #1380 (#1380b, part 2). [Shadow-node fixture](tests/browser/fixtures/shader-shadow-nodes-page.mjs) · [CPU oracle](tests/browser/fixtures/shader-shadow-nodes-expected.mjs) · [Package checks](packages/render/tests/shadow-node.test.ts) · [Guide](docs/guides/three-light-functions.md)
- [x] Compare the three rectangular-area-light LTC helpers with r187 (#1382a). [LTC fixture](tests/browser/fixtures/shader-ltc-page.mjs) · [CPU oracle](tests/browser/fixtures/shader-ltc-expected.mjs) · [Guide](docs/guides/shader-display-colors.md#rectangular-area-light-ltc-helpers)
- [x] Compare the EON, environment-BRDF and SH helpers with r187 (#1382b). [EON and SH fixture](tests/browser/fixtures/shader-eon-sh-page.mjs) · [CPU oracle](tests/browser/fixtures/shader-eon-sh-expected.mjs) · [Guide](docs/guides/shader-display-colors.md#eon-environment-brdf-and-sh-helpers)
- [x] Compare the `AtomicFunctionNode`, `BarrierNode` and `WorkgroupInfoNode` compute classes with r187 (#1397a). [Compute-class fixture](tests/browser/fixtures/shader-compute-class-page.mjs) · [CPU oracle](tests/browser/fixtures/shader-compute-class-expected.mjs) · [Package checks](packages/render-webgpu/tests/shader-compute-class.test.ts) · [WebGL 2 rejection](tests/browser/shader-compute-class-webgl.spec.ts)
- [x] Compare the `ComputeBuiltinNode`, `ComputeNode` and `SubgroupFunctionNode` compute classes with r187 (#1397b). [Compute-dispatch fixture](tests/browser/fixtures/shader-compute-dispatch-page.mjs) · [CPU oracle](tests/browser/fixtures/shader-compute-dispatch-expected.mjs) · [Package checks](packages/render-webgpu/tests/shader-compute-dispatch.test.ts) · [WebGL 2 rejection](tests/browser/shader-compute-dispatch-webgl.spec.ts)
- [x] Write helper out and inout parameters back in the caller's scope in the offline GLSL compiler (#1385). [Out-parameter shader](tests/browser/fixtures/transpiler-outparams.glsl) · [Renderer comparison](tests/browser/fixtures/offline-glsl-outparam-check.ts) · [Package checks](packages/materials/tests/glsl-offline.test.mjs)
- [x] Verify SMAA stages and link all 17 scene modules to their comparison fixtures (#1409). [Add-on comparison ledger](docs/R187-SHADER-ADDONS.md)
- [x] Compare VolumeShader and WaterRefractionShader on shared scene inputs (#1409e-8). [Browser comparisons](tests/browser/fixtures/addon-scene-volume-check.ts)
- [x] Compare the film-family shader add-ons per uniform with r187 (#1409a): `FilmShader`, `DotScreenShader`, `DigitalGlitch` and `AfterimageShader`, every non-texture uniform at two values on WebGL2 and WebGPU against a renderer-free CPU oracle. The remaining 48 modules of #1409 are still queued. [Film-family fixture](tests/browser/fixtures/addon-film-page.mjs) · [CPU oracle](tests/browser/fixtures/addon-film-expected.mjs)
- [x] Compare the blur-family shader add-ons per uniform with r187 (#1409b): `HorizontalBlurShader`, `VerticalBlurShader`, `HorizontalTiltShiftShader`, `VerticalTiltShiftShader` and `ConvolutionShader`, every non-texture uniform at two values on WebGL2 and WebGPU against a renderer-free CPU oracle, with axis-only structural rows over flat images and a single-tap delta-kernel convolution row. The remaining 43 modules of #1409 are still queued. [Blur-family fixture](tests/browser/fixtures/addon-blur-page.mjs) · [CPU oracle](tests/browser/fixtures/addon-blur-expected.mjs)
- [x] Check shader helper exports against r187 (#1409). [Browser tests](tests/browser/fixtures/addon-scene-helpers-check.ts) · [Generators](packages/fourjs/tests/r187-shader-addons-helpers.test.mjs)
- [x] Compare the colour-family shader add-ons per uniform with r187 (#1409c): `BrightnessContrastShader`, `ColorCorrectionShader`, `ColorifyShader`, `ExposureShader` and `HueSaturationShader`, every non-texture uniform at two or three values on WebGL2 and WebGPU against a renderer-free CPU oracle. Four of the five compare bit-for-bit; the hue rows carry the measured GPU trig term. The remaining 38 modules of #1409 are still queued. [Colour-family fixture](tests/browser/fixtures/addon-color-page.mjs) · [CPU oracle](tests/browser/fixtures/addon-color-expected.mjs)
- [x] Compare the screen-space shader add-ons per uniform with r187 (#1409d-a): `BleachBypassShader`, `BlendShader`, `CopyShader`, `KaleidoShader`, `LuminosityHighPassShader`, `MirrorShader`, `RGBShiftShader`, `SepiaShader`, `UnpackDepthRGBAShader` and `VignetteShader`, every non-texture uniform at two values on WebGL2 and WebGPU against a renderer-free CPU oracle. Every row compares bit-for-bit between the engines; the kaleidoscope fold carries the measured GPU angular term. Four further modules (`BasicShader`, `GammaCorrectionShader`, `LuminosityShader`, `TechnicolorShader`) declare no uniforms and now carry explicit notes. The remaining 24 modules of #1409 are still queued for #1409d-b. [Screen-space fixture](tests/browser/fixtures/addon-rest-a-page.mjs) · [CPU oracle](tests/browser/fixtures/addon-rest-a-expected.mjs)
- [x] Compare the remaining screen-space and output shader add-ons per uniform with r187 (#1409d-b, Part of #1409): `FocusShader`, `FreiChenShader`, `SobelOperatorShader`, `NormalMapShader`, `TriangleBlurShader`, `ACESFilmicToneMappingShader` and `OutputShader`, eleven non-texture uniforms and 23 rows (including `TriangleBlurShader` `delta = 0`) on WebGL2 and WebGPU against a renderer-free CPU oracle. Five filter modules plus `TriangleBlurShader` compare bit-for-bit between the engines; the CPU oracle fits each engine's tap offset from its pixel to pin the 21-tap kernel because GPU `rand()` is not replayable on the CPU; the ACES rows use each engine's own output transfer; `OutputShader` documents the `0.41666` versus `1/2.4` source literal as `SRGB_EXPONENT_DEVIATION` (below half-float resolution). Still remaining for per-uniform coverage: `BokehShader`, `BokehShader2`, `DepthLimitedBlurShader`, `DOFMipMapShader`, `FXAAShader`, `GTAOShader`, `HalftoneShader`, `PoissonDenoiseShader`, `SAOShader`, `SMAAShader`, `SSAOShader`, `SSRShader`, `SubsurfaceScatteringShader`, `ToonShader`, `VelocityShader`, `VolumeShader`, `WaterRefractionShader` — they keep their merged dedicated fixtures with the reason recorded in the table. [Remaining fixture](tests/browser/fixtures/addon-rest-b-page.mjs) · [CPU oracle](tests/browser/fixtures/addon-rest-b-expected.mjs) · [Add-on table](docs/R187-SHADER-ADDONS.md)
- [x] Compare the ambient-occlusion scene-input add-ons per uniform with r187 (#1409e-3, Part of #1409): `GTAOShader` (radius and scale over a 2×2 grid) and `SAOShader` (`kernelRadius`, `scale`, and the plan's `randomSeed` 0/1 pair) on the shared 32×32 scene-input harness — ten rows at the harness's object gates on WebGL2 and WebGPU against a renderer-free CPU oracle that transcribes both pinned shader sources. r187 GTAO rows match the input-exact CPU prediction within eight half-float write units (measured worst r187-vs-input-exact 2.3e-4); fourJS GTAO vs input-exact CPU worst 0.0149 from the `DEPTH_COMPONENT24` staircase. The rotation noise is r187's magic-square tile (5×5). SAO is gated by hash-free spiral-angle reconstruction per engine (the 0.31 fourJS-vs-r187 envelope is not a gate: it spans the output). GTAO engine-against-engine stays 0.016 because fourJS samples the 24-bit attachment and r187 samples the half-float copy; feeding that copy into fourJS does not tighten Chromium. Bit-stable across projects. Ledger delta 0; `docs/R187-SHADER-ADDONS.md` and the shared scope test are untouched. [AO fixture](tests/browser/fixtures/addon-scene-ao-page.mjs) · [CPU oracle](tests/browser/fixtures/addon-scene-ao-expected.mjs) · [Packet scope checks](packages/fourjs/tests/r187-shader-addons-e3.test.mjs)
- [x] Compare the screen-space occlusion and Poisson-denoise scene-input add-ons per uniform with r187 (#1409e-4, Part of #1409): `SSAOShader` (`kernelRadius` 0.985/1.1918 at a fixed `minDistance`, and `minDistance` 0.0005/0.012 at a fixed radius) and `PoissonDenoiseShader` (`lumaPhi` 0.5/30, `depthPhi` 0.02/2) on the shared 32×32 scene-input harness — eight rows at the harness's object gates on WebGL2 and WebGPU against a renderer-free CPU oracle that transcribes both pinned shader sources. SSAO's `kernel` is a length-8 table of constant vec3s and its `tNoise` a fixed 4×4 byte tile, not a random draw; the module reads window depth from the red channel (`texture2D(tDepth, uv).x`) with `PERSPECTIVE_CAMERA` at its default 1, so no `DEPTH_PACKING` define applies. SSAO is bit-exact between the engines at every gate on both projects and a new `createHemisphereAmbientOcclusionPass` supplies it (paired-horizon `createAmbientOcclusionPass` and SAO's scaled spiral are different estimators, so neither could carry these uniforms). Poisson keeps the module's `SAMPLES` 16 with `SAMPLE_VECTORS` injected from the oracle's recorded disk, and reads the harness depth through a new optional red-channel `depthTexture`; its rows sit inside one half-float write unit except where a 16-tap gather interpolates the packed normal across a silhouette, which carries the measured 4.883e-4 backend-filter delta (each engine agrees with its own input-exact prediction to 2.4e-4). Bit-stable across projects. Ledger delta 0 — crediting is #1409e-9's; `docs/R187-SHADER-ADDONS.md` and the shared scope test are untouched. [Fixture](tests/browser/fixtures/addon-scene-ssao-page.mjs) · [CPU oracle](tests/browser/fixtures/addon-scene-ssao-expected.mjs) · [Packet scope checks](packages/fourjs/tests/r187-shader-addons-e4.test.mjs)
- [x] Compare the halftone and velocity scene-input add-ons per uniform with r187 (#1409e-6, Part of #1409): eighteen `HalftoneShader` rows (`radius`, `rotateR`, `scatter`, `blending`, `greyscale`, all five `shape` ints, `multiply`/`add`/`lighter`/`darker`) and four `VelocityShader` rows on the shared 32×32 scene-input harness, on WebGL2 and WebGPU, against a renderer-free CPU port of both pinned sources. Zero-scatter gathers are one uniform colour so `rand()` cancels. The old 4.612e-3 line-shape gap is SwiftShader `Sin5` on the rotation uniform (`cos(π/4)` 0.707151353 vs libm 0.707106769), which moves the grid phase 0.00285 texels and the two in-slope corners by 0.004565. The port uses that polynomial; zero-scatter float32 residual is 2.2e-6 and the half-float store's measured worst is 1.20e-4 (bound 1.3e-4). The scatter row's hash uses the same `sin` and its measured worst is 3.0e-5 (bound 6e-5). The engines agree. Velocity is a vertex-stage material: packed RGBA matches to 9.6e-3 and fourJS signed UV to 1.3e-4. Ledger delta 0 — crediting is #1409e-9's. [Halftone/Velocity fixture](tests/browser/fixtures/addon-scene-motion-page.mjs) · [CPU oracle](tests/browser/fixtures/addon-scene-motion-expected.mjs) · [Packet scope checks](packages/fourjs/tests/r187-shader-addons-e6.test.mjs)
- [x] Build the shared 32×32 scene-input harness for the scene-input add-on packets (#1409e-0, Part of #1409): one box-and-sphere scene under one perspective camera, rendered by fourJS and r187 into the colour, window-depth and packed-view-normal textures the later #1409e packets sample, against a renderer-free CPU oracle that rays both surfaces. Gate texels (box front, box top, sphere interior, background, plus `box-occludes-sphere` at `(19, 14)`) hold fourJS equals r187 equals the oracle per channel on WebGL2 and WebGPU; silhouette texels are printed and not gated. Later packets import `createAddonSceneInputs` rather than forking the scene. `tDepth` is window depth in the red channel, **not** RGBA-packed depth — r187 `BokehShader` rows must set `defines.DEPTH_PACKING = 0` to read `.x` (the note lives in the oracle file). Depth and colour gates are exact; the sphere gate's normals carry the measured `SPHERE_NORMAL_DEVIATION` term (the engines' per-fragment sphere normals trail the analytic ray normal by up to ~2.4e-3 packed). No module's queued state changes; `docs/R187-SHADER-ADDONS.md` and the shared scope test are untouched. [Harness fixture](tests/browser/fixtures/addon-scene-inputs-page.mjs) · [CPU oracle](tests/browser/fixtures/addon-scene-inputs-expected.mjs)
- [x] Compare the native scalar-volume emission–absorption march with r187 `VolumeNodeMaterial` (#1404): a unit box of constant density 0.5 with both cameras on the box's entry-face plane, a decay-0 point light and a `scatteringNode` graph reproducing the native tinted density, the centre and two symmetric off-axis texels of a half-float target held to a renderer-free step recurrence on WebGL2 and WebGPU, grey rows at steps 8 and 32, a red graph row against the grey rows, and an empty field left at the clear colour. Ledger delta 0 — `VolumeNodeMaterial` is not a `three/tsl` binding and the bound stays **815 of 819**. Emission accepts invertible affine `matrixWorld` transforms. Both shaders measure each ray’s step in world space, tested against r187 and a CPU oracle for shear and non-uniform scale ([#1508](https://github.com/danielsimonjr/fourJS/issues/1508)). [Sampling-graph fixture](tests/browser/fixtures/volume-sampling-graph-page.mjs) · [CPU oracle](tests/browser/fixtures/volume-sampling-graph-expected.mjs) · [Package checks](packages/render/tests/scalar-volume.test.ts)
- [x] Rasterize fonts into the multi-channel distance-field atlas (#1410b, Closes #1410): `createOpenTypeMsdfAtlas` in `packages/text/src/opentype.ts` flattens a TrueType or OpenType/CFF glyph's outline to fixed-count polylines and fills every texel of its cell with the exact signed distance distributed over the three channels whose median reconstructs it, packs a power-of-two grid with baseline-correct pen-relative bearings plus a filled fallback box for unmapped characters, and keys `glyphsById` by font glyph index for shaped runs. The bounded decode refuses oversized fonts with the existing `FourError` `UNTRUSTED_INPUT_REJECTED`, validates the SFNT table directory (truncated headers, oversized counts, tables outside the file) and wraps vendor-parser failures in the same code (§96). Package checks measure the encoded field against an independent 512-segment oracle on both TrueType and CFF fonts within one encode step plus the measured flattening bound, assert the three channels are not copies of one distance, and cover the adversarial refusals; the browser fixture rasterizes the repo's noto-geometry.ttf `B` and holds rendered pixels against the oracle's exact scanline-integrated coverage on WebGL2 and WebGPU, pins the glyph's right-angle corner sentinel pixels byte-exactly, pins the straight-edge reconstruction strip that a mean combine moves by the measured 85-byte margin, and integrates total ink within the measured 0.6% window. Ledger delta 0 — no r187 text SDF export; the bound stays 815 of 819. [OpenType fixture](tests/browser/fixtures/opentype-sdf-page.mjs) · [CPU oracle](tests/browser/fixtures/opentype-sdf-expected.mjs) · [Fixture oracle checks](packages/text/tests/opentype-sdf-fixture-oracle.test.mjs) · [Package checks](packages/text/tests/opentype-sdf.test.mjs)
- [x] Speed up the OpenType MSDF browser fixture (#1528, Closes #1528; ledger delta 0): naïve per-pixel `outlineCoverage` / `trueDistance` over ~8.7k segments was ~3–5 min per Playwright project on main. `createOutlineOracle` now early-exits on a clamped AABB grid without a final unseen-segment brute pass (the previous index was slower than naïve because `minOutside` was 0 in-grid). Full atlas upload and every main per-texel gate stay on `probe.atlasData` in [opentype-sdf-check.ts](tests/browser/fixtures/opentype-sdf-check.ts); packed `createOpenTypeMsdfAtlas` bytes are unchanged. [Oracle](tests/browser/fixtures/opentype-sdf-expected.mjs) · [Grid equivalence](packages/text/tests/opentype-sdf-fixture-oracle.test.mjs).
- [x] Encode and render multi-channel (MSDF) signed-distance text (#1410a, Part of #1410): `createMsdfGlyphAtlas` packs three interleaved signed distances per atlas texel beside the single-channel encoder, `medianOfThree` is the CPU shape of the shader combine, and `SdfTextMaterial` gained an `"rgb"` channel path that reconstructs the distance from the median of the three filtered color channels on WebGL2 and WebGPU. The browser fixture draws an L from six known outline edges (no system font) whose notch texel decodes to an exact empty coverage and whose elbow joint texel to an exact full-ink coverage; the CPU median gates `0.2, 0.8, 0.5 → 0.5` and `0.1, 0.2, 0.9 → 0.2` (mean `0.4`) fail a mean combine, and the rendered contour, saturated regions and corner sentinels are checked against the exact analytic coverage of the L on both engines. r187 has no core multi-channel SDF text path (troika is an external package), so there is no r187 comparison and the ledger delta is 0. The bounded font-to-distance-field generator remains for #1410b. [MSDF fixture](tests/browser/fixtures/msdf-text-page.mjs) · [CPU oracle](tests/browser/fixtures/msdf-text-expected.mjs) · [Package checks](packages/text/tests/msdf-atlas.test.ts)
- [x] Compare the two depth-of-field scene-input add-ons per uniform with r187 (#1409e-2, Part of #1409): `BokehShader2` and `DOFMipMapShader` on the shared #1409e-0 scene, six rows for `BokehShader2` — `focalDepth`/`fstop` at two values plus the challenger's `maxblur` pair at a clamp-saturating focus — and four for `DOFMipMapShader` (`focus`/`maxblur` at two values), on WebGL2 and WebGPU against r187 and a renderer-free CPU port. `BokehShader2` declares no `DEPTH_PACKING` define and reads `tDepth` red directly, so the harness's window-depth-in-red is already its form; `DOFMipMapShader` biases into a generated mip chain of the harness colour. fourJS may sample a 24-bit depth attachment while r187 reads the half-float red copy; the check gates both channels to one half-rounded oracle (worst measured prediction gap 7.4e-4). `DOFMipMapShader` shares one read and compares exactly, carrying the measured mip-filter term `2^-12` (worst excess over the write unit 1.26e-4). Dithering is 0 on every row and the dither path is not claimed; `RINGS` 3 and `SAMPLES` 4 are stated. The challenger pass added the `maxblur` pair, whose clamp-saturated gather crosses the harness silhouettes and so observes the ring-bias weight, the chromatic fringe offsets and `RINGS`/`SAMPLES` that the flat rows provably cannot see, and gated the engines' harness colour images, the texel depths and every gather-footprint texel exactly. Ledger delta 0 — crediting is #1409e-9's. [Fixture](tests/browser/fixtures/addon-scene-dof2-page.mjs) · [CPU oracle](tests/browser/fixtures/addon-scene-dof2-expected.mjs)
- [x] Compare the first two scene-input shader add-ons per uniform with r187 (#1409e-1, Part of #1409): `BokehShader` (focus, aperture, maxblur — six rows) and `DepthLimitedBlurShader` (sampleWeights at gaussian standard deviations 1 and 2, depthCutoff at 0.095 and 0.5 — four rows), drawn over the shared #1409e-0 harness's `tColor`/`tDepth` on WebGL2 and WebGPU against a renderer-free CPU oracle that replays the r187 sources over the analytic scene. Both modules set `defines.DEPTH_PACKING = 0` (the harness depth is window depth in red, not RGBA-packed); `KERNEL_RADIUS` stays at the shader's default 4. The engines' stored defocus depth is the oracle's half-rounded value bit-for-bit (asserted: every texel's analytic depth clears the nearest half-float midpoint by ~3.7e-6), and the rows keep every tap support at least 0.05 texels from a silhouette so the rasterized colour field equals the oracle's centre-ray field — measured once, both engines cover the box's top-corner texel `(11, 8)` that the analytic ray misses by 0.005 texels. `createBokehPass` and `createDepthLimitedBlurPass` gained an optional explicit red-channel depth-texture input so the native passes defocus from the same stored depth r187 reads. Fifteen scene-input modules remain queued for #1409e-2 through #1409e-9; `docs/R187-SHADER-ADDONS.md` and the shared scope test are untouched. [DOF fixture](tests/browser/fixtures/addon-scene-dof-page.mjs) · [CPU oracle](tests/browser/fixtures/addon-scene-dof-expected.mjs)
- [x] Propagate §46 named layers into §24 collision filtering (#1412a, Part of #1412): `Collider.enableLayerFiltering` derives membership from the node's layer mask and the filter from an authored layer mask, `syncLayerFilter` re-derives it at `addBody` / `addCollider` / `refreshCollider`, and the three-way test steps real Rapier colliders to prove an overlapping membership/filter pair collides once and disjoint bits do not. Layer index 15 (`32768`) round-trips `packInteractionGroups` and index 16 (`65536`) throws the existing refusal, documented next to the throw. Ledger delta 0. [Layer/physics tests](tests/integration/scene-layers.test.ts) · [Collider checks](packages/physics/tests/collider.test.ts) · [Packer checks](packages/physics-rapier/tests/conversions2d.test.ts)
- [x] Propagate §46 named layers into §70 post-processing inclusion (#1412b, Closes #1412): `EffectRenderPass.inclusionMask` gates `RenderGraph.execute`'s `renderEffect` call on the OR of drawable layer bits from the pass's declared `inputs`; `effectPassIncludesContent` is the predicate (r187 `Layers.test`; omitted always runs; no-input content `0` never matches a set mask). Package tests drive a real effect pass through the graph and prove disjoint layer bits skip execution while a matching mask runs, with bit 0 and bit 16 distinct and without treating `default` as always included. Ledger delta 0. [Effect inclusion checks](packages/render/tests/effect-pass-layers.test.ts) · [Effect pass](packages/render/src/effect-pass.ts)
- [x] Compare the lit scene-input add-ons per uniform with r187 (#1409e-7, Part of #1409): `SubsurfaceScatteringShader` (the packet's `thicknessPower` pair, 2 and 4, over the merged Phong + thickness uniform set with a 1×1 thickness map of 1 and the module's thickness defaults) and `ToonShader` (the two-band `ToonShader2` style only, at two un-normalized `uDirLightPos` values whose band-one threshold sits inside the disc's normal range) on the shared 32×32 scene-input harness's sphere — the sphere drawn alone into half-float targets on WebGL2 and WebGPU against a renderer-free CPU port of both pinned sources. The port computes the exact tessellation plane point the pixel-centre ray pierces (the engines' 256×128 sphere meshes share one vertex set and one triangulation; the depth-minimum rule picks the covering triangle; the disc boundary band is excluded where coverage is ambiguous — worst plane-vs-analytic normal gap 3.165e-4, below the subsurface bound) and its radial as the fragment normal; drawn rows use non-zero `thicknessAmbient` and matching directional-light aim on both engines. Measured worst engine-vs-port 2.036e-4 (subsurface, bound that plus four half-float write units) and 1.953125e-4 (toon: binary16 store residual of authored 0.8, tightened from 2.0e-4); the engines read the same bits at every sampled texel on both projects. Ledger delta 0 — crediting is #1409e-9's; `docs/R187-SHADER-ADDONS.md` and the shared scope test are untouched. [Lit fixture](tests/browser/fixtures/addon-scene-lit-page.mjs) · [CPU oracle](tests/browser/fixtures/addon-scene-lit-expected.mjs) · [Packet scope checks](packages/fourjs/tests/r187-shader-addons-e7.test.mjs)
- [x] Compare the trace shader add-ons per uniform with r187 (#1409e-5, Part of #1409): `SSRShader` (`maxDistance` at 2/8 and `thickness` at 0.05/0.5, four harness miss rows on the shared camera plus four reflective-camera rows over the same geometry, with `maxDistance` 0.1/2 so the distance-break clamp is observable and `thickness` 0.05/0.5 once hits land) and `FXAAShader` (its only uniforms, `tDiffuse` and `resolution`, pinned to the harness) on the shared 32×32 scene-input harness on WebGL2 and WebGPU against renderer-free CPU ports of both pinned sources. The harness's visible surfaces reflect into empty space under the harness camera — the port's full-image trace writes nowhere on either engine — so the SSR rows pin the miss path exactly: the depth decode, the view reconstruction, the reflection vector, the screen-space march, the far-plane skip and r187's backfaces-as-opaque break (at `maxDistance` 8 sixteen box-top origins reach it on far-plane samples whose unpacked background normal is exactly zero — a structural, tolerance-free guard that a wrong `tNormal` binding fails: 845 of 1024 texels light up under that mutation), with the page comparing the unblurred scratch (`SSRPass` `OUTPUT.SSR`, not the blurred `OUTPUT.Default`) composited over the prefilled `tDiffuse` with `transparent` `SrcAlpha`/`OneMinusSrcAlpha` so the write-only-on-hit module's destination is well defined; native SSR uses `kernel: "r187"`; `SELECTIVE` runs on a 1×1 white `tMetalness`, `MAX_STEP` overrides the module's never-marching default 0 at the resolution diagonal, and `DISTANCE_ATTENUATION`/`FRESNEL` are off so `op` is the raw uniform fourJS's strength mirrors. The `thickness` pair is provably inert on this scene (the per-texel `minThickness` ≈ 0.3 view units dominates the band) and the package test pins the band arithmetic instead. FXAA uses the `{kind:"fxaa", variant:"r187"}` path on both backends (the quality variant stays the default elsewhere) and matches `FXAAShader` on the harness edges within float32 ulps; the standard quality variant remains documented separately. Ledger delta 0; `docs/R187-SHADER-ADDONS.md` and the shared scope test are untouched. [Trace fixture](tests/browser/fixtures/addon-scene-trace-page.mjs) · [CPU oracle](tests/browser/fixtures/addon-scene-trace-expected.mjs) · [Packet scope checks](packages/fourjs/tests/r187-shader-addons-e5.test.mjs)
- Extend shader comparisons to further material combinations and backend-specific behavior. The core-node inventory records the precise operations covered for each public name. The accessor, math and six-module compute inventories record their verified scopes. [Core-node inventory](docs/R187-TSL-CORE.md) · [Accessors](docs/R187-TSL-ACCESSORS.md) · [Math and utilities](docs/R187-TSL-MATH-UTILITIES.md) · [Storage and compute](docs/R187-TSL-COMPUTE.md)
- [x] Extend file-format and JSON fixtures to additional material, animation, external-resource and round-trip cases (#1408a–d): the Wavefront material library compares with r187 `MTLLoader`, the MDD point cache with `MDDLoader`, Targa images with `TGALoader` texel for texel, and the OBJ write-then-read round trip with `OBJExporter` and `OBJLoader`. The OBJ row writes the same rotated, non-uniformly scaled, translated triangle with `exportMeshSceneObj` and r187 `OBJExporter.parse`, reloads both texts through `createObjLoader()` and r187 `OBJLoader.parse` with the same vertex count, all three world-space positions and the three transformed normals against an oracle that uses no renderer or matrix class, and re-instantiates through `instantiateObj` before re-exporting without moving a vertex. Seven r187 exporter/loader behaviours are recorded divergences, not copied and asserted on both sides against `three@0.187.0` `OBJExporter.js`/`OBJLoader.js`: `parseMesh` and `parseLine` ignore `geometry.drawRange`; mirrored meshes keep authored winding; `parsePoints` writes one polyline `p` record; unnamed mesh materials skip `usemtl`; there is no `mtllib` path; `parseLine` never writes `usemtl`; and line `vt`/`l` uv references are dropped on export while the loader attaches no `uv` to lines because only `addFace` sets `hasUVIndices`. [MTL comparison](packages/assets/tests/mtl-r187.test.mjs) · [MDD comparison](packages/assets/tests/mdd-r187.test.mjs) · [TGA comparison](packages/assets/tests/tga-r187.test.mjs) · [OBJ round trip](packages/fourjs/tests/obj-roundtrip-r187.test.mjs)
- Verify further lighting and interactive-tool configurations and collect physical GPU and headset results for the documented device-dependent behaviors. [Lighting](docs/guides/three-light-functions.md) · [Inspector](docs/guides/three-inspector.md) · [Hardware scope](#verification-scope)
- [x] Compare all 49 public MaterialX shader functions with r187, including 18 procedural fields. [Scoped comparisons](docs/guides/materialx-shader-functions.md)
- [x] Compare inspector program counts and buffer/texture byte totals with an independent sum and r187's `renderer.info.memory` (#1389). [Counts comparison](tests/browser/fixtures/inspector-backend-memory-page.mjs) · [Package checks](packages/diagnostics/tests/inspector-backend-memory.test.ts) · [Guide](docs/guides/three-inspector.md#program-buffer-and-texture-totals)
- [x] Make type-aware lint pass on a checkout with no prior build (#1457). The root `lint` script now checks the package declarations and builds the missing ones before `oxlint --type-aware`, because type-aware lint resolves workspace imports through each package's published declaration files. Verified on a tree with every `dist/` removed, on a tree with one package's `dist/` removed (a stale `.tsbuildinfo` would otherwise skip the emit), and CI's build-then-lint order still reaches the fast path. [Lint entry point](tools/lint.mjs)
- [x] Compare the `PerspectiveCamera` and `OrthographicCamera` Object JSON round trips with r187, including lens fields, tiled views, layers, up and all 16 local matrix elements in both directions (#1383a). [Camera JSON tests](packages/fourjs/tests/three-object-camera-json.test.mjs)
- [x] Compare all seven r187 light Object JSON types with r187 (`AmbientLight`, `DirectionalLight`, `PointLight`, `SpotLight`, `HemisphereLight`, `RectAreaLight`, `LightProbe`): colour, intensity, decay and distance, spot angle and penumbra, rect width and height, the hemisphere ground colour, directional/spot target handling, all 27 probe coefficients, the 16 local matrix elements and r187's constructor defaults, in both directions (#1383b). [Light JSON tests](packages/fourjs/tests/three-object-light-json.test.mjs)
- [x] Compare the `BatchedMesh`, `InstancedMesh`, `LOD` and `Bone` Object JSON round trips with r187 in both directions: instance count, every `instanceMatrix` element, `instanceColor` presence and values, one shared geometry object after reload, morph weights, LOD level objects/distance/hysteresis/autoUpdate, and the bone transform and parent/child chain; batch capacity, per-geometry reserved spans, per-instance geometry ids, transforms, visibility and colours, plus `perObjectFrustumCulled`/`sortObjects` (#1383c). Documented gaps with asserting tests: r187 never serializes `InstancedMesh.morphTexture` (per-instance morph weights) or `BufferGeometry.drawRange`, and the writer mints its own geometry UUIDs while keeping one shared object per document. [Batch JSON tests](packages/fourjs/tests/three-object-batch-json.test.mjs)
- [x] Compare the draw and container Object JSON types with r187 in both directions, closing the type matrix (#1383d): `Sprite` (centre, camera rotation, size attenuation, tint, opacity, 16 local matrix elements), `Line`/`LineLoop`/`LineSegments` (authored index stream, one shared geometry object after reload, per-draw transforms, a multi-group section emitted as `LineSegments` so it is not expanded twice), `Points` and the legacy `PointCloud` record (size, attenuation, colour), `Group` versus the `Object3D` scope reset, `Scene` (background colour, named linear/exponential fog, background and environment strengths), `Mesh` (shared geometry, per-draw morph weights and dictionary, fixed matrix and pivot) and `SkinnedMesh` (bind mode, bind matrix, one shared rig with the authored skeleton UUID, one shared geometry). [Draw JSON tests](packages/fourjs/tests/three-object-draw-json.test.mjs)
- [x] Compare the sampler and format fields of the Three texture JSON writer with r187 (#1402a): `writeThreeTexture` writes `mapping`, `channel`, `repeat`/`offset`/`center`/`rotation` (radians), `wrap` as the two-element array, `format`, the explicit `internalFormat: null`, `type`, `normalized`, `colorSpace`, `minFilter`/`magFilter`, `anisotropy`, `flipY`, `generateMipmaps`, `mipmapsAutoUpdate`, `premultiplyAlpha` and `unpackAlignment`, caches a shared texture by UUID, and is compared field by field against r187 on every row. The image source UUID and `userData` are #1402b. [Sampler JSON comparison](packages/fourjs/tests/three-texture-json-sampler.test.mjs) · [Texture ledger](docs/R187-TEXTURES.md#three-texture-json-writer)
- [x] Compare the image half of the Three texture JSON writer with r187 and close the field-complete texture writer (#1402b): `writeThreeTexture` writes `image` as the source UUID and serialises the source into `meta.images` — a data-texture pixel table, or six oriented faces for a cube — one record per shared source with a stable per-source UUID, plus `userData` when non-empty (omitted when empty, as r187 does). One written document reloads through r187 `ObjectLoader` and the fourJS reader with matching decoded pixels, including the cube orientation conversion. Refusals for sources neither reader restores (integer formats, float32, no CPU texels, authored cube mips) are documented in the texture ledger. [Image JSON comparison](packages/fourjs/tests/three-texture-json-image.test.mjs) · [Texture ledger](docs/R187-TEXTURES.md#three-texture-json-writer)
- [x] Compare the Wavefront material library with r187 `MTLLoader` (#1408a, Part of #1408): the same `.mtl` text through `MTLLoader.parse` and `createMtlLoader()` agrees on `diffuse` and `specular` (both the raw `materialsInfo` arrays and, after the exact sRGB decode, the `MeshPhongMaterial` channels), on `Ns` as r187's raw string and its parsed `shininess`, and on a three-value `-s u v w`/`-o u v w` map's repeat, offset and texture URL. Diffuse and emissive maps are now tagged sRGB and every other map linear, as r187's `setMapForType` does. Four r187 misreads are recorded divergences, not copied: its four-token `-s`/`-o` splice loses the filename on a two-value option, it has no `-clamp` option, `d -halo 0.5` mis-parses to NaN, and `create` ignores `map_ka`. [r187 MTL comparison](packages/assets/tests/mtl-r187.test.mjs)
- [x] Compare the MDD point cache with r187 `MDDLoader` (#1408b, Part of #1408): big-endian bytes through `MDDLoader.parse` and `parseMdd`/`createMddLoader` agree on clip duration (`times[times.length - 1]`, not the frame count), morph-target count, point count and stored per-frame positions; r187 `AnimationMixer` sampling agrees with fourJS `sample` on a two-frame one-point clip (t = 0, 0.5 and 1) and on a three-frame two-point clip with non-uniform times, including both points between frames 1 and 2. `xyz.test.ts` still covers only byte limits and is untouched. [r187 MDD comparison](packages/assets/tests/mdd-r187.test.mjs)
- [x] Compare the TGA decoder with r187 `TGALoader` (#1408c, Part of #1408): the same bytes through the add-on `TGALoader` and `createTgaTextureLoader()` agree texel for texel on 24- and 32-bit direct colour in all four stored origins, 8- and 16-bit greyscale alpha, 8-bit palette indices with a non-zero colour-map origin, and raw/repeated RLE packets (including a top-origin file whose packets cross a row boundary), plus a six-colour two-row probe and the response-load path. r187 returns top-row-first bytes with `flipY: true`; fourJS stores the bottom row first, so the comparison reads fourJS by the mirrored row and `flipY: false` reproduces r187's byte order. Six r187 decode behaviours are recorded divergences, not copied: 16-bit 5-5-5 expansion stops at 248 and inverts the attribute bit, a 16-bit palette index is decoded as a packed colour, a short payload decodes to black, an out-of-range palette index reads as opaque black, interleaved storage is read as sequential, and an indexed colour map must be exactly 24 bits and at most 256 entries; an RLE overrun is refused on both sides (r187 throws from unguarded `pixel_data.set`). `texture.test.ts` is untouched. [r187 TGA comparison](packages/assets/tests/tga-r187.test.mjs)

The capability table below records the **2026-11-30** review through native guided denoising and VRML extrusion. [Reviewed revision](https://github.com/danielsimonjr/fourJS/tree/535f08e1fc7f2dc29692afc26a05df1daa173c14)

| Capability | Verified fourJS functionality | Coverage details and remaining work |
| --- | --- | --- |
| Scene transforms, cameras and interaction | World/local conversion, world-preserving reparenting, camera layers and tiled picking work alongside orbit and trackball rigs. Camera frustum guides, physical lenses, stereo views, cube capture, per-camera LOD and reversed depth on WebGL and WebGPU have coverage. [Frusta #264](https://github.com/danielsimonjr/fourJS/pull/264), [stereo #194](https://github.com/danielsimonjr/fourJS/pull/194), [LOD #356](https://github.com/danielsimonjr/fourJS/pull/356), [reparenting #471](https://github.com/danielsimonjr/fourJS/pull/471), [WebGL depth #496](https://github.com/danielsimonjr/fourJS/pull/496), [WebGPU depth #499](https://github.com/danielsimonjr/fourJS/pull/499). | Fixed input sequences now cover pointer lock, free flight and axis-constrained edits. The transform gizmo has native rendering and picking checks. [Pointer lock #571](https://github.com/danielsimonjr/fourJS/pull/571), [flight #572](https://github.com/danielsimonjr/fourJS/pull/572), [transform input #574](https://github.com/danielsimonjr/fourJS/pull/574), [gizmo #577](https://github.com/danielsimonjr/fourJS/pull/577). Browser fixtures cover press-relative first-person navigation, HTML label projection, and CSS panels and billboards under perspective and orthographic cameras. [First-person controls #617](https://github.com/danielsimonjr/fourJS/pull/617), [CSS renderers #622](https://github.com/danielsimonjr/fourJS/pull/622). |
| Geometry construction and editing | Lathe, polyhedra, torus knots, NURBS and parametric meshes are available. Extrusion supports beveled holes and shaped text. Native geometry supports welding, simplification, curve deformation, constant-pixel-width and world-diameter 3D lines, UV atlases, tangents, morphs and skin streams. Both GPUs honor draw ranges and material groups, and bind typed vertex and instance data to shader graphs. [Bevels #282](https://github.com/danielsimonjr/fourJS/pull/282), [text #455](https://github.com/danielsimonjr/fourJS/pull/455), [simplification #269](https://github.com/danielsimonjr/fourJS/pull/269), [curve deformation #267](https://github.com/danielsimonjr/fourJS/pull/267), [world-diameter lines #575](https://github.com/danielsimonjr/fourJS/pull/575), [pixel-width lines #268](https://github.com/danielsimonjr/fourJS/pull/268), [UVs #334](https://github.com/danielsimonjr/fourJS/pull/334), [tangents #392](https://github.com/danielsimonjr/fourJS/pull/392), [groups #530](https://github.com/danielsimonjr/fourJS/pull/530), [named attributes #546](https://github.com/danielsimonjr/fourJS/pull/546). | World-diameter ribbons support round and butt caps and distance-based dashes. Both native backends compare coverage against r187 LineMaterial across perspective distances and viewport sizes. Indexed and unindexed meshes support material-group consolidation and vertex-budget simplification. Compatible static draws can be batched and later restored. [Groups #621](https://github.com/danielsimonjr/fourJS/pull/621), [Simplification #629](https://github.com/danielsimonjr/fourJS/pull/629), [Reversible batching #623](https://github.com/danielsimonjr/fourJS/pull/623). Weighted surface sampling matched 2,000 seeded r187 positions on indexed and sequential meshes. Wide-line picking matched segment IDs and closest points across 330 transformed ray casts. [Sampling #656](https://github.com/danielsimonjr/fourJS/pull/656), [wide-line picking #654](https://github.com/danielsimonjr/fourJS/pull/654). |
| Animation | Clips, mixers and timelines support ping-pong, root motion, subclips, additive reference poses, time warps, smooth interpolation and component Bézier handles. Tests cover skeletal retargeting, independent actions, shared target groups, path bindings and portable JSON for authored clips. [Retargeting #297](https://github.com/danielsimonjr/fourJS/pull/297), [actions #354](https://github.com/danielsimonjr/fourJS/pull/354), [bindings #379](https://github.com/danielsimonjr/fourJS/pull/379), [groups #385](https://github.com/danielsimonjr/fourJS/pull/385), [clip JSON #362](https://github.com/danielsimonjr/fourJS/pull/362). | Named application codecs round-trip custom tracks alongside built-in tracks and preserve mixer playback. [Custom track serialization #583](https://github.com/danielsimonjr/fourJS/pull/583). |
| glTF and GLB | Cameras, punctual lights, skins, sparse accessors, cubic-spline transform and morph clips, material images, independent UV sets and node extras have native paths. GLB round trips cover points, lines, triangles and material-group draw ranges. Compact mesh instances preserve custom instance data. Import supports quantization, meshopt, Draco and Basis textures, WebP/AVIF and Gaussian splats. [GLB group ranges #563](https://github.com/danielsimonjr/fourJS/pull/563), [topology #272](https://github.com/danielsimonjr/fourJS/pull/272), [UVs #220](https://github.com/danielsimonjr/fourJS/pull/220), [Draco/Basis #141](https://github.com/danielsimonjr/fourJS/pull/141), [WebP/AVIF #265](https://github.com/danielsimonjr/fourJS/pull/265), [quantization #393](https://github.com/danielsimonjr/fourJS/pull/393), [meshopt #410](https://github.com/danielsimonjr/fourJS/pull/410), [instances #417](https://github.com/danielsimonjr/fourJS/pull/417), [splats #350](https://github.com/danielsimonjr/fourJS/pull/350). | Typed custom vertex attributes survive indexed import and export, with independent glTF validation. [Custom vertex attributes #570](https://github.com/danielsimonjr/fourJS/pull/570). |
| Other scene, geometry and image formats | OBJ, PLY, STL and USDZ export the submitted group intervals, including overlaps. OBJ retains material names and PLY retains per-face slots. Scene fixtures exercise animated COLLADA and FBX, USDA/USDC/USDZ composition and rendering, textured 3MF, AMF, LDraw assemblies and Rhino display meshes. PCD, VTK unstructured grids, NRRD, compressed Gaussian clouds and tiled or DWA-compressed OpenEXR images have loader fixtures. [OBJ/PLY/STL ranges #567](https://github.com/danielsimonjr/fourJS/pull/567), [USDZ ranges #565](https://github.com/danielsimonjr/fourJS/pull/565), [DWA #558](https://github.com/danielsimonjr/fourJS/pull/558), [PLY #202](https://github.com/danielsimonjr/fourJS/pull/202), [3MF #243](https://github.com/danielsimonjr/fourJS/pull/243), [AMF #257](https://github.com/danielsimonjr/fourJS/pull/257), [VTK #331](https://github.com/danielsimonjr/fourJS/pull/331), [USD #396](https://github.com/danielsimonjr/fourJS/pull/396), [COLLADA #449](https://github.com/danielsimonjr/fourJS/pull/449), [LDraw #447](https://github.com/danielsimonjr/fourJS/pull/447), [FBX #488](https://github.com/danielsimonjr/fourJS/pull/488), [Rhino #487](https://github.com/danielsimonjr/fourJS/pull/487), [KSPLAT #348](https://github.com/danielsimonjr/fourJS/pull/348), [OpenEXR #540](https://github.com/danielsimonjr/fourJS/pull/540). | Independent OpenEXR fixtures cover multipart files, deep scanlines and deep tiles. Five authored LightWave 3 surfaces exercise shader links and image references. [Multipart EXR #576](https://github.com/danielsimonjr/fourJS/pull/576), [deep scanlines #578](https://github.com/danielsimonjr/fourJS/pull/578), [deep tiles #582](https://github.com/danielsimonjr/fourJS/pull/582), [LightWave surfaces #584](https://github.com/danielsimonjr/fourJS/pull/584). WebGL2 and WebGPU fixtures sample 19 additional native compressed formats. BC1–3 textures also decode into RGBA8. Draco exports honor submitted ranges, including overlapping groups. [GPU compression #610](https://github.com/danielsimonjr/fourJS/pull/610), [BC decoding #618](https://github.com/danielsimonjr/fourJS/pull/618), [Draco draw ranges #631](https://github.com/danielsimonjr/fourJS/pull/631). OpenUSD independently verified skeletal motion across two material draws. Animated USDZ blend shapes round-trip across material groups. OpenUSD verified position offsets before skinning. OpenUSD also verified interpolation and extrapolation through authored in-between weights. Primary and intermediate poses share four native target slots. [Skeletal USDZ export #632](https://github.com/danielsimonjr/fourJS/pull/632), [blend-shape animation #640](https://github.com/danielsimonjr/fourJS/pull/640), [authored in-betweens #644](https://github.com/danielsimonjr/fourJS/pull/644). PLY loads ordered custom vertex components across UV seams. VRML97 supports packed embedded textures and extrusion along curved spines with concave caps. [PLY #648](https://github.com/danielsimonjr/fourJS/pull/648), [VRML textures #657](https://github.com/danielsimonjr/fourJS/pull/657), [VRML extrusion #660](https://github.com/danielsimonjr/fourJS/pull/660). |
| Materials, lighting and shadows | Both GPUs render physical transmission, volume absorption, clearcoat maps, sheen, anisotropy, iridescence and dispersion. Native fixtures cover HDR environments, baked light maps, captured irradiance grids, area lights, photometric spotlights, variance shadows, sided materials, ordered transparent shells and separate RGB/alpha blend equations. [Transmission #255](https://github.com/danielsimonjr/fourJS/pull/255), [volume #275](https://github.com/danielsimonjr/fourJS/pull/275), [clearcoat #246](https://github.com/danielsimonjr/fourJS/pull/246), [sheen #259](https://github.com/danielsimonjr/fourJS/pull/259), [anisotropy #292](https://github.com/danielsimonjr/fourJS/pull/292), [iridescence #283](https://github.com/danielsimonjr/fourJS/pull/283), [dispersion #295](https://github.com/danielsimonjr/fourJS/pull/295), [lights #401](https://github.com/danielsimonjr/fourJS/pull/401), [photometry #436](https://github.com/danielsimonjr/fourJS/pull/436), [shadows #467](https://github.com/danielsimonjr/fourJS/pull/467), [grids #520](https://github.com/danielsimonjr/fourJS/pull/520), [light maps #526](https://github.com/danielsimonjr/fourJS/pull/526), [transparent draws #536](https://github.com/danielsimonjr/fourJS/pull/536), [custom blending #542](https://github.com/danielsimonjr/fourJS/pull/542). | Both native GPUs match r187 alpha-to-coverage on four-sample targets and its depth-writing hashed transparency distribution for overlapping standard surfaces. [Sample coverage #591](https://github.com/danielsimonjr/fourJS/pull/591), [alpha hashing #596](https://github.com/danielsimonjr/fourJS/pull/596). Studio, uniform and three-panel environments provide HDR lighting. The shadow viewer can inspect live cascades and point-light faces. [Studio #611](https://github.com/danielsimonjr/fourJS/pull/611), [Uniform #619](https://github.com/danielsimonjr/fourJS/pull/619), [Debug #620](https://github.com/danielsimonjr/fourJS/pull/620), [Shadow viewer #625](https://github.com/danielsimonjr/fourJS/pull/625). Scoped working color spaces matched 144 reference conversions and hand off linear-sRGB inputs to the renderer. WebGL and WebGPU matched thickness-driven scattering across seven light and camera configurations. [Color management #655](https://github.com/danielsimonjr/fourJS/pull/655), [subsurface scattering #663](https://github.com/danielsimonjr/fourJS/pull/663). |
| Render targets, effects and point rendering | HDR targets and tone mapping, FXAA, bloom, 3D LUT grading, planar reflections, depth of field, screen-space ambient occlusion and temporal afterimages have GPU fixtures. Native render targets support multisampling and multiple color attachments. Anisotropic Gaussian splats and sized textured points render and pick on both GPUs. [Grading #278](https://github.com/danielsimonjr/fourJS/pull/278), [reflections #288](https://github.com/danielsimonjr/fourJS/pull/288), [depth of field #300](https://github.com/danielsimonjr/fourJS/pull/300), [occlusion #309](https://github.com/danielsimonjr/fourJS/pull/309), [splats #340](https://github.com/danielsimonjr/fourJS/pull/340), [splat picking #341](https://github.com/danielsimonjr/fourJS/pull/341), [afterimages #477](https://github.com/danielsimonjr/fourJS/pull/477), [MRT #469](https://github.com/danielsimonjr/fourJS/pull/469), [MSAA #531](https://github.com/danielsimonjr/fourJS/pull/531), [point picking #534](https://github.com/danielsimonjr/fourJS/pull/534), [off-plane SSR, occlusion and offscreen rejection #579](https://github.com/danielsimonjr/fourJS/pull/579). | Both native GPU backends match the r187 temporal antialiasing pass on the first and converged edge frames. [Temporal antialiasing #580](https://github.com/danielsimonjr/fourJS/pull/580). Chromium fixtures compare selective outlines, pixelated rendering, and animated sunlit and flowing water against r187. A moving caster shades sunlit water on WebGL2 and WebGPU. Disabling shadow reception restores full lighting. [Outlines #608](https://github.com/danielsimonjr/fourJS/pull/608), [Pixelation #614](https://github.com/danielsimonjr/fourJS/pull/614), [Water #630](https://github.com/danielsimonjr/fourJS/pull/630), [directional shadow reception #638](https://github.com/danielsimonjr/fourJS/pull/638). Both GPUs capture rigid, morphed and skinned motion with independent view histories. Array textures support sparse layer uploads. Guided Poisson filtering preserves depth and normal edges. [Motion vectors #645](https://github.com/danielsimonjr/fourJS/pull/645), [deformation #659](https://github.com/danielsimonjr/fourJS/pull/659), [array uploads #652](https://github.com/danielsimonjr/fourJS/pull/652), [denoising #664](https://github.com/danielsimonjr/fourJS/pull/664). |
| Math and spatial queries | Vector transforms, Box2, Line3 and all Euler orders have differential tests. Rays support box, sphere, plane and triangle hits plus distances to points and segments. Tests cover transformed capsule contacts, multi-triangle sphere separation, closed convex hulls, world-space posed bounds, point and line picking and world-space static scene collision. The native line helper displays the BVH used by the collision index. [Sphere contacts #568](https://github.com/danielsimonjr/fourJS/pull/568), [capsules #253](https://github.com/danielsimonjr/fourJS/pull/253), [hulls #312](https://github.com/danielsimonjr/fourJS/pull/312), [scene collision #318](https://github.com/danielsimonjr/fourJS/pull/318), [point/line queries #503](https://github.com/danielsimonjr/fourJS/pull/503), [posed bounds #509](https://github.com/danielsimonjr/fourJS/pull/509), [hierarchy helper #555](https://github.com/danielsimonjr/fourJS/pull/555). | Seeded box queries compare accumulated separation and contact witnesses against the r187 Octree on indexed and unindexed triangles. [Box contacts #587](https://github.com/danielsimonjr/fourJS/pull/587). Position and normal snapshots combine active morphs with skinning, including GPU-skinned meshes. [Posed mesh attributes #626](https://github.com/danielsimonjr/fourJS/pull/626). All six proper Euler sequences matched r187 for 384 combinations, including repeated-axis rotations with singular middle angles. [Proper Euler rotations #653](https://github.com/danielsimonjr/fourJS/pull/653). |
| Audio and XR | OfflineAudioContext fixtures verify directional playback, detuned buffers, listener filters and analysis. Simulated XR sessions cover tracked controllers, hands, hit tests and anchors. Chromium WebGL 2 covers per-eye projections, CPU/WebGL depth, composition layers and stereo video-layer ordering. [Audio #280](https://github.com/danielsimonjr/fourJS/pull/280), [filters #407](https://github.com/danielsimonjr/fourJS/pull/407), [controllers #260](https://github.com/danielsimonjr/fourJS/pull/260), [hands #274](https://github.com/danielsimonjr/fourJS/pull/274), [depth #296](https://github.com/danielsimonjr/fourJS/pull/296), [composition #329](https://github.com/danielsimonjr/fourJS/pull/329), [media layers #342](https://github.com/danielsimonjr/fourJS/pull/342). | Verify tracking, depth, compositor ownership and stereo video playback on physical XR hardware. |

### Verification scope

- **Ultra HDR precision.** Chromium compares 2,048 decoded components with r187 for both the authored and zero-gain descriptors of a real JPEG and checks four authored radiance patches against libultrahdr. Float32 gain-map output is available independently of renderer texture filtering.

- **OpenEXR output.** Float and half EXR files have direct r187 comparisons for single-channel, two-channel and RGBA output at both precisions. Additional fixtures check subsampled luminance, deep composition and chroma reconstruction.
- **Radiance precision.** The file and cube loaders support direct binary16 decoding. Two real Radiance scanlines have r187 float and half-precision comparisons across all channels.

- **COLLADA input.** Chromium compares the transformed geometry and Phong colors in standalone XML and a compressed KML-selected DAE with r187. Cached XML and fetched DAE documents share the scene parser, allocation budget, material handling and image resolution.

- **3MF implicit functions.** Chromium compares the complete r187 operation and port records. Native tests also check namespace aliases, constants and model-part ID scoping.
- **3DS external images.** Chromium compares decoded RGBA data for diffuse, specular, bump and opacity maps. Native tests check URL resolution, shared decodes, cancellation and cleanup.

- **3D Studio.** r187 comparisons cover local mesh coordinates, transformed object placement, Phong parameters, map bindings and wire indices. Chromium checks opacity and wireframe coverage.
- **Rhino curves, blocks and lights.** A real r187 worker comparison checks 179 world-space segments across six curve types and two block placements, as well as four world-light types. Native tests cover nested shear, resource sharing and expansion limits.
- **NRRD intensity views.** Anatomical slices cover rotated and sheared grids in RAS coordinates. All three axes have per-voxel comparisons against r187’s inverse physical matrix.
- **NRRD segmentation.** All segmentation display pixels on three orthogonal planes have r187 comparisons. Independent tests check per-pixel physical placement, oblique scan directions and asynchronous load options.
- **3MF extension hooks.** Browser differentials check namespace dispatch on two instances sharing a mesh and every tessellated lattice vertex for butt, sphere and hemisphere caps, plus RGBA pixels and sampler settings for embedded PNG and JPEG images.
- **TIFF samples.** Checked float32 grayscale, RGB and four-bit ThunderScan against r187 and decoded predicted and planar-alpha fixtures from libtiff.
- **VRML scene nodes.** An r187 differential fixture checks camera projection, WorldInfo, nested groups, shared background meshes and each indexed gradient vertex. A WebGL comparison checks that opaque foreground geometry covers a background declared later in the document.

- **Format scope.** The r187 EXR loader explicitly rejects ripmapped tiles. The native loader documentation records its accepted encodings and limits. [r187 tile handling](https://github.com/mrdoob/three.js/blob/r187/examples/jsm/loaders/EXRLoader.js#L2402-L2403) · [Asset formats](packages/assets/README.md)
- **XR hardware.** Record the headset, browser, negotiated features and per-eye result for controller tracking, depth and video layers. Existing simulated session fixtures remain reproducible in Chromium.

Phase 2 (#1415) tracks the 513 non-TSL names separately. Run `node tools/check-parity-score.mjs --verify` to check the [three bundle inventories and method families](docs/R187-PARITY-STATUS.md#reading-and-reproducing-the-counts).

Run `node tools/docs/three-parity-inventory.mjs --json` to enumerate the reference API locally. The r187 bundles export 443 names from `three`, 637 from `three/webgpu` and 819 from `three/tsl`. These sets overlap and include constants. The inventory also lists 483 JavaScript modules under `examples/jsm`, including the add-on barrel and excluding the vendored `libs` directory. Each export lists the directly declared public methods and accessors the scanner can identify. Inherited methods, instance fields assigned at runtime, and behavioral equivalence require separate review.

Use the pinned `three@0.187.0` in `packages/math` to inspect the reference implementation and inventory. [Core modules](https://github.com/mrdoob/three.js/tree/r187/src) · [Loaders](https://github.com/mrdoob/three.js/tree/r187/examples/jsm/loaders) · [Exporters](https://github.com/mrdoob/three.js/tree/r187/examples/jsm/exporters) · [Other add-ons](https://github.com/mrdoob/three.js/tree/r187/examples/jsm)

## 2026-11-29 — 3D path traversal

- [x] Verify native quadratic and cubic Bézier, open and closed Catmull–Rom, and composite arc-length traversal against r187. Sweep a tube directly along a native path.

## 2026-09-12 — §96 image decoder memory

- Implemented `createBoundedPngDecoder`: a pinned PNG Wasm heap capped before
  initialization, complete PNG chunk/CRC preflight, finite output/expansion limits,
  and fail-closed behavior after a codec trap.
- `maximumWorkingBytes` on image/texture/glTF loading refuses uncappable callbacks
  before loading; native APIs expose no configurable allocator cap. The supported
  strict decoding path is PNG to RGBA8, not arbitrary native ImageBitmap decoding.
- Fixed image rejection cleanup, invalid probe/dimension/backing-store acceptance,
  mutable decoder options, and worker-transfer expansion-ratio bypasses.
- This focused branch starts at `7fe7098` on main. Draco/Basis landed 2026-11-04 (waves 7 and
  11) over the raw codec ABI; the local roadmap commit `b1240b4` is superseded.
- 2026-10-05: JPEG joins the same factory shape (`createBoundedJpegDecoder`, pin
  `@jsquash/jpeg@1.6.0`) with SOF/WebP/PNG header probes (`image-probe.ts`).
- Validation: 7,763 package tests, 685 integration/determinism tests, assets
  coverage (508 tests), focused Chromium PNG check, builds/typechecks/lint/docs
  and all bundle budgets pass. Restored incompatible baseline HarfBuzz/TypeDoc
  dependency pins without changing their adapter or compiler contracts.

## 2026-09-11 post-merge review

PR #93 merged as `3f48b1d`; reviewed its planning, shaping, skinning, shader,
readback, and texture paths. Follow-up corrections:

- Texture preparation now tracks waiters by allocation, so an obsolete upload
  cannot keep a newer completed allocation in the uploading state (both backends).
- Fixed the merged-main CI timeout: ring bounds skip impossible containment
  tests; the large-shape fixture still crosses 65,536 vertices and verifies the
  highest index, using smaller rings under the unchanged timeout.
- Replaced the blending browser test's screenshot-speed deadline with exactly
  three required capture pairs under its existing timeout; pixel assertions remain.
- Restored docs TypeScript 6.0.3 declaration/lock consistency and added four
  compiler-guard regressions. Removed obsolete Vitest 5 update exclusions.
- Repaired broken API documentation links and stale TypeDoc exclusions; docs
  now build without warnings.
- Identity shaping preserves custom character atlas glyphs, advances and cell
  widths even without the optional glyph-ID map.
- §96 next packet: `createGzipLoader` supplies bounded raw gzip decoding through
  an injected pull reader, with cancellation, cleanup and checksum-before-return.
  Draco/Basis DONE 2026-11-04; host-internal allocation limits remain open.
- Corrected stale glTF and decompression documentation. No broad roadmap row is
  closed by this packet; remaining GPU/rendering/text work stays listed below.


Validation completed 2026-09-12: 7,574 package tests / 299 files and all 24
coverage gates pass; 685 integration/determinism tests pass; the complete serial
browser run passes all 114 checks, including three unchanged visual goldens.
Chromium 152 / software GPU only, not R-33 hardware evidence. Builds, TypeScript
7/6 checks, lint, spec/docs/compatibility, dependency/duplicate gates, 13 release-name
and 10 graph-tool tests pass. API docs are warning-free and four compiler-guard
regressions pass. Frozen install succeeds. All existing bundle budgets pass;
minimal 2D app: 61.34 kB gzip / 150 kB limit. No threshold, timeout or bundle budget
was relaxed. Nothing published or merged by this follow-up.

## 2026-09-11 implementation pass

Owner instruction: implement all RFCs, PHs and remaining TODO items. RFCs 0007–0009
are accepted; spec revision 1.16 records the §56 shaping decision. This pass does
**not** mark the entire backlog complete.

- RFC 0007: waypoint A*, steering, trajectory conversion and plugin token implemented;
  independent shortest-path oracle, fresh-process golden and 256² graph benchmarks.
- RFC 0008 first packet: optional HarfBuzz, identity shaping, glyph IDs, shaped layout,
  Text/Label forwarding, OFL fixtures and real-font goldens. **Wrapping (`wrapWidth`,
  UAX #14-lite) shipped 2026-10-05** on identity and HarfBuzz paths. **Automatic
  paragraph bidi (UAX #9) on PR #1531 — automatic when a shaper omits `direction`
  (#1411a, Part of #1411); `paragraphBidi` remains an override. **Ordered
  multi-font fallback (#1411b, Part of #1411)** on shaped `layoutText` via
  `fontIds` and per-glyph `fontId`. Rich spans and text on a path shipped
  in #1411c–d. Vertical layout and font rasterization remain outside RFC 0008.
- RFC 0009: asynchronous display snapshots, lifecycle/size guards, synchronous raster
  reads and feedback provenance across all standard material texture slots.
- RFC 0003: CPU skinning now feeds Mesh rendering, interpolation, bounds, picking and
  serialization; **one-target GPU morph shipped 2026-10-05** (locations 6/7, WebGL mix,
  WebGPU skip). Bone-texture palettes DONE 2026-11-04 (wave 6); weights channels DONE 2026-11-04 (wave 11).
- RFC 0001: opt-in std140 WebGL transport, reusable/declarative subgraphs, finite named
  variants and node source maps. Storage-buffer graph bindings, automatic scene-light
  inputs and IR conditional defines/cache specialization DONE 2026-11-04 (wave 7).
- RFC 0004/R-30c: regional texture updates, CanvasTexture sampler settings, bitmap/video
  adapters, residency and asynchronous preparation. **In-place `CanvasTexture.resize()`
  shipped 2026-10-05.** Cube/array/3D (wave 5), compressed (wave 7) and `KHR_texture_basisu` (wave 11) DONE 2026-11-04.
- Lighting: WebGL normal/occlusion maps and factors, including glTF ingestion. WebGPU map
  parity (wave 4), multi-directional lights (wave 5), cascades and point/spot shadows (wave 6)
  DONE 2026-11-04; area/clustered lights, IBL and the
  tone-map operator remain open (post-1.0 tier); contact shadows are a
  documented r187 absence (2026-12-04, #1388 — `three@0.187.0` ships no
  contact-shadow module or export). Transparent shadow masks
  shipped 2026-12-03 on both depth-only caster passes (#1387a WebGL2,
  #1387b WebGPU: metallic-roughness cutout casters, r187's fixed-0.5
  `alphaToCoverage` approximation; sprite and skinned casters remain).
- R-1 deferred graph pooling/barriers/staging rings/GPU-field/depth-collision work and
  shaded instancing/atlas packing DONE 2026-11-04 (waves 5, 6, 11); first npm publication
  (owner step) and standing dogfooding remain open. No hardware result or release is fabricated.

Final validation evidence is recorded in CHANGELOG and the pull request. The historical
rows below remain the per-feature source of truth; checked rows are not reopened merely
because a broader feature family still has residue.

## Priority order

Every open item in the **Now** section, ranked least-to-most complex. This is an _index_: each
entry keeps its body where it already lives, so the thematic grouping and the
`R-`/`PH-`/`A-` series stay readable. Line numbers drift — the titles are the key.

Ordered by complexity rather than importance on purpose: the cheap end clears fastest,
and tier 4 surfaces the decisions that block otherwise-small work.

Historical audit as of **2026-09-10**, recounted not estimated (`grep -c '^- \[ \]'` / `'^- \[x\]'`): **11 open**, **260 closed**. Closed this pass: **RFC 0005 residue** (WebGPU skinned id pass was the last named slice). Audit confirmed the other 11 still have remaining work or are standing/owner-gated. Same-day slices on still-open rows: WebGPU idle-skip (`WgpuBatching.#canSkipUpload`). Of the 11, **1 is standing** (dogfooding map), **1 is owner-gated** (first publish), and the rest are post-1.0 / hardware packets. TypeDoc/`typescript@6.0.3` isolation remains in tier 4 (Vitest 5 already landed; not a second `[ ]`). Superseded 2026-09-11: RFC 0007/0008/0009 accepted and implemented to the packet scopes above. The 11 standing/residue rows remain open.

Recount **2026-09-19**, same method: **16 open**, **265 closed**. The delta is not new work — seven are dogfood cycle 9's residue, filed under *Cycle 9 residue* at the end of **Now** so they stop living inside a cycle write-up where they read as history. They are unranked here on purpose: this index is a working document and its ordering is its author's, not a filed agent's to rewrite.

### 0 · Blocked on an event, not on effort

Each waits on a **second solver adapter** existing. None is minutes-work; none is work at
all yet. Listed first so they are not repeatedly re-triaged as quick wins — which is what
happened on 2026-09-06, when all three sat in the minutes tier until someone read them.

- Capability-table note: Rapier `inheritVelocityFrom` no-op — DONE 2026-09-06 (`COMPATIBILITY.md` deviations); other solvers still need a column when they land
- Document SolverBodyAccess — DONE 2026-09-06 (Rapier column in COMPATIBILITY.md; other adapters still get a column when they land)
- §28 motor cap — DONE 2026-09-06 (Rapier force-based gain named in COMPATIBILITY.md; Box2D column when it ships)

### 1 · Minutes — mechanical, no design in them

Config, a regeneration, or a sentence of prose. Nothing here needs a decision.

- Coverage thresholds are package-level — DONE 2026-09-06 (80% per-file floor under the 95% package gate).

- **Why does a 12.8s test survive a 5s deadline?** DONE 2026-09-09 — it does not
  survive a 5s deadline. `packages/fourjs/tests/barrels.test.ts` sets
  `{ timeout: 30_000 }` on the suite (cold-start WASM / lazy dynamic imports). The
  printed **12802ms** is wall-clock duration under that 30s budget. The **9809ms**
  on `tests/application.test.ts` is the reporter's **file aggregate** (131 tests
  summed); each `it()` still has Vitest 3's default 5s `testTimeout`, and no
  hidden config raises it. `vitest.coverage.config.ts` (30s) is coverage-only.
  Duration shown ≠ deadline. Headroom on a slow test is that test's own timeout.

- **vitest 3.2.7 -> 5.0.0: DONE 2026-09-09.** The 2026-09-08 attempt was
  reverted because Vitest 5's honest v8 remap dropped six thresholds below
  95%. The campaign closed those gaps without weakening the gate:
  `resource-warnings.ts` now exercises `__FOUR_DEV__ = false`; Rapier `init`
  reject/retry, stale-handle context, and R-32 particle appearance /
  wide-stream / trail tests lifted physics / render-webgl / text / render;
  `rapier-defensive-branches.test.ts` covers `countContacts` and the
  snapshot-envelope guards (unknown mass mode, orphaned Rapier colliders,
  collider-without-body, stay without body records). Re-measured under
  5.0.0: **physics 97.27%, render-webgl 95.57%, text 100%, render 97.59%,
  physics-rapier 95.26%** branches. `vitest` and `@vitest/coverage-v8`
  bumped together to 5.0.0. Written up in `docs/MIGRATION.md` section 5.
  Follow-up the same day: CI `bun run coverage` then failed on
  **`@fourjs/particles` at 92.1% branches** — the original campaign only
  re-measured the five named failures. Honest tests for ramp-stop
  validation, empty/NaN lifetime ramps, trail store guards, and
  `computeBounds` non-positive lifetime lifted particles to **97.16%**
  (480/494). Gate unchanged.

- **Triage the 42 Oxlint warnings the ESLint config never surfaced.** DONE 2026-09-09.
  Count on this tree was **40** (two `no-misused-spread` hits had already gone).
  Real one-line fixes: `Array.from` for string spreads, `localeCompare` on tool
  sorts, computed quaternion `w` instead of a precision-loss literal, comment
  rewrite so `packages/*/src` cannot close a JSDoc. Deliberate tests: `no-self-assign`
  line-allows on the rigid-body no-op-write probe; `no-control-regex` allow on
  NUL-delimited guide slots; `no-unsafe-optional-chaining` off under `**/tests/**`
  (every hit was `(optional?.x).y` after an `expect` that the value exists).
  `bun run lint` is **0 warnings / 0 errors**.
  Follow-up 2026-09-09: the `**/tests/**` override also turns off
  `typescript/no-unsafe-*` so Vitest 5's `vi.spyOn` types do not fail
  suites that were clean under 3.2.7. Package test tsconfigs set
  `"types": ["node"]` because Vitest 5 no longer references Node from
  its own typings (TypeDoc's TS 6 pass typechecks those tests).

### 2 · Hours — one contained fix, already diagnosed

Each has its cause written down. The thinking is done; what remains is the change and its test.

- `smoothness.spec.ts` aliasing — DONE 2026-09-06 (virtual-frame parity sampler).
- `blending.spec.ts` RECOVER / sample-count — DONE 2026-09-06 (page `data-chain-y` watches).
- Run the README snippet in the browser gate — DONE 2026-09-06 (`tests/browser/readme.spec.ts`).
- Scissor clipping (§67's first bullet, small) — DONE 2026-09-06.
- §59 second texture unit — DONE 2026-09-06 (`StandardMaterial.metalRoughnessMap`).
- Dogfooding coverage map (standing assignment) — surfaces DONE, so they are not redone.

### 3 · A day — a real packet, cause known

Bounded work with a clear shape, but more than a single edit.

- The browser gate on Windows — DONE 2026-09-06 (WebGPU 22/22 via platform argv; `animation.spec` simulation-bound `#status` sampling; Windows timeout 180 s; `smoothness.spec` uses `page.evaluate` parity wait per #72).
- Unlit materials render with GL_BLEND off — DONE 2026-09-06 (alpha / `transparent` enables SRC_ALPHA blend).
- Size budgets are thin after R-36 — DONE 2026-09-07 (re-measured after #76: 43 / 43 / 49.5 kB and 2.05 / 1.25 / 1.20 MB; rationale in `tools/size-budgets.mjs`). Follow-up 2026-09-09 after #86: particles-demo 43 → 43.5 kB, ui-demo 49.5 → 50 kB (CI 43.04 / 49.51 kB).
- Replace the transcribed Rapier type subset in `physics-rapier/src/init.ts` — DONE 2026-09-06 (package `moduleResolution: bundler`; upstream type aliases).
- Extend `tools/check-docs.mjs` — DONE 2026-09-06 (24 packages, suite counts, AUDIT-120 census).

### 4 · Blocked on a decision, then small

The work is modest; the judgement in front of it is not. Cheapest to unblock, so worth raising early.

- rapier 0.20 adoption — DONE 2026-09-06 (0.20.0; contactPair takes bodies; goldens re-recorded from scenario helpers).
- Lift the TypeScript/vitest pin once typedoc supports TS 7.
  Vitest half **DONE 2026-09-09** (5.0.0). TypeDoc isolation still owns the
  remaining `typescript@6.0.3` in `tools/docs`.
- PoseTarget scale channel — DONE 2026-09-06 (physical side is identity).
- Rotational root motion — DONE 2026-09-06 (quaternion track extracts local rotation).
- A-25 owner decisions before first publish: DONE 2026-09-06 (stubs publish as 0.x; `NPM_TOKEN` stays owner secret; Pages enabled).
- A-25 remainder: DONE 2026-09-06 (guides on Pages, demos on `website/`). Publish itself is the First-publish row.

### 5 · Feature packets — multi-day, deliberately deferred

The RFC residues and the R-/PH-/A- series. Several are parked by their own RFC's §6 table; these are the post-1.0 roadmap rather than release work.

- Fold steering's private interceptTime into prediction's export — interceptTime fold DONE 2026-09-06; ~~spatial-hash neighbors~~ DONE 2026-09-06; ~~spherical wander~~ DONE 2026-09-06; ~~CCD/FABRIK~~ DONE 2026-09-06; ~~path-planning adapters (RFC)~~ **Accepted; first packet implemented 2026-09-11** (`docs/rfcs/0007-path-planning-adapters.md`; corrected 2026-09-10, four-agent plan `docs/plans/RFC-0007-PATH-PLANNING_PLAN.md`); ~~text shaping engine (RFC)~~ **Accepted; first packet implemented 2026-09-11** (`docs/rfcs/0008-text-shaping-engine.md`; corrected 2026-09-10, plan `docs/plans/RFC-0008-TEXT-SHAPING_PLAN.md`); robotic joint commands utility (MAY declined — see prediction.ts staging note)
- RFC 0004 residue (all deferred by the RFC's own §6 table, none scheduled):
- RFC 0005 residue — **CLOSED 2026-09-10** (WebGPU skinned id pass). All named slices landed.
- RFC 0001 residue (staged in source, 2026-08-28):
- RFC 0003 residue (staged in source, 2026-08-28): WebGPU colour pair DONE 2026-09-09; WebGL shadow caster DONE 2026-09-09; WebGPU skinned id DONE 2026-09-10 (lives in `wgpu-picking.ts`); CPU skinning DONE 2026-09-11; WebGPU skinned shadow DONE 2026-09-10. ~~GPU morph~~ **DONE 2026-10-05** (one-target WebGL at 6/7; WebGPU skip). Bone-texture palette DONE 2026-11-04 (wave 6).
- RFC 0001 residue (staged in source, 2026-08-28): CLOSED 2026-11-04 (wave 7: storage nodes, select/defines, light family).
- RFC 0003 residue (staged in source, 2026-08-28): WebGPU colour pair DONE 2026-09-09; WebGL shadow caster DONE 2026-09-09; WebGPU skinned id DONE 2026-09-10 (lives in `wgpu-picking.ts`); CPU skinning DONE 2026-09-11; WebGPU skinned shadow DONE 2026-09-10. ~~GPU morph~~ **DONE 2026-10-05** (one-target WebGL at 6/7; WebGPU skip). Still bone-texture.
- RFC 0003 prototype measurements — DONE 2026-09-09 (`benchmarks/skinning-resolve.mjs`):
- Tokens for the five absent §81 extension points — DONE 2026-09-06 (`ASSET_LOADERS`, `SHADER_OPERATORS`, `UI_CONTROLS`, `EDITOR_TOOLS`, `COMPUTE_WORKLOADS`)
- Lighting follow-ups (MVP tier shipped 2026-08-04 — see Done): ~~point/spot multi-light~~ **DONE 2026-08-09** (R-17, 8 punctual); ~~hemisphere~~ **DONE 2026-09-10** (`HemisphereLight`, first-match, +Y sky); still area + clustered path (multi-directional DONE 2026-11-04), shadows (§69 — directional tier shipped; cascades, point/spot maps and the atlas DONE 2026-11-04; transparent masks partially DONE 2026-12-03 (#1387a: WebGL2 metallic-roughness cutout casters via the item's `shadowCutout` snapshot + r187's fixed-0.5 `alphaToCoverage` approximation; #1387b brought the same mask to the WebGPU caster pass the same day; sprite/skinned casters and the lit family remain) and contact shadows are recorded as a documented r187 absence (2026-12-04, #1388 — no contact-shadow module or export in `three@0.187.0`)), §59 PBR rest, §60a tone-mapping operator + IBL (sRGB encode + color grade shipped), light layers. CSS light colors + WebGL/WebGPU normal-matrix hoist DONE 2026-09-09. WebGPU `metalRoughnessMap` sampling DONE 2026-09-09. WebGL `emissiveMap` (unit 3) DONE 2026-09-09 (still open: area / clustered, cascades, PBR rest, tone-map operator, light layers, WebGPU `normalMap` / `occlusionMap` and emissive; WebGL normal/AO DONE 2026-09-11).
- First publish (§94 0.1): Changesets release workflow + the @danielsimonjr/fourjs publish-name mapping — owner step
- Follow-ups the R-1 plan explicitly defers
- PH-11c — character/dynamics push interaction — DONE 2026-09-06 (`pushMass` / reduced-mass impulse / wake).
- R-32 — textured / rotated / soft particles — DONE 2026-09-06 (opt-in 10-float stream).
- R-33 — §112's exit, rendered as well as simulated — DONE 2026-09-16 (100,403 particles at 60.0 fps on a Radeon 8060S; simulate 2.42 + present 7.65 ms). Recorded, not gated: the gate still pins SwiftShader by design.
- R-31 — GPU particle simulation integrator tier — DONE 2026-08-29 (`simulation: "gpu"`); §27 GPU field stack and depth-buffer collision DONE 2026-11-04 (wave 6); GPU snapshots remain under R-31 residue.
- PH-22 residue (re-read 2026-08-21): PH-22f anchors DONE 2026-09-06; path-planning RFC 0007 accepted and implemented 2026-09-11.
- R-8 follow-ups:
- §8 node-level `NodeSpace` component — DONE 2026-09-06.
- §21 `"local-plane"` simulation frame — DONE 2026-09-06.
- §27 field torque and field-driven waking — DONE 2026-09-06 (`sampleTorque` + per-entry `wakesSleepingBodies`).
- Bundle-size follow-up (filed 2026-11-04 after two budget re-bases in one day): ~~split the WebGL renderer's optional shader families (shadow atlas, texture skinning, 2–4 morph targets, instanced shaded) into lazily imported modules so a scene that uses none of them pays nothing; re-measure and lower the example budgets back once it lands.~~ **DONE 2026-11-04 (W11.5)**: texture skinning and instanced shaded were already registration seams; the shadow atlas (`registerGlShadowAtlas()`) and 2–4 morph targets (`registerGlMorphTargets()`) now are too, each with a one-warning fallback (single-map shadow / one-target morph). Measured saving ≈ 0.8 kB gzip per example (budgets lowered to measured + 1.5 kB); the remaining bulk is the always-on lit/standard/one-target programs, which a further split would have to cut into — not filed.
- Batching follow-ups (§65, after R-9's consecutive-run tier, 2026-08-09): ~~instanced meshes for the shaded pipelines (`R-22`)~~ DONE 2026-11-04; texture-atlas grouping; making batching the default (A-4). Idle-cache (GL + WebGPU) + glyph batching already shipped.
- `buildRenderList` optimization — DONE 2026-09-06 (homogeneous sort skip + sprite fast path; benchmark re-recorded).
- R-30c — the rest of §77, scoped by why each is not ordinary work: map roles DONE 2026-09-09; cube/array/3D DONE 2026-11-04; compressed containers (KTX2/Basis) DONE 2026-11-04; video/`ImageBitmap`, async upload DONE 2026-09-11.
- §12 character controllers + first-person look — DONE (PH-11/PH-11b 2026-08-21; `examples/character-controller` browser gate 2026-08-29).
- Staged rigs (R-36/R-37 residue, 2026-08-09): DONE 2026-09-06 (trackball, fly snippet, `CameraShake`).
- §44/§47 camera rigs residue — DONE 2026-09-06 (orbit/follow/spring/look-at/trackball/fly/shake).
- R-23 follow-ups (solid-fill tier shipped 2026-08-09):
- R-26 follow-ups (path-data tier shipped 2026-08-09):
- Auto-selection follow-ups: **CLOSED 2026-09-06** — ui-demo budget reviewed
  (45 kB limit); real WebGPU rung in `backend-selection.test.ts`.
- PH-9 follow-ups (staged 2026-08-07):
- R-6 follow-ups (§70 tier 2):
- §40 follow-ups:
- PH-1 follow-ups:
- A-4 remainder — CLOSED 2026-09-07: step 2 DONE (§85 catalogue); step 3 WON'T-DO (§33 simulation envelope — scene/physics must not import `DEV`).
- A-5 remainder — CLOSED 2026-09-09: opt-in leak audit is the design (`auditFinalizedLeaks`).
- A-5 follow-ups: materials + solver handles accounted at count tier — DONE 2026-09-06; `RenderTarget.byteLength` moved with §67 formats.
- A-1 follow-ups: contacts wired via `SolverStatistics.contactCount` → `app.stats.contacts` (2026-09-06); `physicsStepTime` already via A-6; `gpuFrameTime` copies `Renderer.lastGpuFrameTimeSeconds` (2026-09-06).
- A-18 remainder — DONE 2026-09-06 (progress, stream, dependency graph, injected worker decode, injected watch).
- A-16 remainder (manifest half): DONE 2026-09-06 (`preloadManifestIntoCatalog`).
- A-16 `.four` binary package: layout SPECIFIED 2026-12-04 (#1407a: `FOUR_BINARY_*` + generated §90 row), WRITER DONE 2026-12-04 (#1407b: `encodeFourBinaryPackage`, `FOUR_BINARY_STATUS.writes` = `1`) and READER DONE 2026-12-04 (#1407c: `decodeFourBinaryPackage`, `FOUR_BINARY_STATUS.reads` = `1`) — gap A-16 CLOSED.
- A-19 remainder: MERGED 2026-09-09 into R-30c.
- §96 residue:
- R-19/R-20 follow-ups — DONE 2026-09-09 (§52 already shipped; §55 authored sprite uvs).
- Flaky gate — DONE 2026-09-06 (smoothness parity + blending page watches).
- A-13 — DONE 2026-09-06 (`installAccessibilityMirror` opt-in DOM mirror).
- Particle trails — PARTIAL 2026-09-06: CPU ring buffer + ribbon path + multi-stop ramps DONE; GPU trail compute refused in GPU mode; true depth-texture collide-and-kill still open (ground-rest stub DONE). Spatial-hash neighbors is a separate closed row (`SpatialHash` in `@fourjs/motion`).
- §24 remaining shapes — DONE (PH-22a, 2026-08-02); compound = multiple colliders by design.

## Now

- [x] **No job in any of the five workflows had `timeout-minutes`, so a wedged run could hold a
      runner to the 6-hour ceiling.** **FIXED 2026-09-16.** Planned work, not discovered — it was
      assigned directly, and it is recorded ticked because it was already complete when filed.
      Saying so beats retro-filing it as open to move a counter.
      Verified absent by grep across `.github/workflows/` returning zero, with `runs-on` as the
      control proving the empty result was a real negative and not a broken query.
      Six jobs bounded; the seventh, `release.yml`'s `ci:`, is a `uses:` caller that cannot carry
      the setting and inherits `ci.yml`'s bound instead.
      · Cost of the gap: run `35096863762` wedged 48m23s on `Browser test` against a measured
      6m39s–7m09s envelope and ignored a cancel for minutes. One-off, not reproducible — I first
      reported PR #113 as hanging the same way and that was WRONG (it ran 7m11s, inside envelope;
      the empty-conclusion steps I cited were steps not yet reached).
      · `release:` matters most for a reason that is not duration: `concurrency: group: release,
      cancel-in-progress: false` means a hung job holds the group, queuing every later release.
      · Multiples are deliberately uneven — `ci:`/`release:` ~2.7×/~2.3× off five-run samples,
      but `visual-goldens.yml record:` has n=1 and `dependabot-bun-lock.yml regenerate-lockfile:`
      has NO real sample (every run skipped by its `if:` guard). Where the measurement is weak the
      bound is sized to the work, because the multiple should track confidence, not a house number.
      · Still open, separately: `prettier --check` fails on **1,211 files** repo-wide with no CI
      format gate. That is an ADR-shaped call (should `format` become a gate?) and is deliberately
      NOT bundled here.

- [x] **`check-docs` counted visual goldens off the DISK, so it failed on any host that had
      run the visual tier.** **FIXED 2026-09-16.** _Found mid-flight_ — not planned work; it
      surfaced while verifying an unrelated claim, so it is filed and ticked in one pass.
      `countNested("tests/visual", ".png")` walked the filesystem. The visual tier writes a
      per-platform snapshot beside each committed one and `.gitignore` excludes every
      non-Linux variant, so a host that had ever run `bun run test:browser` counted the
      ignored `-visual-win32.png` artifacts: `visual row claims 3 goldens, but
      tests/visual/**/*.png counts 4`. CI never saw it — a fresh checkout has no such files —
      so the gate passed everywhere it ran and failed only for the developer.
      Reproduced by planting one ignored `-visual-win32.png` on an otherwise untouched tree:
      exit 0 → exit 1, and back to exit 0 with the fix. Now counted with `git ls-files`,
      which is what the table already claimed ("**3** committed PNG goldens") and the idiom
      this same file already used for `examples/`. `countNested` had no other caller and is
      removed rather than left as a trap for the next recursive count.
      · **This completes the 2026-09-07 mitigation in Stage 1b above, which was half-finished.**
      That change gitignored the stray `-visual-win32/-darwin.png` files so a Windows run
      "cannot leak goldens that could never match CI" — but nothing updated the gate, so the
      leak it closed in git kept arriving through the filesystem.
      · Corrects my own earlier framing: I had this filed as "missing `-win32` goldens".
      That was backwards. The repo deliberately does not want win32 goldens — CI is ubuntu and
      a win32 golden could never match it. There was no missing artifact, only a gate reading
      the wrong source of truth.
      · Negative test kept: corrupting the row to claim 9 goldens still fails
      (`but git tracks 3 .png files under tests/visual/`), so the counter was repaired, not
      disabled.

- [x] **`smoothness.spec.ts:794` is still flaky, and this time it is PROVEN, not suspected.**
      **FIXED 2026-09-09 (second pass).** Pause-during-grab was necessary but not
      sufficient. `waitForVirtualFrameCount` pumped the _patched_ rAF, so each
      sample added a phantom virtual frame on top of the example's loop.
      Combined with pause that produced only even frame numbers (14, 16, … 36)
      — alpha 0.0 every time (`d2f36a5` / run 34295269515). The wait now
      pumps `__fourHostRaf`. `MINIMUM_MID_STEP_FRAMES` stays 2. `#status`
      publishes `data-alpha` / `data-dropped` / `data-substeps`.
      The 2026-09-06 virtual-frame wait was correct; the first 2026-09-09
      pass correctly identified screenshot-stride aliasing. Both leaks had
      to go. The dropped-time hypothesis was measured as weaker for this
      test (1.5Δ/frame never hits `maximumSubSteps=5`).
      A controlled comparison, which is what makes this worth acting on:

      | commit | `smoothness.spec.ts:794` |
              |---|---|
              | `17fd7e6` | ✓ passed |
              | `1f75125` | ✘ failed |

              The **entire** diff between those two commits is `.gitignore` (+8), `TODO.md` (+14) and
              one comment plus one string literal in `examples/ui-demo/main.ts`. Nothing there can
              touch motion interpolation, so the test is nondeterministic — not a regression, and not
              caused by the rebrand (whose 40 changes under `packages/` are provably all comments,
              README prose and error strings).

              · **Third data point, 2026-09-08 (`eba3c85`), and the cleanest one yet.** It failed on CI
                with *"every frame landed on an exact fixed-step pose"* (`expect(errors).toEqual([])`,
                expected >= 2), and **a re-run of the SAME run id on the SAME commit passed** — no code
                change at all between the two outcomes. That removes the last doubt that some diff was
                responsible: here there was no diff. It also cost a CI cycle and a root-cause detour
                during the TypeScript 7 landing, which is the real argument for fixing it rather than
                re-diagnosing it each time it fires.

              **Failure signature:** `every frame landed on an exact fixed-step pose`, 0 mid-step
              frames against a floor of 2. That is the SAME aliasing mode the 2026-09-06 entry
              ("Smoothness interpolation flake") was written to fix by sampling after a known
              `__fourVirtualFrames` count. That fix reduced the rate; it did not remove it.

              **Hypothesis, explicitly unverified:** the test assumes `interpolationAlpha` alternates
              0.5 / 0.0 because the virtual frame is 1.5× the fixed step. That parity holds only while
              no step is dropped — and §10's dropped-time guard has been firing under load all day
              (`maximumSubSteps=5`). One catch-up shifts the phase and every later sample lands
              on-step. **Do not act on this without measuring it**; the honest next step is to log
              `droppedTime` alongside the sampled fractions and see whether a drop precedes every
              failure.

              **Do not fix it by widening `MINIMUM_MID_STEP_FRAMES` to 0** — that deletes the only
              assertion §106 makes about interpolation.

### 🔧 "fourJS" is the library name — rebrand, staged (2026-09-07)

Daniel: _"fourJS is the library name; not four or four.js. Refactor codebase to reflect
this reality."_ Staged deliberately, because the three layers have very different costs
and only the first is unambiguous.

- [x] **Stage 1 — BRANDING (done).** 220 replacements across 128 tracked files: every place
      the _library_ was called `four.js` now reads **fourJS**. Surgical, not a blanket
      replace — verified the pattern leaves `four.js-monorepo`, `four.json`, `four.js/`
      paths and `@fourjs/*` untouched, and never touches bare `four`, which is overwhelmingly
      the numeral (130 "all four", 34 "four of", 11 "four packages").
      Generated docs were NOT hand-edited: the 31 occurrences in `duplicate-symbols.md` came
      from `tools/create-dependency-graph/duplicate-allowlist.json`, so the generator's INPUT
      was rebranded and the docs regenerated. `CHANGELOG.md` is left alone on purpose — it is
      a dated record, and rewriting what past entries said is not rebranding.
      Gates: check-docs OK, check-spec OK, graph:check OK, lint clean, **24/24 packages,
      7,520 tests passing**.
      ⚠ **Stage 1 was INCOMPLETE for ~2 hours while I reported it done.** A
      directory-scoped `git stash` during a generator-stability test, later dropped, threw
      away the branding in the five AUTHORED `docs/Architecture/*.md`; the generated files
      beside them were rebuilt and hid it. Restored 2026-09-07. No gate could have caught
      it — nothing compares prose against a brand.

- [x] **Stage 1b — rebrand the ONE rendered string, which needs a Linux runner.** **DONE 2026-09-07.**
      Unblocked by adding the `Visual goldens` workflow (`f19d70b`): a Linux `workflow_dispatch`
      job that re-records and UPLOADS the PNGs as an artifact rather than committing them, so a
      human still confirms the new picture. Label changed in `ed04bd6`, goldens recorded by run
      34180385893, and only the two ui-demo images differ — `text-label-nearest` came back
      byte-identical, which is the check that the job re-records nothing it should not.
      `examples/ui-demo`'s title label is drawn on the canvas, so it is pixel-coupled to
      `tests/visual/ui-demo.spec.ts-snapshots/ui-demo-*-visual-linux.png`. Changing it to
      "fourJS" turned CI red (run 34161187665, both §92 visual goldens), and the golden
      cannot be re-recorded here: CI is ubuntu, the goldens are `-visual-linux.png`, and
      `--update-snapshots` on Windows writes `-visual-win32.png` instead — leaving CI just as
      red plus two dead files. No Docker on this box, and no snapshot-update path in CI.
      **So the label is deliberately still "four.js - ui demo", with the reason inline at the
      call site.** It needs one Linux run of
      `playwright test tests/visual --project=visual --update-snapshots`, committed with the
      new PNGs. Everything else in the rebrand is done.
      · Stray `-visual-win32/-darwin.png` files are now gitignored, so a local visual run on
      Windows cannot leak goldens that could never match CI.

- [x] **Stage 2 — PACKAGE IDENTIFIERS (needs Daniel's call, not mine).** **DONE 2026-09-07** — authorised
      ("Stage 2 @fourjs", "All imports from four/* need to change to fourJS/*", "We can't use
      four as a name or tag or handler"). Landed in three commits because it broke twice:
      `a0073e1` the rename (7,378 `@four/` → `@fourjs/`, umbrella → `fourJS`, 336 paths;
      symmetric 7,800/7,800 diff), `9280365` the Linux-only build break, `9a3d122` the
      publish mapping. All three workflows green. `four` → `fourjs`
      and `@fourjs/*` → `@fourjs/*`. Both are npm-legal (lowercase) and would match the
      already-chosen publish target `@danielsimonjr/fourjs`. **Why this is not a drive-by:**
      it rewrites every import specifier in the repo, the workspace map, the lockfile and
      `apply-publish-names.mjs`'s mapping — and Daniel has already fixed the _published_
      identity as `@danielsimonjr/fourjs`, so the internal scope is a naming decision with
      publish consequences, taken once. Cheap to do before first publish, expensive after.

- [x] **Stage 3 — REPO AND DIRECTORY (`four.js` → `fourJS`) — Daniel's call.** Renaming the
      GitHub repo and the local directory breaks every existing clone's remote and every
      absolute path in the agent trackers. Reversible, but it is an outward-facing change,
      so it is his to make, not mine.

> **npm forbids capitals in package names**, so "fourJS" can only ever be branding at the
> identifier layer — `@danielsimonjr/fourjs` stays lowercase however far stages 2 and 3 go.

### 🔧 Tech-lead decisions on the four dogfooding findings (authorised 2026-09-07)

Daniel delegated all four. Ordered by value-over-risk, not by how annoying each felt.

- [x] **(A) Stop interpolating `constructor.name` into §79 diagnostics.** **DONE 2026-09-07.**
      Kept the class name (in development it is exactly right) and added what survives
      minification: the built-in type names, and an explicit caveat that the name may be
      mangled. Context gains `nodeClassIsMinifiable` / `componentClassIsMinifiable` so a tool
      can tell an authored `typeName` from a `constructor.name` fallback. 42/42 green. 5 sites,
      2 packages. Highest value of the four: it is the only one that produces a WRONG
      message at runtime in a shipped build, with no compiler help. Source the name from
      the registry's own type names or a `static readonly nodeType`.
- [x] **(B) Default `createGltfLoader`'s transport to `globalThis.fetch`.** **DONE 2026-09-07.** `createGltfLoader()` with no options now
      fetches external buffers. Implemented by EXPORTING `AssetManager`'s existing
      `resolveGlobalFetch` package-internally rather than writing a second copy of the same
      WP-11.2 decision — two copies would be the drift defect. Resolved per load, not at
      construction, so a stubbed or late-installed global is still seen. The refusal survives
      for the case it was written for: a runtime with NO global transport still refuses loudly
      and names `{ fetch }`. 144/144 assets tests, and the browser gate passes with the example
      simplified to `createGltfLoader()`. Mirrors
      `AssetManager`'s own WP-11.2 decision, made for exactly this reason. Removes the
      single most likely first-use failure. §96 bounds are unchanged — they are enforced
      after the bytes arrive, not by withholding a transport.
- [x] **(C) Ship the polled key-state helper the library makes every consumer rewrite.** **DONE 2026-09-07.**
      `KeyboardState` in `@fourjs/input`: `isDown(code)`, a frozen live `held` view, and
      `dispose()`. Keys on `code`, not `key`, so an AZERTY layout cannot change which physical
      key WASD means. Built on the existing `KeySurface` seam, so the focus-loss behaviour is
      TESTED without a DOM rather than asserted in a comment. 6 tests written first, all RED;
      172/172 input tests after.
      `examples/character-controller` now uses it, which is the proof it is usable — and a
      correction to my own claim: that example already handled `blur` correctly, so it never
      had the bug. **That is the stronger argument for the helper, not a weaker one** — the
      code was right and every consumer still had to write it, so the ones who forgot the
      `blur` half walked forever after an alt-tab. Its 5 browser tests pass unchanged.
      `isDown`/`heldKeys`/`pressedKeys` return **zero** hits today, and
      `examples/character-controller` hand-rolls a `Set<string>` off DOM listeners. ~20
      lines the library should own. This also removes the CAUSE of the `KeyboardInput`
      trap: once a "read the keyboard" API exists, that class stops being what people
      reach for.
- [x] **(D) Rename `KeyboardInput` to say what it does.** It routes DOM key events to a
      focused scene node; the name promises the opposite. Free to do pre-publish, and
      cheap: 6 files reference it. Do it AFTER (C), so the replacement exists first.
      · **CLOSED 2026-09-07 WITHOUT THE RENAME — deliberately.** Reading the pair before
      touching it changed the answer: `PointerInput` and `KeyboardInput` are symmetric
      §72 event sources (platform events in, scene events out; routed by picking and by
      focus), so the name is accurate in that frame. The trap was never the name — it
      was that the package offered NO polled-state option, so the one keyboard-shaped
      class got reached for by people who wanted the other thing. **(C) removed that
      cause.** Renaming now would churn 100 references (not 6 — that estimate was wrong
      by 17x) and break a documented pair to fix something already fixed.
      · What WAS wrong and is now fixed: the dev error told callers to "listen to the DOM
      directly, as `examples/character-controller` does" — false in both halves since
      (C) landed. It names `KeyboardState` now, and the two classes cross-reference.

- [x] **(E) `TimeState.deltaTime` — DECIDED: do NOT rename. Document the unit instead.**
      This is the one I came in expecting to change, and the measurement reversed it.
      · **Cost:** `fixedDeltaTime` alone has **263** call sites (118 src / 132 tests / 13
      examples); the three delta fields together ≈ **347**, much of it in §33
      determinism-critical paths. A mechanical rename there buys a regression risk.
      · **Benefit is smaller than it felt:** writing `time.deltaSeconds` is caught by the
      type checker instantly. It is a five-second correction, not a silent defect —
      unlike (A), which ships a wrong string to production with no compiler help.
      · **And the convention argument cuts the other way.** `deltaTime` is the industry's
      name — Unity `Time.deltaTime`, Unreal `DeltaTime`. Renaming to `deltaSeconds`
      would make four MORE surprising to the game developers it is aimed at, in
      exchange for internal tidiness. The inconsistency is real; the fix would cost
      more than the flaw.
      · **What is actually wrong is the DOCS:** `TimeState`'s fields say "frame delta"
      and never say _seconds_. That is fixed with (E) below at no risk.
- [x] **(E1) Say "seconds" in `TimeState`'s docstrings** — the zero-risk 90% of (E).
      · DONE 2026-09-07. Six duration fields never named a unit; only `fixedDeltaTime`
      did. `performance.now()` and `requestAnimationFrame` both hand out milliseconds,
      so the wrong guess type-checks and yields motion 1000x too fast. Each field
      repeats the unit, because a reader meets the field, not the type's header.

> **VERIFICATION RECORD — not a task, so deliberately not a checkbox.**
> Re-ran BOTH described personas against current `main` (2026-09-07). They
> were last exercised on 09-06, before ten commits landed; a passing scenario from
> yesterday is not evidence about today's tree. Both **pass**, and the fixes they
> originally produced are holding.
>
> · **Indie-studio flight simulator.** Flies under real key input: orientation composes
> from identity to `[-0.398, -0.138, 0.553, 0.719]`, position `[0,60,350]` →
> `[-237,176,746]` (rolled, climbed, accelerated 120→157), chase camera trailing, **zero
> page errors**. The `FollowRig` crash found on 09-06 stays fixed.
> **Quaternion norm measured at full precision: exactly `1`** — no drift. Worth recording
> _how_ that was nearly misreported: the app's own diagnostic rounds the quaternion to 4
> decimals, so computing the norm from telemetry read **1.000062** and looked like
> normalisation drift. It was my instrument, not the engine. A rounded readout cannot
> measure a quantity whose interesting deviation is smaller than the rounding.
>
> · **Engineering-student two-cylinder boxer.** The crank turns (θ swept a full
> revolution over 400 samples), so the frozen-engine defect from 09-06 — a dynamic body
> with no collider has zero angular inertia — stays fixed. Measured against closed form:
> piston error **mean 0.46 %, max 0.99 %** of a 1.0043 stroke; mirror invariant
> `|x_A + x_B|` mean 3.4 mm, max 9.5 mm; piston **y-drift exactly 0**; zero errors.
>
> **One number I cannot account for, stated rather than smoothed:** on 09-06 I recorded a
> mean piston error of **1.56 mm (0.16 %)**; today the same app measures **4.62 mm
> (0.46 %)**, roughly 3×. Both are small and every invariant still holds, but I will not
> call that "consistent" — the sample window, crank speed and Rapier version (0.20 landed
> 09-06) all differ, and I did not run a controlled comparison. It needs one before either
> figure is quoted as the engine's accuracy.

- [x] **Error messages name MINIFIED classes in exactly the builds users ship.** Dogfooding
      cycle 3d, §34 round-trip in the browser. `serializeScene(hero, registry)` threw:

      > Node node-3 is a **Ur**, which this scene format has no type name for; supply
              > serializeScene's `nodeTypeOf` option and the matching `nodeFactory` on load (§79).

              `hero` is a `Renderable`. "Ur" is the minified class name. Proven with an A/B on the same
              app — the only difference being `build.minify`:

              | build | message |
              |---|---|
              | unminified | *"Node node-3 is a **Renderable**"* |
              | minified (what every consumer ships) | *"Node node-3 is a **Ur**"* |

              The message interpolates `constructor.name`, which minification destroys, and it does so
              **twice** — in the prose and again in `context.nodeClass`, so the structured field a tool
              would read is equally useless. **5 sites across 2 packages** do this
              (`core/src/component.ts:136`, `serialization/src/serializer.ts:266/271/503/504`), and all
              of them are §79 diagnostics — precisely the errors that fire while a consumer is still
              wiring serialization up.

              The fix is not to drop the name but to source it from something minification cannot
              rewrite: the registry's own type names, or a `static readonly nodeType` on the class.

              Second-order note, not a defect: this is also how I learned that **`serializeScene`
              refuses any node it has no type name for**, which today means anything that is not a
              `Group`. So a consumer's first "save my scene" fails on the most ordinary scene there is
              — one containing a `Renderable`. It is documented and the error names the two options to
              supply, but it is the same shape as the glTF-transport row above: the default path does
              not cover the common case.

              · **FIXED 2026-09-09 — root cause, not another caveat.** Messages and structured
                context now name authored document types (`"scene"`, `"group"`, registered
                `typeName`) and the `nodeTypeOf` / `static readonly typeName` options. They
                never interpolate `constructor.name`. A minified `Renderable` no longer
                reports as `"Ur"`. Tests assert the class name is absent from the message.
                The 2026-09-07 caveat and `*IsMinifiable` flags are gone — there is nothing
                minifiable left to flag. The second-order note (default `serializeScene`
                still refuses `Renderable` without `registerSceneNodeTypes()`) is unchanged
                and out of scope.

- [x] **§42 `transformAuthority` is mandatory knowledge for animating anything, and the README
      never mentions it.** **FIXED 2026-09-07** — the quick start now
      carries the rule, placed in the blockquote that already sends readers on to "authored
      animation", which is the exact step that breaks. Gates re-run: check-docs OK, check-spec
      OK, and the README browser gate still passes 2/2 (the snippet itself is unchanged — it
      writes by hand, which is legal under the default `"manual"` owner). Dogfooding cycle 3: I built a scene from the README, added a tween
      (the obvious next step, and what the examples showcase), and **nothing moved**. The
      timeline ran — `state: running`, `elapsed: 4.15 s`, `tracked: 1` — while
      `transform.scale.x` stayed exactly `1.000`.

      The engine was right and said so, unconditionally:

              > `[four] A "animation" system tried to write the transform of node node-3, which is
              > owned by "manual" authority; the write was refused (§42…). Set
              > node.transformAuthority = "animation" if that system should own it.`

              **The diagnostic is excellent** — names the writer, the owner, the rule and the fix, and
              it is not DEV-gated, so production users get it too. The gap is upstream of it:
              `transformAuthority` appears **0 times in README.md**, while the quick-start teaches
              `app.poses.track()` and manual writes. The examples all declare it
              (`first-2d-scene` even documents *"Both shapes declare `transformAuthority =
              "animation"` (§42)"*) — so the knowledge exists everywhere except where a new user
              starts. Two or three sentences in the README quick-start close it.

              Verified fixed from the consumer's seat: setting `hero.transformAuthority = "animation"`
              made the tween apply — `scale.x` 1.000 → 1.050 and the rendered box grew from 7,938 to
              10,080 lit pixels.

- [x] **The first glTF a consumer loads fails, and nothing demonstrates the right way.** **CLOSED 2026-09-07** — both halves. The
      example landed in `977074d`; the transport default landed with (B), so the call the
      finding said fails is now the call that works.
      Dogfooding cycle 3: `assets.load("/quad.gltf", createGltfLoader({}))` — the obvious call
      — fails at runtime with

      > `Cannot load glTF "/quad.gltf": buffers[0]: the document names external buffer
              > "quad.bin" but this loader was built without a transport. Pass { fetch } to
              > createGltfLoader.`

              **The message is excellent** — it names the file, the missing capability and the exact
              fix — so this is not an error-quality defect. It is an asymmetry:

              · `AssetManager` **already defaults its transport to `globalThis.fetch`** (WP-11.2,
                2026-08-02) precisely so a no-options constructor works.
              · `createGltfLoader` has **no** such default, and `AssetLoader.load(response, url)` gives
                the manager no seam to pass its transport down — though that interface's own comment
                anticipates the case, saying `url` is there *"(once glTF lands) for resolving relative
                dependencies"*.
              · So the manager fetches the `.gltf` and then the loader cannot fetch the `.bin` beside
                it. A user reasonably assumes the thing that fetched the document will fetch its buffer.

              Two fixes, both design calls: default `createGltfLoader`'s `fetch` to `globalThis.fetch`
              exactly as `AssetManager` already does, or widen the loader seam so the manager injects
              the transport it owns.

- [x] **§78 glTF ships tested but undemonstrated — no example loads a model.** **FIXED 2026-09-07** —
      `examples/gltf-model` added: `createGltfLoader` → `AssetManager.load` → `instantiateGltf`,
      with a header that names the two things a first attempt gets wrong. Gated like the other
      authored sites (`tests/browser/gltf-model.spec.ts`, port 4183), which asserts BOTH halves
      — that the external buffer assembled (`nodes > 1`, unreachable if `quad.bin` never loaded)
      and that it reached the screen (13,340 lit pixels measured; floor 4,000). Counts updated
      where the gates enforce them: AUDIT-120 13→14 examples, tests/README 30→31 specs. Grepped every
      example for `gltf`/`Gltf`/`GLTF`: **zero files**. It is covered
      (`tests/browser/gltf.spec.ts`, `packages/assets/tests/gltf.test.ts`), so this is not a
      correctness gap — it is an adoption one. "Load my model" is the first thing a user tries
      with a 3D engine, the entry point is `createGltfLoader` rather than the `loadGltf` a
      newcomer reaches for, and the correct wiring (a transport for external buffers) is
      exactly what the row above shows people get wrong. One small example would close both.

- [x] **`KeyboardInput` is a naming trap, and the DEV message did not fix it — I fell in twice.**
      Dogfooding cycle 3 (2026-09-07, `.dogfood/charselect`): writing a character-select screen
      from the README's shape, I wrote `new KeyboardInput({ target: window })` and then
      `keys.isDown("ArrowRight")`. Both wrong. The constructor is
      `(surface: KeySurface, options: KeyboardInputOptions)` and there is no `isDown`.

      **What makes this worth filing rather than shrugging at: the class's own comment predicts
              the exact mistake I made**, says the name invites it, and notes that
              `examples/character-controller` uses plain DOM listeners *because* this class is not what
              game code wants. A DEV-only error message was added for it on 2026-09-06 — and I still
              made the mistake, from scratch, with the mitigation in place. **A better message does not
              repair a misleading name; it only apologises after the fact.**

              Two things are true at once and both need a decision:
              · **The name.** In a package called `@fourjs/input`, `KeyboardInput` reads as "the way to
                read the keyboard". It routes DOM key events to a focused scene node. Something like
                `SceneKeyRouter` / `FocusedKeyRouter` would not be reached for by a user wanting WASD.
              · **The gap it hides.** Grepped for a polled key-state helper across every package:
                `isDown` / `isKeyDown` / `heldKeys` / `pressedKeys` return **zero files**. So the
                library ships no way to ask "is this key held", and `character-controller` maintains
                its own `readonly held = new Set<string>()` off hand-written DOM listeners. Every
                consumer writing game input reimplements that. It is ~20 lines, which is exactly the
                size of thing a library should own.

              · **RESOLVED 2026-09-07, and the two halves resolved DIFFERENTLY.** The *gap* was real
                and is closed: `KeyboardState` ships in `@fourjs/input` (polled `isDown` / `held`,
                releases every key on blur, idempotent `dispose`), and `examples/character-controller`
                now uses it instead of its hand-rolled `Set`. The *name* was NOT changed, on purpose —
                `PointerInput` and `KeyboardInput` are a symmetric pair of §72 event sources, so the
                name is accurate in that frame, and the thing that actually trapped me was that the
                package offered no polled option at all. With `KeyboardState` present, the wrong class
                is no longer the only keyboard-shaped thing to reach for. What WAS false and is fixed:
                the DEV error still said "listen to the DOM directly, as `examples/character-controller`
                does" — untrue in both halves once the above landed.

- [x] **`TimeState` breaks the `*Seconds` convention the rest of the library teaches.**
      · **RESOLVED 2026-09-07 by (E)/(E1): documented, not renamed.** Renaming the fields
      would break every `app.on("update")` handler in existence to buy a suffix. All six
      duration fields now name SECONDS in their own docstring, and the type's header says
      why it matters: `performance.now()` and `requestAnimationFrame` both hand out
      milliseconds, so the wrong guess type-checks and runs 1000x too fast.
      Same cycle: I wrote `time.deltaSeconds` in the update loop without hesitating, because
      that is what four taught me everywhere else. The field is `deltaTime`.

      Measured, not impressionistic: **163** occurrences of `deltaSeconds` against **27** of
              `deltaTime`, and **13 distinct `*Seconds` identifiers** in the public surface
              (`durationSeconds`, `fixedDeltaSeconds`, `elapsedSeconds`, `localTimeSeconds`,
              `lastGpuFrameTimeSeconds`, …). The README opens with *"radians and seconds everywhere"*.
              Yet `TimeState` — the object **every** `app.on("update")` handler receives, so the most
              touched surface in the library — uses `deltaTime` / `unscaledDeltaTime` /
              `fixedDeltaTime`, and its docstrings say "frame delta" without naming the unit.

              This is the one naming inconsistency positioned where every single user meets it.
              Renaming is a breaking change, so it is a 0.1 decision: do it before the first publish or
              keep it forever. A non-breaking half-step is to add `deltaSeconds` as a documented alias.

- [x] **`character-controller.spec.ts:509` is a wall-clock race — `main` went RED on a
      DOCS-ONLY commit.** Run 34090671121: `yaw moved -0.133 — → did not turn right`, against
      `YAW_MINIMUM = 0.35`. The message misleads: the camera turned the RIGHT way
      (`yaw0 - yaw1 = +0.133`), just not far enough. Root cause: look is integrated in
      `fixedUpdate` as `rad/s × fixed delta`, but the gate holds the key for
      `LOOK_HOLD_SECONDS` of **wall-clock**. §10's dropped-time guard discards the backlog
      when the rAF loop is starved on a contended runner, so 0.6 real seconds bought only
      ~0.12 simulated seconds. The constant's own doc says "0.35 leaves 59 % margin" — but
      0.133 is 6.4× under the 0.853 reference, and no margin survives starvation.
      Fix: wait on simulation progress, not on real time.

- [x] **`motor-digital-twin.spec.ts:613` asserts a stale environment assumption — `main` is RED.**
      `expect(status["gpuframe"]).toBe("nan")` with the comment _"SwiftShader / CI has no
      `timestamp-query` / `EXT_disjoint_timer_query`, so `gpuFrameTime` stays the §84 'not
      measured' sentinel."_ CI disproved that on 2026-09-07: it returned `0.015531`
      (run 34082373822, 104 passed / 1 failed). The code is right — `A-1 (c)` shipped
      `Renderer.lastGpuFrameTimeSeconds` on 2026-09-06 and the runner's GL stack now answers.
      The TEST encodes the pre-feature world, and pins a **capability** as if it were a contract,
      so it flips with the runner's GPU rather than with our code. Assert the §84 contract
      instead — sentinel OR a finite measurement — exactly as the `contacts` row three lines
      above was corrected in #76.

- [x] **`smoothness.spec.ts` "frames are drawn between simulation states" aliases against
      its own virtual frame clock.** DONE 2026-09-06 — sampler is now
      frame-synchronised (`window.__fourVirtualFrames`, alternating odd/even
      counts) so mid-step and on-step poses are chosen rather than inherited
      from wall-clock aliasing. Failed CI on `dd03d1a` and `94860b0`; passed on
      `d704cd8` and `c14dafa`, and `94860b0`'s _Release_ run passed the same job the CI run
      failed — so roughly 2 in 5, and not caused by any change of mine.
      **Follow-up 2026-09-06:** `waitForFunction` + default rAF polling hung
      the same test for 120 s on `b55a8c1`. `waitForVirtualFrameParity` now
      polls via `page.evaluate` with a 15 s budget (see Done).

      Diagnosis, from reading the mechanism rather than the failure rate. The test installs
              `useVirtualFrameClock(page, 1.5 × FIXED_DELTA)`, which overrides
              `requestAnimationFrame` so each callback advances the page's clock by exactly 1.5
              fixed steps. That makes `interpolationAlpha` alternate **0.5, 0.0, 0.5, 0.0** — a
              *two-frame cycle*, deterministic and machine-independent, which is the clever part.

              But sampling is on **real** time: the loop screenshots every
              `INTERPOLATION_SAMPLE_INTERVAL_SECONDS`, and however many virtual frames elapse
              between two screenshots is whatever the machine managed to render. If that count is
              consistently **even**, every one of the 12 samples lands on the same phase of the
              cycle, `midStep` is 0, and the test reports "every frame landed on an exact
              fixed-step pose" while §43's interpolation is working perfectly.

              So the assertion is sound and the sampler is aliased against the very cycle it is
              trying to observe. Raising `INTERPOLATION_SAMPLE_COUNT` does not help: if the parity
              is stable, more samples are more samples of the same phase.

              The fix has to break the lock between the sampling interval and the two-frame cycle —
              most directly by making the *sampler* frame-synchronised (screenshot after a known
              number of virtual frames) rather than time-synchronised, so the phase is chosen
              instead of inherited.

              **Not attempted**, deliberately: it does not reproduce locally, so I cannot tell a fix
              from a coincidence. Guessing at a change I cannot verify is how the blending
              step-bound attempt made things worse earlier today.

- [x] **De-flake the browser gate: sample counts no longer measure the runner.** DONE
      2026-09-06 — both watches now require a sample floor as well as the window; 1 of 4
      passing → 3 of 4 on Windows. Details in the CHANGELOG.
- [x] **`blending.spec.ts` "RECOVER" still fails on a slow machine, and the reason is now
      measured.** DONE 2026-09-06 — RECOVER / ANIMATED / RAGDOLL watches now
      read `data-chain-y` until the span/floor is met; screenshots are only
      for pixel assertions, so the observer no longer starves the simulation. Its span assertion needs a full `WAVE_PERIOD` (**3.6 s**) to see both
      extremes, but the watch runs 4 s of _wall clock_ and §10 drops simulation time — so a
      slow machine samples a fraction of the wave and a running chain measures 0.156
      against 0.2.
      Bounding by `data-step` (the fixed-step counter the page publishes) is the right fix
      and **was tried and reverted**: 216 steps exceeds the 60 s test timeout here, and
      raising it to 180 s made things worse (3 of 4 failing vs 1 of 4). The screenshots the
      loop takes are part of what starves the simulation, so watching harder slows the
      thing being watched.
      A real fix probably has to sample _without_ screenshotting — read the centroid from
      the page (it already publishes `chain-y`) instead of from a framebuffer grab — which
      removes the observer's cost from the measurement entirely.
      `blending.spec.ts` watches for a fixed `WATCH_SECONDS = 4`, taking a screenshot every
      `FRAME_GAP_MS = 200`, then asserts it collected `>= 8` samples. Each iteration costs
      200 ms plus one screenshot, so a fast runner gets ~10 and a 19%-slower one gets 7 —
      the assertion is on the RUNNER'S THROUGHPUT, not on §110.
      The file's own comment already states the intent: _"a machine slower than that must
      weaken the sample count rather than fail"_. A fixed count delivers exactly that — the
      window simply grows in wall-clock on a slow machine, which only strengthens the
      "did the chain actually move" assertions it wraps.
      Not widening the threshold: that moves the cliff instead of removing it.
      Failed CI twice today (blending x2, then smoothness x1) and fails locally on Windows.

- [x] **Three cross-package suites failed on Windows — a test handed a native path where
      a URL belongs.** `bun run test:suites` is now **90/90 green here**, for the first time.

      **My first diagnosis was wrong and is recorded as such.** I filed this as a missing
              `.gitattributes`, on the evidence that `tests/fixtures/gltf/quad.gltf` checks out
              with 104 CRLF and 0 LF. That observation is true and irrelevant: the pinned digest is
              taken over *parsed* content, and `JSON.parse` does not care about line endings.

              The real error was `ENOENT: open 'C:/Users/danie/Github/four.js/quad.bin'` — the
              buffer URI resolving against the process CWD. `resolveUri` in `@fourjs/assets`
              resolves a glTF's relative URIs against the asset's **URL**, lexically, splitting on
              `/`. That is correct and deliberate (§33: the package names no `URL` global). The
              tests passed `fileURLToPath(...)` — a *native* path — so on Windows
              `lastIndexOf("/")` returns −1, the base collapses to `""`, and `quad.bin` went to
              the CWD. Invisible on POSIX, where a native path is also `/`-separated.

              Fixed in `tests/determinism/gltf-load.test.ts` and `tests/integration/gltf-scene.test.ts`:
              the fixture directory stays a URL all the way to the loader, and becomes a path only
              at the single call that touches the filesystem. The library was not changed — it was
              never wrong. The third failure, `determinism/path.test.ts`, passes on a quiet machine;
              it was contention, not a defect.

- [x] **Five tests time out under `bun run test` on Windows; none is a code defect.**
      DONE 2026-09-06 — barrels now import lazily inside each test so the first
      await no longer pays every dynamic import; `svg-path` and `random` take a
      30 s describe timeout (Vitest 3.2 options object, not `describe.configure`).
      Surfaced the moment the runner above started working. All are 5 s `testTimeout`
      expiries, not wrong answers: - `four/tests/barrels.test.ts` — the **first** barrel awaited times out while the
      other 24 pass in ~0 ms. Every dynamic import is started at module load and the
      first `await` pays the whole cold-start cost. Fails even with the package run
      alone, so it is not contention. - `geometry/tests/svg-path.test.ts` and `core/tests/random.test.ts` — pass when
      their package runs alone, fail under `--concurrency=4`. Contention.
      Both shapes are the charter's "flaky by design" axis: a wall-clock budget that
      happens to hold on CI's hardware and not here. A fix is a real decision (raise
      `testTimeout` for cold-start-bound suites? await the barrels serially?), so it is
      filed rather than guessed at.

- [x] **`bun run test` and `bun run coverage` are broken on Windows.** FIXED 2026-09-06.
      `tools/run-in-packages.mjs:20` builds its root as
      `new URL("..", import.meta.url).pathname`. On Windows that yields `/C:/Users/...`
      — with a leading slash — and `join()` turns it into a path beginning `\C:`, so the
      run dies before a single test executes:

      ```text
              ENOENT: no such file or directory, scandir '\C:\Users\danie\Github\fourJS\packages'
              ```

              It is the **only** tool in `tools/` with this bug — `apply-publish-names`,
              `check-docs`, `check-spec` and `generate-compatibility` all use `fileURLToPath`
              already — so the fix is to adopt the idiom the rest of the directory already uses.
              Invisible on CI, where `.pathname` needs no translation, which is how the repo's two
              most important scripts can be dead on a platform while every gate stays green.

- [x] **Make the WebGPU gate run on Windows: `--use-angle=swiftshader` is what blocks it.** DONE — 22 passed, 0 skipped.
      Measured 2026-09-06, both binaries x four flag sets, on a served origin:

      | binary | flags | `requestAdapter()` |
              | --- | --- | --- |
              | full | `--use-gl=angle --use-angle=swiftshader --enable-unsafe-webgpu` (today's) | **null** |
              | shell | same | **null** |
              | full | `--enable-unsafe-webgpu` only | nvidia / pascal, 20 features |
              | full | `+ --use-webgpu-adapter=swiftshader` | **google / swiftshader, 18 features** |
              | shell | `--use-gl=angle --enable-unsafe-webgpu` | nvidia / pascal, 20 features |

              `--use-angle=swiftshader` governs ANGLE (WebGL) and is right for the `chromium` and
              `visual` projects — it is what makes a GPU machine measure like CI. But on Windows it
              also denies Dawn an adapter, so all 22 `webgpu` specs skip.
              `--use-webgpu-adapter=swiftshader` is the WebGPU-side equivalent and keeps the
              determinism the config is actually after: a *software* adapter, not this box's NVIDIA.
              Fix must be platform-conditional. CI (Linux) runs 103/103 with today's flags, so the
              non-Windows argument list must not change at all.

- [x] **`KeyboardInput` is UI focus-routing, and its name sends game code to the wrong
      tool.** Found by the flight-sim persona; never filed until now, which is why it is
      dated late. `@fourjs/input`'s `KeyboardInput` takes
      `(surface, { focusTarget: () => Node | null })` and dispatches to a _focused scene
      node_ — it pairs with `@fourjs/ui`'s `keyboardFocusTarget(root)`. A game reading WASD
      wants none of that, and four offers no first-class alternative: its own
      `examples/character-controller` uses raw `window.addEventListener("keydown")`. So the
      sanctioned path for game input is the DOM, undocumented, while the class whose name
      says "keyboard input" is for widgets.
      Second half, cheap and separable: passing the wrong shape throws
      `TypeError: Cannot read properties of undefined (reading 'focusTarget')` — an internal
      property access, where `SpringDamper` in the same package family names both accepted
      option shapes. **Validation half DONE 2026-09-06** — a `FourError` now names the call
      shape and points game input at DOM listeners. The naming/first-class-game-input half
      remains open: it is an API-surface decision (a new class? a documented recipe?) and
      belongs to the owner.

- [x] **A dynamic body with no collider cannot rotate, and nothing says so.** Found by the
      two-piston-engine persona dogfood. A flat-twin built from `RigidBody({ type:
  "dynamic", mass: 1 })` with no colliders — reasonable for a pure linkage, where the
      joints are the only constraints — sat frozen at its assembly angle forever. Every
      accuracy invariant scored a **perfect 0.0 error**, because nothing moved: the exact
      shape of a green result that means nothing. Adding a `Collider` was the whole fix.
      Cause: `mass` supplies mass, not the **inertia tensor**. Without a collider to derive
      it from and with no explicit `inertiaTensor`, angular inertia is zero and the solver
      will not turn the body. The adapter states this — but only inside a _3D-only_
      validation message ("omit inertiaTensor and let the solver derive it from the collider
      geometry"), which never fires when the tensor is simply absent.
      A `#warnOnce`-style diagnostic would fit: `PhysicsWorld` already has that pattern for
      §32 sleeping thresholds. **Not implemented, and the reason is a real design tension,
      not scope:** PH-5 supports adding colliders at runtime
      (`#refreshMassAfterColliderChange`), so a body may legitimately register with none and
      gain them later — a warning at `addBody` would false-positive on a supported
      workflow. Where it should fire (first step? first non-zero motor torque?) is an owner
      call.
      **DECIDED and DONE 2026-09-06: warn at the FIRST STEP, not at `addBody`.** That
      placement is what resolves the PH-5 tension I filed this under — `addCollider` after
      registration is supported, so a registration-time check fires on a working workflow,
      while by the first step the mass properties are the ones the solver will use. A control
      test covers the late-collider path explicitly.
      Unconditional rather than `DEV`-gated, because §33 forbids a simulation package from
      branching on the build flag; that matches the diagnostics already in `world.ts`.
      Dogfooded against the original frozen engine in a browser: five warnings, one per
      dynamic body, where there had been silence.
- [x] **The `world.initialize()` ordering rule is demonstrated but never stated.** DONE b9ee8aa — stated in docs/guides/fixed-step-simulation.md.
      `addBody` throws unless `world.initialize()` has already run, because that call
      decodes the wasm solver (§37). The error text is excellent and says exactly what to
      do. But the rule appears in no guide and no README as a _rule_ — it is only modelled,
      in `docs/guides/collision-filtering.md` and `examples/mechanism`. Building the scene
      first and initializing last is the order the rest of four reads in (`app.initialize()`
      comes after the scene is built), so the natural guess is the wrong one.
- [x] **Physics accuracy verified against closed form — the joint solver is good.** A
      flat-twin's pistons tracked the slider-crank equation
      `x = r·cos(θ) + √(L² − r²sin²θ)` to a **mean 1.56 mm error on a 1.0 m stroke**
      (0.16%), max 9.2 mm. The opposed-piston mirror invariant `x_A + x_B = 0` held to
      3.6 mm. Piston drift off the slider axis was **exactly 0** — the prismatic constraint
      is not approximate. The hinge motor held 6.23 rad/s against a commanded 6.0 (3.7%).
      Measured over a full revolution from outside the library, via the published packages.

- [x] **`FollowRig.apply()` kills the frame loop on a zero-delta frame.** FIXED — skips a Found by the
      flight-sim persona dogfood: the chase camera threw on frame 1 and the rAF loop never
      recovered. `apply()` passes `deltaSeconds` straight into `SpringDamper`, which
      deliberately rejects `0` (`it.each([0, -DT, NaN, Infinity])` asserts the throw), and
      the RangeError propagates out of `app.step()`. The README’s own loop shape produces
      the zero: `app.step(Math.max(0, now - last) / 1000)` clamps to 0 when rAF’s frame
      timestamp precedes the `performance.now()` captured just before the loop. Never caught
      because `FollowRig` appears only in unit tests — no example drives it in a real loop.
      Fix belongs in the rig, not the spring: `FollowRig` already has `skippedSteps` for
      "could not act this frame" (three call sites), so a zero-length step is that same case.
      NOT changing `SpringDamper`’s rejection of 0 — that is a deliberate, tested invariant
      and widening it is the owner’s call. Fixed with a failing test first; motion's
      full suite stays green at 476/476, and the flight-sim page now survives frame 1
      with the workaround removed.

- [x] **The browser gate on Windows — WebGPU fixed; chromium/visual timeouts
      closed.** DONE 2026-09-06. Two causes were filed; both closed: - **WebGPU (2026-09-06).** All 22 specs had skipped when
      `requestAdapter()` was `null`. **`--use-angle=swiftshader` was the cause**
      — it is right for the `chromium` and `visual` projects on Linux but on
      Windows it also denied Dawn an adapter. Platform-conditional argv:
      `--use-webgpu-adapter=swiftshader` on Windows only. Result: **22 passed,
      0 skipped**. - **Chromium/visual (2026-09-06).** Screenshot-bound `animation.spec`
      sampling replaced with simulation-progress watches on `#status`
      (`data-beacon-y`, `data-vane-*`, `data-sim`). Windows Playwright
      timeout 180 s (Linux/CI 120 s). Complements #72's
      `smoothness.spec` `page.evaluate` parity wait. (#73's shared
      16-screenshot sweep superseded on this branch.)
- [x] **`playwright.config.ts`'s `CHROMIUM_BINARIES` has no Windows entry.** DONE
      2026-09-06 — `chrome-win64/chrome.exe`, `chrome-win/chrome.exe`, and the
      headless-shell-win64 layout are in the candidate list. Only matters when
      `PLAYWRIGHT_BROWSERS_PATH` is set (unset locally and in CI). `windowsFullChromium`
      was deleted on `main` (it never matched); Playwright already resolves the
      full build.

- [x] **The README quick-start could not run — no `app.start()`.** Found by extracting the
      block verbatim and loading it in a browser; it threw §45's error and drew nothing.
      Fixed, and gated in `tools/check-docs.mjs` so it cannot silently return. Evidence and
      the two ways the guard itself was initially wrong are in the CHANGELOG.
- [x] **Run the README snippet in the browser gate, not just a text check.** DONE
      2026-09-06 — `tests/browser/readme.spec.ts` serves the extracted
      `fixtures/readme-page.ts` block and asserts a two-colour frame (single
      unlit circle on a uniform clear). Check-docs still pins the
      `start()`/`step()` pairing.
- [x] **`examples/README.md` never says how to _view_ an example.** DONE b9ee8aa — a "Running one" section. Every entry gives
      `bun run <name>:build`, which writes `dist/` and shows nothing. The dev-server
      command (`bunx vite examples/<name>`) is in the root `README.md` only, which is not
      where a reader browsing `examples/` is looking.

- [x] **`cameras-and-coordinate-conversion.md` tells the reader `CameraShake` is unavailable; it
      shipped 2026-09-06.** DONE — both claims replaced by a worked `addComponent` example plus
      the `trauma` / `traumaDecay` semantics. Dogfooding cycle 8 (`.dogfood/cycle8`), consumer seat on
      `@fourjs/motion`. The guide says so twice — line 260, _"`CameraShake` (shake/impulse)
      remains staged — blocked on choosing an interpolated value-noise function rather than
      per-step white noise (§33)"_, and the **Honest state** bullet, _"shake is still staged"_.
      Both are false, and this repository's own records already say so: `CHANGELOG.md` lists
      _"`CameraShake` (interpolated value-noise)"_, and this file's complexity index records
      _"Staged rigs … DONE 2026-09-06 (trackball, fly snippet, `CameraShake`)"_. The named
      blocker is exactly what the implementation uses: `camera-shake.ts` samples a quintic-fade,
      integer-hashed value noise (C², bit-identical per §33) — the interpolated function, not
      white noise. `CameraShake` is exported from the `motion` barrel, carries
      `CAMERA_SHAKE_SERIALIZER`, and has its own test file. Measured from a consumer seat:
      attached with `camera.addComponent(...)`, `ConstraintSystem` advanced it on **119/120**
      fixed steps with **0** skipped, peak offset **0.396575 m** against the **0.519615 m**
      amplitude bound, trauma decaying **1 → 0** over 2 s at `traumaDecay: 0.5`. Same defect
      class as cycle 4 — a guide teaching that a shipped call does not exist.

- [ ] **Dogfooding coverage map (standing assignment) — surfaces DONE, so they are not redone.**
      Verified from a clean consumer against the staged published-name packages, each with a
      control: JS runtime · TypeScript types (strict, `skipLibCheck: false`) · publish/staging
      path · all 25 umbrella subpaths · §33/§34 determinism · §34 snapshot round-trip · §7a
      Y-up in 2D. Evidence in MEMORY.md under 2026-09-06.
      **Cycle 3 (2026-09-07, `.dogfood/charselect`) exercised, from a consumer seat and
      verified in a real browser:** the WebGL render path (7,938→10,080 lit pixels by
      screenshot), assets/glTF (`AssetManager` + `createGltfLoader`, loaded), animation
      (`Timeline` + `tween` + `AnimationSystem`, observed driving `scale.x`), UI
      (`Panel` + `Label` constructed into the scene), and §42 authority. **Five findings,
      all filed above.**
      **Particles exercised 2026-09-07 (cycle 3b) — CLEAN, no findings.** A 400-capacity
      `ParticleEmitter` + `ParticleRenderable` + `ParticleSystem` with a §27 gravity field
      ran in the browser beside the rest of the app: **245 particles alive**, zero console
      errors, no §42 interaction (particle transforms are not node transforms). The only
      friction was guessing `aliveCount` for what is `particleCount` — discoverable, and
      not worth filing.
      **WebGPU exercised 2026-09-07 (cycle 3c) — CLEAN, and the strongest positive result so
      far.** §62's renderer abstraction holds from outside: swapping `WebglRenderer` →
      `WebgpuRenderer` is a **two-line change** — the import and the constructor — and the
      whole app kept working on the other backend with nothing else touched. Measured side
      by side: glTF loaded / loaded, particles 245 / 247 alive, tween 1.025–1.550 /
      1.050–1.575, lit pixels 9,462 / 10,903, console errors 0 / 0. The only WebGPU-only
      message is §10's dropped-time guard on the slower first frame — _"dropped 0.0666s
      … TimeState.droppedTime is now 0.0666s"_ — which is the documented behaviour and names
      the field to inspect, not a defect.
      **Cycle 4 (2026-09-09, `.dogfood/cycle4`) — the three remaining surfaces,
      from a consumer seat, in one Scene, in Chrome + Node.** §56 `Text` via
      `buildGlyphAtlas` (layout 2.240 × 0.280); `.four.json` round-trip 7→7
      nodes, byte-stable 1939 B; §34 Rapier2D snapshot checksum restored
      exactly; 2D disc + 3D sphere + Text under one `PerspectiveCamera`.
      Engine: clean. Docs were the defect: `digital-twin.md` taught the
      `serializeScene` call that throws (no `nodeTypeOf`); `fourJS/text` does
      not export `Text` (umbrella only, §3.1); `examples/mixed-scene` is a
      playground re-export, not one graph. Guides + barrel headers corrected.
      Standing: next cycle picks a new surface, not these three.
      **Cycle 5 (2026-09-09, `.dogfood/cycle5`) — GPU picking / PickProvider.**
      Headless + Chrome WebGL 2: `registerPickingPipeline` →
      `createPickingService` → `createPickProvider` → `PointerInput`
      dispatched the front id. Engine: clean. Docs were stale (cameras
      guide described only the sync ray path); patched. No Pages demo
      calls `registerPickingPipeline()` (only `tests/browser/fixtures/picking-page.ts`).
      Standing checkbox stays open.
      **Cycle 6 (2026-09-09) — §43 interpolated skin palettes.** Consumer
      seat, public `@fourjs/*` APIs: two-bone hip+knee, hip rotated 90°
      about +Z. `Skeleton.update(mesh, worldOf)` at alpha 0 / 0.5 / 1
      (consumer `worldOf` composes `PoseBuffer.computeRenderPose` locals)
      matches `buildInterpolatedRenderList`. Palettes at 0 and 1 differ;
      mid-alpha is a 45° slerp (`cos(π/4)`), **not** the lerp of the
      endpoint palettes (`0.5`). Scene transforms unchanged. Engine: **clean**.
      Docs were the defect: guides and architecture still described §43 as
      node-matrix lerp only. Patched. Checkbox stays `[ ]`.
      **Cycle 7 (2026-09-09) — WebGL skinned GPU picking.** Consumer
      seat: `registerPickingPipeline` + `registerSkinningPipeline` then
      `createPickingService`. One-bone 2×2 plane translated +1 Y. Id pass
      compiles `skinMatrix()` + `pickId`, uploads the live palette
      (`jointMatrices[13] === 1`, not bind pose), unskinned control
      transcripts identical with/without the skinning seam. Recording GL
      cannot rasterise; staged texels still resolve through the §33 table.
      Engine: **clean**. Guide index patched. WebGPU still skips skinned
      items. Checkbox stays `[ ]`.
      **Numbering note (added 2026-09-16) — two blocks in this row are both labelled
      "Cycle 4", and counting by the row alone gives the wrong answer.** The
      `2026-09-07, .dogfood/cycle4` block and the `2026-09-13, EVO` block immediately
      below are *separate* cycles that share a label, and the EVO one is filed after
      cycles 6 and 7 instead of in date order. So the last cycle header a reader meets
      in this row says "Cycle 4", which reads as though the row stops there. That
      undercount misled a dispatch on 2026-09-16 (a cycle briefed as "6" when 6 and 7
      were already done). **`MEMORY.md` is the authority for the cycle count** — its
      dated `Dogfood cycle N` entries are one per cycle and in order. The EVO block's
      own label is left exactly as its author wrote it; renumbering another agent's
      record is not a call this note makes.
      **Cycle 4 (2026-09-13, EVO) — the full consumer seat, run end to end.** Staged the 24
      published-name packages, packed real tarballs, installed them into a project OUTSIDE the
      workspace, and compiled against the SHIPPED declarations. Results, all measured:
      24/24 packages staged, packed and installed · all **26** umbrella subpaths imported (the
      map above says 25; the export map declares 26) · ESM runtime smoke loads the shipped
      artifact and reports **79 exports** · consumer typecheck under `strict` +
      `skipLibCheck: false` finds **zero errors in fourJS's own declarations**. The 69 errors it
      does report are entirely third-party (`rapier2d-compat` 33, `rapier3d-compat` 36, all
      TS2550 for `Symbol.dispose`) and go to zero with `lib: esnext` — verified, not assumed, and
      now documented in docs/COMPATIBILITY.md §0.
      The pass also found what only a real staging run can: DEV diagnostics shipped the WORKSPACE
      package name (`@fourjs/render-webgl`) into built artifacts, so the message telling a user to
      register a pipeline named a package they cannot install. `publish-names:test` passes
      regardless — it unit-tests the mapper, not the staged output.
      **Cycle 8 (2026-09-16, `.dogfood/cycle8`) — `packages/motion` + `packages/input`, the two
      packages never dogfooded.** Consumer seat: both imported only through the published umbrella
      subpaths (`fourJS/motion`, `fourJS/input`), never from `src/`. One Node scene ties them
      together — `KeyboardState` over a fake `KeySurface` feeds a `SteeringAgent`
      (`seek` → `beginSteering`/`addSteering`/`endSteering`/`integrate`), which moves a player that
      an `OrbitRig` + `LookAtConstraint` camera tracks under §42 `"constraint"` authority, advanced
      by `ConstraintSystem` inside a `SystemRegistry`. Measured: the `motion` subpath resolves
      **100** exports and `input` **16**; held keys `{KeyD, KeyW}` clear to **0** on `blur`; the
      player reaches **(3.819185, 0, −2.546123)** at **3.467706 m/s** after 120 fixed steps; the
      camera holds **6.06 m** from it against the rig's `distance: 6`; two runs are **identical**
      (§33); and a consumer typecheck under `strict` + `skipLibCheck: false` reports **0 errors**.
      Engine: **clean** — nothing missing from the umbrella, no taught call that throws, no
      strict-TS failure. Docs were the defect again: the cameras guide said `CameraShake` was
      staged when it shipped 2026-09-06 (filed and fixed above). Judged **not worth filing**:
      `KeyboardState`, `SteeringAgent`, `Scheduler`, `SpatialHash`, `solveTwoBoneIK` and the
      trajectory classes have **zero** `docs/guides/` coverage — a coverage gap rather than a
      defect, since the package READMEs and TypeDoc do cover them, and no guide teaches a wrong
      call about them. Standing: next cycle picks a new surface, not motion or input.
      **Cycle 9 (2026-09-19, three agents) — the seven packages no cycle had touched:
      `render-canvas`, `render-svg`, `physics-box2d`, `physics-soft`, `geometry`,
      `materials`, `diagnostics`. The cycle's premise was wrong, and finding that out
      was most of its value.** Four of the seven — both renderer backends and both
      extra solvers — are **reserved stubs**: one source line each, exporting only
      `PACKAGE_NAME`, measured from installed tarballs as **1 export apiece** in Node
      and in Chrome. So the two experiments the brief asked for could not run as
      written: there is no canvas/SVG renderer to swap to, and no box2d/soft solver to
      run §33/§34 against. Neither was faked; both were re-aimed and the substitution
      is stated in each entry below.
      **Renderer seam (`render-canvas`, `render-svg`).** With nothing to swap to, both
      backends were **written from the consumer seat** against the published interface
      (~120 lines each, umbrella subpaths only) and measured: Canvas 2D **35,851 lit
      px** / 3 draw calls / 82 triangles against a meshes-removed control of **0 px**;
      SVG **83 elements** (1 `<rect>` + 82 `<polygon>`) against an emptied-scene control
      of 1 element; the two backends draw the same picture to **1 px in 230,400**
      (0.0004%), the differing 1,209 px being antialiased edges. §33: `toDataURL()` and
      `outerHTML` byte-identical over two runs, and a Node projection reproduced
      Chrome's first and last `points` attributes exactly. **The swap is 3 lines, not
      cycle 3c's 2** — import, constructor, *and the surface type*, because Canvas 2D
      and SVG do not share `HTMLCanvasElement`. The seam holds above the surface; the
      surface handle leaks into consumer code by design (`Renderer` has no surface
      member). `resolveRenderer("auto")` selected a consumer-registered backend, so
      §62's ladder accepts a third-party rung — but `AUTO_RENDERER_ORDER`'s `canvas2d`
      and `svg` rungs are **unreachable from fourJS packages alone** while the stubs
      stand.
      **Solvers (`physics-box2d`, `physics-soft`).** Nothing to test, so the battery ran
      against the one registrable solver as a proof the harness works: §33 two runs
      **byte-identical** over the full state (position + quaternion per body, not a
      digest); §34 snapshot **7351 B** restored and continued **byte-identical**.
      **Two controls failed first and were fixed** — the original scene was at rest at
      the tail, so "equal" held for the wrong reason; shortened until `state(40) !=
      state(39)`. A 1e-7 m divergence moves the state but **not** `checksum()`
      (§33's documented `Math.round(v*1e6)`), which argues for comparing state rather
      than digests. `docs/COMPATIBILITY.md`'s solver table: **0 discrepancies**.
      **`geometry` — engine and docs both clean, the only surface with nothing to fix.**
      Every promised invariant measured against its source comment: box 24 verts / 36
      indices / exact bounds; winding agreement with authored normals **0 disagreements**
      across 8 primitives (3,198 triangles); max `‖n‖−1` = **0**; uv inside [0,1];
      §85 `RangeError` on a negative extent; §33 byte-identical rebuilds. Controls:
      reversing one triangle drops winding to 11/12, doubling one normal drives the
      error to 1.0.
      **`materials` — proved through a renderer, not just constructed.** Real
      `WebglRenderer` in headless Chromium: Unlit **20,128 px**, Lit **14,923 px** with
      a **33→255** Lambert ramp, Standard **6,636 px**, 4 draw calls / 4,620 triangles,
      **0 console errors**, two runs byte-identical (PNG md5 equal). Control: without
      `registerStandardPipeline()` the Standard draw is **0 px** and the engine names
      the exact call to add.
      **`diagnostics` — the cycle's one ENGINE defect, and it is a RECURRENCE.**
      `auditFrameAllocations` shipped the WORKSPACE name in a runtime warning
      (`"§83: 4096 @fourjs/math object(s) …"`), telling a consumer to install a package
      that does not exist for them — the same class as 2026-09-13's `@fourjs/render-webgl`.
      **Root cause found in the tooling, which is why it recurred:**
      `tools/apply-publish-names.mjs` matched `"` and `'` only, so a workspace name in a
      **template literal** — how runtime messages are written — passed both the rewriter
      and its own residue guard. Fixed at both levels: the message now reads `math
      object(s)` (matching its already-correct sibling in `dev-warnings.ts`), and the
      staging check strips comments before scanning, measured over the 344 shipped `.js`
      files at **1 true positive, 0 prose false positives**. The new guard caught the
      live defect before the source fix landed. Two README defects fixed alongside:
      `materials` still called `StandardMaterial`, lighting and node materials "not yet
      implemented" (all shipped Aug 2026) and listed 2 of 26 exports; `diagnostics`
      called the §84 `app.stats.*` overlay unimplemented (shipped 2026-08-08).
      **`core/disposable.ts` (docs, in source).** Its `Disposable` shares a name with
      TypeScript's TC39 global, so a consumer reading `interface Renderer extends
      Disposable` implements `[Symbol.dispose]()`, which nothing calls. Header now says so.
      **Typecheck under `strict` + `skipLibCheck: false`: 0 errors in fourJS's own
      declarations** on all three seats (one seat loaded 151 `.d.ts`: 66 own, 85
      third-party, 0 errors either side). The 69 `Symbol.dispose` errors seen with a
      Rapier import are third-party and vanish under `lib: esnext` — COMPATIBILITY.md §0.
      **Review before push (Starship).** Every headline re-verified independently, and
      two things changed as a result: cycle 9B fixed the stale Rapier version in three
      guide lines and left **five more** in `docs/Architecture` — swept, with history
      (CHANGELOG, MEMORY.md, archived analyses) deliberately left alone; and the
      reaction-getter claim inside that sentence was re-checked against the installed
      0.20.0 declarations before the version was propagated, because a version swap
      turns a verified claim into an unverified one. A first check of that read an
      87-byte re-export and returned "no matches" — absence at the wrong path is not
      absence. Standing: next cycle picks a new surface. The stubs are now dogfooded as
      stubs; they need re-doing only when one of them ships an implementation.
      **Cycle 10 (2026-09-20, three agents) — `math`, `scene`, `core`: the last three
      packages never dogfooded, and the ones every other package depends on. TWO ENGINE
      DEFECTS, one of them a wrong answer shipped in the most-used method in the repo.**
      **`math` — `Vector3.cross(a, a)` returned garbage.** `cross` snapshotted the
      RECEIVER into temporaries but read the ARGUMENT live, so an aliased call read
      components it had already overwritten: `(1,2,3)×itself` gave `(0,-3,-3)` where the
      answer is `(0,0,0)`. Two things make it worth reading twice. The method's own comment
      explained why the temporaries existed — the author snapshotted the wrong operand. And
      `vectors.test.ts:197` *looks* like it covers the case: it writes `a.clone().cross(a)`,
      which never aliases. Fixed at `vector3.ts:104` by reading both operands into scalars,
      with the invariant written into the comment so the next method inherits it, plus a
      regression test that does alias.
      **`math` — the §83 allocation counter had a blind spot shaped exactly like
      `Frustum`.** That class never called `noteConstruction`, so a per-view `new Frustum()`
      (a `Float64Array(24)`) left `constructionCount()` flat: the one instrument built to
      catch per-frame allocation could not see the case it would be pointed at. Fixed at
      `frustum.ts:70`; every `Frustum` the engine owns is a singleton, so the added events
      are bounded. Re-verified after the fix: math 221, diagnostics 343, render 2,101 pass.
      **`math` — what §33 actually guarantees, measured across two V8 builds.** Algebraic
      operations are **bit-identical** between Node 24 and Chrome 153 (FNV-1a `8ae80b30`
      both sides, 38,336-byte trace); exactly **three** operations differ —
      `Quaternion.setFromAxisAngle`, `Quaternion.slerp`, `Matrix4.setPerspective` — and all
      three call JS transcendentals. That is the entire reason math declares
      `same-runtime` rather than `same-platform`, and it explains cycle 9B's Node/Chrome
      physics-checksum agreement without contradicting the tier: that path touched none of
      the three. Controls: each trace repeated byte-for-byte within a runtime, and a
      one-ulp perturbation changed the checksum, so the comparison can fail.
      **`math` — `normalize()` has three undocumented ranges**, because the guard tests the
      SQUARED length: a component at or above 1.3407807929942597e+154 overflows the square
      and normalizes to the **zero vector**; components below 1.5717277847026288e-162
      underflow and are left unchanged and non-unit; a non-finite component yields `NaN` in
      that slot. The doc promised it avoids `NaN`. Documented with the measured bounds
      rather than changed — clamping or throwing on a per-frame path is an owner decision.
      **`scene` — §42 authority is enforced only against SYSTEMS, and the guide promised
      more.** Measured: system vs system warns and refuses (1 warning naming node, writer,
      owner and fix); a **direct application write to a system-owned node lands silently** —
      a `"kinematic"`-owned node at `x=0.1667` written to `999` was at `999.0167` one step
      later with **zero** warnings. Confirmed architectural, not a bug: every caller of
      `warnAuthorityConflict` is a writing system and a plain property write has no hook
      (`node.ts:717` says so). `transform-authority.md` now scopes the claim to systems and
      states the rule as a contract the application keeps, not an invariant the engine can
      enforce against it.
      **`scene` — fresh evidence on the open `new Node()` item, decision untouched.** From
      a JS consumer seat `new Node()` does not throw, and the object is not merely
      working-looking: it took a parent, took a child, composed that child's world matrix to
      `(10,5,0)`, and **0 of its 14 prototype members** are abstract at runtime. Control: a
      class with a throwing constructor was detected by the same probe. Dirty propagation
      measured and correct — 20/20 recomputed cold, **0/20** on a clean pass, 9/20 after
      moving a chain top, 1/20 after a leaf; lazy confirmed by a stale world matrix
      surviving until an explicit resolve.
      **`core` — error quality audited as counts, not impressions: 27 refusal paths
      triggered, 27 named a real callable, 26 named the field to inspect, and ZERO named a
      package a consumer cannot install** — cycle 9C's regression has not returned, and an
      independent scanner over all 688 shipped files (comments stripped) found 0 workspace
      names, with an injected template literal proving the scanner live.
      **`core` — a production bundle keeps dev-only strings under bare esbuild.** With the
      guide's own `--define:__FOUR_DEV__=false`, **33 spec-marked message literals survive
      identically in dev and prod bundles** (4 of them dev-only); they do not run, they
      ship. Under Vite/Rollup the same literals are deleted. The guide's size table was
      stale in BOTH directions — examples grew ~20 kB and the flag removes 6-7x more than
      recorded — so all four rows were re-measured by building each example twice.
      **`core` — cycle 9A's `Disposable` fix was insufficient, measured not judged.** The
      collision note went into the MODULE header, which TypeScript does not attach to the
      symbol: probed with the TS API against the installed tarball, the doc a consumer sees
      hovering `Disposable` was **51 characters** and never mentioned `Symbol.dispose`.
      Moved onto the interface; the same probe now returns **774** characters containing it.
      A doc fix that the reader cannot see is not a doc fix.
      **`core` — an assertion in `apply-publish-names.test.mjs` could not fail.** It tested
      `/["']@four\//` — the scope `@four/`, which no source in this repository contains —
      so it passed for every possible input including a completely un-rewritten file. This
      sat in the file whose NEW guard was reviewed and approved one cycle earlier: the
      addition was checked, the neighbours were not. Fixed to `@fourjs/` and widened to
      backticks, the form that shipped the defect twice.
      **Correction to this row's own cycle-9 residue.** The filed item "the engine's first
      word to a consumer is a warning about itself" was WRONG; 10C disproved it. The §83
      warning fires only with `stats` explicitly on and only when the step allocated, and
      the count is the CONSUMER's allocation reported under the engine's label. The item
      has been rewritten in place rather than deleted, because the wrong version was pushed.
      **Review before push (Starship).** Every engine claim re-verified against `origin/main`
      independently — including working the `cross` arithmetic by hand and re-running the
      three suites that assert on the allocation counter. Typecheck under `strict` +
      `skipLibCheck: false`: **0 errors in fourJS's own declarations** on all three seats,
      one of which proved `skipLibCheck: false` really reads the shipped declarations by
      breaking one deliberately and seeing 3 errors. Standing: every package is now
      dogfooded at least once; the four reserved stubs need re-doing only when one ships an
      implementation.


- [x] **`registerRapierSolver()` throws on a second call — awkward for anything building more than
      one world.** Registration is process-global, so a test suite or a probe with a `makeWorld()`
      helper hits `INVALID_APPLICATION_STATE` on the second construction. The error is explicit and
      carries context (`solver: "rapier", registered: ["rapier"]`), and `clearRegisteredSolvers()`
      exists, so this is a usability question rather than a defect: should a re-register of the
      SAME solver be idempotent (or take an `{ override }` flag) instead of throwing? Filed, not
      changed — registry semantics are a §37 call.

      **DECIDED and DONE 2026-09-06: idempotent for an identical registration.**
              §37's refusal exists to stop a silent *overwrite* making `"auto"`'s choice depend on
              module evaluation order (§33). Re-adding the same entry overwrites nothing, so that
              reasoning never applied to it; a *different* solver under the name still throws, with
              the same message and context. Compared by function identity, since
              `registerRapierSolver()` builds a fresh literal each call but its `isSupported` and
              `create` are module-level bindings.
              `physics-rapier`'s own test changed with it, deliberately — the contract narrowed, and
              it now covers both halves. Dogfooded from outside with the `makeWorld()` helper from
              the finding above: second call threw before, all three build after.

- [x] **`new Node()` is unguarded at runtime — a JS consumer can instantiate an abstract class.**
      **REOPENED 2026-09-06.** A DEV-gated `devWarnOnce` was implemented and then reverted:
      `tests/integration/dev-build-mode.test.ts` forbids _any_ build-flag branch in a
      simulation package (`math`, `motion`, `scene`, `physics`, `animation`, `particles`),
      because those are the packages a replay's numbers come from (§33). Registering it in
      `GATED` fails the same test's other half. Running it unconditionally is not free
      either: ~100 B gzip in every bundle carrying `@fourjs/scene`, and `examples/ui-demo`
      sits **at** its 45 kB §86 budget. So the fix is an owner call — accept the bytes and
      raise that budget, put the check somewhere outside the simulation envelope, or leave
      the mistake to TypeScript.
      `Node` is `export abstract class Node`; `Group extends Node {}` is the concrete one, and the
      guides use `Group` correctly. But TypeScript's `abstract` is erased at compile time, so a
      JavaScript user who guesses `new Node()` gets a working-looking object with no signal — mine
      simulated a full bouncing ball before TypeScript told me it was wrong.
      Proposal, NOT applied (base-class constructor = broad blast radius, and it is a §6a call):
      a `new.target === Node` guard throwing the same quality of message this library already gives
      elsewhere (the `PhysicsWorld` solver error names exactly what to pass and cites §20/§37).
      Cost is one reference comparison per node; the repo tracks allocation closely, so the
      performance objection deserves a real answer rather than my assumption either way.

      **DECIDED 2026-09-06: leave it to TypeScript. Closed, with the cost measured.**
              The DEV-gated version is forbidden — §33 bars a simulation package from branching on
              the build flag, and `scene` is one. So the only remaining shape is an unconditional
              guard, which every shipped bundle carrying `@fourjs/scene` pays for forever.
              Measured rather than estimated: a guard whose entire message is
              `"Node is abstract; use Group (§6)."` — 49 characters, about as terse as a useful
              error gets — put `examples/ui-demo` **41 B over** its 45 kB §86 budget
              (45.04 kB against 45 kB; reverting restored `bun run size` to exit 0). There is no
              version of this that is free, and no version that fits.
              Against that: `Node` is `abstract`, so **TypeScript already rejects `new Node()`** for
              the library's primary audience, and the published packages ship `.d.ts`. The guard
              would buy a runtime message for JavaScript-only consumers, on a mistake the compiler
              catches at the point of writing — paid for by every user of every app, in bytes, in
              perpetuity. That is the wrong trade.
              Reopening this needs one of two things to change: `ui-demo`'s §86 budget rising for a
              reason of its own, or a home for the check outside the simulation envelope.

- [x] **Publish path was broken — `apply-publish-names` exited 1, so fourJS could not be
      published at all.** Found by dogfooding the publish path rather than the API. Rewriter did
      not match subpath specifiers while the validator flagged them; two renderer error messages
      also named `@fourjs/*` to consumers who would have `@danielsimonjr/fourjs-*`. Both fixed;
      the tool now exits 0 (24 packages staged, 724 specifiers rewritten).

- [x] **Dogfooding session 1 finding: `transformAuthority` defaults to `"manual"`, so a physics
      body silently does not move if you forget one line.** Following
      `docs/guides/collision-filtering.md` I skipped `node.transformAuthority = "physics"` and got
      a body that never fell and never bounced — the sim ran, stepped, and produced a frozen
      position. The §42 warning is excellent (it names the exact fix and the spec section), but it
      is a `console.warn` on a run that otherwise looks healthy.
      Worth a decision, NOT a unilateral change: should `world.addBody(node)` default an
      unclaimed node to `"physics"` authority, or throw rather than warn? Defaulting is friendlier;
      throwing is truer to §42's "exactly one system owns a node's transform". Either beats a
      silent no-op. (The guide itself is CORRECT — I misread it; this is about the default, not the
      docs.)

      **DECIDED 2026-09-06: no change. The design is right and I was wrong about it.**
              I implemented "`addBody` claims an unclaimed node" and two existing tests refused it:
              `world.test.ts` → "refuses the write and warns once for a node it does not own (§42)"
              sets `transformAuthority = "manual"` on a *dynamic* body **on purpose** and asserts the
              write is refused and warned. So `"manual"` is not a blank — it is an explicit claim
              meaning *the author writes this transform*. `DEFAULT_TRANSFORM_AUTHORITY` being
              `"manual"` makes the default "the app owns it", which is the safe default: claiming it
              for physics would take the transform away from code that legitimately owns it, and my
              own control test said never to overrule a chosen authority.
              The diagnostic is also better than my note implied. It names the writer, the node, the
              current owner, that the write was **refused**, §42, and the exact line to add
              (`Set node.transformAuthority = "physics"`), then suppresses repeats. That is a good
              error, not a silent failure — my complaint was that a `console.warn` is easy to miss on
              a busy page, which is a property of console warnings, not a defect in §42.
              Reverted cleanly; physics is 25/25.

- [x] **`main` was RED on CI, Docs and Release; reverted #62 and #63 to restore it.** Both had been
      merged over documented failures. Full evidence in CHANGELOG; the short version is that
      vitest 4 and typedoc 0.28.20 have no TypeScript version in common.
- [x] **Lift the TypeScript/vitest pin once typedoc supports TS 7.**
      **RESEARCHED 2026-09-07 — the premise is wrong, and there IS a solution.** This row said
      "wait for typedoc", which put a release gate on someone else's roadmap. It does not need to.
      · **What TS 7 is:** the Go port of the compiler (`@typescript/native-preview` exists at
      `7.0.0-dev`). typedoc consumes the compiler API, which is why it CRASHES on 7 rather
      than merely warning — and why waiting for a peer-range bump was never the right signal.
      · **The measured matrix already said so:** TS 7.0.2 → _docs crash, **lint passes**_.
      Only the docs step blocks TS 7. Lint is fine.
      · **typedoc resolves its OWN TypeScript**, not the workspace's — verified: an isolated
      install printed _"Using TypeScript 6.0.3 from ./node_modules/typescript"_.
      · **Proven end to end:** that isolated typedoc, pointed at this repo's real sources and
      `typedoc.json`, generated **0 errors / 24 warnings** — identical to the workspace
      baseline. The "TS 6.0.3 → docs 7 errors" in `dependabot.yml` was `@types/node`
      unresolved through workspace hoisting, not a typedoc/TS incompatibility.
      · **So the path is:** give the docs step its own pinned typedoc + TypeScript, and the
      workspace is free to move to TS 7 whenever wanted. Cost is one small tool package or a
      pinned `bunx` invocation in the `docs` script.
      · **What this does NOT unblock:** the vitest side. The matrix's 76 lint errors belong to
      TS **6** + typescript-eslint, a separate dependency with its own range — measure that
      before bundling it into the same PR.
      · **And nothing is broken today:** the workspace is on TS 5.9.3 and every gate is green.
      This is a deferred UPGRADE, not a defect — it should not count against a release gate.
      Corrections to my own research, recorded because each nearly became a false finding:
      typedoc's `1.0.0-dev.*` versions sort last in `npm view versions` but were published in
      **2020**; they are not a newer release. And my earlier "still blocked" came from reading
      `peerDependencies` on the `latest` tag alone, which is one signal, not research. Currently ignored in
      `.github/dependabot.yml`. Both must move in ONE PR — bumping either alone re-breaks a gate.
      Check `npm view typedoc peerDependencies` for a range that includes 7.x.
- [x] **Pre-existing test-isolation defect (Vitest 4 spy history).** DONE
      2026-09-06 — unrestored `console.warn` spies in `world-blend.test.ts`
      and `world-joints.test.ts`. Vitest 4 reuses the spy and keeps history;
      Vitest 3 hid it. `afterEach(vi.restoreAllMocks)` plus a leak-regression
      in each file. Unblocks #62 and the eslint 10 Dependabot ignore (#66
      closed for the same reason). The defect was spy history, not leftover
      worlds — failing tests passed in isolation.
- [x] **rapier 0.20 adoption is a real decision, not a bump.** DONE 2026-09-06 —
      adopted `@dimforge/rapier{2,3}d-compat` **0.20.0**. `contactPair` now
      takes `bodies`. CCD / contact-distance / snapshot-joint assertions
      updated to the measured 0.20 behaviour. Dependabot ignore for 0.20
      removed.

      · **DONE 2026-09-08 — the repo builds and type-checks on TypeScript 7.0.2.** Not by
                isolating the docs step as sketched above, but more simply: `typescript` stays at
                **6.0.3** (what TypeDoc and typescript-eslint resolve) and TS 7 is installed
                alongside as the `ts7` alias, which the 24 package builds and every typecheck script
                now call **by explicit path**. Clean-tree evidence: 315 `.d.ts` emitted, 7,246 tests
                across 282 files green against TS-7-built artifacts, and an injected `TS2322` caught
                — so the green is a real check, not a no-op.
              · **CORRECTION — this item's own research note was wrong.** It claimed *"TS 7.0.2 →
                docs crash, **lint passes**"*. Lint does **not** pass: typescript-eslint refuses TS 7
                by name (`typescript-eslint does not support TS 7.0`, exit 2), which is why TS 6.0.3
                has to stay for lint as well as docs. My own note was a hypothesis with my handwriting
                on it; today's reading is direct and reproducible.
              · **The vitest half of this row was never blocked by TypeDoc at all** — vitest declares
                no `typescript` peer. Two unrelated pins were bundled into one sentence. Split out
                below as its own item.
              · **RESOLVED 2026-09-08 — the root is TypeScript 7.0.2 only.** Not by either tool
                shipping support. typescript-eslint was **replaced** by Oxlint (whose type-aware mode
                REQUIRES TS 7), and TypeDoc was **isolated** into `tools/docs` with `typescript@6.0.3`
                as a direct dependency. `typescript@6.0.3` had exactly two consumers, so neither could
                be removed alone — that is why both had to land together.
              · What remains is one dependency, not a gate: drop `typescript@6.0.3` entirely when
                TypeDoc ships TS 7 support (its issue is open with no timeline) or is replaced by API
                Extractor, which bundles its own compiler. Nothing waits on it.
              · **RE-BROKEN by #82 (2026-09-09), restored the same day.** Dependabot grouped the
                root 7.0.2 bump with `tools/docs`, which is the isolation. `bun run docs` died
                on `PropertyDeclaration`. Pin is 6.0.3 again; `check-compiler.mjs` refuses
                anything else so the next grouped bump fails with that sentence.
              · **Reasoning and evidence now live in `docs/MIGRATION.md`** (2026-09-08), including the
                exit criteria for every layer and the commands to re-measure. Read it before re-opening
                this row — the numbers in it expire when the tools move.
              · **Research 2026-09-08 halved this blocker.** Oxlint's type-aware mode *requires*
                TypeScript 7 (it is `typescript-go` underneath), so swapping typescript-eslint for
                Oxlint removes half the reason `typescript@6.0.3` is installed — and takes lint from
                **3m56s to 13s**. All three repo-specific guards were verified to survive. **TypeDoc is
                then the only holdout**, and its issue is open with no timeline, so it needs isolating
                or replacing rather than waiting on. See `docs/MIGRATION.md` sections 3.1a, 3.1b, 4a.
                **The Oxlint swap is a gate-semantics change and wants a rule-parity diff first — it is
                a decision, not a bump.**

- [x] **Open-PR sweep 2026-09-06: Dependabot hygiene + stale branches.** #65
      (rapier 0.20) and #66 (eslint 10 dev-deps) **closed** and ignored in
      `.github/dependabot.yml` with recorded reasons — both went red on known
      blockers, not fresh defects. Three stale branches deleted after content
      verification against `main` (`claude/tools-integration-rji2sr`,
      `cursor/sanitize-todo-security-coverage-28a3`, `cursor/typescript-on-bun-b951`).
      **#67 ("Release: version packages") deliberately left open** — Changesets'
      standing release-staging PR; merge when 0.1 is actually cut. **#69** (six
      dev-deps) is the live Dependabot PR; the bun-lock workflow should keep it
      green. Remaining tracked branches: `main`, `changeset-release/main`.

- [x] **Open-PR sweep 2026-09-05: 4 open -> 2.** #58 MERGED (conflicted only on trackers, all of
      whose entries were already on `main`; its real contribution was one changeset file, and
      `main` had no pending changesets). #56 CLOSED — byte-identical to the already-closed #54,
      same branch and commit, and re-measured at **0 files / +0-0** against current `main`.
      #63 MERGED (rapier bump, later reverted on `main`); #62 MERGED then reverted — the
      vitest-4 / eslint-10 blocker is fixed separately (spy restore, 2026-09-06).
- [x] **fourJS #62 blocked on a PRE-EXISTING test-isolation defect, not a bad dependency.**
      DONE 2026-09-06 with the spy-restore fix above. #62 can be retried once
      typedoc supports TS 7 (the vitest/eslint pin remains).

- [x] **Repository configuration repaired 2026-09-05.** Pages enabled (`build_type: workflow`) —
      `Docs` green and the site serves HTTP 200 at https://danielsimonjr.github.io/four.js/;
      Actions permitted to create PRs (`default_workflow_permissions` left at **read**) — `Release`
      green and its version PR (#55) merged; Dependabot security updates enabled and
      `.github/dependabot.yml` added (npm ecosystem, not bun). All four workflows green on `main`.
- [x] **PR #54 closed as fully superseded** — zero code delta against `main`; 0 of 104 CHANGELOG and
      0 of 117 MEMORY entries were absent from `main`. Evidence recorded on the PR.
- [x] **Dependabot bumps will need manual `bun.lock` regeneration.** DONE 2026-09-06 —
      `.github/workflows/dependabot-bun-lock.yml` runs `bun install` on
      dependabot[bot] PRs only, commits `bun.lock` when it changes, and
      dispatches CI onto that SHA. Frozen lockfile on the main CI job is
      unchanged. Dependabot cannot write
      `bun.lock`, and CI runs `bun install --frozen-lockfile`, so any bump whose resolution changes
      will fail until the lockfile is regenerated on the branch — and a human push costs that PR
      its automerge. Same tax as math-mcp #103. Needs a pipeline answer, not a per-PR fix.

- [x] **RFC 0006 TypeScript-on-Bun toolchain — DONE 2026-09-05.** Bun is the
      workspace package manager/script runner; `bun.lock` + `bunfig.toml`;
      Vitest/`tsc -b` retained; spec revision 1.14. Follow-up (not scheduled):
      optional migration of unit suites to `bun:test` once coverage parity is
      proven.

- [x] **The implementation plan is COMPLETE (2026-08-02).** All 13 phase sections
      (§103–§113a) built, tested, verified. What remains is post-plan work, in the
      verifier's priority order:

- [x] **Gap-analysis campaign CLOSED 2026-08-29 — v2 written.**
      `docs/GAP ANALYSIS v2.md` supersedes v1 (banner added): 74 closed / 21
      partial / 2 open (`R-32`, `R-33`) / 0 RFC-blocked of 97 filings. The
      owner-only remainder is v2 §5's table: stub packaging (row 10),
      NPM_TOKEN + Pages (row 11), §93 stand-ins (row 12), the spec-amendment
      successor queue (row 13 — its original four items were discharged by
      revision 1.8; only §60's angle operator survives), payload policy
      (row 14), ~~PH-11c~~ **PH-11c closed 2026-09-06**, the §60a defaults flip, the prettier exemption,
      PH-22f/j/l, R-26's XML seam, A-24's §83 corner. Full gate suite green on
      `df572c6` incl. the 101-test browser gate (readpixels-region first run
      recorded, goldens byte-unchanged).
- [x] **RFC implementation queue (accepted 2026-08-21):** 0002 plugins → 0003
      skinning → 0001 shader/node materials → 0005 pixel picking → 0004 raster
      painting. **The RFC queue (0001–0005) is COMPLETE** (2026-08-29). R-1
      completed 2026-08-29 (WP-R1.1–R1.9 all landed).
- [x] **A-11 analytic tier (`"geometry"`) — DONE 2026-08-29** (adopted RFC 0005
      Q3 executed): `node.hitTestMode` (`null` default = engine-selects;
      `"custom"` omitted until a callback strategy exists) +
      `Pickable.triangles` + exact ray/triangle in `@fourjs/input` (no new edge),
      §79 via one wrapper over every umbrella pair (unset scenes
      byte-identical), §85 refusals, §33 pure-math determinism pinned. 36 new
      tests; input/four/geometry 100×4. **A-11 is closed.** ui-demo budget
      bumped 44 → 44.5 kB at landing (A/B: the tier riding ui-demo's `pick()`).
- [x] **RFC 0005 residue (staged in source, 2026-08-29):** ~~the instanced particle
      id arm (a `ParticleIdProgram` sharing the §36 billboard vertex stage — until
      then particle systems pick by bounds only)~~ **DONE 2026-09-09**
      (`ParticleIdProgram` + `collectPickCandidates` includes
      `isParticleDrawable`; one id per emitter, trails skipped; WebGL
      skinned id landed the same day); ~~§86 rows still owed: id-pass
      cost vs the flagship list and measured fence-vs-stall pick latency~~
      **DONE 2026-09-09** (`benchmarks/pick-latency.mjs`): at flagship-order
      N=64 the id pass is within noise of the list (1.03×); at 10k–100k it is
      ~3–4× the list. Fence vs stall timed on the counting-GL seam only
      (no host WebGL 2 / no WebGPU `PickingService`). ~~§72
      pointer-event dispatch on a `PickProvider` result is an input packet~~
      **DONE 2026-09-09** (`PointerInputOptions.pickProvider`; default
      handlers stay synchronous; provider path serializes per `pointerId`).
      ~~WebGPU's `PickingService` (`mapAsync`)~~ **DONE 2026-09-09**
      (`registerPickingPipeline()` from `@fourjs/render-webgpu`;
      `createPickingService` throws until registered; `mapAsync` 1×1
      readback). ~~WebGPU `ParticleIdProgram` remainder~~ **DONE
      2026-09-09** (private particle id pipeline, one id per emitter on
      the CPU 8-float stream; trails / GPU-sim / wide stream skipped).
      ~~WebGL skinned id pass~~ **DONE 2026-09-09** (`SkinnedIdProgram`:
      `SKINNING_GLSL` spliced into the id fragment; lazy on the first
      skinned item; compile failure skips, bounds still serve). ~~WebGPU
      skinned id pass~~ **DONE 2026-09-10** (private skinned id pipeline
      in `wgpu-picking.ts`: `skinMatrix()` + 3072-byte palette group;
      skip on compile failure, never bind-pose). **RFC 0005 residue is
      closed.** The analytic `"geometry"` tier + `node.hitTestMode` landed
      2026-08-29 — A-11 closed.
- [x] **docs/COMPATIBILITY.md §2 — DONE 2026-08-29** (documentation truth
      sweep): §2 rewritten to the tip — seven init pipelines + three registered
      seams, punctual lights, opt-in §65 batching, §69/§70 rows, all-eleven
      capability fields across fourteen members with per-backend honesty,
      WP-R1.9 declaration, "auto" implemented; WebGPU row moved to
      R-1-complete; two §1 consequences corrected. check-compat green.
- [x] **packages/render/src/renderer.ts capability doc-comment overclaims — DONE
      2026-08-29**: the doc now records the R-30b omissions
      (`maxUniformBufferBytes`/`maxBindings` on `WebglRenderer`) and
      `WebgpuRenderer`'s absent `maximumSkinningJoints`; the phantom
      `MAX_VERTEX_UNIFORM_VECTORS` conversion aside is deleted. Comment-only;
      `@fourjs/render` 627 tests and `pnpm run docs` (0 warnings) green.
      **Superseded 2026-09-09:** WebGPU now reports `maximumSkinningJoints: 48`
      via the RFC 0003 colour pair (`webgpu-renderer.ts`; `renderer.ts` doc
      already names it). The 2026-08-29 comment-fix was correct for that day.
- [x] **docs/guides/materials-and-render-graph.md — DONE 2026-08-29**: rewritten
      to the tip (§60 RFC 0001, §62 R-1 complete, §65 opt-in R-9, §68–§70
      R-17/R-18/R-6, §55 `frame` R-29), every claim verified in source; four
      further stale claims found and fixed (§57–§59 row, class count, blending
      and colour-edit bullets, sort keys). Guides README item 5 updated. The
      packet's own found-not-fixed items (AUDIT-120 sprites row, CLAUDE.md stub
      count) were fixed at landing.
- [x] **tools/check-docs.mjs §55-batched pin — DONE 2026-08-29**: pin kept
      (batching is opt-in — `renderer.batching` defaults to `null`, so the
      unqualified "batched" is still false of the default path; a truthful
      sentence says "opt-in" and cannot match the retired form); rationale
      rewritten to say so. check-docs green, 10 pins.

      0001's landing decides WP-R1.9's
                                                      input: the WGSL emitter is now unblocked — the IR, analysis, reflection and
                                                      reachability are backend-independent and re-exported through `@fourjs/render`;
                                                      the WebGPU packet mirrors `gl-node-program.ts` over the wgpu pipeline cache
                                                      (screen domain included, for §70 graph effects).

- [x] **RFC 0001 residue — CLOSED 2026-11-04 (wave 7; ticked wave 11):** std140 WebGL uniform blocks with call/byte
      measurement, reusable named subgraphs, safe data-declared operators and
      per-node GLSL/WGSL source maps **DONE 2026-09-11**. Finite explicit
      `ShaderVariantSet` families also shipped. ~~Still open: IR-level conditional
      variants/define cache specialization, graph storage-buffer bindings (§82),
      and automatic lighting-aware graph inputs.~~ **DONE 2026-11-04 (wave 7, addendum
      accepted — decision D4)**: `select` nodes over `graph.defines` (dead branch not
      emitted, programs shared by emitted source), `storage` nodes (§82, WGSL
      `var<storage, read>`, WebGL refuses), and the `light` input family bound to the
      renderer's light block (`SHADER_LIGHT_SLOTS` = 11). See the "Acceptance" section of
      `docs/rfcs/0001-shader-extension-addendum.md`. **RFC 0001 residue CLOSED.**

- [x] **docs/guides/custom-shaders.md — DONE 2026-08-29**: rewritten around the
      landed §60 (builders, registration per backend, closed operator set,
      GraphEffect, deferred list); samples typechecked against dist and graphs
      validated at runtime.

- [ ] **RFC 0003 residue (staged in source, 2026-08-28):** ~~GPU morph path (the
      extra-vertex-stream layout decision, stated in `mesh.ts`/`render-list.ts`/§54)~~
      **DONE 2026-10-05** (one-target WebGL: `positions1`/`normals1` at 6/7,
      `JOINTS_1`/`WEIGHTS_1` at 8/9, spec revision 1.19; ~~WebGPU skips morph
      draws~~ **DONE 2026-11-04** (one-target morph on unlit/lit/standard:
      `positions1`/`normals1` at 6/7, weight in the draw uniform's spare word
      at byte 156); ~~further targets~~ **DONE 2026-11-04 (wave 5)**: up to four
      targets (`BufferGeometry.extraMorphTargets`, locations 10–15, `vec4` weights,
      glTF `targets[0..3]`; spec revision row dated 2026-11-04; ~~`weights` animation
      channels still refused — instantiation-tier wiring open~~ **DONE 2026-11-04 (wave 11:
      the loader reads `weights` channels as N scalars per key and `instantiateGltf` binds
      them to `MorphWeights` as tracks `morphWeights.<node>.<k>`; `GltfInstance.morphWeights`)**);
      ~~skinned shadow caster program (the §69 pass skips skinned draws — a bind-pose
      shadow is a different picture)~~ **DONE 2026-09-09** (WebGL
      `SkinnedShadowProgram` via `acquireShadow()` on the first skinned
      caster; unregistered still skips); ~~WebGPU skinned colour pair~~ **DONE 2026-09-09**
      (`registerSkinningPipeline()` unlit+lit; 3072-byte palette bind group;
      skip unregistered/failed, never bind-pose;
      ~~WebGPU skinned shadow caster still skips~~ **DONE 2026-09-10**
      (`acquireShadow()` on the registered pair; lazy compile, fail-once
      skip, never bind-pose; palette at group 1);
      RFC 0005 skinned id lives in `wgpu-picking.ts`);
      ~~CPU skinning~~ **DONE 2026-09-11** (`CpuSkinning` + `Mesh.skinningMode`,
      interpolated geometry, bounds/picking and serialization, same-runtime golden);
      ~~bone-texture palette (still open; unbounds
      `MAX_SKINNING_JOINTS = 48`; needs a render-target format union +
      vertex texture fetch)~~ **DONE 2026-11-04 (wave 6, decision D7:
      `RenderTargetFormat` gains `"rgba32float"` as a texel format; `Mesh.skinningMode`
      `"texture"` fetches a 2048-wide rgba32float palette, 4 texels per joint, up to
      65535 joints, byte-identical to the uniform palette; uniform-palette fallback with
      one warning when `floatTextures` is absent; shadow caster and picking still use the
      uniform palette so a texture rig over 48 joints casts no shadow and is not pickable); ~~§43-interpolated palettes (today the palette
      is the last resolved pose)~~ **DONE 2026-09-09**
      (`Skeleton.update(skinRoot, worldOf?)`; interpolated list composes
      local poses then the palette product — palettes are never lerped).
- [x] **RFC 0003 prototype measurements still owed:** DONE 2026-09-09.
      `benchmarks/skinning-resolve.mjs` records bones-as-nodes resolve at 60 ×1
      and ×10 versus the same Group topology, `Skeleton.update` beside that
      walk, and the 180-channel clip through both `AnimationMixer` and
      `AnimationController`. Alternative A does **not** return: at ×10 a Bone
      chain is within noise of Groups. Proposed §86 sentence (not a spec
      amendment, not a gate): _227 independently animated 60-bone characters
      inside one 60 Hz fixed step on the recording host (resolve + palette +
      controller)_. Record: `benchmarks/results/skinning-resolve.json`.
- [x] **glTF loader (§78) shipped 2026-08-29** — `createGltfLoader`/`GltfAsset`
      (`@fourjs/assets`) + `instantiateGltf` (`four`), glTF 2.0 core tier: both
      containers, all six §53 attributes, §59 factors + base-colour texture,
      skins (landed 48-joint refusal), LINEAR/STEP animations via the RFC 0003
      binding form. Refusal list recorded in `gltf.ts`'s header; digests pinned
      in `tests/determinism/gltf-load.test.ts`; browser gate
      `tests/browser/gltf.spec.ts`.
- [x] **§59 second texture unit** (R-13 follow-up, flagged by the §78 packet):
      DONE 2026-09-06 — `StandardMaterial.metalRoughnessMap` (glTF G=roughness,
      B=metalness). WebGL binds unit 2. ~~WebGPU field is staged inert.~~
      **WebGPU samples it 2026-09-09** (group 2 mr-only, group 3 with albedo).
      The glTF loader decodes that slot as linear and drops `ignoredTextures`
      for it. ~~Normal/occlusion/emissive remain warned-inert until further
      units land.~~ **WebGL `emissiveMap` (unit 3) 2026-09-09** — glTF
      `emissiveTexture` decoded sRGB, assigned, dropped from `ignoredTextures`.
      WebGPU leaves it unsampled (four-group budget). `normalMap` /
      `occlusionMap` stay staged (tangents / AO term).

- [x] **Move the six capability tokens to their owning packages — DONE
      2026-08-29** (RFC 0002 §2's spelling executed): each owner declares its
      token in `capabilities.ts`; `four/plugins.ts` re-exports the very objects
      (identity pinned by `toBe`); §96 boundary test now splits host machinery
      (banned) from token declaration (the four owners, dated).
- [x] **Tokens for the five absent §81 extension points** DONE 2026-09-06 —
      `ASSET_LOADERS`, `SHADER_OPERATORS`, `UI_CONTROLS`, `EDITOR_TOOLS`,
      `COMPUTE_WORKLOADS` each land with a minimal registry; umbrella
      re-exports the same objects.

### Post-plan backlog (final exit verifier, 2026-08-02)

- [ ] Lighting follow-ups (MVP tier shipped 2026-08-04 — see Done):
      ~~point/spot multi-light~~ **DONE 2026-08-09** (R-17: `MAX_PUNCTUAL_LIGHTS`
      = 8; ~~one directional still wins by scene-graph order~~ **DONE 2026-11-04 (wave 5)**:
      `MAX_DIRECTIONAL_LIGHTS` = 4, `MAX_LIGHT_SLOTS` = 11, per-frame light layers via
      `unionViewLayerMask`, WebGPU light block 784 bytes / 1024 stride). Remaining light
      types: ~~hemisphere~~ **DONE 2026-09-10**, rectangular area, clustered /
      forward-plus. Shadows (§69 — directional tier shipped 2026-08-09;
      ~~cascades, point/spot maps, the atlas~~ **DONE 2026-11-04 (wave 6:
      `DirectionalLightShadow.cascades` 1–4 with the practical split, `PunctualLightShadow`
      on spot (one map) and point (six faces) lights, at most 4 shadowed punctual lights in
      one atlas of ≤ 28 tiles / 8192 texels per edge, single-map path unchanged)**;
      ~~transparent masks~~ **partially DONE 2026-12-03 (#1387a: WebGL2
      metallic-roughness cutout casters write coverage through the render
      item's `shadowCutout` snapshot, with r187's fixed-0.5
      `alphaToCoverage` approximation; #1387b brought the same snapshot to
      the WebGPU caster pass the same day; sprite casters, skinned casters
      and the lit family remain)** and contact shadows are recorded as a
      documented r187 absence (2026-12-04, #1388 — no contact-shadow module
      or export in `three@0.187.0`)),
      §59 StandardMaterial/PBR rest (`normalMap` / `occlusionMap` WebGL DONE 2026-09-11, WebGPU DONE 2026-11-04;
      IBL / PhysicalMaterial extensions absent), §60a tone-mapping operator
      (sRGB encode + `ColorGradeEffect` shipped; operator waits on float
      targets),
      ~~CSS color strings on lights~~ **DONE** (`parseColorRGB` on `Light`),
      light layers; ~~hoist the lit shader's per-vertex inverse-transpose to a
      per-draw normal-matrix uniform when @fourjs/math grows a Matrix3
      utility~~ **DONE 2026-09-09** — WebGL `uniform mat3 normalMatrix`;
      WebGPU `DrawUniforms.normalMatrix` (192-byte block, standard extras
      shifted to 192/208). `Matrix3.setNormalFromMatrix4` on CPU; singular
      models upload identity. ~~WebGPU `metalRoughnessMap` staged inert~~
      **DONE 2026-09-09** (sampled at group 2 when `!map`, group 3 when
      albedo occupies group 2). ~~WebGL `emissiveMap` staged~~ **DONE
      2026-09-09** (unit 3, glTF factor × texture; WebGPU unsampled —
      groups 2/3 already hold albedo/MR). Remaining: extra directionals /
      area / clustered, cascades, PBR rest, tone-map operator,
      light layers; ~~WebGPU `normalMap` / `occlusionMap` and emissive~~
      **DONE 2026-11-04** (five-entry surface group at 3 behind albedo else 2,
      1x1 defaults, `wgpu-surface-group.ts`; WGSL parity with the GLSL).
- [x] Spec-revisit note (2026-08-04) — **done, spec revision 1.8 (2026-08-08)**: §57's
      family list now names `LitMaterial`
- [x] First publish (§94 0.1): Changesets release workflow + the
      @danielsimonjr/fourjs publish-name mapping — owner step.
      **Infrastructure is done (verified 2026-09-07); the publish itself is not.**
      `release.yml` runs Changesets, `tools/apply-publish-names.mjs` exists with its own
      test, the version PR (#67) merged, and every package carries a 0.1.0/0.0.x version.
      2026-09-11: corrected private-workspace exclusion and nested subpath rewriting;
      all 24 public packages stage locally, and mapping regressions run in PR CI.
      What is missing is the release itself: **no git tag exists and nothing is on npm.**
      **RELEASED 2026-09-13.** All 24 packages at 0.1.0 (one coherent version, not the mixed
      set `changeset version` produced), tag `v0.1.0` on `bbd7487`, GitHub release published.
      Published to npm from the owner's machine, not CI (no `NPM_TOKEN` secret exists, so
      `release.yml` publishes nothing). Verified from the LIVE registry: a fresh project installed
      `@danielsimonjr/fourjs@0.1.0` from npmjs.org - 24 packages, 26/26 subpaths import.
      Publishing is ZBOOK-manual by charter and gated on Daniel's "not ready until we run
      more dogfooding cycles" — so this stays open on his word, not on missing work.

### Gap-closure wave 3 (2026-08-07) — in progress

> **2026-08-08:** `docs/GAP ANALYSIS v1.md` supersedes v0 as the working gap document —
> its §4.6 attack order and §5 owner-decision register are the tracker for what
> remains; the wave sections below are the historical per-batch record. v1 also
> recorded nine closures from `ab13840`/`fe8eb6f` (2026-08-06) that these sections
> never listed: PH-2, PH-3, PH-4, PH-7, PH-14, PH-15, PH-16, PH-1 stage 1, R-11, and
> the R-12/R-10 base tiers — all closed, now in CHANGELOG.

- [x] **R-1 / WP-R1.1 — WebGPU device, registry, clear, unlit triangle, fake-device
      harness. Landed 2026-08-21.** `RendererCapabilities` widened once (additive,
      optional members); `webgpu` Playwright project added with the flag confined to it
      (globally it perturbs the flagship's frame-pacing spec); render-list consumption
      harness added under `tests/determinism/`.
- [x] **R-1 / WP-R1.2 — WebGPU geometry, texture and sampler caches** (§77, §83) —
      **done 2026-08-28, all gates green.** Sampler cache keyed on the five resolved
      values; blit-based lazy mip generation; unlit `map` variant at bind group 1.
- [x] **R-1 / WP-R1.3 — sprites, text and `wgpu-batch.ts`** — landed 2026-08-28.
      Sprite pipeline over a second lazy group-0 layout; text proved as the textured
      unlit tier (R-28); `createWgpuBatching` uploader (buffer pair per batch slot —
      queue-order rationale in the module header; staging ring noted, not built).
      Browser specs written (sprites/batch + WP-R1.2's deferred texture evidence,
      stencil intersection), self-skipping; validated with the wave's browser gate
      at the RFC 0003 landing.
- [x] **R-1 / WP-R1.4 — WebGPU shapes and vertex colours** — landed 2026-08-28,
      tests-only as predicted (skinned-kind absence pinned; vc browser spec added,
      self-skipping — runs with the wave's browser gate at the RFC 0001 landing).
- [x] **R-1 / WP-R1.5 — lit and standard pipelines, lights** — landed 2026-08-28.
      One per-view light uniform block at group 1 (all-vec4, 592 B, count as f32),
      shaded `map` at group 2, §59's block as a third group-0 layout, normals per
      shaded acquisition (litless byte-identity incl. normal-carrying geometry),
      eight lazy WGSL variants each with its own browser compile line
      (`tests/browser/webgpu/webgpu-lit.spec.ts`, written, awaiting the wave's
      browser run). Shadows on the shaded families ride WP-R1.7.
- [x] **R-1 / WP-R1.6 — render targets, effects, graph participation** — landed
      2026-08-28. Format table as data (`depthTexture` → **`depth32float`**, the
      sampleable-and-copyable choice; stencil → `depth24plus-stencil8`, the
      exclusivity's independent reason); `renderEffect` per (kind × format)
      through the shared lazy cache (`|e:` conditional suffix, landed keys
      byte-identical); `readPixels` whole-target via `copyTextureToBuffer` +
      `mapAsync` (region form landed 2026-08-29), rows
      bottom-to-top by decision; R-4 feedback refusal restated at both seams and
      cross-checked against `RenderGraph.validate()`; `RenderGraph` unchanged,
      graph-vs-hand tape identity pinned. Browser specs written
      (`webgpu-effects.spec.ts`, one compile line per module, self-skipping —
      runs with the wave's browser gate). RFC 0001's `"graph"` effect kind absent
      on WebGPU until the WGSL emitter. (The WP-R1.5-era size overruns were RFC
      0001's and were bumped at its landing.)
- [x] **R-1 / WP-R1.7 — shadows and stencil parity** — landed 2026-08-29.
      Caster pass into the R1.6 `depth32float` row; nine explicit
      `textureSampleCompareLevel` taps through a nearest comparison sampler on a
      widened lights layout (spare stride bytes; no landed transcript moved);
      lazy `|sh` variants; R1.3's material-stencil residue retired by
      `frameWantsStencil`. Browser specs written under `tests/browser/webgpu/`
      (shadow threshold + the stencil 1/6 mirror), pending the next
      `test:browser` run — record first-run measurements into the spec headers
      then, per the gate convention.
- [x] **R-1 / WP-R1.8 — compute (§82) and GPU particles (R-31)** — landed
      2026-08-29. Instanced billboard draw (the `gl-particles.ts` port: third
      group-0 layout, once-per-frame instance uploads, §67 clips honoured,
      zero-count skipped before the geometry cache); §82 `compute()`/buffer
      create/write/read over optional device members; the §36 integrator kernel.
      `ComputePass` descriptor in `render-webgpu` pending the Q3 one-re-export
      promotion (RFC 0004 held `packages/render`). Browser specs written under
      `tests/browser/webgpu/` (particle rasterisation + exact integrator
      readback), pending the next `test:browser` run — record first-run
      measurements into the spec headers then. `simulation: "gpu"` deliberately
      unwidened (WP-9.1 rule).
- [x] **R-1 / WP-R1.9 — §62 capability declaration + the WGSL node pipeline —
      landed 2026-08-29. R-1 COMPLETE.** Declaration at the resolve tier
      (tri-state honesty, refuse-not-warn, §45 forwarded); `wgpu-node-program.ts`
      behind `registerWebgpuNodeMaterialPipeline()` (source-keyed lazy modules,
      per-program strided block, groups as data, §33 golden
      `node-material-wgsl.json` over the GLSL golden's graphs); §70 `"graph"`
      drawn on WebGPU (R1.6 pin flipped); undisplaced node casters cast; full
      browser gate 91/91 with the deferred R1.7/R1.8 first-runs recorded.
- [x] **R-31 residue DONE 2026-08-29** — `simulation: "gpu"` widened in the
      same change that wired the integrator (WP-9.1 rule held). Remaining §36
      GPU items, each its own packet: §27 GPU fields,
      `collisions: "depth-buffer"`, GPU-side bounds (a `computeBounds` on a GPU
      system honestly returns `false` — RFC 0005 bounds-picking reports nothing
      for it), GPU-emitter §79 serialization + §34 snapshots (blocked on the
      GPU-readback RFC), device-loss recovery (today: new emitter).
      particles-demo budget bumped 35.5 → 36 kB with the +0.55 kB measurement.
- [x] **Q3 promotion DONE 2026-08-29** — `ComputePassDescriptor` (+ structural
      `ComputeBuffer`, `supportsCompute`) in `@fourjs/render`; optional
      `Renderer.compute?()` (fourth optional-member instance); `render-webgpu`
      re-exports the very tokens; the umbrella's `Four.ComputePass` named-map
      sugar landed with it (§82 names it — key insertion order = binding
      order). Buffer allocation deliberately stays backend API. WP-R1.9 landed 2026-08-29 — the R-1 plan (R1.1–R1.9) is complete. What
      remains around R-1 is not R-1's: this Q3 one-re-export promotion, the R-31
      emitter wiring, the §62 canvas2d/svg stub tiers, and WebGPU skinned kinds
      (joint-palette pipeline, unstaged — RFC 0003's successor filing).
- [x] **§62's "applications may declare required and optional capabilities" —
      DONE 2026-08-29 (WP-R1.9 first half).** `RendererResolveOptions.capabilities`
      (+ §45's `rendererCapabilities`/`onRendererCapabilityShortfall`), closed
      name union, §85 validation, tri-state honesty (`undefined` never satisfies
      a requirement), `"auto"` skip with `"missing-capability"` reports, named
      fail-fast, optional-never-gates.

- [x] **R-31 mechanism closed on WebGPU (WP-R1.8, 2026-08-29)** — see the R-31
      residue item above for the remaining `@fourjs/particles` wiring; WebGL 2
      declares the tier absent.
- [x] **Follow-ups the R-1 plan explicitly defers — ALL DONE 2026-11-04 (waves 5–6; ticked wave 11)** (each needs its own filing): ~~§63
      transient-target pooling and barrier scheduling (must land on both backends or
      neither)~~ **DONE 2026-11-04 (wave 6: `AddPassOptions.transient`, static lifetimes,
      deterministic first-fit slot aliasing through the `TransientTargetPool` seam each
      backend implements, `usageTransitions()`; WebGPU sets slot usage from the plan, WebGL
      emits nothing and DEV-warns on feedback)**; ~~§65's persistent-mapped/staging-ring buffers~~ **DONE 2026-11-04
      (wave 5: `wgpu-staging.ts` ring + WebGL orphaning ring for dynamic geometry)**; ~~§27 GPU fields
      (radial-only stub on `simulation: "gpu"`; generic GPU field stack staged)
      and §36 `collisions: "depth-buffer"` (CPU kill-below-ground + GPU
      `y=ground` rest; true depth-texture collide-and-kill still open)~~ **DONE 2026-11-04
      (wave 6: `MAX_GPU_FIELDS` = 8 field records with the CPU formulas at float32;
      WebGPU depth collide-and-kill against a bound `depth32float` render-target depth via
      `renderer.bindParticleSceneDepth`; kill parks the particle; WebGL declares
      `particleDepthCollision: false`; no bounce, no automatic view-projection update)**; ~~RFC 0005's `Rectangle2` prerequisite for a regional
      `readPixels`~~ **DONE 2026-08-29** — `render/src/renderer.ts:464` states it outright
      (_"`readPixels` joined the interface when `Rectangle2` landed in `@fourjs/math`
      (2026-08-29; RFC 0005's recorded prerequisite, cleared)"_), `Rectangle2` is exported
      from `@fourjs/math`, and `render/src/read-pixels.ts:44` declares
      `readPixels(target, region?)`.
- [x] **PH-11 residue — §12 character controllers DONE 2026-08-21.**
      `CharacterController` + `FirstPersonLook` in `@fourjs/motion`, advanced by the
      existing `KinematicSystem` under §42's `"kinematic"` authority; §79 pair
      registered; new §33 golden; first-person closed by composition (character yaw +
      child-node pitch), not by a new rig class. Playground sensor-zone test verified
      green on the settled tree (the earlier failure was the in-flight build state).
- [x] **PH-11b — solver-backed character controller DONE 2026-08-21.**
      `SweptCharacterController` + `SweptCharacterSystem` in `@fourjs/physics` over
      `PhysicsWorld.shapeCast` (§30): capsule sweep, slide-along-wall, step height,
      slope limit, ground snap. The recorded question is answered — it **holds** a
      `CharacterController` (its vertical state is ES-private with no setters, and
      `grounded` is a promise about a plane), so `@fourjs/motion` needed no edit. §39
      step 4 before the solve, §42 `"kinematic"`, §79 with the physics family, new §33
      golden on real Rapier 3D. Platform carry and pushing dynamics staged with seams
      named (`groundBody` + `translate()` published for the first).
- [x] **PH-11c — character/dynamics push interaction (`@fourjs/physics`).** DONE
      2026-09-06 — reduced-mass impulse `μ · closingSpeed · (−n) · scale` at
      `ShapeCastHit.point`; `pushMass` default 80 kg; wakes sleepers;
      `pushDynamics` opt-out.
- [x] **Character-controller example follow-up — DONE 2026-08-29 (both
      filings, one page):** `examples/character-controller`, a first-person
      example exercising `CharacterController` (patrolling plane tier),
      `FirstPersonLook` (child-eye pitch) and `SweptCharacterController`
      (WASD capsule: slide, 3-riser step-up, jump) plus the §39
      input → kinematics → solve ordering. Tenth browser-gate site (4182),
      5 threshold specs; one Rapier wasm image, 0.90 MB gzip, budgeted
      0.95 MB; landed atomically with AUDIT-120's examples row 9 → 10.

- [x] **Tests typecheck sweep DONE 2026-08-21** — `pnpm typecheck:tests` added and
      wired into CI after `Build`; 21 errors in five classes fixed as the misspelled
      intent; the text visual golden regenerated deliberately (the fixture now clears
      as it always intended). Closes the hole R-8 identified.
- [x] **`Rectangle2` in `@fourjs/math` — DONE 2026-08-29**, and §61's
      `readPixels(target, region?)` landed with it on the interface and both
      backends (WebGPU region via `copyTextureToBuffer` origin; WebGL via the
      stalling form in the promise shape, defended in-source). RFC 0005 Q5's
      adopted disposition stands: picking's single-texel path still bypasses
      `readPixels`; a _regional pick_ form remains that packet's residue.
- [x] **Playground sensor-zone browser test — re-checked 2026-08-29** at the
      controllers landing and again in the v2 closing gate (101/101); the
      2026-08-21 failure was the in-flight `packages/motion`/`physics` tree.
- [x] **R-37 CLOSED 2026-08-21** — §47's `ScreenCamera` (three origins × two unit
      systems, §7a defaults, negative near, §85 refusals, §79 pair) plus
      `Application.resize` feeding it through the structural `SurfaceSizedCamera`
      opt-in, and `TrackballRig`, the last staged §44/§47 rig. 27 new package tests, 4
      integration, 1 new browser test with pixel-exact placement on SwiftShader. 0 B in
      bundles that do not register serializers.
- [x] **Flagship UI-panel follow-up — DONE 2026-08-21 (examples packet).** Both
      flagships on the ScreenCamera recipe; workaround notes deleted; AUDIT-120 and
      the text README corrected with a new check-docs pin.
- [x] **Stale trackball staging note — DONE 2026-08-21** (rig table points at
      `@fourjs/scene`'s `TrackballRig`).
- [x] **R-21 — §53 geometry model (2026-08-21).** `Geometry` base, `clone()`,
      `BoundingVolume` (box + circumscribing sphere). `GeometryBounds` aliased, R-8
      unmodified. Seven §53 subclasses and hierarchical volumes deliberately staged with
      the 2026-08-02 argument intact.
- [x] **R-34 — §27 field batching (2026-08-21).** `ParticleForceField.sampleAll`, all
      seven built-ins, bit-identical, per-field cost 5.15 → 1.12 ms;
      `benchmarks/results/particles-100k.json` re-recorded (3-field 100k stack
      16.58 → 4.51 ms).
- [x] **R-32 — textured / rotated / soft particles.** DONE 2026-09-06 — opt-in
      10-float stream (`rotation` + `softness`); default 8-float stream and
      goldens unchanged. WebGL appearance program is lazy.
- [x] **R-33 — §112's exit, rendered as well as simulated.** **DONE 2026-09-16** —
      §112's exit (*"at least 100,000 simple particles can be simulated and
      rendered at interactive rates on suitable hardware"*) is **MET**, measured
      on an AMD Radeon 8060S (`ANGLE (AMD, ... Direct3D11)`): **100,403 live
      particles at 60.0 fps**, 150 sampled frames, zero dropped frames (longest
      frame 16.8 ms) and zero console errors. Inside a vsync-locked 16.67 ms
      frame the split is **simulate 2.42 ms + present 7.65 ms = 10.07 ms mean**
      (p95 12.3 ms) — about 40% headroom. The same page on SwiftShader manages
      **1.43 fps** (699.86 ms mean frame): a 42x separation, which is why the
      gate refuses to measure rasterised work on software.
      ~~Report simulate-ms and present-ms separately~~ **DONE 2026-09-09**:
      `examples/particles-demo` publishes `data-simulate` / `data-present`
      (seconds, §7a) on `#status`; the browser gate asserts they exist as
      two finite non-negative attributes.
      **The gate still measures SwiftShader and still asserts no fps budget, by
      design**: `playwright.config.ts` pins `--use-angle=swiftshader` in global
      `use.launchOptions`, so a GPU that *is* present cannot change what CI
      measures. This number is therefore **recorded, never gated**, like every
      figure under `benchmarks/`. Reproduce: copy `examples/particles-demo` with
      `FOUNTAIN_CAPACITY = 110000` and `emissionRate: 50000`, build it, and
      launch Chromium with `--use-angle=default --ignore-gpu-blocklist
      --enable-gpu`. CPU half on the same host: 2.24 ms/step mean, 3.63 ms p95
      for 100,000 particles against the 16.667 ms budget.
- [x] **R-31 — GPU particle simulation integrator tier.** DONE 2026-08-29 (WP-R1.8 +
      R-31 residue) — `simulation: "gpu"` on `ParticleEmitter` with a bound
      `ParticleGpuSimulation`; CPU spawn, GPU semi-implicit Euler under constant
      gravity. §27 GPU fields, `collisions: "depth-buffer"`, GPU-emitter §79/§34,
      and device-loss recovery remain separate follow-up packets (see R-31
      residue above). The stale "blocked by R-1" note predated WP-R1.8.
- [x] **R-7 — §67 stencil support (2026-08-21).** `StencilState` in `@fourjs/materials`,
      `RendererOptions.stencil` / `RenderTargetOptions.stencil`, backend application and
      packed `DEPTH24_STENCIL8` allocation, `FRAME_BEFORE_R7` recorded on the reverted
      build, real-driver masking proof (browser gate now 64 tests). Budgets bumped
      34/31/39.5 kB with A/B measurements.
- [x] **§67 clipping API (from R-7's residue) — closed 2026-08-28.** `node.clip` in
      `@fourjs/scene`; allocator/mask emission in `@fourjs/render/src/clip.ts`; backend
      application, §79 pair, batching break, per-view masks; browser proof
      `tests/browser/clipping.spec.ts` (nested intersection measured at exactly 1/6).
      §73's scroll view now waits only on §74 overflow/scroll extent + a gesture
      source (staging note updated in `widget.ts`); §119's section views unblocked
      (a section view = a clip whose source is a §50 shape). Staged with named
      owners in `clip.ts`: alpha masks, 3D clip planes; ~~the scissor fast-path
      bullet below is unchanged and still open~~ **DONE 2026-09-06**
      (`Renderable.scissor` / `RenderItem.scissor` — see the scissor row).
- [x] **render-webgpu ignores `item.clip`** — closed by WP-R1.3 (2026-08-28): masks
      write bit planes / content tests them, `item.clip` outranks `material.stencil`,
      batch runs break on record identity; `depth24plus-stencil8` chosen per frame
      from R-23's O(1) first-item read; clipless transcripts byte-identical. Residue
      (rides WP-R1.7's stencil-parity packet): §57 `material.stencil` on a frame that
      never clips is inert on WebGPU — GL-without-`{stencil:true}` parity, stated in
      source.
- [x] **Sprite §79 flag drop — DONE 2026-08-30.** `SpriteOptions` now
      _extends_ `RenderableOptions` and the constructor forwards the whole
      record to `super` (the Shape2D pattern). Restating a subset had dropped
      `castShadow`/`receiveShadow`/`frustumCulled`; a new drawable field
      cannot be dropped the same way again. Round-trip asserted in
      `scene-serializers.test.ts` and a constructor unit in `sprite.test.ts`.
- [x] **Scissor clipping (§67's first bullet, small)** — DONE 2026-09-06.
      `Renderable.scissor` / `RenderItem.scissor` is a drawing-buffer rectangle
      (bottom-left, +Y up). The backend intersects it with `view.rect` and
      restores the view scissor after the item. Default-off: a scene that
      never names one issues the same scissor calls it issued before. The
      batcher breaks a run where the rectangle changes.
- [x] **Flake to watch — DONE 2026-08-30:** `packages/render/tests/shape.test.ts`'s
      "widens to a 32-bit index buffer" now has a 20 s timeout so `--coverage`
      on a loaded box cannot flake the assertion.
- [x] **PH-21 — §39 step 9 occupiable (2026-08-21).** `PhysicsEventSystem` at
      `PRIORITY_EVENT_DISPATCH` + `PhysicsSystemOptions.dispatchEvents`; golden
      `event-dispatch-split.json`. Steps 7–8 closed as not splittable, documented in
      `physics-event-system.ts`.
- [x] **PH-20 — §33 rollback (2026-08-21).** `RollbackBuffer` + `RollbackTarget` in
      `@fourjs/diagnostics`; `tests/determinism/rollback.test.ts`.
- [x] **PH-22 residue (re-read 2026-08-21):** ~~`PH-22f` joint-anchor mutability~~
      **DONE 2026-09-06** (`Joint.setAnchors` is body-local; drained via
      `setJointAnchors` / Rapier `setAnchor1`/`setAnchor2`); ~~CCD/FABRIK/limits~~
      **DONE 2026-09-06** (`solveCCD` / `solveFABRIK` + joint limits + iteration
      budget); ~~path-planning adapters still want an RFC~~ **DONE 2026-09-11**
      (RFC 0007 accepted; waypoint A*, steering and trajectory conversion);
      ~~`PH-22l` `Clock`~~ **DONE 2026-09-06** (type alias for `TimeState`);
      ~~`PH-22n` remainder — §10's dropped-time warning is app-tier in
      `packages/fourjs`'s `Application`~~
      (**done 2026-08-30**: `Application.step` emits a `devWarnOnce` when
      `TimeState.droppedTime` is non-zero).
- [x] **Step-8 sensor bookkeeping example — DONE 2026-08-29.**
      `examples/physics-playground` runs PH-21's split
      (`dispatchEvents: false` + `PhysicsEventSystem` at 900) with a
      `ZoneTallySystem` at 800: §30 `overlapBox` re-measure per step, consumed
      by the step-9 listeners for the repaint; `data-tally*` mirrored beside
      `data-zone*` and gated by `tests/browser/sensor-tally.spec.ts` (±1
      agreement band — an exact contact boundary may legitimately disagree by
      one). +405 B gzip; existing playground specs untouched and green.
- [x] **R-8 DONE 2026-08-09** — §64 per-view render lists (`buildViewRenderList`, derive
      not rebuild), §87 frustum culling (`Frustum` in `@fourjs/math`,
      `computeWorldBoundingSphere`, default-on, fails towards drawing), §49
      `frustumCulled` (§79-serialized), and §66 key 4 (`sortRenderListByDepth`, opt-in
      verb). Budgets bumped 32.5/30/38 kB with A/B measurements. Residue: occlusion
      culling and a spatial index — neither blocks anything.
- [x] **R-8 follow-ups:** DONE 2026-09-06 — (a) `compareRenderItems` (key 3 beats
      key 4; transparent depth within the same pipeline/material);
      (b) structural `computeBounds` copied onto `RenderItem`;
      (c) excess-property cases already rewritten.
- [x] **PH-8 — §26/§27 force fields for rigid bodies.** Closed 2026-08-09: `ForceField` +
      `ForceFieldSystem` at §39's `PRIORITY_FORCES`, `PhysicsWorld.forEachActiveBody`,
      required per-field units, structural reuse of `@fourjs/particles`' §27 field set with
      no new §3.1 edge, new same-runtime golden
      `tests/determinism/golden/force-fields.json`.
- [x] **PH-12 — §8 space modes, physics tier.** Closed 2026-08-09: `SpaceMode` vocabulary
      in `@fourjs/core`, `RigidBody.space`, `PhysicsWorld.addBody` enforcing §8's sentence
      with two distinct refusals, §79 round trip.
- [x] **§8 node-level `NodeSpace` component (PH-12 remainder).** DONE 2026-09-06
      — class + `NODE_SPACE_SERIALIZER` + `registerSceneNodeTypes`. Presentation
      placement is still a render/UI consumer.
- [x] **§21 `"local-plane"` simulation frame (PH-12 remainder).** DONE 2026-09-06
      — `PhysicsWorldOptions.localPlane` (default XY); feed/publish map;
      golden `local-plane.json`.
- [x] **§27 field torque and field-driven waking (PH-8 remainders).** DONE
      2026-09-06: optional `ForceField.sampleTorque` (always N·m; linear
      `units` do not scale it, so `sample` stays one vector and a particle
      field stays assignable). Per-entry `wakesSleepingBodies` (default
      off) walks `forEachSleepingDynamicBody`; two entries that disagree
      do not share a visit — persistent gravity cannot defeat §32 because
      an explosion field is also registered. A zero sample still leaves
      the body asleep; `applyForce`/`applyTorque` do not wake (WP-5.2), so
      a non-zero waking contribution calls `RigidBody.wake()`.
- [x] **R-10 keys 3–4 DONE 2026-08-09 (key 3 shipped, key 4 staged on R-8)** —
      `groupRenderListByPipeline` puts §66's key 3 in a second verb, stably, with
      `RenderItem.materialId` as its material half; `buildRenderList` untouched and every
      existing scene byte-identical. Key 4 deferred on `R-8`'s per-view list with a dated
      argument (one list, many views ⇒ a depth key would be wrong, not merely
      disruptive).
- [x] **R-9 DONE 2026-08-09 (consecutive-run tier)** — §65 sprite and compatible-shape
      batching: `RenderBatcher` (`@fourjs/render`) + `createGlBatching()`
      (`@fourjs/render-webgl`), opt-in per renderer and 0 B in bundles that do not ask.
      Drawn through the existing unlit program (no new pipeline, no shader edit); pixel-
      identical on SwiftShader (0/76 800 differ, 13 draws → 3); 100 k sprites → 7 draws,
      50 k shapes → 4. Two §86 rows moved from feature-blocked to half-measured.
- [ ] Batching follow-ups (§65, after R-9's consecutive-run tier, 2026-08-09):
      ~~instanced meshes for the shaded pipelines (`R-22` — a baked batch has no normals)~~
      **DONE 2026-11-04 (wave 5)**: `RenderBatcher.nextInstanced` (25 floats per instance,
      model + normal matrix) draws lit/standard runs with one instanced call on WebGL
      (divisor-1 attributes 8–14, browser gate 10 draws → 2, 0 pixels differ) and WebGPU
      (step-mode-instance buffer, `|ins:y` pipeline key; no real-GPU pixel gate yet);
      ~~glyph batching once `R-30` → `R-28` land a `Text` node (its sprites over one atlas
      material batch as they are)~~ **DONE 2026-08-13 (R-28)** — and both the CHANGELOG and
      the code say so: _"consecutive labels sharing a material merge into one draw under
      §65 batching, which closes §65's glyph-batching strategy at the label level"_, and
      `four/src/text-node.ts:71` repeats it, adding that the residue is grouping labels
      that do NOT share a material — which is the atlas-grouping sub-part already listed
      separately below, not a second open claim; ~~texture-atlas _grouping_ of distinct textures (needs a
      packer)~~ **DONE 2026-11-04 (wave 11: opt-in `atlas: { pageSize, maxPages }` on the
      batcher — deterministic shelf packer over fixed pages with 1-texel edge-duplicated
      padding; consecutive items differing only by texture merge; browser gate 8 draws → 2,
      0 pixels differ; repeat/mirror wrap, mip chains and anisotropy refused)**; ~~a change-detecting batch cache so a still scene re-uploads nothing (§86's
      idle-scene row — today a batched run re-uploads every frame)~~ **DONE
      (already on the tree):** `RenderBatch.contentVersion` +
      `createGlBatching` `#canSkipUpload`;
      `webgl-renderer.test.ts` asserts a still scene issues **0**
      `bufferSubData` and a transform bump re-uploads. ~~WebGPU
      `WgpuBatching.draw` still `writeBuffer`s every frame~~ **DONE
      2026-09-10** (`#canSkipUpload` per slot; `contentVersion === 0`
      always uploads). ~~Making batching the
      default still needs A-4's build-time pipeline-selection seam (the opt-in
      seam already costs every bundle +0.17 kB).~~ **DECIDED 2026-11-04: stays
      opt-in** (+1.87-2.08 kB gzip per WebglRenderer bundle, particles-demo would
      bust its 46 kB budget; wins only on thousands of like unlit items; see
      `docs/benchmarks/batching-default-on.md`; R-22 instanced shaded and atlas
      grouping stay open). **CORRECTED 2026-09-16 — there is
      no such blocker.** A-4 shipped `__FOUR_DEV__`, a build *mode* flag and the only
      build-time define in the repository; `dev.ts`'s contract bars anything that
      changes a number the engine computes from riding it, and batching turns 13 draws
      into 3. (A-4's own remainder records step 3 WON'T-DO for that §33 reason.) This
      repository's pipeline selection is the **runtime** `register*Pipeline()` family,
      and `createGlBatching` is already that shape. Default-on is an owner decision
      about who pays the 0.75–1.9 kB pipeline law, not a blocked one.
- [x] **`buildRenderList` is now ~40% of a 100 000-sprite frame's preparation**
      DONE 2026-09-06 — homogeneous sort skip, sprite fast path, and
      `ALL_LAYERS` layer test. `benchmarks/results/render-batching.json`
      re-recorded (~10 ms list median at 100k sprites on this host vs ~34 ms
      prior baseline).
- [x] **R-36 DONE 2026-08-09 (helper tier)** — `Node.lookAt(target, up?)` +
      `Node.getWorldDirection(out)` over `Quaternion.setFromLookDirection`; −Z confirmed
      as every node's forward, world-space target with the parent rotation divided out,
      §85 refusals, `same-runtime` determinism. `getWorldDirection` hoisted off the two
      light classes; `Matrix4.decompose` now shares one Shepperd implementation (goldens
      bit-identical, `matrix4.ts` to 100%). 36 tests. **Rig half closed
      2026-08-09 / 2026-09-06** (orbit/follow/spring/look-at/trackball/fly/`CameraShake`).
- [x] **R-28 DONE 2026-08-13 (bitmap-label tier)** — the `Text` node in `four`
      (dependency matrix forbids `render`↔`text`), one geometry over one atlas material,
      one draw per label; §65 glyph batching closed by construction; §56 alignment on
      `layoutText` (cross-platform §33 tier, stated mechanically); §79 pair with loud
      atlas refusal; `castShadow` false-by-data on this class alone. §86's
      animated-glyph row now `half`-measured.
- [x] **R-30 advanced 2026-08-13 (sampler-state tier)** — `TextureSource.filter`/`wrap`
      through `Texture`/`MaterialTexture` to `TextureCache`; structural byte-identity;
      +0.11 kB per Texture-carrying bundle.
- [x] **R-30b advanced 2026-08-21 (mipmap + anisotropy tier)** — `TextureSource.mipmaps`
      / `.minFilter` / `.anisotropy`, applied by `TextureCache` at upload
      (`generateMipmap`, the min/mag split, a lazily negotiated
      `EXT_texture_filter_anisotropic`). `Texture.byteLength` bills the chain.
      Byte-identity structural, asserted as whole transcripts; new integration + browser
      gates. `@fourjs/assets` deliberately untouched — mipmap generation is an upload
      decision, and `new Texture({ ...asset, mipmaps: true })` already works. Budgets
      bumped 34.5/32/40.5 kB with A/B numbers.
- [ ] **R-30c — the rest of §77, scoped by why each is not ordinary work:**
      ~~`capabilities.maxAnisotropy` / texture-format report~~ **DONE 2026-09-06**
      (lazy after init; `textureFormats` already shipped). `TextureSource.dimension`
      refuses non-2d. ~~map roles~~ **DONE 2026-09-09** (`TextureMapRole`
      `"color"` | `"data"`; omitted role keeps R-15 `"linear"` so goldens
      do not move; `role: "color"` defaults omitted `colorSpace` to `"srgb"`;
      authored `colorSpace` always wins; backends still read `colorSpace`
      only). Still open: ~~cube/array/3D uploads~~ **DONE 2026-11-04 (wave 5:
      `TextureSource.dimension` `"cube"` / `"2d-array"` / `"3d"` + `depth` upload on both
      backends)**, ~~compressed containers~~ **DONE 2026-11-04 (wave 7: KTX2 parser +
      `createBoundedBasisTranscoder` over the raw codec ABI, closed `TextureFormat` set
      bc7 / etc2 / astc-4x4 with rgba8 fallback, uploads on both backends; glTF
      `KHR_texture_basisu` routing DONE 2026-11-04 (wave 11: `GltfLoaderOptions.basisTranscoder`
      + `supportedFormats`; fallback to `source`; `ignoredTextures` entry without one))**,
      ~~video/`ImageBitmap`, async upload~~ **DONE 2026-09-11** (host surface
      adapters + frame invalidation, explicit `prepareTexture` fences/queue completion).

      · **OVERLAP, closed 2026-09-09:** "A-19 remainder" described the SAME remaining
                work. A-19 is now marked merged; this is the surviving item. GlTF residue
                (morph / CUBICSPLINE / remaining texture slots) stays with those rows.

- [x] **Examples onto `Text` — DONE 2026-08-21**, extended to both flagships
      (layer assignment needs one node per label). Draw calls: first-2d 30 → 1,
      ui-demo 44 → 3, twin 159 → 59; bundles shrank; two ui-demo goldens
      regenerated deliberately (glyph pixels only, crisper).
- [x] **§44/§47 camera rigs DONE 2026-08-09 (R-36 rig half + PH-11)** — `OrbitRig`,
      `FollowRig` (follow target **and** spring arm, one class switched by `frame`,
      smoothed by `SpringDamper`), `LookAtConstraint` and `ConstraintSystem` at §39
      step 7 under §42's `"constraint"` authority — the first producing system that
      authority has ever had. A rig places, a constraint aims, both in one system
      because §42 gives a node one owner. Path animation and physics attachment close
      by composition (no class). §85 refusals at authoring, counted skips
      mid-simulation, §79 serializers registered in the same batch, new determinism
      golden. 0 B in five of six bundles, +2.8 kB in `motor-digital-twin`.
- [x] **§12 character controllers + first-person look (PH-11 residue).** DONE —
      `CharacterController` + `FirstPersonLook` in `@fourjs/motion` (2026-08-21),
      `SweptCharacterController` + `SweptCharacterSystem` in `@fourjs/physics`
      (PH-11b, same date), and `examples/character-controller` as the tenth
      browser-gate site (2026-08-29). First-person closed by composition
      (character yaw + child-eye pitch), not a new rig class. ~~PH-11c
      (kinematic→dynamic push) remains the only staged half~~ **PH-11c
      DONE 2026-09-06** (`pushMass` / reduced-mass impulse / wake).
- [x] **Staged rigs — trackball and fly DONE 2026-09-06.** `TrackballRig` verified
      in `@fourjs/scene` (`packages/scene/src/trackball.ts`,
      `packages/scene/tests/trackball.test.ts`, R-37 2026-08-21). Fly documented as
      a working application snippet in
      `docs/guides/cameras-and-coordinate-conversion.md` (no class — reuses
      `OrbitRig.orbit()` for yaw/pitch state).
- [x] **Staged rigs — shake/impulse (R-36/R-37 residue):** DONE 2026-09-06 —
      `CameraShake` additive offset over interpolated hash value-noise sampled
      at `simulationTime` (rate-independent). Seed is a salt, not a stream.
- [x] **Nothing exercises a rig against a live solver — DONE 2026-08-30.**
      `tests/integration/camera-rigs.test.ts` now chases a Rapier 3D dynamic
      body with `FollowRig` + `LookAtConstraint`; priority 600 then 700 is
      the observable, not an argument.
- [x] **§44/§47 camera rigs residue — trackball and fly DONE 2026-09-06.**
      Shipped: orbit, follow, spring arm, look-at, path-composed aim, physics
      attachment, first-person look (`OrbitRig`, `FollowRig` + `SpringDamper`,
      `LookAtConstraint` + `ConstraintSystem` at 700, Rapier chase in
      `camera-rigs.test.ts`, `FirstPersonLook` + `CharacterController`),
      `TrackballRig` (`@fourjs/scene`, R-37), fly (guide snippet in
      `docs/guides/cameras-and-coordinate-conversion.md`). Remaining:
      none — `CameraShake` **DONE 2026-09-06** (additive offset over
      interpolated hash value-noise at `simulationTime`).
- [x] **Examples onto `lookAt` — DONE 2026-08-21.** Camera and sun in
      `first-3d-scene`; the aim moved 2×10⁻⁴ rad, no golden at risk, thresholds
      held. Rigs declined on merit (nothing moves).
- [x] **Size budgets are thin after R-36 (measured A/B, 2026-08-09)** — DONE
      2026-09-06. #70 landed 38.5 / 37 / 45.5 kB on main; this branch re-measured
      after trails + contacts: first-3d 38.51 → **39 kB**, particles 37.11 →
      **37.5 kB**, ui-demo 45.55 → **46 kB**. Rationale in `tools/size-budgets.mjs`.
- [x] **R-16 DONE 2026-08-09 (solid-paint + full-stroke tier)** — `Paint`/`SolidPaint`,
      `ShapeFill`, `StrokeStyle` whole (alignment, caps, joins with miter-limit
      fallback, dashes with phase offset) over `expandStroke` in §52's tessellation
      module; `Line`/`Polyline`/`Arc` complete all fourteen §50 rows (twelve classes);
      fill+stroke travel as per-vertex colour — no `RenderItemKind`, no pipeline, no
      frame-path edit. **Group 5 (the 2D vector stack) is closed.**
- [x] **The shape paint pipeline — the §58 `Paint`-object tier DONE 2026-08-29**
      (`registerShapePaints()`: linear/radial gradients + image/render-target
      patterns lowered to `NodeMaterial` graphs; unregistered =
      skipped-not-approximated; golden `shape-paint-glsl.json`). What remains,
      each with a named owner: **conic** (waits solely on §60's angle operator —
      RFC 0001's one-row closed-union amendment); **§52's anti-alias fringe**
      (per-vertex coverage attribute no §57 pipeline reads). **`ShapeMaterial`'s
      fate is settled** — unshipped a third time, argument recorded in
      `shape.ts`'s header. New staged residue: values-as-uniforms lowering for
      animated gradient stops (noted in `shape-paint.ts`'s determinism section).
- [x] **R-23 follow-ups (solid-fill tier shipped 2026-08-09):** Boolean ops
      DONE 2026-09-06 (`booleanOp` / Path.union|intersect|subtract|xor).
      Residue: alpha masks, 3D clip planes, screen-space flattening tolerance.
- [x] **R-26 follow-ups (path-data tier shipped 2026-08-09):** SVG document
      tokenizer DONE 2026-09-06 (`parseSvgDocument`, no DOMParser; DOCTYPE
      refused). `formatSvgPathData({ precision })` opt-in; default bytes
      unchanged. Arc→arc seam residual remains.
- [x] **RFCs 0001–0003 drafted 2026-08-07** (R-14, A-3, PH-10/R-22) — all three
      **owner decision pending**; packets blocked on acceptance: - R-14 packet gate: byte-identical GL for node-material-free scenes (F13 method) + grep-proven bundle A/B; sequence R-12 (done) → R-14 → {R-1, R-6 widening,
      R-13} - PH-10/R-22 named owner question: bone-axis convention (RFC recommends imposing
      none; +Y for helpers only). Packet gates: `MorphWeights` is the sixth
      `static typeName` and fails the registry-completeness test until registered - Cross-RFC coordination: 0001 and 0003 both widen `RenderItemKind` — whichever
      packet lands first owns the `pipelineId` shape - New spec-revisit items: §57 `ShaderMaterial` row may become permanently
      unshipped (0001 Q1); §54 `morphTargetWeights` placement conflicts with §3.1
      (0003); §17's track-type promise in `track.ts:40-45` is wrong (binding forms,
      not `ValueKind`s)
- [x] **A-8/R-2/PH-19 CLOSED 2026-08-07** (one design, three filings): renderer +
      solver registries with explicit registration; `renderer: "auto"` /
      `solver: "auto"`; instance-naming apps keep tree-shaking (grep-proven)
- [x] **Auto-selection follow-ups CLOSED 2026-09-06:** ui-demo §86 budget is
      **45 kB** in `.size-limit.json` (the 30.74/31 kB note was stale after
      later bumps); `backend-selection.test.ts` now registers real
      `registerWebgpuRenderer()` for §62's WebGPU rung (fallback + preference
      over WebGL 2) — upper rungs no longer exercised only against doubles
- [x] **PH-9 CLOSED (state-machine tier) 2026-08-07:** `AnimationController` — seven
      of §18's nine features, typed predicates, own determinism golden, animation
      package still 100% coverage
- [x] **PH-9 follow-ups (staged 2026-08-07):** DONE 2026-09-06 — blend trees
      (1D/2D), `ValueAdapter.add` + `AnimationLayerStack`, controller clip
      events, `from: "*"`, `liveInterrupt` (one depth), `when` string sugar.
      Serialization and unbounded interrupt chains remain unshipped.
- [x] Spec-revisit note (2026-08-07) — **done, spec revision 1.8**: §18 + §97a rewritten
      to shipped; §100 triaged out (a requirements list, never a status claim)
- [x] **R-6 CLOSED (full-screen effect tier) 2026-08-07:** `EffectRenderPass` as a
      third graph pass kind; copy + colour grade; separate `renderEffect` verb keeps
      `render` byte-identical; ui-demo budget bumped 30 → 31 kB on a proven structural
      conflict (even a stubbed renderEffect exceeded by 99 B)
- [x] **R-6 follow-ups (§70 tier 2):** per-viewport effect rectangles DONE
      2026-09-06 (`EffectRenderPass.rect`). Tone mapping / sRGB encode / pass
      inspector / outlines remain.
- [x] **A-2/PH-13 CLOSED 2026-08-07** (one item, filed twice): §40 `UnitSystem` in
      `@fourjs/core` at the conversion/authoring tier the spec specifies; display-only
      rule enforced by an integration test that forbids any other package importing it
- [x] **§40 follow-ups:** `PhysicsWorldOptions.units` DONE 2026-09-06
      (`PhysicsWorldUnits` scale; omitted = identity). §79 header units and
      `parseAngle("90°")` locale/failure policy remain.
- [x] **R-5 CLOSED (linear-pass tier) 2026-08-07:** `RenderGraph` in `@fourjs/render` —
      passes over R-4's target seam, transcript-identical to hand-written calls,
      tree-shakes out of all bundles. **R-6 (§70 post-FX) now unblocked — effects are
      graph passes; do not build a parallel mechanism**
- [x] **R-5 follow-ups — `INVALID_RENDER_GRAPH` + prettier DONE 2026-08-30.**
      Added to §89's `FourErrorCode` union (spec revision 1.13) and
      `GRAPH_ERROR_CODE` switched; `errors.test.ts` exhaustiveness-checks the
      whole union. The two pre-existing prettier warnings
      (`packages/render/package.json`,
      `tests/integration/examples-build-coverage.test.ts`) formatted.
      ~~Remaining: adopt `tests/integration/helpers/recording-gl.ts` in
      `render-to-texture.test.ts`~~ **DONE** (the suite already imports
      `createRecordingGl` / `RecordingCanvas`; helper header still
      warns against rewriting a landed gate); §63's on-screen pass-output
      debug view waits on §70's full-screen blit.
- [x] **PH-5 CLOSED 2026-08-07:** `PhysicsWorld.addCollider`/`removeCollider` — one
      collider on a live body, handle/id/checksum position/joints/pose all surviving;
      mass proven both directions on authored- and derived-mass bodies; §34 needed
      nothing. PH-1's post-registration-collider refusal blocker lifted
- [x] **PH-1 CLOSED 2026-08-07** (stage 1 truth table 2026-08-06; stage 2 live writes
      2026-08-07): `SolverBodyTuningAccess` + step-top drain; mass/damping/gravity/CCD/
      collider material/filter live on Rapier; `PhysicsWorld.teleport` ships
- [x] **PH-1 follow-ups:** (c) live velocity writes DONE 2026-09-06 —
      `world.setLinearVelocity` / `setAngularVelocity` only when
      `transformAuthority === "physics"`. (a) `refreshCollider` still refuses a
      collider added after registration without PH-5's live add (PH-5 itself
      already shipped). (b) public-field accessors still deferred (serialization
      risk).
- [x] **A-1 DONE (measurable tier) 2026-08-07:** `app.stats` (`FrameStats`, §84's
      eleven counters; opt-in, default off; byte-identical GL + allocation-free when
      off). The A-6 `app.stats` slice is closed
- [x] **A-4 CLOSED (build-mode tier) 2026-08-07:** `DEV`/`devWarn*`/`devAssert` behind
      optional `__FOUR_DEV__` (dev-default, opt-out); §84 stats + §6a duplicate warn +
      §83 leak audit gated; eight example configs define it false; 0.46–0.52 kB gzip
      saved each (ui-demo 30.46/31); §33 allowlist enforced by an integration test.
      A-1 follow-up (d) closed; A-5's dev-flag dependency discharged
- [x] **A-4 remainder:** the `@fourjs/diagnostics` §85 validation catalogue (closure
      step 2); converting scattered scene/physics checks to `devAssert` (step 3);
      **CLOSED 2026-09-07. Step 2 is DONE; step 3 is WON'T-DO, for the same reason
      step 4 was reverted — and the item should have said so already.**
      · _Step 2 verified independently, not taken on report:_ `validation.ts` is 278
      lines / 18 exports, re-exported from `diagnostics/src/index.ts`, carries its own
      `tests/validation.test.ts`, and is consumed by `packages/fourjs`
      (`application.ts`, `diagnostics.ts`) — a catalogue nothing imported would not
      have counted.
      · _Step 3 cannot be done as written._ `devAssert` opens `if (!DEV) return`, so
      converting scene/physics checks means those packages import the build flag. They
      do not, and may not: **`GATED` in `dev-build-mode.test.ts` lists 26 files and NOT
      ONE is from `packages/scene` or `packages/physics`.** Verified by a second method
      — a grep for real `import { DEV | devAssert | devWarn }` statements across scene,
      physics, physics-rapier, physics-box2d, physics-soft and math returns **zero**
      (a first grep for the bare word matched only prose in `authority.ts`, which says
      _"not `DEV` / `devWarnOnce`"_). Suite green, 10/10.
      · _Where the work actually belongs:_ §33's envelope is the point, not an obstacle
      — a replay recorded in a dev build must reproduce bit-exactly in production, so a
      simulation package must behave identically either way. Checks that want DEV live
      in `@fourjs/diagnostics`, which is already GATED and already holds the catalogue.
      Scene/physics keep unconditional `console.warn` + WeakMap suppression, which is
      exactly what `warnAuthorityConflict` settled on when step 4 was reverted.
      ~~routing §42's authority-conflict warn through `devWarnOnce` (step 4 — scene
      package)~~ **REVERTED on `main` 2026-09-06** — `@fourjs/scene` cannot import
      `DEV` (§33 simulation envelope); `warnAuthorityConflict` stays
      `console.warn` + WeakMap once-per-pair suppress;
      define (0.75 kB); remaining §83 warnings: ~~disposed-in-use~~ **DONE 2026-09-06**
      (`warnDisposedInUse` in render backends); duplicate asset loads **DONE**;
      ~~detached-node listeners~~ **DONE 2026-09-06** (`Node.#detach` →
      `devWarnOnce`); ~~stale physics handles~~ **DONE 2026-09-06**
      (`rejectStalePhysicsHandle`); ~~per-frame allocations~~ **DONE 2026-09-06**
      (`auditFrameAllocations`); ~~leaked resources / FinalizationRegistry~~
      **DONE 2026-09-06** (`trackDisposable` in `@fourjs/core`; Texture /
      CanvasTexture / RenderTarget / BufferGeometry / Material constructors
      register; `dispose()` unregisters; `auditFinalizedLeaks` stays opt-in)
- [x] **§118 flagship DONE 2026-08-07** (A-21's second half):
      `flagship/one-scene-everything-moves` — §118's full list in one scene, 6
      measuring browser tests (49 total), first user of the §62/§37 registries and
      the §113 overlay streams. Remaining under A-21/S-8: the three §93 stand-in
      scenes (owner retire-or-write decision) and §119's motor-digital-twin
- [x] **Flagship follow-up (b) — DONE 2026-08-30.** `examples-build-coverage`
      captures nested paths (`flagship/one-scene-everything-moves`,
      `flagship/motor-digital-twin`); the original `[a-z0-9-]+` capture
      collapsed both to `"flagship"`. Remaining: (a) per-dimension Rapier
      registration; (c) `collectBodyOrigins` default cross size (flagship
      passes `size: 0.55` because the 0.1 default is shorter than the
      meshes). ~~(d) §46 layers for the panel viewport~~ **DONE**
      (`applyLayers(uiRoot, UI_LAYER)` in the one-scene flagship).
- [x] **A-5 partial DONE 2026-08-07 (accounting tier):** byte + live-instance
      accounting on BufferGeometry/Texture/RenderTarget; §84's two memory counters
      live. A-1 follow-up (b) closed
- [x] **A-5 remainder (dev-warning tier, folded into A-4):** **CLOSED 2026-09-09 —
      opt-in IS the design.** `leak-registry.ts` already records why: FinalizationRegistry
      callbacks run on an unspecified turn, so warning from inside one would make tests
      racy and interleave `[fourJS]` lines with whatever the host was doing. The
      callback only enqueues; `auditFinalizedLeaks` is the call that prints — the same
      shape as `auditResourceLeaks` / `auditFrameAllocations`. Application.dispose does
      not call it, and should not: finalization is nondeterministic, so a shutdown
      audit would miss live leaks and spuriously report ones GC happened to flush.
      The six §83 warnings: leaked resources: **opt-in audit, by design**
      (`trackDisposable` wired at construction; consumer calls `auditFinalizedLeaks`).
      ~~disposed-in-use~~ **DONE 2026-09-06** (`warnDisposedInUse` in
      WebGL/WebGPU backends), ~~duplicate asset loads~~ **DONE 2026-09-06**
      (`AssetManager.load` of a settled slot → `devWarnOnce`), ~~detached-node
      listeners~~ **DONE 2026-09-06** (`Node.#detach`), ~~stale physics handles~~
      **DONE 2026-09-06** (`rejectStalePhysicsHandle` in Rapier + fake adapters),
      ~~per-frame allocations~~ **DONE 2026-09-06** (`auditFrameAllocations`);
      ~~creation-site capture and FinalizationRegistry leak detection~~
      **DONE 2026-09-06** (core tracker, `if (DEV)` at the resource-memory
      helpers so production DCE drops the registry from Texture-carrying
      bundles)
- [x] **A-5 follow-ups:** ~~AssetManager duplicate-load warning~~ **DONE 2026-09-06**;
      ~~materials + solver handles unaccounted~~ **DONE 2026-09-06**
      (`liveMaterialCount`, `liveSolver{Body,Collider,Joint,Handle}Count`,
      `readLiveResourceCounts`);
      ~~`RenderTarget.byteLength` hardcodes DEPTH_COMPONENT16 (2 B/texel) — must move
      with §67's DEPTH24_STENCIL8 and float formats~~ **DONE 2026-09-06**
- [x] **A-1 follow-ups:** ~~(a) `physicsStepTime`/`contacts`/`activeBodies` wiring
      belongs to the packet that gives `Application` a physics world (A-6)~~ **DONE**;
      ~~(c) `gpuFrameTime` waits on timestamp queries~~ **DONE 2026-09-06**
      (`Renderer.lastGpuFrameTimeSeconds`; WebGL `EXT_disjoint_timer_query_webgl2`,
      WebGPU `timestamp-query` ping-pong; Application copies a finite number).
      Reading the getter arms measurement so landed transcripts stay identical.
      ~~Still open: (d) **A-4's `__FOUR_DEV__` define should drop the §84 path from production
      bundles** — ui-demo headroom is still thin~~ **DONE — verified 2026-09-07 on the REAL
      bundle, not the synthetic test entry.** `examples/ui-demo/dist` rebuilt from source
      contains **zero** occurrences of `cpuFrameTime`, `textureMemory` and `__FOUR_DEV__`;
      `tests/integration/dev-build-mode.test.ts` proves the same through a real Vite build
      with `stats: true` explicitly requested (10/10 green). The trailing "headroom is
      still thin" is a standing observation (48.47 kB against a 49.5 kB budget), not an
      unmet ask — and it is tracked by the size-budget row closed 2026-09-07.
      (e) `WorldTransformStats` (visited/recomputed) is computed every frame and unexposed
      — **deliberately, §84 does not name it**, so it is a stated non-goal rather than
      pending work. With (a), (c) and (d) done and (e) a non-goal, this item is CLOSED.

- [x] **A-12 cheap tier DONE 2026-08-07:** `Toggle`, `Checkbox`, `RadioButton`,
      `Slider`, `ProgressIndicator`, `ImageWidget` — nine of §73's sixteen now ship.
      Follow-ups now recorded per blocker: menu/tooltip need a widget-reachable §9
      update hook; list/virtual list/scroll view need §74 overflow + §67 clipping; text
      input needs §56 (S-6); embedded viewport needs §48; slider drag-past-the-track
      needs §71's analytic drag plane
- [x] **R-4 DONE 2026-08-07:** `RenderTarget` (@fourjs/render) + `RenderTargetCache`
      (@fourjs/render-webgl), `Renderer.render(..., target?)`; render-to-texture through
      the untouched `MaterialTexture` seam; no-target frames issue zero framebuffer
      calls (byte-identical 449-call proof). **R-5 (§63 graph) and R-6 (§70 post-FX)
      now unblocked.** Follow-ups: `Viewport.renderTarget` (needs @fourjs/scene),
      `readPixels` + `Rectangle2` in @fourjs/math (§92 first consumer), stencil (R-7),
      MRT/multisample/float formats, samplable depth (§69)

### Gap-closure wave 2 (2026-08-07) — in progress

- [x] **A-23 DONE 2026-08-07** (§96): asset `maximumBytes`/`timeoutSeconds`,
      `decodeSceneDocument`/`decodeReplayRecording` over `parseUntrustedJson`
      (text-length + iterative depth limits), `UNTRUSTED_INPUT_REJECTED`, the
      security guide, and the CSP grep test
- [x] **A-18 abort half DONE 2026-08-09** (§76): `load(url, loader, { signal })` over a
      structural `AbortSignalLike`, refcounted (last waiter's abort abandons the load),
      `AssetManagerOptions.abortController` + `canAbortTransport` for transport-level
      abort, which the §96 deadline now uses too. The generic `FetchLike<TSignal>`
      design recorded on 2026-08-07 was built as recorded; the variance trap it did not
      foresee (a `TSignal` field breaks `AssetManager<AbortSignal>` → `AssetManager`) is
      solved by erasing the parameter at the constructor, and both properties are
      compile-time assertions in `tests/integration/asset-abort.test.ts`
- [x] **A-18 remainder:** DONE 2026-09-06 — `onProgress`, `stream()`,
      `loadWithDependencies` / `loadGraph`, injected `workerFactory` decode,
      injected `watch`. Content hashing already shipped 2026-08-21.
- [x] **A-16 remainder (manifest half):** DONE 2026-09-06 —
      `preloadManifestIntoCatalog` in `@fourjs/four` walks a manifest, loads each
      key, and returns `resourceCatalog(...)`. `get(key)` stays synchronous.
      `tests/integration/texture-manifest.test.ts` uses the helper; the
      hand-rolled walk remains as a lower-level proof.
- [x] **A-19 remainder:** **MERGED 2026-09-09 into R-30c** (one body of work, two
      checkboxes). Surviving item is R-30c. Original text: renderer-side §77 only (`R-30b`: cube/array/3D,
      compressed containers, video). §78 glTF/GLB shipped 2026-08-29 at the
      glTF 2.0-core tier; its staged residue lives with other rows: morph
      targets wait on the GPU morph path (RFC 0003 staging), CUBICSPLINE waits
      on a squad/tangent decision in `@fourjs/animation`, and the four
      unsampleable material texture slots (`ignoredTextures`) wait on the
      multi-texture-unit widening `gl-program.ts` records (R-13 follow-up) —
      metallic-roughness landed 2026-09-06; normal/occlusion/emissive remain.
      The loader parses them already and widens without a format change.
- [ ] **§96 residue:** image heap enforcement **implemented 2026-09-12** via
      `createBoundedPngDecoder` and strict image/texture/glTF `maximumWorkingBytes`.
      Native browser decoders cannot be capped and are refused in strict mode;
      JPEG shipped 2026-10-05; ~~WebP/AVIF bounded decoders~~ **DONE 2026-11-04**
      (`createBoundedWebpDecoder`/`createBoundedAvifDecoder` over a raw codec ABI
      the application supplies; no dependency, no pin). Texture decoding and raw gzip
      output also have absolute decoded-size and expansion-ratio limits, and
      shader/plugin trust boundaries remain implemented. ~~Separate Draco/Basis
      work exists in local roadmap commit `b1240b4` but is not on this branch~~ Basis
      **DONE 2026-11-04** (wave 7: bounded KTX2/Basis transcoder, §96 budget and
      poisoning rules in the security guide); Draco **DONE 2026-11-04** (wave 11:
      `createBoundedDracoDecoder` over the raw codec ABI, `GltfLoaderOptions.dracoDecoder`
      routes `KHR_draco_mesh_compression`, `extensionsRequired` rules, 16 malformed-output
      refusals each poisoning the instance). The aggregate row stays open only for what
      cannot be bounded from here: Process RSS, native platform heaps, and
      host gzip internals remain outside the PNG linear-heap guarantee; see the
      security guide.
- [x] **Regenerate `docs/Architecture/` graph artifacts** (`pnpm graph`) — dependency
      graph + export surfaces are stale for the wave-2 exports (new input/ui/geometry/
      materials/assets/core/serialization/diagnostics surface)

- [x] **R-19 + R-20 DONE 2026-08-07** (render-tier keystones): `BufferGeometry.uvs`/
      `.colors`, `UnlitMaterial.map`/`.vertexColors`, `LitMaterial.map`, nine 3D
      primitives. **R-35 is now unblocked** (data path + vertexColors exist; what's left
      is wiring `DebugDrawBuffer`'s 7-float layout into a `BufferGeometry` — a
      `@fourjs/diagnostics` packet). R-9/R-13/R-22/R-30/R-32 lose their R-19 dependency
- [x] **R-19/R-20 follow-ups:** DONE 2026-09-09. §52 already capped concave
      extrudes (`tessellation.ts` + `extrudeGeometry`); holes live on
      `polygonGeometry2D`. §55 atlas packet: sprites author `geometry.uvs`
      from `Sprite.frame` and both backends sample that stream — `uniform vec4
  quad` / `SPRITE_QUAD_OFFSET` are gone. Frame writes rewrite eight floats
      in place and bump geometry version (animation clips re-upload the uv
      buffer, not the texture). AUDIT-120 "basic 3D meshes" honesty pass
      2026-09-07.
- [x] **Flaky gate (pre-existing, confirmed at baseline 2026-08-07):**
      DONE 2026-09-06 — RECOVER / ANIMATED / RAGDOLL now watch `data-chain-y`
      until span/floor; smoothness samples on virtual-frame parity. The
      original RECOVER isolation flake was the same sampling strategy.

      **Widened 2026-09-06: it is the file's sampling strategy, not one test.** A CI run
              failed two *different* tests in the same file — "ANIMATED" (`:836`) and "RAGDOLL"
              (`:907`) — and both failed on **sample counts**, not on physics:

              | assertion | expected | got |
              | --- | --- | --- |
              | `bandDeltas.length` | `>= 8` | 7 |
              | `samples.length` | `> 10` | 8 |

              The run was simply slower: **101 passed in 8.1 min**, against **103 passed in
              6.8 min** on the last green run — the same suite, 19% slower, on a different
              runner. A test that samples over wall-clock and then asserts it collected enough
              samples is asserting the runner's throughput, which is not what §110 is about.
              The fix is to make the sampling bounded by *simulation* progress rather than
              elapsed real time, or to sample until the count is met with a generous deadline —
              not to widen the threshold, which would just move the cliff.

- [x] **A-26 DONE 2026-08-07.** `docs/COMPATIBILITY.md` (§90's five tables) +
      `tools/generate-compatibility.mjs` (solver-adapter block generated from live
      capability declarations; `--check` detects drift)
- [x] **A-26 follow-up done 2026-08-07:** `check-compat` root script + ci.yml step wired
      once A-25's agent freed those files; `tools/README.md` documents the three new tools
- [x] **A-26 follow-up:** extend the generated block to renderer backends once
      `RendererCapabilities` grows past 2 fields — DONE 2026-09-06. Live table
      from constructed `NullRenderer` / `WebglRenderer` / `WebgpuRenderer`
      (pre-`initialize`; device-derived floors captioned). `--check` covers both
      blocks.
- [x] **A-25 machinery DONE 2026-08-07** (publish itself stays owner-gated): Changesets
      config, `apply-publish-names.mjs` (+tests; rewrites emitted code, not just
      manifests), `release.yml` reusing ci.yml via `workflow_call`, `docs.yml` Pages
      deploy, honest `website/`
- [x] **A-25 owner decisions before first publish:** (1) DONE 2026-09-06 —
      publish the reserved stubs as real 0.x packages (umbrella keeps the
      deps). (2) `NPM_TOKEN` remains an owner secret. (3) Pages already
      enabled.
- [x] **A-25 remainder:** guides hosted on Pages 2026-09-06
      (`tools/render-guides.mjs` → `/guides/`). Demos section on
      `website/index.html`. `NPM_TOKEN` still owner-gated.
- [x] **Closure-diff review findings — 24 of 25 fixed 2026-08-07** (adversarial pass over
      commits 93cda8d, ab13840, fe8eb6f, c843e2d, b48f053): KinematicController
      serializer + mechanical registry-completeness test, physics teardown O(N·M) →
      one destroyBody + per-body collider ids, keyboard wrap:false trap, Button
      preventDefault-only-when-consumed, pointer re-entrancy, KeyboardInput dispose
      guard, resolution validation, reserveNodeId saturation, loud inertiaTensor
      refusal, fabricated-§61-quote and lifecycle-count doc corrections, plus the
      simplification set (#massAuthored, no-op warn guards, scratch allocation,
      capture-key type pairing)
- [x] **Review findings — ALL 25 closed 2026-08-07:** the render-tier set landed
      (per-renderer `glState` + try/finally, validated `opacity`/`blendMode` accessors,
      restoreGlState coherence, dead-fallback cleanup) and F7 landed
      (`LATEST_REPLAY_FORMAT_VERSION`/`MINIMUM_REPLAY_FORMAT_VERSION` with the old name
      as a deprecated alias; document bytes proven unchanged)

- [x] **A-10 DONE 2026-08-07.** `@fourjs/input` gains `KeyboardInput` over a duck-typed
      `KeySurface`, `SceneKeyEvent` with `preventDefault()`, `dispatchKeyEvent`, and the
      shared three-phase `propagation.ts`. Remaining input sources (wheel, gamepad, XR)
      plus `keypress` and focus/blur-as-input-events are recorded in
      `packages/input/README.md`, not here
- [x] **A-13 PARTIAL** — DONE 2026-09-06 — `installAccessibilityMirror` (opt-in,
      duck-typed `DocumentLike`): role/label/disabled/valuenow, high contrast,
      fontScale, reducedMotion option. Keyboard traversal already shipped.

### Gap-closure wave 1 (2026-08-06) — follow-ups left open

Closed this wave, with tests: `A-7` (`Application.resize`), `A-9` (`PointerInput` dead-pointer
leak + `pointercancel`), `A-15` (unregistered components no longer dropped on save), `A-17`
(restored ids reserve against the counter; duplicate-id refusal), `A-14`/`PH-17` **partially**
(`MOTION_COMPONENT_SERIALIZER`, `registerSceneNodeTypes()`/`registerUISerializers()`), `PH-6`
(§34 `worldConfiguration`). What they left behind:

- [x] **PH-17 remainder — done 2026-08-06.** `@fourjs/physics` exports
      `RIGID_BODY_SERIALIZER` / `COLLIDER_SERIALIZER` (plus `serializeCollisionShape` /
      `deserializeCollisionShape` and the three document types), typed against the
      `ComponentSerializerShape` `@fourjs/motion` declares — imported over the existing
      `physics → motion` edge, so there is one transcription in the repo and no new §3.1
      edge. Registered by the umbrella's new `registerPhysicsSerializers()`, which
      `registerSceneNodeTypes()` calls; a physics scene now saves with no
      `{ unknownComponents: "skip" }`. `tests/integration/helpers/roundtrip-scenarios.ts`
      lost its WP-11.5 duplicates and calls the shipped registration, and
      `scene-roundtrip.test.ts` proves a contact-free save reloads bit-identically through
      `registerSceneNodeTypes()` alone. **One behaviour changed:** §25's friction /
      restitution / density are written **as authored** rather than as the effective values
      the reference wrote, so the fallback chain re-resolves on load instead of pinning
      today's defaults into every document (a `PhysicsMaterial` round-trips by value, not
      by identity — resource-keyed sharing is a §79 resource concern)
- [x] **PH-17 doc follow-up — done by 2026-08-07:** the serializer references in
      `docs/Architecture/API.md` and `docs/guides/digital-twin.md` were updated in an
      earlier pass; the gap-doc banner was fixed by the 2026-08-07 branch merge; API.md's
      adjacent stale "silently unsaved" claim corrected 2026-08-07 (A-15 made it throw)
- [x] **A-9 remainder DONE 2026-08-09:** `pointerType` runs end to end — platform
      `string` in, `PointerDeviceType` (`"mouse" | "pen" | "touch"`) on every
      `ScenePointerEvent`, unknown values reported as absent rather than refused. A
      mouse now keeps its hover across its own release (a `@fourjs/ui` button no longer
      un-highlights when clicked — `tests/integration/pointer-type.test.ts`);
      `pointercancel`, pen, and device-less sources keep the old teardown. Bounded:
      10 000 mouse clicks leave `trackedPointerCount` at 1
- [x] **A-16 remainder — done 2026-08-07:** `Renderable`, `Sprite`, both cameras and
      `DirectionalLight` have §79 node-type pairs (`registerRenderSerializers`, chained
      by `composeSceneNodeTypes`). Geometry/material are **references** resolved through
      the injected `SceneResourceCatalog` seam; §79's manifest (key → URL + content
      hash) remains staged behind A-18 content hashing. The §80 `.four` binary
      package and the manifest document closed 2026-12-04 (#1407a layout,
      #1407b writer, #1407c reader: `FOUR_BINARY_STATUS` writes `1` / reads `1`).
- [x] **A-6 remainder — re-read 2026-08-30.** `app.assets`, `app.stats`
      (`FrameStats`; this is §45's diagnostics surface), `app.physics`,
      `autoResize`, and `reducedMotion` all shipped. `app.input` is
      **refused by design** (`application.ts` header: §45 names "input
      routing" in prose, lists no input option, and `@fourjs/input` has two
      coequal subsystems — electing one to _be_ `app.input` would invent
      an API).

### Backlog additions (doc-truth sweep, 2026-08-05)

- [x] **The §93/§118–119 examples — truth as of 2026-08-30.** Ten runnable
      `examples/**/main.ts`: both flagships, `first-2d-scene`, `first-3d-scene`,
      `physics-playground`, `blending`, `particles-demo`, `ui-demo`,
      `mechanism`, `character-controller`. Remaining: owner retire-or-write
      on the three unused §93 directory names (`first-animated-scene`,
      `first-physics-scene`, `mixed-scene`) whose content lives in stand-ins.
- [x] **§65 sprite/glyph batching — opt-in shipped 2026-08-09 (R-9).**
      `renderer.batching = createGlBatching()`; default remains one draw per
      sprite (`docs/AUDIT-120.md` sprites row). Glyphs batch as consecutive
      same-material `Text` (R-28). Residue: grouping labels that do not share
      a material (atlas grouping, R-9's own remainder).
- [x] Extend `tools/check-docs.mjs` as new mechanically-checkable claims appear
      — DONE 2026-09-06: pins 24 packages, `tests/README.md` suite counts,
      and the AUDIT-120 43-item census. Further claims still welcome if they
      stay decidable by reading files.

### Backlog additions (Phase 10, 2026-08-02)

- [x] Debug overlay render wiring — **done 2026-08-07** (R-35 closed:
      `debugDrawStreams`/`applyDebugDrawStreams` + R-19's vertex colors; one draw call,
      demonstrated in `tests/integration/debug-overlay-render.test.ts`)

### Backlog additions (Phase 9, 2026-08-02)

- [x] §27 field batching (each polymorphic sample() costs ~5.3 ms/100k — a batch API
      is the scoped fix; benchmark attribution in benchmarks/results/) —
      DONE 2026-09-06: `ForceField.sampleAll` + `ForceFieldSystem` uses it when present.
- [x] Particle trails (position-history ring buffer + ribbon path), multi-stop ramps
      — CPU DONE 2026-09-06; R-32 appearance + GPU radial field +
      `collisions: "depth-buffer"` ground-rest stub DONE 2026-09-06. True
      depth-texture collide-and-kill and GPU snapshots remain.
- [x] spatial-hash neighbors — DONE 2026-09-06 (`SpatialHash` in `@fourjs/motion`, WP-8.2)

### Backlog additions (Phase 8, 2026-08-02)

- [x] Fold steering's private interceptTime into prediction's export (dated note in
      steering.ts) — **interceptTime fold DONE 2026-09-06**; ~~spatial-hash neighbors~~
      **DONE 2026-09-06**; ~~spherical wander~~ **DONE 2026-09-06**;
      ~~CCD/FABRIK~~ **DONE 2026-09-06**; ~~path-planning adapters (RFC)~~
      **Accepted; first packet implemented 2026-09-11** (`docs/rfcs/0007-path-planning-adapters.md`);
      robotic joint commands utility (MAY declined — see prediction.ts staging note)
- [x] §111 namespace note — **already satisfied by spec revision 1.7** (§111 cites
      `Four.motion.PIDController` via §97a); this entry was the stale artifact

### Backlog additions (Phase 7, 2026-08-02)

- [x] Rotational root motion (staged 2026-08-02 — quaternion track throws)
      — DONE 2026-09-06: a quaternion `rootMotion` track differences
      `conjugate(previous) * sampled` and multiplies onto
      `transform.rotation`. Loops compose the same way translation adds.
- [x] PoseTarget scale channel (P7-1 MVP cut — needs a decision on what scale blends
      against; solver bodies have no scale) — DONE 2026-09-06: physical side
      is identity `(1, 1, 1)`. `copyFrom` copies scale; §79 omits identity.
- [x] Capability-table note: Rapier derives kinematic velocity itself, so
      inheritVelocityFrom is nearly a no-op there — DONE 2026-09-06, documented
      in `docs/COMPATIBILITY.md` deviations. Other solvers still get a column
      when they land.

### Backlog additions (Phase 6 exit, 2026-08-02)

- [x] §28 motor cap: DONE 2026-09-06 — Rapier force-based gain named in
      `docs/COMPATIBILITY.md`; Box2D column when a capping adapter arrives.

### Backlog additions (Phase 5, 2026-08-01)

- [x] **Replace the transcribed Rapier type subset in `physics-rapier/src/init.ts`**
      DONE 2026-09-06 — package tsconfig uses `moduleResolution: bundler`;
      init re-exports upstream `@dimforge/rapier*` types instead of the
      ~1200-line transcription.
- [x] §24 remaining shapes (polyline/chain/cylinder/cone/convex hull/trimesh/
      heightfield/compound) — staged out by P5-6, widen in a later packet
      — **STALE DUPLICATE, closed 2026-09-07.** Line 115 already recorded this DONE
      (PH-22a, 2026-08-02) and the 2026-08-05 sweep that "retired stale §24/§12 entries"
      missed this copy, so the row has read open for a month over shipped work. Verified
      rather than taken on the earlier line's word: all eight are defined in
      `packages/physics/src/shapes.ts` and wired into BOTH Rapier converters
      (`conversions3d.ts`, `conversions2d.ts`) — a type alone would not have counted.
      `compound` is not a shape tag: it is multiple colliders by design.
- [x] Document SolverBodyAccess in the §90/§102 compatibility material — DONE
      2026-09-06 for Rapier (required engine surface beyond §37). Other
      adapters still get a column when they land.

### Chores (Phase 4 exit-verifier notes, 2026-08-01)

- [x] Coverage thresholds are package-level; consider per-file granularity so a weak file
      can't hide behind a strong package average — DONE 2026-09-06: 80%
      lines/functions/statements per file via `tools/per-file-coverage-floor.cjs`;
      package gate stays ≥95%. Weakest real file is `physics-rapier/src/init.ts`
      at 86.95%. Branches stay package-only (`alloc-counter.ts` is 75% on the
      wrap).
- [x] Unlit alpha blending — verified on WebGL 2 and WebGPU on 2026-11-29.
      Opaque unlit meshes write their authored alpha. Set `transparent: true`
      to composite their colour over earlier draws using the material blend mode.

### Backlog additions (Phase 3 exit findings)

- [x] §45 renderer-string ("auto") selection — **done 2026-08-07** (A-8/R-2/PH-19
      closure; the 2026-08-01 instance-injection deferral is retired, not reversed)

### Flaky gate, caught 2026-09-20 - `smoothness.spec.ts` §106 mid-step frames

### Cycle 9 residue (2026-09-19) — filed out of the dogfooding narrative so they are actionable

Each of these was measured during dogfood cycle 9 and then judged **not** a defect, or left
as a decision. They are filed here because a finding that lives only inside a cycle write-up
gets read as history and never actioned. None is urgent; none blocks anything.

- [x] **The §83 allocation warning names the wrong culprit.** ~~The engine's first word to a
      consumer is a warning about itself.~~ **The filing above was WRONG and cycle 10C
      disproved it — corrected here rather than quietly deleted, because the wrong version
      was pushed to this repo on 2026-09-19 and someone may have read it.** What the
      original filing claimed: that `§83: 4 math object(s) were constructed during
      "Application.step" (threshold 0)` fires by default against the engine's own step.
      Both halves are false.
      **Measured (cycle 10C, Node and Chrome, consumer seat):** it fires only when
      `DEV && stats === true && the step allocated > 0`, and `stats` is **off by default** —
      a headless app with a scene, a camera and a registered system allocates **0** math
      objects per step and prints **nothing** over 120 steps. Adding four `new Vector3(…)`
      to the consumer's *own* `fixedUpdate` reproduces the exact string. Control both ways:
      alloc-0 silent, alloc-1 and alloc-4 warn.
      **So the real defect is narrower and more interesting: the label misattributes.**
      `"Application.step"` is the measurement *window* — the math package's process-wide
      construction count sampled around the step — not the culprit. The engine reports the
      **consumer's** allocation under the engine's own label, which is exactly how cycle 9C
      came to believe the engine was warning about itself. Fires once per process
      (`devWarnOnce` keyed on the label); `resetDevWarnings()` re-arms it; there is no
      threshold knob, because `Application` passes only a label
      (`packages/fourjs/src/application.ts:1819-1821`).
      **CLOSED 2026-10-05.** `packages/diagnostics/src/allocation-audit.ts:111-117` already
      splits window vs process-wide count (`"…while "${label}" was running… is the
      measurement window, not necessarily the allocator"`). Regression in
      `allocation-audit.test.ts`. `docs/guides/development-warnings.md` now teaches the
      family. The sibling `warnPerFrameAllocations` in `dev-warnings.ts` still says
      "during"; `Application.step` does not call it.

- [x] **`AUTO_RENDERER_ORDER` carries two rungs no fourJS package can fill.**
      **DECIDED 2026-09-20 — KEEP the rungs, and the doc comment now says why.**
      They are not decoration: they are the published contract a consumer-authored
      backend registers into, and cycle 9A proved that path end to end
      (`registerRenderer({ backend: "canvas2d", … })` from application code, then
      `resolveRenderer("auto")` selecting it exactly as it would a first-party
      backend — 35,851 lit pixels against a 0-pixel control, and an SVG sibling at
      83 elements against a 1-element control). Dropping them would break a working
      extension point to tidy a cosmetic gap, and a stub package shipping later
      fills its own rung with no change to the registry. The reasoning and a pointer
      to `docs/guides/custom-renderer-backends.md` are in the `AUTO_RENDERER_ORDER`
      doc comment, which is where the reader who wonders meets it.
      `renderer-registry.ts:112` lists `webgpu`, `webgl2`, `canvas2d`, `svg`; the last two
      are reserved stubs (§102), so `resolveRenderer("auto")` can only reach them if an
      **application** registers its own backend — which cycle 9A proved works. Decision:
      keep the rungs as the published contract for consumer-authored backends (and say so
      in the doc comment), or drop them until the packages ship. Either is defensible; the
      current state teaches neither.

- [x] **The unregistered-backend error always names `registerWebglRenderer()`.** Asking for
      `"canvas2d"` with nothing registered yields *"…no backend is registered (§62). Call
      e.g. registerWebglRenderer() from the render-webgl package first, or pass a Renderer
      instance (§45)."* The advice is real and the second half is always right, but the
      named call is wrong for three of the four backends. Cheap fix if the registry knows
      which backend was asked for; skipped in cycle 9A because the honest per-backend
      message ("that package is a stub") belongs in the README, where it now is.
      **CLOSED 2026-10-05 — already in source when this row was still `[ ]`.**
      `registrationAdvice` in `packages/render/src/renderer-registry.ts:355` names
      `registerWebgpuRenderer()` / `registerWebglRenderer()` per backend; `canvas2d`/`svg`
      say they are reserved stubs with no registrar. Tests in
      `renderer-registry.test.ts` 434–508. `"auto"` still names the WebGL registrar by
      design.

- [x] **`packages/physics/src/world.ts:374` reads as though Box2D ships.** "every solver
      Rapier and Box2D ship — wasm images included" is hypothetical prose about what the
      physics package would import, but a reader checking whether Box2D is available finds
      this line first. One sentence; not wrong, just easy to misread against
      `COMPATIBILITY.md`'s accurate "reserved stub" rows.
      **CLOSED 2026-10-05 — already in source.** `world.ts:367-380` now says the wasm-import
      cost is what the registry avoids, then: only `@fourjs/physics-rapier` ships;
      `physics-box2d` and `physics-soft` are reserved stubs, as `COMPATIBILITY.md` records.

- [x] **Guide coverage is absent for five surfaces that have shipped code.** Measured
      2026-09-19 across `docs/guides/`: `render-svg`, `physics-box2d` and `physics-soft`
      have **zero** guide files; the geometry generators and the §83/§85 warning family have
      none either (cycle 8 found the same for `KeyboardState`, `SteeringAgent`, `Scheduler`,
      `SpatialHash`, `solveTwoBoneIK`). Consistent with cycle 8's judgement this is a
      **coverage gap, not a defect** — package READMEs and TypeDoc cover the symbols and no
      guide teaches a wrong call. Filed so the gap is counted rather than re-discovered each
      cycle. The sharpest single omission: there is no "write a renderer backend" guide,
      although `custom-solver-adapters.md` is exactly that guide for the solver seam, and
      cycle 9A proved the renderer seam supports one.
      **Partly closed 2026-09-20.** `docs/guides/custom-renderer-backends.md` now exists — the
      renderer seam's counterpart to `custom-solver-adapters.md`, carrying cycle 9A's measured
      numbers and the three-line swap. The rest of the gap is now **counted rather than
      re-measured**: `docs/guides/README.md` gained a *Guide coverage, counted* table listing
      each uncovered surface with the `grep -rl` that produced it.
      **One correction to the filing above, from re-measuring it:** "zero `docs/guides/` files"
      is too strong. Measured 2026-09-20, each of `render-svg`, `physics-box2d` and
      `physics-soft` **is** named in at least one guide (the renderer stubs in
      `materials-and-render-graph.md`, the solver stubs in `custom-solver-adapters.md`'s honest
      state). What is true, and what the new table says instead, is that no guide *teaches*
      them — which for a stub is correct rather than missing. The geometry generators and the
      §83/§85 family are the genuinely uncovered ones: **zero** guide mentions of any of the
      nine 3D generators, and only `devWarnOnce`/`auditFrameAllocations` for the warning family.
      **CLOSED 2026-10-05 for the two genuine holes.** `docs/guides/geometry-3d-primitives.md`
      and `docs/guides/development-warnings.md` teach the nine generators and the §83/§85
      family. Indexed as guides 17–18 in `docs/guides/README.md` and on `website/index.html`.
      `KeyboardState` / `SteeringAgent` / `Scheduler` / `SpatialHash` / `solveTwoBoneIK` remain
      in the coverage table as none — that is cycle 8 residue, not this row's close condition.

- [x] **A renderer swap costs 3 consumer lines, not 2, and the third is the surface type.**
      **STATED 2026-09-20, where the reader meets the claim.** The exception now sits
      in the `Renderer` interface's own doc comment (`packages/render/src/renderer.ts`)
      — two lines for WebGL 2 → WebGPU (cycle 3c, shared `HTMLCanvasElement`), three
      for Canvas 2D → SVG (cycle 9A, `HTMLCanvasElement` vs `SVGSVGElement`) — beside
      the reason it is by design: a surface member on `Renderer` would have to name a
      union of every backend's surface type, which is the backend coupling §62 keeps
      out. Deliberately not overstated: the seam held, nothing above the surface moved,
      and the cost is one line. `docs/guides/custom-renderer-backends.md` already
      carried the same measurement with the diff; the guide is where a reader looks
      afterwards, the interface is where they meet the claim first.
      Cycle 3c measured a two-line WebGL→WebGPU swap; cycle 9A measured **three** for
      Canvas 2D→SVG, because those backends take `HTMLCanvasElement` and `SVGSVGElement`
      respectively. `Renderer` has no surface member — each backend takes its own surface in
      its own constructor — so the seam is clean by design and the cost is one line, not a
      redesign. Recorded so §62's "swapping the backend is one import and one constructor"
      claim is read with the surface handle in mind; decide whether to state the exception
      in the renderer docs or to accept it silently.


## Backlog

### Later milestones (decided 2026-07-29)

- [x] Deploy the public interactive demo — Pages already deploys examples
      (2026-09-05); 2026-09-06 added a Demos section and `--base` docs.
      `NPM_TOKEN` / a custom domain remain owner steps.
- [x] §55 frame regions + §65 sprite batching — `Sprite.frame` already
      shipped; `groupSpritesByTexture` consecutive-run helper DONE 2026-09-06.
      Camera-facing textured sprites support camera-relative rotation, anchors and size attenuation. Native color masks and CPU/GPU picking are checked against r187. [Camera-facing sprites #609](https://github.com/danielsimonjr/fourJS/pull/609)
      Atlas _packing_ of distinct textures remains.
- [x] Before §56 full text shaping: RFC the shaping engine (HarfBuzz-wasm vs native)
      — **Accepted; first packet implemented 2026-09-11** (`docs/rfcs/0008-text-shaping-engine.md`; corrected
      2026-09-10, plan `docs/plans/RFC-0008-TEXT-SHAPING_PLAN.md`). Owner
      decision pending; default stays the identity pen walk.

### Documentation

- [x] Optionally regenerate the specification PDF — `tools/render-spec-pdf.mjs`
      added 2026-09-06 (no-ops without pandoc). Does not replace the archived
      pre-1.0 PDF.

## Done

- 2026-12-05 — Restored negative-LSB glyph placement in `layoutText` (plain, wrapped, shaped) using `atlas.leftBearing` without exceeding ui-demo size budget (#1525, Closes #1525). Ledger delta 0.

- 2026-12-04 — Replaced every inlined `fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453)` hash in the render passes with one shared `shaderCoordinateRandom` helper (explicit `"modPi"`/`"plain"` variant) and pinned each call site byte for byte (#1517). Ledger delta 0.

- 2026-12-01 — Added native MaterialX noise graph fields with signed lattice, octave, cell identity and pixel comparisons.

- [x] 2026-12-01 — Show the public math, animation and luminous-power input shapes directly in the generated API.

- 2026-12-01 — Compared signed and boundary checker coordinates with r187. Point and spot light comparisons now vary the decay exponent and distance cutoff independently on both renderers. Authored spotlight responses also match r187 projector masks, rolled RGB slides and photometric profiles. [Checker comparison](tests/browser/fixtures/shader-checker-page.mjs) · [Light attenuation comparison](tests/browser/fixtures/point-decay-page.mjs)

- 2026-12-01 — Closed the two staged §113 debug line overlays for joint anchors and applied force commands.

- [x] 2026-12-01 — Index original class method call sites for the r187 core and WebGPU entry points. [Evidence guide](docs/R187-METHOD-EVIDENCE.md)

- 2026-12-01 — Compared creased Rhino SubD display meshes with r187 at three levels. Added contrast-adaptive sharpening and verified rolled spotlight images and rectangular beams on both renderers. [Rhino comparison](tests/browser/rhino.spec.ts) · [Renderer comparisons](tests/browser/fixtures/cube-background-check.ts)

- 2026-12-01 — Verified per-node animation clips, color morphs and fog across Three Object JSON round trips. The writer also preserves shared background and environment textures. r187 reloads exercise a reflective mesh and sky under independent rotations. [Animation and morphs](docs/guides/three-animation-clips.md) · [Environment fixture](tests/browser/fixtures/three-scene-environment-page.ts)


- 2026-12-01 — Added stable per-light shadow transmission and compared three light types against r187 across reordering, movement and viewport filtering. [Renderer fixture](tests/browser/fixtures/selected-light-shadow-page.mjs)

- 2026-12-01 — Added independent scheduling for shader draw phases and tested all four update frequencies against the r187 NodeFrame. [Unit tests](packages/render/tests/shader-update.test.mjs) · [Renderer comparison](tests/browser/fixtures/shader-update-frame-page.mjs)

- 2026-12-01 — Added material-scoped ambient visibility and diffuse irradiance to classic lighting graphs. Two renderer comparisons cover opaque and transparent variants. [Material guide](packages/materials/README.md) · [Fixture](tests/browser/fixtures/indirect-lighting-context-page.mjs)

- 2026-12-01 — Rendered sub-binary16 radiance differences and regional updates from RGBA32F textures on WebGL 2 and WebGPU, including a WebGPU device without float32 filtering.

- 2026-11-29: Completed mixed glTF UV selection, including native WebGL/WebGPU rendering, Draco attributes and textured GLB reimport.

- 2026-11-29: Embedded native RGBA8 material textures in GLB scenes and verified decoded image rows, channel roles and UV transforms after reimport.

- 2026-11-29 — Added per-slot texture transforms to standard materials and glTF imports, with rendered atlas-sampling checks.

- 2026-11-29 — Verified HDR scene storage, float readback and output tone mapping on both native GPU backends.

- 2026-11-29: Render and pick native one-pixel point lists on WebGL 2 and WebGPU, including glTF POINTS.

- [x] 2026-09-10 — **Open-TODO audit + RFC 0005 close.** Subagent team
      re-verified every `- [ ]` against source: 11 still-open packets
      remain honest (dogfood standing; first publish owner-gated, no git
      tag / npm; R-33 needs non-SwiftShader; RFC 0001/0003/0004, lighting,
      R-1 deferred, batching, R-30c, §96 each still have named slices).
      Closed **RFC 0005 residue**: WebGPU skinned id pass
      (`wgpu-picking.ts` private pipeline, `skinMatrix()` + 3072-byte
      palette group, fail-once skip, never bind-pose). Same-day batching
      slice: WebGPU idle-skip (`contentVersion` / `#canSkipUpload`).
      Hygiene: RFC 0008 Proposed note on the live Priority index; PH-11c
      “owner-gated” struck on closed GAP ANALYSIS / 2026-08-30 Done rows;
      idle-cache index now names both backends. TypeDoc pin stays in
      tier 4, not a new checkbox. RFC 0007/0009 stay Proposed notes.

- [x] 2026-09-10 — **RFC 0007–0009 review pass + subagent plans.** Each
      proposed RFC re-verified against the tree and corrected in place
      (review logs at the foot of each file): 0007 — `DeterminismLevel` is
      physics-owned, so a motion-local `PathPlannerDeterminism` is spelled;
      `followWaypoints` gained the radius options its prose required;
      `PATH_PLANNERS` non-revocability stated against `defineCapability`'s
      default. 0008 — umbrella specifier is `fourJS/…`; `layoutText` walks
      code points; shaper hook is a `TextLayoutOptions` field; vertical text
      refuses with the existing `NOT_IMPLEMENTED`; Roboto is Apache-2.0 (Noto
      Sans named); new §7 rule for glyph-id → atlas quad (`glyphsById`).
      0009 — no `beginFrame`/`endFrame` exists; the source carries its own
      `maximumBytes`; the display-only scan's `FORBIDDEN` list must grow; the
      feedback mechanism (`CanvasTexture.readbackTarget` →
      `collectSampledTargets`) is spelled. Plans (≤ 4 haiku agents, disjoint
      files, waves, anti-hallucination sheets):
      `docs/plans/RFC-0007-PATH-PLANNING_PLAN.md`,
      `RFC-0008-TEXT-SHAPING_PLAN.md`, `RFC-0009-GPU-READBACK_PLAN.md`.
      Implementation still waits on owner acceptance.

- [x] 2026-09-09 — **Open-TODO audit (subagent team).** Recounted
      `grep -c '^- \[ \]'` / `'^- \[x\]'`: **12 open, 257 closed** (header
      said 249; 256 before this row). No packet closed. Code review of every remaining slice:
      WebGPU skinned id/shadow still skip; GPU morph / CPU skinning /
      bone-texture absent; lighting leftover (multi-light, cascades, PBR,
      §60a, layers, normal/occlusion, WebGPU emissive) absent; R-30c
      cube/array/3D / compressed / video / async absent; R-33 still
      needs non-SwiftShader; first publish still no tag/npm; dogfood
      standing. Hygiene: struck leftover “remaining” on closed rows
      (rigs, PH-11c, scissor, `recording-gl` adopt, flagship §46 layers,
      WebGPU `maximumSkinningJoints`) and the Priority-index leftovers
      (A-4/A-5/A-19, R-32, camera-rig residue, particle-trail spatial-hash).

- [x] 2026-09-09 — **Open-TODO wave 6 slice.** Did not close any of the
      12 checkboxes. Landed: RFC 0005 WebGL `SkinnedIdProgram` (deformed
      silhouette; `SKINNING_GLSL` isolated so picking does not link the
      colour pair). Remaining on that row: WebGPU skinned id (needs RFC
      0003 skinned pipelines). Colour pair landed later the same day;
      WebGPU id still skips.

- [x] 2026-09-09 — **Open-TODO wave 4 slices (simple → complex).**
      Did not close any of the 12 checkboxes. Landed: RFC 0003
      interpolated palettes (`worldOf`) and WebGL `SkinnedShadowProgram`;
      RFC 0005 WebGPU `PickingService` (`mapAsync`); dogfood cycle 5
      (GPU pick / PickProvider guides). Still open on those rows:
      GPU morph / CPU skinning / bone-texture; WebGPU
      `ParticleIdProgram` _(landed later the same day — see RFC 0005
      body)_. Still owner/hardware: first publish, R-33
      exit.

- [x] 2026-09-09 — **Open-TODO second-wave slices (simple → complex).**
      Did not close any of the 12 checkboxes. Landed: WebGPU
      `DrawUniforms.normalMatrix` (192 bytes; standard 224);
      RFC 0005 `ParticleIdProgram` (one id per emitter); §72
      `PointerInputOptions.pickProvider` (sync default path). Still
      open on those rows: WebGPU `mapAsync` picking _(landed later the
      same day)_, multi-light / shadows / PBR / §60a. Still
      owner/hardware: first publish, R-33 exit.

- [x] 2026-09-09 — **R-19/R-20 closed.** §52 concave-extrude was already
      on the tree. §55 atlas: sprites author `geometry.uvs` from
      `Sprite.frame`; WebGL/WebGPU sample that stream; `quad` uniform retired.
      Frame changes re-upload eight uv floats (version bump), not the atlas
      texture.

- [x] 2026-09-09 — **Open-TODO first-wave slices (simple → complex).** Did
      not close any of the 13 checkboxes _(R-19/R-20 closed later that day;
      recount is 12)_. Landed: `Matrix3.setNormalFromMatrix4` + WebGL lit/standard `uniform mat3 normalMatrix`; RFC 0005
      `benchmarks/pick-latency.mjs` (id-pass vs list, fence vs stall);
      R-33 `data-simulate` / `data-present` on particles-demo (seconds, no
      fps budget); dogfood cycle 4 (text / `.four.json` + §34 / one-scene
      mixed 2D+3D) with guide fixes. Still owner/hardware: first publish,
      R-33 exit. WebGPU normal-matrix and ParticleIdProgram not this wave.

- [x] 2026-09-09 — **Vitest 5 particles follow-up.** CI `bun run coverage`
      after the bump failed `@fourjs/particles` at 92.1% branches. Honest
      tests for ramp-stop validation, empty/NaN lifetime ramps, trail
      store guards, and `computeBounds` non-positive lifetime. Re-measured
      97.16% (480/494). Gate unchanged.

- [x] 2026-09-07 — **CI after #76.** Allowlisted R-32 wide particle offsets
      (particles↔render duck-type); TypeDoc fixtures for NodeSpace,
      PH-11c shape-cast `body`, and widget accessibility. Browser-gate
      leftovers: twin contacts finite; playground 0.20 settle/impulse
      bands; one-scene panel column for `panelLeft` (105/105). Size
      budgets re-recorded after Rapier 0.20 wasm (43 / 43 / 49.5 kB,
      2.05 / 1.25 / 1.20 MB).

- [x] 2026-09-06 — **Open-TODO subagent pass (fourth landing).** Parallel
      packets: Rapier 0.20; `NodeSpace` + local-plane; PH-11c push; §40 units;
      live velocity writes; CameraShake / spherical wander / CCD+FABRIK;
      PH-9 blend trees/layers/events; §81 tokens; A-13 a11y mirror; A-18
      remainder; R-32 appearance; Boolean + SVG document; R-8/R-6/R-30c
      render follow-ups; angle operator + conic + CSS light colors; Pages
      guides/demos; SolverBodyAccess + motor-cap docs. Still owner-gated:
      typedoc/TS 7, `NPM_TOKEN`, RFC §6 residues, R-33 hardware, full
      lighting/shadow remainder.

- [x] 2026-09-06 — **Smoothness parity waiter (#72).** `waitForVirtualFrameParity`
      polls `__fourVirtualFrames` through `page.evaluate`, not
      `waitForFunction` — Playwright's default rAF polling deadlocks against
      the test's overridden `requestAnimationFrame` and ate the 120 s CI
      timeout on `b55a8c1`. Size budgets after #70: first-3d 38 → 38.5 kB
      (38.18), particles-demo 36.5 → 37 kB (36.77), ui-demo 45 → 45.5 kB
      (45.27).

- [x] 2026-09-06 — **WebGL F13 / metal-roughness restore.** Unlit texture bind
      and `setFeatures` run before `unlitColorBlends` reads `color`, so a
      throwing accessor still restores the borrowed unit and program-lifetime
      flags. Metal-roughness unit 2 skips redundant `activeTexture(TEXTURE2)`
      when that unit is already active.

- [x] 2026-09-06 — **Open-TODO subagent pass (third landing).** Windows browser
      gate (`animation.spec` simulation-bound sampling; 180 s Windows timeout);
      `buildRenderList` optimization; size budgets bumped; Rapier upstream
      types; `app.stats.contacts`; A-4/A-5 partial (validation catalogue,
      format-aware `RenderTarget.byteLength`); CPU particle trails +
      multi-stop ramps; stale §24/§12 entries retired.

- [x] 2026-09-06 — **FinalizationRegistry leak tracking (A-4/A-5).** Tracker
      lives in `@fourjs/core` so render/geometry/materials never import
      `@fourjs/diagnostics`. Constructors register; `dispose()` unregisters;
      `auditFinalizedLeaks` remains an opt-in drain. `trackedDisposableId` is
      the test hook.

- [x] 2026-09-06 — **§83 dev warnings (A-5 remainder, #73).** `warnDisposedInUse`,
      `rejectStalePhysicsHandle`, `auditFrameAllocations`, detached-node listener
      warn on `Node.#detach`. Leaked-resource / FinalizationRegistry tier
      still open _(closed 2026-09-09 — opt-in `auditFinalizedLeaks` is
      the design)_.

- [x] 2026-09-06 — **RenderTarget.byteLength (A-5, #73).** `render-target-bytes.ts`
      for depth/stencil/samplable-depth accounting.

- [x] 2026-09-06 — **SpatialHash (WP-8.2, #73).** Uniform-grid neighbours in
      `@fourjs/motion`.

- [x] 2026-09-06 — **Auto-selection §62 (#73).** Real WebGPU rung in integration tests.

- [x] 2026-09-06 — **Camera rigs docs (#73).** Trackball + fly snippet; shake open
      _(CameraShake landed later the same day)_.

- [x] 2026-09-06 — **Platform and repository hygiene.** `js-yaml >=5` ignored
      (#68 — vendored graph tool needs default export). ESLint ignores
      `.dogfood/**` so local dogfood runs do not break `bun run lint`. Dynamic
      body with no collider/`inertiaTensor` warns once at first step (§23).
      Identical `registerRapierSolver()` re-registration is a no-op (§37).
      glTF suite tests pass Windows paths as URLs, not native paths. `FollowRig`
      skips non-positive `deltaSeconds`. `KeyboardInput` rejects malformed
      options with a `FourError`. `new Node()` left to TypeScript (unconditional
      guard over §86 budget). `transformAuthority` default stays `"manual"` (§42
      warn is sufficient). Deleted `windowsFullChromium()` (never matched);
      `CHROMIUM_BINARIES` lists Windows layouts.

- [x] 2026-09-06 — **§83 duplicate asset loads.** `AssetManager.load` of a
      settled `(url, loader)` slot warns once; in-flight coalescing does
      not.

- [x] 2026-09-06 — **§27 field torque + field-driven waking.** Optional
      `ForceField.sampleTorque` (N·m). Per-entry `wakesSleepingBodies`
      visits sleepers without letting a sibling gravity field defeat §32.
      A-4 step 4: `warnAuthorityConflict` stays `console.warn` (§33 bars
      `devWarnOnce` in `@fourjs/scene`; reverted on `main` 2026-09-06).

- [x] 2026-09-06 — **PoseTarget scale channel.** Physical side of the §19
      blend is identity `(1, 1, 1)` — the only scale a rigid body has.
      `copyFrom` copies `transform.scale`. §79 omits identity so old
      documents stay identical.

- [x] 2026-09-06 — **Rotational root motion.** A quaternion `rootMotion`
      track extracts `conjugate(previous) * sampled` and multiplies it onto
      the target's `transform.rotation`. Translation path unchanged.

- [x] 2026-09-06 — **§67 scissor clipping.** `Renderable.scissor` snapshots onto
      the render item; WebGL and WebGPU intersect with the view rect and
      restore it after the draw. Batcher breaks on rectangle change.
      Serialization omits the key when null.

- [x] 2026-09-06 — **Open-TODO pass (second landing).** Browser-gate flakes:
      smoothness samples on virtual-frame parity; blending RECOVER/ANIMATED/
      RAGDOLL watch `data-chain-y` instead of screenshot throughput. README
      snippet runs in `tests/browser/readme.spec.ts`. `check-docs` pins
      package / suite / AUDIT-120 counts. `StandardMaterial.metalRoughnessMap`
      on WebGL unit 2; unlit alpha enables `GL_BLEND`.

- [x] 2026-09-06 — **Open-TODO pass (first landing).** Windows Chromium binary
      layouts + lazy umbrella barrel imports + slower-runner Vitest/Playwright
      timeouts; Dependabot `bun.lock` regeneration workflow; generated §62
      renderer-backend compatibility table (A-26 follow-up); Rapier
      `inheritVelocityFrom` deviation noted; §42 warn-spy isolation
      (unblocks #62 / eslint 10). Remaining open items are still in
      flight or owner-gated — see Now.

- **2026-09-05 — RFC 0006 TypeScript-on-Bun toolchain.** Bun workspace; spec 1.14; Vitest/`tsc -b` retained.

- [x] 2026-09-04 — **WebGL geometry-buffer reuse** (§53, §64, §83).
      Preserve handles for unchanged layouts, keep full data-store replacement,
      reject acquisition after disposal, and centralize attribute setup/cleanup.
      Add 76 unit regressions, two browser pixel comparisons and a registered
      benchmark. Public API and size limits unchanged; WebGPU lifetime handling
      and hardware frame-time profiling are outside this patch.

- [x] 2026-08-30 — **Unblocked-defect sanitization.** Sprite §79 flags via
      `SpriteOptions extends RenderableOptions`; `INVALID_RENDER_GRAPH` + §89
      list (spec 1.13); PH-22n dropped-time `devWarnOnce`; nested example-path
      coverage; shape 32-bit timeout; Rapier chase in `camera-rigs.test.ts`;
      docs truth (WebGPU not a stub; camera rigs shipped; A-6/examples/§65
      tracker rows); `check-docs` scans package READMEs + Architecture prose.
      Per-item scissor, RFC residue, R-32/R-33 remain owner-gated.
      ~~PH-11c remain owner-gated~~ **PH-11c closed 2026-09-06**.
- [x] 2026-08-04 — **Lighting MVP shipped** (§120's last unshipped bullet; owner-directed,
      minimal tier): `DirectionalLight` node + `Scene.ambientLight` in @fourjs/scene (§68),
      `LitMaterial` + `kind` discriminants in @fourjs/materials (§57), optional `normals`
      vertex attribute in @fourjs/geometry (box now 24 verts with per-face normals, plane
      +Z; 2D shapes stay unlit), `"lit"` render-item kind + duck-typed `collectSceneLights`
      in @fourjs/render, `LitProgram` (Lambert + ambient) + normal-stream upload in
      @fourjs/render-webgl. Unlit path untouched — every browser spec and pixel golden
      passes; merged tree: 3,077 unit + 174 suite + 38 browser/visual tests, coverage
      ≥95% everywhere, TypeDoc 0 warnings, §86 gate 33.28/150 kB. Wider §68/§69/§59/§60a scope staged
      with dated notes (see backlog and docs/AUDIT-120.md S-5)
- [x] 2026-08-04 — **Zero-findings sweep** (owner-directed): consolidated all 5
      baselined TRUE_DUPLICATE names (SeededRandom → core, JsonValue/cloneJsonValue →
      core with the **proto** strengthening, DEFAULT_GRAVITY_Y → core, ColorRGBA →
      math; includes the Phase 9 "hoist SeededRandom" item), broke both type-only
      import cycles (AuthorityNode structural seam; RigidBodyEventMap declaration
      merging), un-exported physics-rapier's 21 in-file-only transcribed interfaces;
      every docs/Architecture report now 0, duplicate baseline empty, all gates green
- [x] 2026-08-02 — **Phase 11 complete — THE PLAN IS DONE** (§113a): 5 packets, final
      exit GREEN — serialization (byte-identical round trips + the proven §79/§34
      boundary), assets, UI MVP, benchmark harness with committed records, the §120
      audit (42/43 shipped-or-MVP, lighting staged); whole-plan audit clean; final
      totals 2,971 unit + 172 suite + 32 browser tests, coverage ≥95% everywhere
- [x] 2026-08-02 — **Phase 10 complete** (§113): 5 packets, exit GREEN zero defects —
      §34 replay format with canonical serialization, ReplayRecorder/ReplayPlayer over
      duck-typed targets, debug-draw providers with honestly-staged seam gaps, the
      §113 exit proven end-to-end on Rapier (bit-identical replay, snapshot-seek,
      frame stepping, slow motion); 2,766 unit + 159 suite + 32 browser tests
- [x] 2026-08-02 — **Phase 9 complete** (§112): 5 packets — SoA particle core, §27
      fields, one-draw-call instanced rendering, ParticleSystem, 100k benchmark
      (16.5 ms/step recorded honestly on CI hardware with per-field cost attribution),
      phase9 determinism golden, particles-demo (fifth example site); 2,585 unit +
      138 suite + 32 browser tests
- [x] 2026-08-02 — **Phase 8 complete** (§111): 5 packets + 1 doc fix — PID/spring-
      damper/steering/RNG/prediction/IK in @fourjs/motion, all six modules at 100%
      coverage with genuinely independent analytic oracles; PID closes a real Rapier
      hinge loop to exact setpoint; every declined §111 component staged with a dated
      note; 2,359 unit + 131 suite + 27 browser tests
- [x] 2026-08-02 — **Phase 7 complete** (§110): 8 packets + 1 fix, exit GREEN zero
      defects — "blended" authority live with the §19 pipeline inside PhysicsWorld,
      in-place retype + velocity inheritance, root-motion MVP, mode-cycle example;
      both control switches measured below the animation's own per-step motion;
      2,176 unit + 124 suite + 27 browser tests
- [x] 2026-08-02 — **Phase 6 complete** (§109): 7 packets + 2 fixes — §28 joint tier
      shipped honestly against measured Rapier 0.19.3 behavior (breakage via the engine
      seam, refused where solvers can't report reactions; spherical without fake cone
      limits), slider-crank mechanism demo, jointed determinism golden, mechanism
      browser spec; 1,998 unit + 95 suite + 23 browser tests; §109 stability proven
      over 3600 steps with drift ≤1.3e-5 m
- [x] 2026-08-01 — **Phase 5 complete** (§108): 9 packets + 2 fixes, exit GREEN zero
      defects — full physics API over the §37 adapter contract, Rapier 2D+3D on pinned
      -compat@0.19.3 wasm, density-derived mass end-to-end, mixed 2D/3D proven by
      integration tests, the physics-playground demo with browser-pixel evidence, and a
      600-step cross-process determinism golden; 1,827 unit + 60 suite + 19 browser
      tests; physics 100% coverage
- [x] 2026-08-01 — **Phase 4 complete** (§107): 10 packets, exit GREEN zero defects —
      numeric/vector/quaternion/color/transform properties all animatable, proven at
      unit, determinism-golden (cross-process, marker steps pinned), and browser-pixel
      layers; 1,363 unit + 26 suite + 15 browser tests; animation package 100% coverage;
      coverage gate now tooling-enforced repo-wide; example 30.19 kB gzip
- [x] 2026-08-01 — **Phase 3a complete** (§106a): 7 packets, exit GREEN — pointer events,
      picking, dragging, sprites, and text labels proven working together in the mixed
      2D/3D example via real Chromium input + framebuffer assertions; 1,015 unit + 11
      browser tests, coverage 100% on input/text/render/materials (render-webgl 99.42%),
      demo-ready static build at 21.46 kB gzip
- [x] 2026-08-01 — **Phase 3 complete** (§106): 9 packets, browser-verified rendering
      (SwiftShader gate caught a real rAF defect), interpolated draws proven at alpha 0.5,
      example at 14.88 kB gzip, coverage ≥95% everywhere
- [x] 2026-08-01 — **Phase 2 complete** (§105): 7 packets, repo at 545 tests, coverage
      ≥95% every package, demos verified against independently derived closed forms,
      cross-process determinism vs goldens
- [x] 2026-08-01 — **Phase 1 complete** (§104): 14 packets, 405 tests, coverage ≥95% every
      package, deterministic headless stepping proven in-process + fresh-process against
      committed golden digests
- [x] 2026-07-31 — **Phase 0 complete** (§103): all 15 packets landed via Opus workers,
      independent exit verifier GREEN with zero defects — 24-package monorepo installs,
      compiles (cold+warm), tests, lints; docs/example/size/CI gates live
- [x] 2026-07-29 — npm naming decided (owner): publish under `@danielsimonjr/fourjs` /
      `@danielsimonjr/fourjs-<name>` (spec revision 1.6); no org claim or dispute needed
- [x] 2026-07-29 — Stress-test the implementation plan (5 passes: Haiku dry-run,
      executability, spec fidelity, Sonnet orchestration, Opus design; ~85 findings) and
      apply all findings as plan revision 2 + spec revision 1.4 (§98 Application → `four`)
- [x] 2026-07-29 — Write `docs/plans/IMPLEMENTATION_PLAN.md` (Phase 0 deliverable, §103): subagent-
      driven work packets WP-N.M with [H]/[S] model tiers, mechanical Done-checks,
      Phase 0–2 fully decomposed, Phases 3–10 rolling-wave; §98 directory tree verified
      complete (already built 2026-07-28)
- [x] 2026-07-29 — Confirm the §86 payload budget (minimal 2D app ≤ 150 kB gzip): owner
      confirmed; provisional marker removed (spec revision 1.2)
- [x] 2026-07-28 — Disposition the specification review: all 35 items (R-1…R-35) accepted
      and applied as `SPECIFICATION.md` revision 1.1 (lettered sections 6a/6b/7a/7b/60a,
      Appendices A–B; §1–120 numbering unchanged)
- [x] 2026-07-28 — Typeset `SPECIFICATION.md`: 96 fenced code/diagram blocks (with restored
      indentation), Markdown bullet lists, §86 performance table, parts TOC; word-for-word
      equivalence machine-verified
- [x] 2026-07-28 — Build out the directory tree from the spec: per-package `README.md` +
      `src/`/`tests/` for all 24 packages; `examples/` (§93 + flagship §118–119); `tests/`
      categories (§92); READMEs for `benchmarks/`, `tools/`, `website/`
- [x] 2026-07-28 — Move original spec PDF to `docs/archive/`; update all path references
- [x] 2026-07-28 — Correct `SPECIFICATION.md` (E-1/E-2/E-3 resolved: parts I–XIII, sections
      1–120, solver-package list fixed, extraction artifacts repaired); rewrite `ERRATA.md`
      as a correction log with a PDF→Markdown numbering map
- [x] 2026-07-28 — Add `AGENTS.md` (detailed agent orientation)
- [x] 2026-07-28 — Add `CLAUDE.md` (Claude Code guidance)

- 2026-12-01 — Compared custom direct, indirect and finish hooks against a Three.js r187 LightingModel subclass for seven scene configurations on both renderers. [Pixel comparison](tests/browser/fixtures/surface-lighting-model-page.mjs)

- 2026-12-01 — Compared moving, resized, disabled and rotated rectangle-light frames and separate point and spot inputs to an r187 lighting model with an unchanged inset surface. [Pixel fixture](tests/browser/fixtures/surface-area-lighting-page.mjs)

- 2026-12-01 — Mapped the 293 public r187 TSL names outside the four named inventories to their declaring source families and added a reproducible test-reference audit. [Inventory](docs/R187-TSL-ENTRYPOINT.md)

- 2026-12-01 — Restored the standalone dependency graph build and verified its Node CLI, Windows x64 packaging and shared-scanner behavior. [Build instructions](tools/create-dependency-graph/README.md#build-the-standalone-cli)

- 2026-12-01 — Implemented the §106a single-channel SDF text path for caller-supplied glyph distances on WebGL 2 and WebGPU. MSDF rendering, font fallback chains, rich spans and baseline path layout remain open.
