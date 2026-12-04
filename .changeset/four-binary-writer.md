---
"@fourjs/serialization": minor
---

Write the §79 `.four` binary package: `encodeFourBinaryPackage({ document, manifest?, blobs? })` emits the 16-byte little-endian header, a `SCEN` payload that is exactly `encodeSceneDocument`'s bytes, an optional canonical `MANI`, and one `BLOB` per embedded asset in ascending key order. The writer refuses what the reader must reject — an undeclared or duplicate `BLOB` key, a key past the `u16` prefix (`INVALID_SCENE_GRAPH`), and a package past the §96 byte/chunk ceilings (`UNTRUSTED_INPUT_REJECTED`). `FOUR_BINARY_STATUS.writes` becomes `1`, so the generated format-version row shows Writes `1` and Reads `—`; the bounded reader is #1407c.
