# Controller, particle and animation compatibility samples

Keep the existing limits. The samples below cover shipped examples and
fixtures at `20fb7c6` for [#1810](https://github.com/danielsimonjr/fourJS/issues/1810).
They give evidence for compatibility with this corpus. They do not establish
a maximum for all authored content.

| Setting                              | Shipped samples                                                                               |                                                  Largest observed | Accepted boundary | First rejected |
| ------------------------------------ | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------: | ----------------: | -------------: |
| `SweptCharacterController.maxSlides` | Player example and five Rapier characters using the default, plus a serializer fixture        | 6 configured, 1 impact per character per fixed step in the replay |                64 |             65 |
| `trail.length`                       | One browser configuration shared by CPU and GPU, three emitter configurations and the default |                                             6 explicit, 8 default |               255 |            256 |
| `parseThreeTrackPath` input          | 59 recorded track names, 27 distinct                                                          |                                              42 UTF-16 code units |             1,024 |          1,025 |

## Swept characters

The [player](../examples/character-controller/main.ts) omits `maxSlides` and
uses 4. The browser test exercises jumping, climbing three stairs and stopping
at a wall. The plane-based patroller uses a different controller. The
[scene round-trip fixture](../packages/physics/tests/serializers.test.ts)
explicitly requests 6.

The [Rapier replay](determinism/helpers/swept-character-scenario.ts) runs five
characters for 300 fixed steps at 60 Hz. Across 1,500 character-steps, the
largest per-step increases in `slideCount` were 1, 1, 1, 0 and 0 for the
walker, stepper, climber, jumper and faller. No step exhausted the budget.
The 209 impacts recorded for the walker accumulated across the entire run.
The counter measures impacts and excludes clear casts, ground checks and
step-up probes. Repeated runs check determinism and add no new scenes.

Retain the default of 4 and the cap of 64. For crowded geometry or a
different solver, inspect `budgetExhaustedSteps` before raising an individual
controller's setting. The [constructor and serializer tests](../packages/physics/tests/swept-character-limits.test.ts)
accept 64 and reject 65 with `RangeError`. The serializer also accepts 1 and
rejects 0.

## Particle trails

The [browser fixture](browser/fixtures/particle-trail-page.mjs) uses a
three-sample history for both CPU and GPU simulations. It compares rollover,
compaction and respawn. The [emitter fixtures](../packages/particles/tests/trail.test.ts)
use 6, 4 and 5 samples. Omitting the length on an enabled trail gives 8.
The browser run exercises only the short history.

The [boundary tests](../packages/particles/tests/trail-length-limit.test.ts)
construct CPU and GPU emitters at 255 and reject 256 with `RangeError`.
A CPU ring retains the newest 255 samples after 265 writes. Keep 255 because
the CPU count uses one unsigned byte. Increasing it would require wider
storage and a new CPU/GPU parity check. For longer visible trails, consider
increasing `minDistance` if coarser sampling suits the effect.

## Three.js channel names

The [corpus test](../packages/animation/tests/three-track-path-limit.test.ts)
walks the `values` in the 15 [recordings](../packages/animation/tests/recorded/)
labeled `three 0.187.0`. Nine files contain string-valued `tracks[].name`
entries. The longest is `pilot."eye".transform.position.position[y]` in the
clip-writing fixture. The measurement excludes standalone track records,
clip names and arbitrary native binding paths.

Keep the 1,024-unit limit on the Three.js channel parser. The namespace,
property and optional index all contribute to JavaScript string length.
An imported namespaced vector track with supplementary characters succeeds
at 1,024 units and raises `TypeError` at 1,025. Projects with deeply nested
exporter paths can map them to shorter unique selectors before parsing.

## Reproduce

Run the [setup commands](../CONTRIBUTING.md#2-commands) first. Browser tests
also need Chromium and the built examples.

```sh
bunx vitest run packages/physics/tests/swept-character-limits.test.ts packages/physics/tests/serializers.test.ts packages/particles/tests/trail{,-length-limit}.test.ts packages/animation/tests/three-track-path-limit.test.ts
bun run test:suites tests/determinism/swept-character.test.ts tests/integration/swept-character.test.ts
bun run examples:build
bun run test:browser tests/browser/character-controller.spec.ts tests/browser/webgpu/particle-trail.spec.ts
```
