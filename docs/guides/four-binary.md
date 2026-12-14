# The `.four` binary package layout (§79)

The §79 scene file has two spellings. `*.four.json` is the shipped one: canonical
JSON text that [`@fourjs/serialization`](../../packages/serialization/README.md)
produces with `encodeSceneDocument` and validates with `decodeSceneDocument`.
`*.four` is the binary package. **Its layout is specified and versioned here,
and the writer and the reader both implement it** — the writer is #1407b and
the reader is #1407c, and both build on this page and on the constants this
page is pinned to.

| Written by | Ships today | Where the contract lives                               |
| ---------- | ----------- | ------------------------------------------------------ |
| #1407b     | yes         | this page + `FOUR_BINARY_*` in `@fourjs/serialization` |
| #1407c     | yes         | this page + the same constants                         |

The constants are a live declaration, not a copy of this page:
`docs/COMPATIBILITY.md`'s format-version table is generated from them by
`tools/generate-compatibility.mjs`, and `packages/serialization/tests/binary-format.test.ts`
reads this page's tables and asserts they sum to the exported byte counts. A page
that drifts from the code fails a test rather than misleading a reader.

## Why a container, and not a second schema

A binary package is a **framing** format. The scene section is the exact byte
sequence `encodeSceneDocument` returns, so a `.four` package holds one scene schema
(§79's own) and not a second one that could disagree with it. The manifest section
is the §79 asset manifest — the same `key → { url, hash }` mapping that
[`parseAssetManifest`](../../packages/assets/src/manifest.ts) accepts — and the
remaining sections carry bytes this package is not allowed to interpret.

This is why the container adds no fields, no node types, and no validators of its
own. A reader's job is to find a section and hand its payload to the function that
already owns it; if it grew its own schema the two spellings of a scene could
validate differently, which is the failure §79's "one document, one canonical
form" rule exists to prevent.

## Byte order and the header

All multi-byte integers are **unsigned little-endian**, and every one is read
through `DataView` rather than typed-array aliasing, so a platform whose typed
arrays do not start at a multiple of the element size still reads the same bytes
the same way. Little-endian matches every platform this engine targets and makes a
hex dump read in the same direction as the source that produced it.

The header is `FOUR_BINARY_HEADER_BYTES` = **16** bytes, fixed for version 1:

| Field         | Offset | Bytes | Value                                          |
| ------------- | ------ | ----- | ---------------------------------------------- |
| magic         | 0      | 4     | ASCII `FOUR` = `46 4F 55 52`                   |
| formatVersion | 4      | 2     | `1` (`FOUR_BINARY_FORMAT_VERSION`)             |
| flags         | 6      | 2     | `0` in version 1; any other value is refused   |
| headerBytes   | 8      | 2     | `16`; the offset where the first chunk starts  |
| chunkCount    | 10     | 2     | number of chunk records that follow            |
| byteLength    | 12     | 4     | total package length in bytes, header included |

`headerBytes` exists so a later version can widen the header without moving the
first chunk: a version-1 reader refuses a header smaller than it understands and
skips the bytes it does not, instead of mistaking a future field for a chunk id.
`flags` is the same idea for behaviour rather than length: zero means "no
extension is required to read this package", and a non-zero value is refused, so a
future flag can never be silently ignored by a reader that does not implement it.

## Chunks

Everything after the header is a sequence of chunk records, each
`FOUR_BINARY_CHUNK_HEADER_BYTES` = **8** bytes plus its payload:

| Field        | Offset | Bytes | Value                                   |
| ------------ | ------ | ----- | --------------------------------------- |
| id           | 0      | 4     | exactly four uppercase ASCII characters |
| payloadBytes | 4      | 4     | payload length, payload excluded        |
| payload      | 8      | n     | section bytes, no padding after them    |

There is **no alignment padding**: a chunk starts at the byte where the previous
one ended. Padding would make the byte sequence depend on a choice nobody reads,
and canonical form (below) forbids exactly that.

| Id     | Payload                                                                                                                                                | Written in version 1 |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| `SCEN` | UTF-8 canonical JSON text, exactly `encodeSceneDocument(document)`                                                                                     | by #1407b            |
| `MANI` | UTF-8 canonical JSON asset manifest, keys in ascending UTF-8 byte order                                                                                | by #1407b            |
| `BLOB` | unsigned little-endian `u16` key byte length, UTF-8 key bytes (no NUL), then resource bytes for the rest of the payload — one chunk per embedded asset | by #1407b            |
| `PHYS` | reserved: `u16` adapter-name length, adapter name, solver bytes (§34)                                                                                  | no — reserved        |
| `ANIM` | reserved: opaque animation-state bytes                                                                                                                 | no — reserved        |
| `REPL` | reserved: opaque §34 replay bytes                                                                                                                      | no — reserved        |

`SCEN` is present in every package and at most once. `MANI` is optional and at
most once. `BLOB` repeats, once per key, and a `BLOB` key that `MANI` does not
declare is refused with `INVALID_SCENE_GRAPH` — a payload nothing refers to is
dead weight a reader would silently keep. A `MANI` key with no `BLOB` is
legitimate: the manifest is §79's map from logical key to URL and hash, and an
asset fetched from a URL is not embedded.

`PHYS`, `ANIM` and `REPL` are §79's "separate optional sections so static scene
definitions remain clean". Their ids are reserved in version 1 — a future version
defines their payloads without renumbering anything — and a version-1 reader
neither writes nor interprets them.

For JSON state, pass a `sections` option to `serializeScene`. Its optional
`physics`, `animation` and `replay` objects are top-level fields in the
`SCEN` document. The reader validates and freezes JSON without running it.
The host validates the application-specific schema before restoring state.
Omitting all three fields keeps static documents byte-identical. Older readers
can discard unfamiliar JSON fields, so use a matching reader for stateful files.

A re-saving writer takes those chunks back through the `preserved` input: one
`{ id, bytes, position }` entry per preserved chunk, where `position` counts the
written sections that preceded it. The writer re-emits each entry immediately
before written section `position` (the last group after the final written
section), never copying more than the bytes it was handed and never
interpreting any of them, so a load/save cycle on an already-valid file is
byte-identical.

Inside a `BLOB` payload the key length is an unsigned 16-bit little-endian
integer counting the key bytes that follow. Those key bytes are UTF-8 (no
terminator). Every byte after the key is the embedded resource; the sum of the
two-byte prefix, the key, and the resource must equal `payloadBytes`. The
prefix cannot name a key longer than `FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES` =
**65 535** UTF-8 bytes (`u16` max). That ceiling sits well below
`FOUR_BINARY_MAXIMUM_BYTES` (32 MiB) and `@fourjs/core`'s
`DEFAULT_MAXIMUM_TEXT_LENGTH`; it is a field-width bound, not a second §96
package budget. A writer refuses a longer key rather than truncating it. A
`payloadBytes` smaller than `2 + keyLength`, or a key that is not valid UTF-8,
fails rule 4 or 5 below.

**Well-formed manifest and `BLOB` keys.** Every manifest key and every `BLOB`
key must be well-formed Unicode: no lone surrogate code units. The writer and
reader share one gate (`assertPackageKey` in `@fourjs/serialization`): empty keys
are refused as empty, not as ill-formed, and ill-formed keys are refused with
`INVALID_SCENE_GRAPH` rather than letting `TextEncoder` replace a surrogate with
U+FFFD (bytes `EF BF BD`), which would let two distinct JavaScript strings share
the same UTF-8 bytes and break ascending-key order and determinism. A manifest
key named `__proto__` is an ordinary row, assigned with `Object.defineProperty`
on decode so `JSON.parse`'s own-key semantics cannot re-parent the manifest
object. Accepted keys are sorted and written by their UTF-8 bytes; that order is
total because well-formed strings encode injectively. `MANI` `url` and `hash`
values, and the `SCEN` document, are not UTF-8-encoded as raw strings: they
pass through `JSON.stringify`, which escapes a lone surrogate as `\udXXX`, so
those fields round-trip without U+FFFD substitution.

**One row per `MANI` key in the wire text.** `JSON.parse` last-wins on duplicate
top-level keys, which would silently drop manifest rows and break byte-identical
re-save. The reader scans the `MANI` payload text and refuses a repeated key
with `INVALID_SCENE_GRAPH` before it builds the in-memory manifest.

## Writer (#1407b)

`encodeFourBinaryPackage({ document, manifest?, blobs?, preserved? })` in
[`@fourjs/serialization`](../../packages/serialization/README.md)'s
`four-binary-writer.ts` emits exactly
the bytes above: the header, a `SCEN` chunk whose payload is
`encodeSceneDocument(document)`'s UTF-8 bytes, an optional `MANI` chunk in
canonical key order, one `BLOB` chunk per embedded asset in the same order, and
every `preserved` chunk re-emitted at the position it was read at (§80).
It writes `PHYS`, `ANIM` and `REPL` never, and it refuses with
`INVALID_SCENE_GRAPH` a manifest or `BLOB` key that is not well-formed Unicode,
a `blobs` argument that is not an array, a `BLOB` whose key the manifest does
not declare, a key that repeats, and a key longer than the `u16` prefix. A
package past the §96
byte or chunk ceiling is refused with `UNTRUSTED_INPUT_REJECTED`, naming the
limit and the measurement that broke it — a writer does not emit a file its own
reader must reject.

## Reader semantics (#1407c)

`decodeFourBinaryPackage(bytes)` in
[`@fourjs/serialization`](../../packages/serialization/README.md)'s
`four-binary-reader.ts` walks the
header and the chunk records and returns `{ document, manifest?, blobs?,
preserved? }`: the scene document from the `SCEN` payload via
`decodeSceneDocument`, the manifest rows from the `MANI` payload validated by
the same row check the writer applies, one `{ key, bytes }` per `BLOB` chunk in
key order, and every reserved or unknown chunk as opaque `{ id, bytes,
position }` entries. Passing the decoded result back to
`encodeFourBinaryPackage` re-emits the package byte for byte.

These rules are in addition to version negotiation and the §96 length checks
below. They do not interpret reserved or unknown payloads; preservation rules
still apply to chunks whose ids this build does not define.

**Required and duplicate known sections.** `SCEN` must be present exactly once.
A package with no `SCEN` chunk is refused with `FourError` code
`INVALID_SCENE_GRAPH`. A second `SCEN` chunk is refused with
`INVALID_SCENE_GRAPH`, and a second `MANI` chunk is refused with
`INVALID_SCENE_GRAPH` as well. The reader does not keep the first and warn, and
it does not return a partial scene. A `MANI` payload that is a JSON object
declaring no key is refused with `INVALID_SCENE_GRAPH` for the same reason: the
canonical form writes no `MANI` chunk for an empty manifest, so a package
carrying one could not be re-saved byte-identically.

**Canonical order for known written sections.** After the header, each chunk
whose id is `SCEN`, `MANI`, or `BLOB` must appear in the same relative order
as `FOUR_BINARY_SECTION_ORDER`: `SCEN` before any `MANI` or `BLOB`,
`MANI` before any `BLOB`, and `BLOB` chunks in ascending UTF-8 byte order of
their keys. If a known written section is out of canonical order (for example
`MANI` before `SCEN`), the reader refuses the package with
`INVALID_SCENE_GRAPH`. That is stricter than preserving arrival order, but it
does not conflict with §79 extension preservation.

Unknown four-character ids (anything outside `FOUR_BINARY_SECTION_IDS`) and
reserved ids (`PHYS`, `ANIM`, `REPL`) **may appear before, between, or after**
`SCEN` / `MANI` / `BLOB`. They do not enter the canonical-order check: a
package `EXTN`, `SCEN`, `PHYS`, `MANI`, `BLOB` is valid if the written ids
still appear in that relative order. The reader leaves those chunks where they
were read. A first-authoring writer emits reserved ids only after the written
sections; a writer that re-saves a _valid_ package keeps unknown and reserved
chunks in their original positions relative to their neighbours, and still
emits `SCEN`, `MANI`, and `BLOB` in canonical relative order, so a load/save
cycle on an already-valid file is byte-identical.

**Zero-length chunk payloads.** `payloadBytes` may be `0` for an unknown
four-character id or for a chunk this build preserves but does not interpret
(including reserved ids when a future writer emits them with an empty payload).
`payloadBytes` may not be `0` for `SCEN`, `MANI`, or `BLOB`: each of those is
refused with `INVALID_SCENE_GRAPH`, because an empty scene or manifest is not a
§79 document and a `BLOB` must contain at least the two-byte key-length prefix.

## Canonical form: one scene, one byte sequence

Two packages carrying the same document are byte-identical. That is a property of
the writer, and it is what makes a `.four` file reproducible in a build and
comparable in a review:

- chunks appear in the order `SCEN`, `MANI`, `BLOB` (ascending key), `PHYS`,
  `ANIM`, `REPL` — the order the writer emits, never the order a reader happened
  to see;
- the scene and manifest payloads are already canonical text, so their bytes are
  fixed by §79's own canonical rebuild;
- no padding, no timestamps, no writer identity, no random ids, no compression and
  no encryption in version 1. A header field that varied per write would defeat
  the whole property, which is why the header has none.

- A **reader must preserve** a chunk whose id it does not know — §79 requires
  "capable of preserving unknown extension data" — and the writer that follows must
  emit it in its original position relative to its neighbours. Preservation is not
  interpretation: the payload stays opaque bytes, and a version-1 reader never
  executes one — it never becomes a scene node, a resource key, or code.

- **Byte-identical re-save for valid on-disk packages.** When a package's
  `SCEN` payload is already canonical scene text, a load through
  `decodeFourBinaryPackage` and a save through `encodeFourBinaryPackage` are
  byte-identical if the file was valid: the decoded value carries
  `manifestPayloadBytes` (the exact `MANI` bytes read) and `headerExtensionBytes`
  (header bytes `[16, headerBytes)` when the header is wider than 16), and the
  writer re-emits those only while they still describe the package being saved.
  An edited, added, or removed live `manifest` row rebuilds canonical `MANI`
  text instead of the stale original bytes. `headerExtensionBytes` is padding
  after the 16-byte prefix; `formatVersion`, `flags`, `headerBytes`,
  `chunkCount`, and `byteLength` are always rewritten from the package being
  saved, so a later edit that changes the chunk table cannot keep a stale
  header word. A writer-authored package is already canonical, so those fields
  are absent.

## Version negotiation (§80, §90)

`FOUR_BINARY_FORMAT_VERSION` is **1**, and it is independent of package semantic
versioning: a `.four` file's version moves only when the container's _shape_
changes, never because a package released. This is the same rule
`SCENE_FORMAT_VERSION` follows, and `docs/COMPATIBILITY.md` publishes both in one
generated table.

- A package declaring `formatVersion` other than 1 is refused with `FourError`
  code `SERIALIZATION_VERSION_MISMATCH`, whose message names both the declared and
  the supported number (`context: { expected, found }`). It is not migrated
  implicitly and it is never partially read.
- A package whose `flags` is not zero is refused with `UNTRUSTED_INPUT_REJECTED`
  and `context: { limitName: "flags", limit: 0, observed }` — the same third state
  the §96 text-length guard uses, because the file asks for behaviour the reader
  does not have.
- A bump to version 2 ships a §80 migration path for the scene section at the same
  time: the scene document keeps its own `formatVersion`, and the two numbers are
  allowed to differ, so a container bump does not have to rewrite the scene.

## Bounded decoding (§96)

The container is external content. Every length in it is attacker-controlled until
it has been compared with bytes that are actually there, and the reader's first
act on each field is that comparison — never an allocation sized from it.

| Bound               | Value                     | Constant                     |
| ------------------- | ------------------------- | ---------------------------- |
| total package bytes | 33 554 432 (32 MiB)       | `FOUR_BINARY_MAXIMUM_BYTES`  |
| chunk records       | 4096                      | `FOUR_BINARY_MAXIMUM_CHUNKS` |
| chunk payload       | whatever the total leaves | —                            |

The rules a reader applies, in order:

1. **length first** — a package longer than `FOUR_BINARY_MAXIMUM_BYTES` is refused
   with `UNTRUSTED_INPUT_REJECTED` before the header is read;
2. **header complete** — fewer than `headerBytes` bytes, or a `headerBytes` smaller
   than 16, or a `headerBytes` past `byteLength`, is a truncation;
3. **`byteLength` agrees with the input** — a package whose declared length differs
   from the array handed in is refused rather than read up to the shorter of the
   two, because the difference is either truncation or trailing garbage and both
   mean the file is not what it says;
4. **each chunk fits** — `payloadBytes` greater than the remaining bytes is a
   truncation, and the chunk count must be reached exactly at the last byte; a
   chunk that would run past `byteLength` is never allocated;
5. **text is decoded strictly** — the scene and manifest payloads are decoded as
   UTF-8 with errors fatal, so invalid bytes are a refusal and not a replacement
   character that quietly becomes part of a node name;
6. **nothing in a payload is executed** — a `PHYS` payload is opaque solver bytes,
   `ANIM` and `REPL` are opaque, and no section is ever evaluated as script,
   imported as a module, or used as a shader source (§96).

A package truncated in the middle fails rule 2, 3, or 4 and throws `FourError`
with code `UNTRUSTED_INPUT_REJECTED` — the same code `decodeSceneDocument` uses
for §96 length refusals on scene text, and the same code rule 1 uses for an
oversize package, not a container-specific code. It does
not return a partial scene. A package whose `SCEN` payload is text that is
not a §79 document fails inside `decodeSceneDocument` — the container does not
pre-validate the scene, because the function that owns the schema is the only place
that can say what a valid scene is.

## What this page does not define

- **No checksum in version 1.** Integrity comes from the transport and, for an
  asset, from the manifest's content hash (§76), which is verified per asset
  already. A container-level CRC would be a second integrity mechanism with no
  reader today; adding one is a version-2 decision, recorded when a consumer needs
  it.
- **No compression and no encryption.** §79 asks for canonical, diff-friendly
  documents; a compressed section is neither, and §96's size bound is enforced
  before decompression would be.
- **No streaming layout.** A package is read whole, inside the byte bound above.
  A reader that wants to stream a large asset can address the `BLOB` chunk's offset
  directly once it has parsed the chunk table, and that is a reader feature
  (#1407c), not a change to the bytes.

## Constants, and where each number on this page comes from

| Number on this page                    | Exported constant                                  |
| -------------------------------------- | -------------------------------------------------- |
| magic `46 4F 55 52`                    | `FOUR_BINARY_MAGIC` (`"FOUR"`)                     |
| format version `1`                     | `FOUR_BINARY_FORMAT_VERSION`                       |
| header `16` bytes                      | `FOUR_BINARY_HEADER_BYTES`                         |
| chunk header `8` bytes                 | `FOUR_BINARY_CHUNK_HEADER_BYTES`                   |
| 32 MiB total                           | `FOUR_BINARY_MAXIMUM_BYTES`                        |
| 4096 chunk records                     | `FOUR_BINARY_MAXIMUM_CHUNKS`                       |
| 65 535 UTF-8 `BLOB` key bytes          | `FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES`               |
| `SCEN`, `MANI`, `BLOB` and their order | `FOUR_BINARY_SECTION_ORDER`                        |
| the three reserved ids                 | `FOUR_BINARY_RESERVED_SECTION_IDS`                 |
| all six ids                            | `FOUR_BINARY_SECTION_IDS`, `isFourBinarySectionId` |

All of them are exported by `@fourjs/serialization` (and therefore by the umbrella
`fourJS/serialization`). The package's README records both halves; this page is
the contract they implement.
