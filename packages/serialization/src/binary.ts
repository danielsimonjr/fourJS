/**
 * The §79 `.four` binary package — its declared layout, and the constants the
 * writer beside it emits.
 *
 * §79 gives the human-readable scene file (`.four.json`, implemented in
 * `format.ts`) and permits a binary package (`.four`). This module is the
 * binary package's contract written down as constants: the magic, the format
 * version, the fixed header and chunk-record widths, the byte and chunk-count
 * bounds §96 requires, and the section ids. The layout itself — field offsets,
 * canonical chunk order, and the bound each length is compared against — is
 * [`docs/guides/four-binary.md`](../../../docs/guides/four-binary.md), and the
 * test beside this module reads that page and asserts it still sums to these
 * numbers.
 *
 * ## Why the constants live here and not in a writer
 *
 * The plan split the format across three packets: this one declares the
 * layout, #1407b added the writer
 * ([`four-binary-writer.ts`](./four-binary-writer.ts)), and #1407c added the
 * bounded reader ([`four-binary-reader.ts`](./four-binary-reader.ts)).
 * Declaring the numbers first is what lets the
 * §90 format-version table in `docs/COMPATIBILITY.md` be *generated* from a
 * live declaration instead of hand-copied — the same rule the solver and
 * renderer tables follow — and it is what makes the guide checkable: a table of
 * offsets with no code behind it is prose, and prose has no type checker.
 *
 * Two decisions are load-bearing and therefore stated as values rather than
 * left to the writer:
 *
 * - **Little-endian, everywhere.** Every multi-byte integer is unsigned
 *   little-endian, so a hex dump reads in the same direction as the source that
 *   produced it. A writer that used the host's byte order would produce a file
 *   that is not reproducible across platforms, which §79's "deterministic"
 *   goal forbids.
 * - **No padding between chunks.** A chunk begins at the byte where the
 *   previous one ended. Alignment padding would make the byte sequence depend on
 *   a layout choice no reader consults, and two writers could then disagree
 *   about bytes that mean nothing.
 *
 * ## Versioning is independent of package versioning (§80, §90)
 *
 * {@link FOUR_BINARY_FORMAT_VERSION} moves only when the container's *shape*
 * changes — never because a package released. It is a separate number from
 * {@link SCENE_FORMAT_VERSION}: the scene section is a scene document and keeps
 * its own version, so a container bump does not have to rewrite the scene, and
 * the two may legitimately differ.
 *
 * A package declaring any other `formatVersion` is refused with
 * `SERIALIZATION_VERSION_MISMATCH` naming both numbers — never migrated
 * implicitly and never partially read. A package whose `flags` word is not zero
 * is refused with `UNTRUSTED_INPUT_REJECTED`: the file asks for behaviour this
 * reader does not have, which is exactly the "not something we are willing to
 * look at" answer that code carries, rather than a guess at what the flag means.
 */

/**
 * The four header bytes that identify a `.four` package.
 *
 * ASCII `FOUR` — bytes `46 4F 55 52`. A reader compares all four before it
 * believes anything else in the file, so a `.four.json` handed to a binary
 * reader fails at the first four bytes instead of at a length field that
 * happens to parse.
 */
export const FOUR_BINARY_MAGIC = "FOUR";

/**
 * The container format version this build specifies **and writes**.
 *
 * {@link FOUR_BINARY_STATUS} records that #1407b's writer emits version `1`
 * and #1407c's reader accepts it.
 *
 * `1`. §80 makes format versioning independent of package semantic versioning,
 * so this number moves only when the container's shape changes, and every bump
 * ships a migration path for the scene section at the same time.
 */
export const FOUR_BINARY_FORMAT_VERSION = 1;

/**
 * Header bytes in version 1, fixed for the version: magic, format version,
 * flags, header width, chunk count, and total package length.
 *
 * `headerBytes` is itself a header field so a later version can widen the
 * header without moving the first chunk. A version-1 reader refuses a header it
 * cannot fit and skips the bytes it does not know, rather than mistaking a
 * future field for the beginning of a chunk record.
 */
export const FOUR_BINARY_HEADER_BYTES = 16;

/**
 * One chunk record's fixed part, before its payload: a four-byte id and a
 * four-byte payload length.
 *
 * The payload begins immediately after, with no alignment padding, and the next
 * record begins immediately after the payload.
 */
export const FOUR_BINARY_CHUNK_HEADER_BYTES = 8;

/**
 * The §96 ceiling on a whole package, in bytes — 32 MiB.
 *
 * A reader compares the input's length against this before it reads the header,
 * so an oversized or hostile response is refused without an allocation sized
 * from anything inside it. The number matches `@fourjs/core`'s
 * `DEFAULT_MAXIMUM_TEXT_LENGTH` so one authored scene does not become
 * acceptable as `.four.json` and unacceptable as `.four`.
 */
export const FOUR_BINARY_MAXIMUM_BYTES = 33_554_432;

/**
 * The §96 ceiling on chunk records in one package — 4096.
 *
 * `BLOB` repeats once per embedded asset, so this bounds a package that
 * declares thousands of tiny sections whose headers alone would exceed the byte
 * bound; a reader refuses the count before walking the records.
 */
export const FOUR_BINARY_MAXIMUM_CHUNKS = 4096;

/**
 * The ceiling on a `BLOB` key's UTF-8 byte length — `u16` max, 65 535.
 *
 * The on-wire prefix is an unsigned 16-bit little-endian length, so a longer
 * key cannot be encoded. This is a field-width bound, not a second §96 package
 * budget: it is far below {@link FOUR_BINARY_MAXIMUM_BYTES} and below
 * `@fourjs/core`'s `DEFAULT_MAXIMUM_TEXT_LENGTH`.
 */
export const FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES = 65_535;

/**
 * The section ids this format defines, in the order a writer emits them.
 *
 * Declared as a value rather than described in prose because the order *is* the
 * canonical form: two packages carrying the same document are byte-identical
 * only if every writer agrees on where each section goes. `SCEN` is present
 * once in every package; `MANI` is optional and at most once; `BLOB` repeats,
 * once per key, in ascending key order.
 *
 * `PHYS`, `ANIM` and `REPL` are §79's "separate optional sections so static
 * scene definitions remain clean". Their ids are reserved here so a future
 * version can define their payloads without renumbering anything, but no
 * version-1 package carries one: they are spelled in
 * {@link FOUR_BINARY_RESERVED_SECTION_IDS} rather than in this list.
 */
export const FOUR_BINARY_SECTION_ORDER = /* @__PURE__ */ Object.freeze([
  "SCEN",
  "MANI",
  "BLOB",
] as const);

/** Every section id, written or reserved, as a union. */
export type FourBinarySectionId =
  (typeof FOUR_BINARY_SECTION_ORDER)[number] | "PHYS" | "ANIM" | "REPL";

/**
 * Section ids reserved for payloads this version neither writes nor
 * interprets.
 *
 * A reserved chunk in an input is **preserved**, never executed: §79 requires
 * the format to preserve unknown extension data, and preservation means the
 * bytes and their position survive a load and a re-save. It does not mean they
 * become a node, a resource, or code (§96).
 */
export const FOUR_BINARY_RESERVED_SECTION_IDS: readonly FourBinarySectionId[] =
  /* @__PURE__ */ Object.freeze(["PHYS", "ANIM", "REPL"]);

/**
 * Every section id this format names, written first in canonical order, then
 * reserved.
 *
 * A reader that meets an id outside this list preserves the chunk and reports
 * nothing — an unknown 4-character id is extension data, an unknown *shape* is
 * what version negotiation refuses.
 */
export const FOUR_BINARY_SECTION_IDS: readonly FourBinarySectionId[] =
  /* @__PURE__ */ Object.freeze([
    ...FOUR_BINARY_SECTION_ORDER,
    ...FOUR_BINARY_RESERVED_SECTION_IDS,
  ]);

/**
 * The ASCII bytes of {@link FOUR_BINARY_MAGIC}, in order.
 *
 * Exported so a writer and a test compare bytes rather than re-derive a string
 * encoding: `0x46` is `F`, and the four values are the first four bytes of
 * every package.
 */
export const FOUR_BINARY_MAGIC_BYTES: readonly number[] =
  /* @__PURE__ */ Object.freeze([0x46, 0x4f, 0x55, 0x52]);

/**
 * Whether `value` is a section id this format names.
 *
 * A type guard rather than a string comparison at each use, so a writer that
 * emits a section cannot invent an id the guide does not list. Ids are exactly
 * four uppercase ASCII characters, which is why a shorter or differently cased
 * id such as `"SCN"` or `"scen"` is not a match.
 *
 * @param value a candidate id from a file or a call site
 * @returns true when `value` is a written or reserved section id
 */
export function isFourBinarySectionId(
  value: string,
): value is FourBinarySectionId {
  return (FOUR_BINARY_SECTION_IDS as readonly string[]).includes(value);
}

/**
 * The wire rules that are not a single number, declared as data so the guide and
 * the reader's tests name them instead of restating them in prose.
 *
 * Nothing here executes — `decodeFourBinaryPackage` is what enforces
 * these rules — and each field exists because
 * the alternative is a fact that lives only in a paragraph: a writer that used
 * the host's byte order would break §79 determinism, and a reader that ignored a
 * non-zero `flags` word would silently accept behaviour it does not implement.
 */
export const FOUR_BINARY_RULES = /* @__PURE__ */ Object.freeze({
  /** Every multi-byte integer is unsigned little-endian. */
  byteOrder: "little-endian",
  /** Any `flags` value other than this is refused, not ignored. */
  flags: 0,
  /** A chunk begins at the byte where the previous one ended. */
  padding: 0,
});

/**
 * One extension or reserved chunk a reader preserved and a re-saving writer
 * must put back where it was (§79, §80).
 *
 * The layout carries no schema for these payloads — a version-1 reader never
 * interprets them, so what comes back is exactly the bytes and the *position*
 * they were read at. `position` counts the written sections (`SCEN`, `MANI`,
 * `BLOB`, in canonical output order) that precede the chunk, which is the
 * only position a canonical writer can reproduce: the written sections always
 * re-emit in {@link FOUR_BINARY_SECTION_ORDER}, so "after N written sections"
 * pins the chunk between the same neighbours it had. A reader hands these
 * back unchanged; a writer re-emits them without interpreting a byte (§96).
 */
export interface FourBinaryPreservedChunk {
  /**
   * The preserved chunk's four-byte id, spelled as the characters its bytes
   * decode to. A written id (`SCEN`, `MANI`, `BLOB`) is refused — those
   * sections are re-emitted from their decoded content, never preserved —
   * while reserved ids (`PHYS`, `ANIM`, `REPL`) and unknown ids are exactly
   * what preservation is for.
   */
  readonly id: string;
  /** The opaque payload bytes, preserved verbatim. */
  readonly bytes: Uint8Array;
  /** How many written sections precede this chunk in the package. */
  readonly position: number;
}

/**
 * What this build actually does with a `.four` package, as data.
 *
 * This is the declaration `docs/COMPATIBILITY.md`'s §90 format-version row is
 * generated from, and it exists so that row cannot claim more than the tree
 * does. `writes` names version `1` because
 * {@link encodeFourBinaryPackage} emits one (#1407b); `reads` names it because
 * {@link decodeFourBinaryPackage} accepts one (#1407c).
 *
 * The two lists are separate for exactly that reason: writing a package and
 * opening one are different claims, and a build that can save but not load — or
 * the reverse during a migration window — must be able to say so. A `1` in a
 * cell before the matching code exists would be a compatibility claim no code
 * backs, and the row is the one place a user looks to find out whether a file
 * written by another build will open.
 */
export interface FourBinaryFormatStatus {
  /** The container version this module specifies. */
  readonly formatVersion: number;
  /** Container versions this build can read. */
  readonly reads: readonly number[];
  /** Container versions this build can write. */
  readonly writes: readonly number[];
}

/** This build's `.four` support, read by `tools/generate-compatibility.mjs`. */
export const FOUR_BINARY_STATUS: FourBinaryFormatStatus =
  /* @__PURE__ */ Object.freeze({
    formatVersion: FOUR_BINARY_FORMAT_VERSION,
    reads: /* @__PURE__ */ Object.freeze([FOUR_BINARY_FORMAT_VERSION]),
    writes: /* @__PURE__ */ Object.freeze([FOUR_BINARY_FORMAT_VERSION]),
  });
