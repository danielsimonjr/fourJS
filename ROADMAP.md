# fourJS Roadmap

The release ladder below is **normative** — it reproduces §94 (Release Strategy) of
[`docs/SPECIFICATION.md`](docs/SPECIFICATION.md). Everything else on this page (phase
mapping, MVP notes) is guidance that points back at the spec and the implementation plan.

fourJS 0.1.0 was released on 2026-09-13. The release shipped 24 packages under
the `@danielsimonjr` npm scope, including the `@danielsimonjr/fourjs` umbrella
package. [Release notes](https://github.com/danielsimonjr/fourJS/releases/tag/v0.1.0)
and [published npm package](https://www.npmjs.com/package/@danielsimonjr/fourjs/v/0.1.0).

The table below gives the planned scope of each milestone. The §120 MVP audit
records all 43 MVP requirements shipped. See the test evidence in [AUDIT-120.md](docs/AUDIT-120.md). The
historical S-1 through S-8 staging notes there record how that tiering was
resolved (named layers, colliders, debug overlays, paths, lighting, text, glTF
and §93 guides). Three.js r187 functional parity is tracked separately in
[R187-PARITY-STATUS.md](docs/R187-PARITY-STATUS.md).

## Post–§120 follow-ups (checked against code, 2026-12-14)

These rows are not §94 release gates; they widen shipped MVP tiers or close
parity packets. Prefer marking complete here over deleting history.

| Follow-up                                                             | Status              | Evidence                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §79 `.four` binary layout, writer and reader (#1407)                  | **Complete**        | `packages/serialization/src/four-binary-writer.ts`, `four-binary-reader.ts`; PRs [#1494](https://github.com/danielsimonjr/fourJS/pull/1494) (#1407a), [#1504](https://github.com/danielsimonjr/fourJS/pull/1504) (#1407b), [#1518](https://github.com/danielsimonjr/fourJS/pull/1518) (#1407c)                        |
| §46 named layers → physics filtering and §70 effect inclusion (#1412) | **Complete**        | `tests/integration/scene-layers.test.ts`, `packages/render/tests/effect-pass-layers.test.ts`; PRs [#1501](https://github.com/danielsimonjr/fourJS/pull/1501) (#1412a), [#1530](https://github.com/danielsimonjr/fourJS/pull/1530) (#1412b)                                                                            |
| §51 `Path.offset` with §58 joins and caps (#1413a)                    | **Complete**        | `packages/geometry/src/path.ts`; `packages/geometry/tests/path-offset.test.ts`; PR [#1502](https://github.com/danielsimonjr/fourJS/pull/1502)                                                                                                                                                                         |
| §51 crossing/touching contours via `Path.fillRings` (#1413b)          | **Complete**        | `packages/geometry/tests/path-bowtie.test.ts`; `tests/browser/path-bowtie.spec.ts`; PR [#1506](https://github.com/danielsimonjr/fourJS/pull/1506)                                                                                                                                                                     |
| §56 automatic paragraph bidi for shaped layout (#1411a)               | **Complete**        | `packages/text/tests/bidi-paragraph.test.ts`; PR [#1531](https://github.com/danielsimonjr/fourJS/pull/1531)                                                                                                                                                                                                           |
| §56 multi-font fallback on the shaping path (#1411b)                  | **Complete**        | `packages/text/tests/font-fallback.test.ts`; PR [#1532](https://github.com/danielsimonjr/fourJS/pull/1532)                                                                                                                                                                                                            |
| §46 pointer layers and §56 word spacing and vertical alignment        | **Complete**        | [Layer filters](https://github.com/danielsimonjr/fourJS/pull/1580) and [text layout](https://github.com/danielsimonjr/fourJS/pull/1581)                                                                                                                                                                               |
| Type-aware lint on a clean checkout (#1457)                           | **Complete**        | `tools/lint.mjs`; PR [#1468](https://github.com/danielsimonjr/fourJS/pull/1468)                                                                                                                                                                                                                                       |
| §56 rich spans (#1411c) and text on a path (#1411d)                   | **Complete**        | Grapheme-aligned span styling [#1541](https://github.com/danielsimonjr/fourJS/pull/1541) and tangent-oriented glyphs [#1545](https://github.com/danielsimonjr/fourJS/pull/1545). See the [typography audit](docs/AUDIT-120.md) for remaining layout limits.                                                           |
| §52 antialias fringe and segment-local path rebuild (#1413c–d)        | **Complete**        | Centred fill coverage [#1540](https://github.com/danielsimonjr/fourJS/pull/1540) and incremental opaque round strokes [#1544](https://github.com/danielsimonjr/fourJS/pull/1544). Other stroke styles still use whole-path tessellation.                                                                              |
| r187 shader add-on comparisons (#1409)                                | **Complete**        | [52-module ledger](docs/R187-SHADER-ADDONS.md) with fixed inputs and differences. Volume and refraction [#1539](https://github.com/danielsimonjr/fourJS/pull/1539), auxiliary exports [#1543](https://github.com/danielsimonjr/fourJS/pull/1543) and SMAA [#1546](https://github.com/danielsimonjr/fourJS/pull/1546). |
| Affine volume emission (#1508)                                        | **Complete**        | [#1538](https://github.com/danielsimonjr/fourJS/pull/1538) verifies world-space sample lengths for shear and unequal scales on both backends.                                                                                                                                                                         |
| Physical device checks (#1414)                                        | **Deferred**        | On 2026-12-15 the owner deferred all six checks until suitable hardware is available. [Measurement requirements](docs/R187-PARITY-STATUS.md#physical-device-evidence) and runner limits [#1537](https://github.com/danielsimonjr/fourJS/pull/1537).                                                                   |
| r187 public surface (#1415)                                           | **Review complete** | [Export families](docs/R187-PUBLIC-EXPORTS.md), [class methods](docs/R187-METHOD-EVIDENCE.md) and [directory comparisons](docs/R187-PARITY-STATUS.md). The evidence covers specific operations and records unsupported cases.                                                                                         |

## Releases (§94)

| Release | Scope (§94)                                                               |
| ------- | ------------------------------------------------------------------------- |
| **0.1** | math, scene, time, and basic WebGL rendering                              |
| **0.2** | native 2D shapes, sprites, text, and picking                              |
| **0.3** | 3D meshes, materials, lights, shadows, and mixed scenes                   |
| **0.4** | motion, tweens, timelines, and path animation                             |
| **0.5** | first physics adapter, bodies, colliders, forces, and collision events    |
| **0.6** | joints, motors, animation-physics blending, and replay                    |
| **0.7** | assets, glTF, serialization, UI, and accessibility                        |
| **0.8** | WebGPU preview, render graph, compute particles, and workers              |
| **0.9** | optimization, conformance, API stabilization, and production trials       |
| **1.0** | stable API, stable scene format, compatibility policy, full documentation |

## Dates

**No dates are set up front.** §94 defines an ordered ladder of scope, not a calendar. A
target date is fixed per release, when the preceding release closes and the next one's work
packets are decomposed. Any date published for 0.1 says nothing about 0.2.

## MVP

The MVP contents are defined by **§120 (MVP Requirements)** of
[`docs/SPECIFICATION.md`](docs/SPECIFICATION.md) — read that section as the authority; it is
not restated here. In outline it covers Scene, Time and Motion, Animation, Physics,
Rendering, Interaction, and Tooling, and it deliberately narrows the surface: **WebGL 2
only, one solver adapter, basic 2D/3D primitives**.

§120 calls its list "the first meaningful release" without naming a release number. Its
contents span the 0.1–0.5 rungs above plus the interaction and tooling items, so the §120
checklist is not complete at 0.1; treat it as a gate on the early ladder as a whole rather
than on any single release.

## Phases and how they map to releases

The executable plan is [`docs/plans/IMPLEMENTATION_PLAN.md`](docs/plans/IMPLEMENTATION_PLAN.md)
(phases 0–11, spec §103–§113a, decomposed into work packets). **That plan is the authority
on which phase delivers what**; the mapping below is indicative only, because §94's rungs
and the plan's phases are not a one-to-one correspondence.

| Release | Phases that feed it                                                                                                               |
| ------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 0.1     | Phases 0–2 (foundation, math/scene/time, motion foundation), with phase 3's renderer foundation supplying "basic WebGL rendering" |
| 0.2     | Phases 3 / 3a (renderer foundation; input, picking, dragging, sprites, MVP-tier text)                                             |
| 0.3     | Continued renderer work after phase 3a — 3D materials, lights, shadows, mixed scenes; no dedicated numbered phase                 |
| 0.4     | Phase 4 (animation core), building on phase 2's motion foundation                                                                 |
| 0.5     | Phase 5 (physics API + first solver adapter)                                                                                      |
| 0.6     | Phases 6 (joints), 7 (physics-animation blending), and 10 (replay, snapshots, diagnostics)                                        |
| 0.7     | Phase 11 (assets, serialization, UI, tooling)                                                                                     |
| 0.8     | Phase 9 (particles and GPU motion) plus the WebGPU backend                                                                        |
| 0.9     | Hardening, conformance, and API stabilization across all packages                                                                 |
| 1.0     | Stabilization only: freeze the API and scene format, publish the compatibility policy and documentation                           |

Two seams worth naming explicitly:

- **Phase 8 (advanced motion — steering, IK, PID; §111)** has no line of its own in §94. It
  is scheduled by the implementation plan, not by the release ladder.
- **Release 0.3** likewise has no dedicated phase; it is renderer work that continues past
  the phase 3a exit.

Neither seam is licence to amend §94 or §103–§113a. Where this page and the specification
disagree, the specification wins.
