# fourJS tasks

Use this list for active work. Keep the supporting tests and scope limits with each change. The [roadmap](ROADMAP.md) records shipped features.

## [Reference engine dependencies](https://github.com/danielsimonjr/fourJS/issues/1781)

- [x] Replace the live Babylon.js comparisons with [recorded values](tools/reference/README.md) and remove its packages (#1778).
- [x] [Decode 3DM files natively](packages/assets/README.md#rhino-3dm) and remove rhino3dm (#1779).
- [x] Compare with [recorded Three.js r187 values](tools/reference/README.md) and remove its packages (#1780).
- [ ] Keep an attribute's optional `name` when the compatibility `ObjectLoader` or `BufferGeometryLoader` reads it.

## [Babylon.js parity](https://github.com/danielsimonjr/fourJS/issues/1756)

- [x] Inventory the 9.40.0 core surface and add comparisons for geodesy, Halton offsets, tiled ground, target masks and orbit poses.
- [x] Compare inverse coordinates, local frames, ribbon and extrusion seams, and masked playback against Babylon.js (#1758–1760).
- [x] Extend the initial fixtures and verify scene identity, materials, GLB, physics and input in the [implementation plan](docs/plans/BABYLON-PARITY-PLAN.md).
- [x] Track paired GPU, audio, XR, toolkit and migration evidence separately in the [status guide](docs/BABYLON-PARITY-STATUS.md).

## Babylon.js device evidence

- [x] Build a browser page for local device trace collection and test JSON export with muted Chromium (#1767).

- [x] Compare render graph lifetime, particle behavior, mock host failure and an application port (#1765–1768).
- [x] Document the maintainer's decision on headset, multitouch and live audio verification in the [owner checklist](docs/BABYLON-HOSTS.md) for #1767.
      All three physical checks are deferred and unverified.

## Christmas at Rockefeller Center

- [x] Model a Norway spruce, its multicolor lights and its crystal star in fourJS.
- [x] Recreate the sunken rink, plaza, skaters and surrounding Midtown architecture.
- [x] Test the lighting, reflections and camera controls and implement any required rendering support.
- [x] Keep all example bundles inside the existing size limits after the renderer fix.
- [x] Keep the first frame intact when a paused view resizes its reflection target.
- [x] Feature the example on the landing page and verify the production build and browser experience.

## Skyreef

- [x] Render wide particle streams and their textures on WebGPU. Verify the manta trails.
- [x] Build a flying city on a living sky whale with interactive flight, weather and simulated companions.
- [x] Add the geometry capability for continuous swimming motion and test its behavior in the library.
- [x] Exercise all 25 packages across the available modes and verify the landing page and production build.

## Starfall Pier

- [x] Build a fourJS theme park with a working roller coaster, Ferris wheel and onboard cameras.
- [x] Add more independent fourJS studies based on the Three.js example catalog.
- [x] Link each scene on the landing page and verify the Pages build and browser controls.

## Native scenes

- [x] Build additional standalone studies and check each control in a browser.
- [x] Build and verify the Periapsis sci-fi showcase and document its feature coverage.
- [x] Select and follow freighters with fourJS raycasts and a chase camera.
- [x] Publish the new examples on the landing page and verify the deployed links.

## Gallery

- [x] Give each study a standalone example directory and website link.

- [x] Render all nine scenes with the native fourJS WebGL backend.

## Frame performance

- [x] Profile the Radeon workloads and check prepared draws against the original pixels.
- [x] Reuse static draw streams, unchanged layout positions and environment filter samples.
- [ ] Verify sustained presentation on a host with a measured 60 Hz browser callback rate.

## Windows verification

- [x] Verify the RGBA8 offscreen copy on WebGL and WebGPU.
- [x] Match software adapters and isolate shader CLI cases.
- [x] Correct the audit paths, navigation fixture, workflow mocks and benchmark icon request.

## Production dependencies (#1720)

- [x] ~~Update 3DM decoding and font parsing.~~ The [Rhino loader](packages/assets/README.md#rhino-3dm) uses rhino3dm 9.2.0. Tests check native handle cleanup on failed and successful loads and compare results with Three.js r187. Font tests cover opentype.js 2.0.1.

## Documentation after the refactor

- [x] ~~Simplify setup, examples and package navigation.~~ The [quick start](README.md#quick-start-93) separates npm and workspace imports. The [architecture guide](docs/Architecture/OVERVIEW.md#where-shared-rules-live) links shared behavior to source and tests. Documentation checks cover the [example catalog](examples/README.md) and [Pages links](website/index.html).

## Changesets v2 (#1742)

- [x] ~~Correct the release input and verify both credential states.~~ [#1742](https://github.com/danielsimonjr/fourJS/issues/1742) records the workflow warning and regression check.

## Developer navigation (#1732)

- [x] ~~Connect public imports to implementation, guides and focused tests.~~ The [documentation hub](docs/README.md) covers the package map, API lookup, compatibility and examples. [#1732](https://github.com/danielsimonjr/fourJS/issues/1732) tracks the related runtime work.

## Benchmark audit (#1707)

- [x] ~~Validate measurements and expand CPU, browser and comparison coverage.~~ [Issue #1707](https://github.com/danielsimonjr/fourJS/issues/1707) maps all 13 items to pull requests and evidence. Physical-device runs remain with the owner in #1414.

## Shared runtime behavior (#1732)

- [x] ~~Centralize viewport calculations, asset request and dependency handling, and replay checksum encoding.~~ [#1736](https://github.com/danielsimonjr/fourJS/issues/1736), [#1737](https://github.com/danielsimonjr/fourJS/issues/1737) and [#1738](https://github.com/danielsimonjr/fourJS/issues/1738) record the ownership boundaries and regression tests.

## Implementation audit (#1692)

- [x] ~~Resolve the implementation audit findings and record regression coverage.~~ The [sprint tracker](https://github.com/danielsimonjr/fourJS/issues/1692) links items 01–21 to the changes and tests. Hardware evidence stays with #1414.

## Specification review (#1641)

- [x] ~~Review §§1–120 and lettered sections, resolve software gaps and link the evidence.~~ See the [section index](docs/conformance/README.md). The owner retains the hardware checks in #1414.

## Three.js functional parity

- [x] Verify remaining method explanations and extend comparisons for shader compilation, storage buffers, texture offsets, animation scheduling and live render targets. See the [method review](docs/R187-METHOD-REVIEW.md).

- [x] Review the original 4,508 class methods by identity, including observed pipeline calls and [remaining gaps](docs/R187-METHOD-REVIEW.md).
- [x] Provide opt-in [r187 import aliases](docs/guides/three-compatibility.md), verify unchanged JavaScript and TypeScript clients, and compare live WebGL and WebGPU canvas output.
- [ ] Extend the supported subset with the remaining concrete operations and imports. Keep source injection excluded under RFC 0012 and hardware checks deferred under [#1414](https://github.com/danielsimonjr/fourJS/issues/1414).

- [x] Guard all 501 original method calls by identity and track the [original 4,508 methods](docs/R187-METHOD-EVIDENCE.md). Compare the 2,040 generated set and flip methods with r187.
- [x] Extend direct method comparisons and test unchanged application imports on the opt-in compatibility entry points.

- [x] Review the remaining 449 r187 bindings outside TSL. The [comparison index](docs/R187-PUBLIC-EXPORTS.md) accounts for all 513 names, separating package assertions from browser checks, exclusions and upstream differences. [Inventory tests](tools/check-parity-score.test.mjs) verify membership and category counts.

- [x] Check host, loader, scene and geometry behavior outside TSL. See [host resources](docs/guides/three-core-resources.md), [shadow copies](packages/fourjs/tests/light-copy-r187.test.mjs), [audio](packages/fourjs/tests/audio-r187.test.mjs) and [asset paths](packages/assets/tests/asset-uri.test.mjs).

- [x] Check [fractional animation frames](packages/animation/tests/three-clip-writing.test.mjs), [PLY header boundaries](packages/assets/tests/ply-r187.test.mjs) and [rotation](packages/math/tests/quaternion.test.ts) and [vector and matrix](packages/math/tests/clone-subclasses.test.ts) subclasses against r187. Record 16 more reviewed bindings in the [public export index](docs/R187-PUBLIC-EXPORTS.md).

- [x] Compare [clamped geometry attributes](packages/geometry/tests/three-geometry-json.test.ts), [integer and float texture records](packages/fourjs/tests/three-texture-json-image.test.mjs) and [PLY color formats](packages/geometry/tests/ply-reference.test.mjs) with r187. Review 16 additional math, scene and camera comparisons in the [public export index](docs/R187-PUBLIC-EXPORTS.md).

- [x] Compare [material inputs](packages/fourjs/tests/r187-surface-import.test.mjs), [storage images](packages/render-webgpu/tests/r187-storage-images.test.mjs) and [draw state](packages/fourjs/tests/three-state-constants.test.mjs) with r187. Record supported [constant conversions](docs/R187-CONSTANTS.md).

The [Phase 2 index](https://github.com/danielsimonjr/fourJS/issues/1415) links 31 follow-ups. The parent closed when the issues and the [score guard](tools/check-parity-score.mjs) were in place. Each child records its comparison scope and supporting tests. Partial coverage in a family can include unsupported upstream behavior.

- [x] Review [513 names outside TSL](https://github.com/danielsimonjr/fourJS/issues/1548) and [class methods by family](https://github.com/danielsimonjr/fourJS/issues/1549). A recognized call can be setup or cleanup. Credit a comparison only after reviewing the assertion.
- [x] Work through the [eight partial core directories](docs/R187-PARITY-STATUS.md#core-source-directories) (#1550–1557) and [21 partial add-on directories](docs/R187-PARITY-STATUS.md#add-on-families) (#1558–1578). Record tested parameters, backend differences and unsupported cases in the corresponding ledger.

- [x] Check [bundle replay](tests/browser/webgpu/webgpu-unlit.spec.ts), [nearest depth comparisons](packages/materials/tests/shader-depth-compare-r187.test.mjs) and [raster state](packages/render-webgl/tests/r187-raster-state.test.mjs).

Run `node tools/check-parity-score.mjs --verify` after a frozen install. The score covers 1,332 distinct public names across the three entry points. TSL has 815 credited names out of 819. The four raw-source helpers remain outside the supported subset described in the accepted [RFC 0012](docs/rfcs/0012-shader-source-compatibility.md).

## Implementation follow-ups

- [x] Complete named-layer pointer filtering and check debug and editor draw order (§46). Physics and effect inclusion already have [integration](tests/integration/scene-layers.test.ts) and [effect](packages/render/tests/effect-pass-layers.test.ts) coverage. [#1580](https://github.com/danielsimonjr/fourJS/pull/1580)
- [x] Add vertical alignment and word spacing to [text layout](packages/text/src/text-layout.ts) (§56). Bidi, font fallback, rich spans and path layout landed in [#1411](https://github.com/danielsimonjr/fourJS/issues/1411). [#1581](https://github.com/danielsimonjr/fourJS/pull/1581)
- [x] Preserve conic paint parameters and antialias fringe widths in [scene documents](packages/fourjs/src/scene-serializers.ts) (§58, §79). [#1583](https://github.com/danielsimonjr/fourJS/pull/1583)
- [x] Extend [cutout shadow coverage](https://github.com/danielsimonjr/fourJS/issues/1387) to lit, sprite and skinned casters on WebGL2 and WebGPU. [#1585](https://github.com/danielsimonjr/fourJS/pull/1585) and [#1605](https://github.com/danielsimonjr/fourJS/pull/1605)
- [x] Use texture palettes for shadow and ID passes when a rig exceeds 48 joints. [Palette layout](packages/render/src/skin-palette.ts) [#1584](https://github.com/danielsimonjr/fourJS/pull/1584) and [#1582](https://github.com/danielsimonjr/fourJS/pull/1582)
- [x] Check adjacent SVG arc endpoints for spurious seam segments. [SVG path conversion](packages/geometry/src/svg-path.ts) [#1589](https://github.com/danielsimonjr/fourJS/pull/1589)
- [x] Support trail history and ribbons directly on the GPU. [#1591](https://github.com/danielsimonjr/fourJS/pull/1591)
- [x] Check regional GPU picking against [RFC 0005](docs/rfcs/0005-pixel-picking.md). Regional pixel readback alone does not resolve object IDs. [#1587](https://github.com/danielsimonjr/fourJS/pull/1587)

- [x] Exchange fixed-step simulation state across workers using shared or transferred buffers. [#1590](https://github.com/danielsimonjr/fourJS/pull/1590)
- [x] Add charts, gauges, text input, scrolling, virtual lists, menus, tooltips and embedded views. Support percentage sizing, constraints, grids and RTL layout. [#1608](https://github.com/danielsimonjr/fourJS/pull/1608) · [#1611](https://github.com/danielsimonjr/fourJS/pull/1611) · [#1637](https://github.com/danielsimonjr/fourJS/pull/1637)
- [x] Play named sprite frames on discrete tracks and accept decoded raster sources. [#1614](https://github.com/danielsimonjr/fourJS/pull/1614) · [#1615](https://github.com/danielsimonjr/fourJS/pull/1615)
- [x] Support renderable depth modes and paired stereo viewports. [#1625](https://github.com/danielsimonjr/fourJS/pull/1625) · [#1623](https://github.com/danielsimonjr/fourJS/pull/1623)
- [x] Read explicit degree and radian labels and support the optional §46 selector example. [#1588](https://github.com/danielsimonjr/fourJS/pull/1588) · [#1632](https://github.com/danielsimonjr/fourJS/pull/1632)
- [x] Publish benchmark trends without timing gates, add the 1,000-particle benchmark and keep the first 3D scene within budget. [#1604](https://github.com/danielsimonjr/fourJS/pull/1604) · [#1615](https://github.com/danielsimonjr/fourJS/pull/1615) · [#1635](https://github.com/danielsimonjr/fourJS/pull/1635)
- [x] Review all documentation paths, archive old checklists and update architecture, usage and shader guidance. [#1586](https://github.com/danielsimonjr/fourJS/pull/1586) · [#1609](https://github.com/danielsimonjr/fourJS/pull/1609) · [#1618](https://github.com/danielsimonjr/fourJS/pull/1618) · [#1619](https://github.com/danielsimonjr/fourJS/pull/1619) · [#1626](https://github.com/danielsimonjr/fourJS/pull/1626) · [#1636](https://github.com/danielsimonjr/fourJS/pull/1636)

## Verification scope

- **RFC 0012** was [accepted by the owner](https://github.com/danielsimonjr/fourJS/issues/1638) on 2026-12-15. The existing runtime restrictions remain in force.
- **Physical verification** was [deferred by the owner](https://github.com/danielsimonjr/fourJS/issues/1414) until suitable hardware is available. Record physical graphics, §86 timing, touch and raw-pointer permissions, direct worker presentation, headset features and driver residency in the [device table](docs/R187-PARITY-STATUS.md#physical-device-evidence).
- **Consumer checks** are ongoing. Pick a new surface for each cycle. The [editable stroke consumer](https://github.com/danielsimonjr/fourJS/pull/1579) checks the staged packages. The [previous coverage map](docs/archive/TODO-2026-12-14.md#now) records packages and scenarios already exercised.
- **Memory guarantees** cover the bounded decoders and codecs. Process RSS, native heaps and host gzip internals are outside that guarantee. See the [security guide](docs/guides/security-and-untrusted-content.md) and [codec tests](packages/assets/tests/bounded-raw-codecs.test.ts).
- **Compiler compatibility** stays isolated in [tools/docs](tools/docs/package.json) until TypeDoc supports the root compiler. Run `bun run docs` to exercise the isolated compiler.

## Completed work and decisions

- [x] RFC 0003 shipped CPU skinning, interpolated palettes, four GPU morph targets and glTF weights. [Skinning tests](packages/geometry/tests/cpu-skinning.test.ts) · [Morph playback](packages/fourjs/tests/morph-playback.test.mjs)
- [x] Lighting supports area and clustered lights, cascades, image-based lighting, physical materials and tone mapping. [Light evidence](docs/guides/three-light-functions.md) · [Environment](packages/render/tests/environment-light.test.ts) · [Tone mapping](packages/render/tests/shader-tone-mapping.test.ts)
- [x] §65 batching supports shaded instances, glyph runs, [atlas grouping](packages/render/tests/texture-atlas.test.ts) and idle upload reuse. [Batching stays opt-in](docs/benchmarks/batching-default-on.md).
- [x] §77 texture support includes [cube, array and 3D uploads](packages/render/tests/texture-dimensions.test.ts), [compressed formats](packages/render/tests/texture-compressed.test.ts), [host surfaces](packages/render/tests/host-texture.test.ts) and asynchronous preparation.
- [x] §96 bounded image, [Basis](packages/assets/tests/bounded-basis.test.ts) and [Draco](packages/assets/tests/bounded-draco.test.ts) decoders shipped within the limits above.
- [x] [#1409e-5](tests/browser/fixtures/addon-scene-trace-page.mjs) tests four harness miss rows. SSR writes nowhere on the shared camera. Four additional reflective-camera rows test hits and distance limits. The reference pass uses the viewport diagonal for its step count. See the [shader ledger](docs/R187-SHADER-ADDONS.md) for the comparison boundaries.

[Archived tracker through 2026-12-14](docs/archive/TODO-2026-12-14.md) · [Earlier closed rows](docs/archive/TODO-DONE.md) · [Decision history](MEMORY.md) · [Changes](CHANGELOG.md)
