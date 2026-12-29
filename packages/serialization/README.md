# @fourjs/serialization

Scene serialization and migrations. Part of [fourJS](../../README.md).

Implements §79–80 of [`docs/SPECIFICATION.md`](../../docs/SPECIFICATION.md); shipped in Phase 11 (§113a). Documents are versioned (`SCENE_FORMAT_VERSION` = 1), canonical, and diff-friendly; round trips are byte-identical.

## What's here

- **Format** — `SceneDocument` / `SceneNodeDocument` / `ComponentDocument` types, `encodeSceneDocument` / `decodeSceneDocument` (canonical JSON text), and validators (`validateSceneDocument`, transform/vector/quaternion document validation).
- **§96 untrusted text** — `decodeSceneDocument(text, limits?)` takes `UntrustedJsonLimits` (`maximumTextLength`, `maximumDepth`; finite defaults) and refuses an over-budget or over-deep document with `UNTRUSTED_INPUT_REJECTED` before `validateNode` recurses. `validateSceneDocument` is deliberately unguarded — it takes values, not text.
- **Serializer** — `serializeScene` / `instantiateScene` over a `ComponentSerializerRegistry` keyed by component class; `createDefaultComponentSerializers` covers the built-in components (including `PoseTarget`).
- **Migrations (§80)** — `SceneMigration` / `SceneMigrationRegistry`, `migrateSceneDocument` / `runSceneMigrations`, with structured warnings.
- **JSON utilities** — `JsonValue` guards (`isJsonObject`, `isJsonArray`, `asJsonObject`) and `cloneJsonValue` (re-exported from `@fourjs/core`, `__proto__`-refusing).
- **`.four` binary package layout (§79)** — `FOUR_BINARY_*` constants (magic, format version `1`, fixed 16-byte header, 8-byte chunk record, §96 byte and chunk ceilings, `u16` `BLOB` key ceiling, section ids, canonical section order) and `FOUR_BINARY_STATUS`, the declaration `docs/COMPATIBILITY.md`'s format-version row is generated from. The layout is specified in [`docs/guides/four-binary.md`](../../docs/guides/four-binary.md). `packages/serialization/tests/binary-format.test.ts` decodes the guide's own tables and asserts they sum to these constants, so a drifting page fails a test rather than misleading the implementer.
- **`.four` binary writer (#1407b) and reader (#1407c)** — `encodeFourBinaryPackage({ document, manifest?, blobs?, preserved? })` emits the 16-byte little-endian header, a `SCEN` payload that is exactly `encodeSceneDocument`'s bytes, an optional canonical `MANI` and one `BLOB` per embedded asset in ascending key order, plus any preserved extension chunks at their original positions. It refuses a package its own reader must reject — a `BLOB` key the manifest does not declare, a duplicate key, a key longer than the `u16` prefix (`INVALID_SCENE_GRAPH`), or a result past the §96 byte and chunk ceilings (`UNTRUSTED_INPUT_REJECTED`). `decodeFourBinaryPackage(bytes)` walks the same layout under §96's bounded-decoding rules, refuses truncation and corrupt input with the JSON reader's own codes, never returns a partial scene, and hands reserved and unknown chunks back as opaque bytes a re-save puts back verbatim. [Writer checks](tests/four-binary-writer.test.ts) · [Reader checks](tests/four-binary-reader.test.ts)

## Limiting scene construction

For documents from outside your application, set `maximumNodes` and `maximumPoints` on `instantiateScene` or `instantiateSceneNodes`. Both counts span the entire document and default to `Infinity`. A finite point limit requires a `pointCountOf` reader. See [the viewer example](../../docs/guides/security-and-untrusted-content.md#limiting-live-nodes-and-authored-points) for reader setup and how to choose limits.

## Scene references and runtime sections (§79)

Within the saved subtree, camera rigs refer to targets by node ID. The reader resolves them after creating all roots. Applications rebind external targets. For world joints, construct `JointBodyReferences` from the physics package over the saved root. Store `encode(joint)` with each joint's options. Construct another index over the reloaded root and call `resolve(endpoints)` to recover its two bodies.

Pass `sections` to `serializeScene` for optional `physics`, `animation` and `replay` JSON records. Validate their application-specific schemas before restoring them. Scene instantiation alone never starts a simulation or a player.

## Known boundaries / staged

- Components without a registered serializer are silently unsaved (documented boundary); restored node ids can collide with the live counter.
- §79 documents deliberately do not carry solver warm-start state — a contact-free save replays bit-identically, an in-contact save diverges only through warm-start; §34 snapshots (`@fourjs/diagnostics`) carry that state.
- The binary `.four` format has a specified layout, declared constants, a writer and a bounded reader. See [`docs/guides/four-binary.md`](../../docs/guides/four-binary.md).

Unit tests are colocated in `tests/` per §92.

Workspace name `@fourjs/serialization`; publishes as `@danielsimonjr/fourjs-serialization`.

Scene documents preserve native LOD groups alongside ordinary groups. Each level records its direct child ID, distance, and hysteresis. Loading reconnects those references after restoring the children, retaining their authored order and the group's automatic switching setting. Camera-specific selection starts fresh when the document loads.
