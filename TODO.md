# fourJS tasks

Use this list for active work. Keep the supporting tests and scope limits with each change. The [roadmap](ROADMAP.md) records shipped features.

## Review follow-up

- [x] Wire live `@fourjs/ui/editor` JS syntax diagnostics/symbols into `examples/editor` script editing and verify Cineon/AgX/Neutral tone mapping + multi-bounce distance fog in the CPU path tracer.

- [x] Add pure-TypeScript built-in JavaScript/TypeScript language service (`analyzeJsTsText`, `registerJsTsLanguageFeatures`) in `@fourjs/ui/editor` with >=95% package coverage and zero `ui-demo` bundle impact.

- [x] Verify 3-axis X/Y/Z background and environment rotation across Object JSON import/export and CPU path tracing, plus trilinear ray-footprint mip filtering in `examples/editor`.

- [x] Verify scripted light intensity/color, camera FOV/zoom bounds, desktop CSP policy, and live `@fourjs/ui/editor` script completions/hover docs in `examples/editor`.

- [x] Add pure-TypeScript built-in JSON language service (`analyzeJsonText`, `formatJsonText`, `registerJsonLanguageFeatures`) in `@fourjs/ui/editor` with >=95% coverage and zero `ui-demo` bundle impact.

- [x] Verify clearcoat, sheen, thin-film iridescence, and refractive transmission with Beer-Lambert attenuation in the editor CPU path tracer.

- [x] Wire click-to-fold gutter chevrons, sticky-scroll click-to-jump, minimap/custom scrollbar dragging, and inline clickable lightbulb glyph in `@fourjs/ui/editor`.

- [x] Verify FBX model transforms, skinned motion and progressive blend shapes across editor import, save, reload and GLB export.

- [x] Check script approval, bounded material values, keyed appearance, playback restoration and PNG and WebM output.

- [x] Check clip editing with pointer and keyboard input, a narrow viewport, reversed playback and exported animation order.

- [x] Check explicit scene replacement, additive model imports, billboard selection after image round trips and keyed appearance across preview, playback and rendered frames.

- [x] Keep native material values, orthographic bounds and point-cloud sizing on editor round trips.
- [x] Sample inherited motion when moving animated objects between parents. Reject over-budget moves before mutating the project or history.

- [x] Preserve independent axis and morph timing on import, playback, insertion and export. Verify stepped and continuous curves in the same timeline.

- [x] Check glTF cubic and Object JSON smooth motion against the source curves and enforce key limits across grouped and multi-file imports.

- [x] Check browser resource loading, frame capture, spatial audio, cache isolation and timers through the opt-in compatibility entry points.

- [x] Compare compatibility curves, nested shape extraction, typed attribute editing and packed interpolants against the existing recorded fixtures and native APIs.

- [x] Filter animation targets to the selected glTF scene and check geometry, material and texture counts after imports and rejected clips.

- [x] Preserve per-channel holds and imported quaternion motion when sampling, editing and cutting animation clips. Verify GLB, glTF and Object JSON round trips.

- [x] Share the scene camera and fourJS transforms with isolated playback scripts. Use decoded scene maps and fog in CPU still renders.

- [x] Preserve named clips and animated morph weights during [scene exchange](examples/editor/FORMATS.md#animation-and-skinning). Add channel graphs, motion paths and reverse playback to the editor.

- [x] Expand the native scene editor through fourJS UI, rendering and asset APIs. Track the supported [workflows](examples/editor/COVERAGE.md), [file formats](examples/editor/FORMATS.md) and [script permissions](examples/editor/SCRIPTING.md) alongside the browser and integration checks.

- [x] Extend scene editor sessions with named edits, project settings, batch replacement and validated history restoration.

- [x] Link the [native scene editor](examples/editor/) from the project homepage, share its scene history through the UI editor entry points and cover the editing and file workflows in Chromium.

- [x] Share the model ZIP reader and aligned USDZ writer for offline scene packages and imports.

- [x] Review the standalone code and diff editors, verify browser editing and packaged imports, and queue the two editor entry points for release in [#1867](https://github.com/danielsimonjr/fourJS/pull/1867).

- [x] Adapt Google Draco decoder bindings for compressed glTF attributes and cap editor codec memory.

- [x] Review optimized JavaScript and WebAssembly paths, verify fallback behavior and measure example bundles for [#1866](https://github.com/danielsimonjr/fourJS/pull/1866).

- [x] Preserve custom culling and node factory behavior and measure the Workbench example bundles in [#1864](https://github.com/danielsimonjr/fourJS/pull/1864).

- [x] Add native composite controls and keyboard interaction for [#1858](https://github.com/danielsimonjr/fourJS/issues/1858).
- [x] Exercise the controls together in the browser print editor with a scoped, customizable theme.

- [x] Add a read-only check for release candidate versions on npm under [#1804](https://github.com/danielsimonjr/fourJS/issues/1804).
- [x] Verify the PhysJS adapter and the 26 packages published by #1868. Skip already-published package versions while retaining dependency order under [#1804](https://github.com/danielsimonjr/fourJS/issues/1804).

- [x] #1823 added EXR channel and TIFF scratch accounting. See the asset review in [#1808](https://github.com/danielsimonjr/fourJS/issues/1808).
- [x] Review STL dispatch, legacy image layouts, Rhino records, image exports and JPEG XL under [#1808](https://github.com/danielsimonjr/fourJS/issues/1808).
- [x] Reuse ordered prefixes on wide SubD faces, batch removals between observed siblings and skip disjoint candidate blocks in the crossing scan.
- [x] Check exact sums independently per axis for mixed-scale SubD faces under [#1808](https://github.com/danielsimonjr/fourJS/issues/1808).
- [x] Keep the original addition order for bit-for-bit Rhino SubD output and document the per-face cost under [#1808](https://github.com/danielsimonjr/fourJS/issues/1808).
- [x] Preserve the live sibling list and callback timing during removal and document the cost for persistent listeners under [#1806](https://github.com/danielsimonjr/fourJS/issues/1806).
- [x] Update the active shaping guides and remove the retired adapter from Dependabot exclusions under [#1791](https://github.com/danielsimonjr/fourJS/issues/1791).
- [x] #1832 completed the four-script shaping migration and retired HarfBuzz. Keep Box2D and Rapier pending a separate decision under [#1791](https://github.com/danielsimonjr/fourJS/issues/1791).
- [x] #1824 shipped the TypeScript JPEG XL decoder. #1838 compared its output with libjxl.
- [x] Enforce the JPEG XL render limit at the canvas and frame headers and test truncated inputs under [#1795](https://github.com/danielsimonjr/fourJS/issues/1795).
- [ ] Compare the #1826 corpus against an independent SciengJS GLB report before replacing the Khronos validator under [#1795](https://github.com/danielsimonjr/fourJS/issues/1795).
- [x] Review camera, lighting, control and pose behavior under [#1806](https://github.com/danielsimonjr/fourJS/issues/1806). Cover copy semantics, projection errors, shadow defaults and pose history.
- [x] Keep node and point limits opt-in for large drawings and reject invalid reader counts before construction under [#1806](https://github.com/danielsimonjr/fourJS/issues/1806) and [#1809](https://github.com/danielsimonjr/fourJS/issues/1809).
- [x] Review bitmap coverage, atlas placement, mesh exports, UVs, tessellation, sculpting, hulls and simplification for [#1809](https://github.com/danielsimonjr/fourJS/issues/1809).
- [x] Sweep sparse edge intervals and index ear probes while preserving work charges under [#1809](https://github.com/danielsimonjr/fourJS/issues/1809).
- [x] Skip covered span cuts and blocks without live ear blockers while preserving work charges under [#1809](https://github.com/danielsimonjr/fourJS/issues/1809).
- [x] Review batching, transient lifetimes, GPU passes, shader builders and post-processing under [#1807](https://github.com/danielsimonjr/fourJS/issues/1807).
- [x] Review runtime packages, solver registration, city generators and guide geometry under [#1810](https://github.com/danielsimonjr/fourJS/issues/1810).
- [x] Test supported hierarchy depths and review dependency reports, documentation checks, shader translation, reference codecs, host capture and benchmarks under [#1810](https://github.com/danielsimonjr/fourJS/issues/1810).
- [x] Review example programs, shared test helpers, action inputs and timing comparisons under [#1810](https://github.com/danielsimonjr/fourJS/issues/1810). Keep individual traversal measurements and confidential verification separate.
- [ ] Track remaining release, runtime and verification work in [#1811](https://github.com/danielsimonjr/fourJS/issues/1811).

## Frame performance

- [ ] Verify sustained presentation on a host with a measured 60 Hz browser callback rate.

## Three.js functional parity

- [ ] Add renderer support for the [removed r187 routes](docs/R187-PARITY-STATUS.md#renderer-lighting-compute-and-drawing-routes) with behavior tests.
  - GPU compute: `BitonicSort.js` and GPU `CountingSort.js`.
  - Renderer lighting: `ClusteredLighting.js`, `DynamicLighting.js`, and `LightMapper.js`.
  - Voxel lighting: `VXGIConeTracer.js`, `VXGIIrradiance.js`, `VXGINode.js`, `VXGISceneCollector.js`, and `VXGIVolume.js`.
  - Draw pipelines: `MeshletDrawingPipeline.js` and `VisibilityBufferDrawingPipeline.js`.

- [ ] Verify and add the [unavailable TSL math, shadow, and WebGL routes](docs/R187-PARITY-STATUS.md#tsl-math-shadows-and-webgl-nodes).
  - Math: `Bayer.js`, `curlNoise.js`, and `voronoiNoise.js`.
  - Shader utilities: `GroundedSkybox.js`, `RNoise.js`, `Raymarching.js`, `SoftParticles.js`, and `SpecularHelpers.js`.
  - Shadow tiles: `TileShadowNode.js` and `TileShadowNodeHelper.js`.
  - Renderer integration: `WebGLNodesHandler.js`.
  - TAA utilities: `clipAABB`, `flickerReduction`, `sampleCurrentDepth`, `samplePreviousDepth`.

- [ ] Implement and verify the [unavailable TSL post-processing display nodes](docs/R187-PARITY-STATUS.md#tsl-post-processing-display-nodes).
  - `three/addons/tsl/display/AfterImageNode.js`
  - `three/addons/tsl/display/BilateralBlurNode.js`
  - `three/addons/tsl/display/BloomNode.js`
  - `three/addons/tsl/display/ChromaticAberrationNode.js`
  - `three/addons/tsl/display/DenoiseNode.js`
  - `three/addons/tsl/display/DepthOfFieldNode.js`
  - `three/addons/tsl/display/DotScreenNode.js`
  - `three/addons/tsl/display/FXAANode.js`
  - `three/addons/tsl/display/FilmNode.js`
  - `three/addons/tsl/display/GaussianBlurNode.js`
  - `three/addons/tsl/display/Lut3DNode.js`
  - `three/addons/tsl/display/OutlineNode.js`
  - `three/addons/tsl/display/PixelationPassNode.js`
  - `three/addons/tsl/display/RGBShiftNode.js`
  - `three/addons/tsl/display/SharpenNode.js`
  - `three/addons/tsl/display/SobelOperatorNode.js`
- [ ] Implement and verify the [unavailable TSL temporal, lighting, and composition nodes](docs/R187-PARITY-STATUS.md#tsl-temporal-lighting-and-composition-nodes).
  - `three/addons/tsl/display/AnaglyphPassNode.js`
  - `three/addons/tsl/display/FSR1Node.js`
  - `three/addons/tsl/display/GTAONode.js`
  - `three/addons/tsl/display/GodraysNode.js`
  - `three/addons/tsl/display/LensflareNode.js`
  - `three/addons/tsl/display/OITPassNode.js`
  - `three/addons/tsl/display/ParallaxBarrierPassNode.js`
  - `three/addons/tsl/display/RecurrentDenoiseNode.js`
  - `three/addons/tsl/display/RetroPassNode.js`
  - `three/addons/tsl/display/SMAANode.js`
  - `three/addons/tsl/display/SSAAPassNode.js`
  - `three/addons/tsl/display/SSAONode.js`
  - `three/addons/tsl/display/SSGINode.js`
  - `three/addons/tsl/display/SSRNode.js`
  - `three/addons/tsl/display/SSSNode.js`
  - `three/addons/tsl/display/StereoCompositePassNode.js`
  - `three/addons/tsl/display/StereoPassNode.js`
  - `three/addons/tsl/display/TAAUNode.js`
  - `three/addons/tsl/display/TRAANode.js`
  - `three/addons/tsl/display/TemporalReprojectNode.js`
  - `three/addons/tsl/display/TransitionNode.js`

- [x] Route map and transform controls, glTF import and export and shared loading through the [compatibility entry points](docs/guides/three-compatibility.md). Cover the renderer shadow switch and glTF round trips.

- [ ] Extend the supported subset with the remaining concrete operations and imports. Keep source injection excluded under RFC 0012 and hardware checks deferred under [#1414](https://github.com/danielsimonjr/fourJS/issues/1414).

The [Phase 2 index](https://github.com/danielsimonjr/fourJS/issues/1415) links 31 follow-ups. The parent closed when the issues and the [score guard](tools/check-parity-score.mjs) were in place. Each child records its comparison scope and supporting tests. Partial coverage in a family can include unsupported upstream behavior.

Run `node tools/check-parity-score.mjs --verify` after a frozen install. The score covers 1,332 distinct public names across the three entry points. TSL has 815 credited names out of 819. The four raw-source helpers remain outside the supported subset described in the accepted [RFC 0012](docs/rfcs/0012-shader-source-compatibility.md).

## Verification scope

- **RFC 0012** was [accepted by the owner](https://github.com/danielsimonjr/fourJS/issues/1638) on 2026-12-15. The existing runtime restrictions remain in force.
- **Physical verification** was [deferred by the owner](https://github.com/danielsimonjr/fourJS/issues/1414) until suitable hardware is available. Record physical graphics, §86 timing, touch and raw-pointer permissions, direct worker presentation, headset features and driver residency in the [device table](docs/R187-PARITY-STATUS.md#physical-device-evidence).
- **Consumer checks** are ongoing. Pick a new surface for each cycle. The [editable stroke consumer](https://github.com/danielsimonjr/fourJS/pull/1579) checks the staged packages. The [previous coverage map](docs/archive/TODO-2026-12-14.md#now) records packages and scenarios already exercised.
- **Memory guarantees** cover the bounded decoders and codecs. Process RSS, native heaps and host gzip internals are outside that guarantee. See the [security guide](docs/guides/security-and-untrusted-content.md) and [codec tests](packages/assets/tests/bounded-raw-codecs.test.ts).
- **Compiler compatibility** stays isolated in [tools/docs](tools/docs/package.json) until TypeDoc supports the root compiler. Run `bun run docs` to exercise the isolated compiler.

[Archived tracker through 2026-12-14](docs/archive/TODO-2026-12-14.md) · [Earlier closed rows](docs/archive/TODO-DONE.md) · [Decision history](MEMORY.md) · [Changes](CHANGELOG.md)
