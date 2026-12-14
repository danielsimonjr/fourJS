# fourJS tasks

Use this list for active work. Keep the supporting tests and scope limits with each change. The [roadmap](ROADMAP.md) records shipped features.

## Three.js functional parity

The [Phase 2 index](https://github.com/danielsimonjr/fourJS/issues/1415) links 31 follow-ups. The parent closed when the issues and the [score guard](tools/check-parity-score.mjs) were in place. Each child tracks its own comparisons.

- [ ] Review [513 names outside TSL](https://github.com/danielsimonjr/fourJS/issues/1548) and [class methods by family](https://github.com/danielsimonjr/fourJS/issues/1549). A recognized call can be setup or cleanup. Credit a comparison only after reviewing the assertion.
- [ ] Work through the [eight partial core directories](docs/R187-PARITY-STATUS.md#core-source-directories) (#1550–1557) and [21 partial add-on directories](docs/R187-PARITY-STATUS.md#add-on-families) (#1558–1578). Record tested parameters, backend differences and unsupported cases in the corresponding ledger.

Run `node tools/check-parity-score.mjs --verify` after a frozen install. The score covers 1,332 distinct public names across the three entry points. TSL has 815 credited names out of 819. The four raw-source helpers stay excluded under [RFC 0012](docs/rfcs/0012-shader-source-compatibility.md).

## Implementation follow-ups

- [x] Complete named-layer pointer filtering and check debug and editor draw order (§46). Physics and effect inclusion already have [integration](tests/integration/scene-layers.test.ts) and [effect](packages/render/tests/effect-pass-layers.test.ts) coverage. [#1580](https://github.com/danielsimonjr/fourJS/pull/1580)
- [x] Add vertical alignment and word spacing to [text layout](packages/text/src/text-layout.ts) (§56). Bidi, font fallback, rich spans and path layout landed in [#1411](https://github.com/danielsimonjr/fourJS/issues/1411). [#1581](https://github.com/danielsimonjr/fourJS/pull/1581)
- [x] Preserve conic paint parameters and antialias fringe widths in [scene documents](packages/fourjs/src/scene-serializers.ts) (§58, §79). [#1583](https://github.com/danielsimonjr/fourJS/pull/1583)
- [ ] Extend [cutout shadow coverage](https://github.com/danielsimonjr/fourJS/issues/1387) to lit, sprite and skinned casters on WebGL2 and WebGPU.
- [x] Use texture palettes for shadow and ID passes when a rig exceeds 48 joints. [Palette layout](packages/render/src/skin-palette.ts) [#1584](https://github.com/danielsimonjr/fourJS/pull/1584) and [#1582](https://github.com/danielsimonjr/fourJS/pull/1582)
- [x] Check adjacent SVG arc endpoints for spurious seam segments. [SVG path conversion](packages/geometry/src/svg-path.ts) [#1589](https://github.com/danielsimonjr/fourJS/pull/1589)
- [ ] Support trail history and ribbons for GPU particle simulation. The [CPU trail suite](packages/particles/tests/trail.test.ts) documents the current GPU refusal.
- [x] Check regional GPU picking against [RFC 0005](docs/rfcs/0005-pixel-picking.md). Regional pixel readback alone does not resolve object IDs. [#1587](https://github.com/danielsimonjr/fourJS/pull/1587)

## Verification scope

- **Owner hardware runs** remain with [#1414](https://github.com/danielsimonjr/fourJS/issues/1414). Record physical graphics, §86 timing, touch and raw-pointer permissions, direct worker presentation, headset features and driver residency in the [device table](docs/R187-PARITY-STATUS.md#physical-device-evidence).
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
