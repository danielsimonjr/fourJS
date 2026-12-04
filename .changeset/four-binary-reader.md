---
"@fourjs/serialization": minor
---

Read the §79 `.four` binary package: `decodeFourBinaryPackage(bytes)` walks the same layout `encodeFourBinaryPackage` writes under §96's bounded-decoding rules, refusing truncation, hostile length fields, a bad magic, non-zero `flags` and an unsupported version with the JSON reader's own `UNTRUSTED_INPUT_REJECTED` / `SERIALIZATION_VERSION_MISMATCH` codes and never returning a partial scene. The `SCEN` payload decodes through `decodeSceneDocument` untouched; reserved and unknown chunks come back as opaque `{ id, bytes, position }` entries the writer's new optional `preserved` input re-emits verbatim, so write → read → write is byte-identical. `FOUR_BINARY_STATUS.reads` becomes `1`, so the generated format-version row shows Writes `1`, Reads `1`.
