---
"@fourjs/serialization": minor
---

Specify the §79 `.four` binary package layout as `FOUR_BINARY_*` constants and `FOUR_BINARY_STATUS`, and generate the format-version row of `docs/COMPATIBILITY.md` from it. Nothing writes or reads a package yet: the `SCEN` payload is exactly `encodeSceneDocument`'s bytes, the header is a fixed 16 little-endian bytes, chunks are 8-byte records with no padding, and `PHYS`/`ANIM`/`REPL` are reserved ids. `FOUR_BINARY_STATUS`'s empty `writes`/`reads` lists are why the generated Writes and Reads cells read `—`; the writer is #1407b and the bounded reader #1407c, and a test fails if the committed table is hand-edited out of sync.
