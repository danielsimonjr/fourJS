/**
 * The §79 `.four` binary package's writer — one scene document, its asset
 * manifest, and its embedded resources as a single byte sequence.
 *
 * [`binary.ts`](./binary.ts) declares the container's numbers and
 * [`docs/guides/four-binary.md`](../../../docs/guides/four-binary.md) specifies
 * the layout. This module is the half that emits bytes: a 16-byte
 * little-endian header, then one 8-byte record and payload per section, with no
 * padding between them. [`four-binary-reader.ts`](./four-binary-reader.ts) is
 * the half that parses them (#1407c).
 *
 * ```ts
 * const bytes = encodeFourBinaryPackage({
 *   document: serializeScene(scene, createDefaultComponentSerializers()),
 *   manifest: { robot: { url: "/robot.glb", hash: "sha256-…" } },
 *   blobs: [{ key: "robot", bytes: robotBytes }],
 * });
 * ```
 *
 * ## The container adds no schema
 *
 * `SCEN` is exactly `encodeSceneDocument(document)`'s UTF-8 bytes, so a `.four`
 * package holds one scene schema and not a second one that could disagree with
 * it. The container has no node types, no fields of its own, and no validator;
 * it frames sections and hands each payload to the function that owns it. That
 * is why {@link FourBinaryPackageInput.document} is a `SceneDocument` and not
 * pre-encoded text: the canonical rebuild in `encodeSceneDocument` is the only
 * thing allowed to decide what a scene's bytes are.
 *
 * `MANI` is the §79 manifest — the same `key → { url, hash }` mapping that
 * [`parseAssetManifest`](../../assets/src/manifest.ts) accepts — written as
 * canonical JSON with keys in ascending UTF-8 byte order. `BLOB` repeats once
 * per embedded asset, in the same key order, with the key's byte length as an
 * unsigned 16-bit little-endian prefix. `PHYS`, `ANIM` and `REPL` are reserved
 * ids in version 1 and this writer emits none of them — but it re-emits
 * preserved chunks ({@link FourBinaryPreservedChunk}) that a reader kept from
 * an earlier package, in their original positions, so a load/save cycle on an
 * already-valid file is byte-identical (§80's extension preservation).
 *
 * ## Canonical form: one scene, one byte sequence
 *
 * §79 requires a deterministic file, so the same input always produces the same
 * bytes: sections in `FOUR_BINARY_SECTION_ORDER`, blobs in ascending key order
 * regardless of the order they were passed in, canonical JSON for the manifest,
 * no padding, and a header with no timestamp, no writer identity, and no random
 * id. A build can therefore compare a checked-in `.four` file byte for byte.
 *
 * ## What the writer refuses
 *
 * A writer that emitted a package its own reader must reject would be a defect
 * discovered on the next load, so the §96 bounds are enforced on the way out:
 * a package longer than {@link FOUR_BINARY_MAXIMUM_BYTES} or holding more than
 * {@link FOUR_BINARY_MAXIMUM_CHUNKS} chunks is refused with
 * `UNTRUSTED_INPUT_REJECTED`, naming the limit and the measurement that broke
 * it. Structural mistakes in the package input — a manifest or `BLOB` key that
 * is not well-formed Unicode (lone surrogates are refused; `TextEncoder` would
 * otherwise replace them with U+FFFD and distinct keys could share wire bytes),
 * a `BLOB` whose key the manifest does not declare, a duplicate `BLOB` key, a
 * key longer than the `u16` prefix can express, a `blobs` value that is not a
 * dense array, an entry that is not `{ url, hash? }`, a preserved chunk that
 * is not `{ id, bytes, position }`, a preserved id that is not exactly four
 * byte-sized characters, or a preserved id that names a written section — are
 * refused with
 * `INVALID_SCENE_GRAPH`, the code the guide names for the same questions a
 * reader answers. Manifest `url`/`hash` values and the scene document are
 * JSON-escaped before UTF-8 encoding, so a lone surrogate there is `\udXXX`
 * rather than U+FFFD.
 *
 * A malformed *scene* is not re-validated here: `encodeSceneDocument` owns that
 * schema and throws its own codes (`SERIALIZATION_VERSION_MISMATCH` for a
 * version this build does not write, `TypeError` for a mistyped field).
 */

import { FourError } from "@fourjs/core";

import {
  FOUR_BINARY_CHUNK_HEADER_BYTES,
  FOUR_BINARY_FORMAT_VERSION,
  FOUR_BINARY_HEADER_BYTES,
  FOUR_BINARY_MAGIC_BYTES,
  FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES,
  FOUR_BINARY_MAXIMUM_BYTES,
  FOUR_BINARY_MAXIMUM_CHUNKS,
  FOUR_BINARY_RULES,
  FOUR_BINARY_SECTION_ORDER,
  type FourBinaryPreservedChunk,
} from "./binary.js";
import { encodeSceneDocument, type SceneDocument } from "./format.js";

/**
 * One manifest row: where an asset lives, and the hash its bytes must have.
 *
 * Structurally the same record `@fourjs/assets`' `AssetManifestEntry` declares.
 * It is spelled again rather than imported because `@fourjs/serialization` may
 * depend on `core`, `math` and `scene` only, and a manifest is data, not a
 * package: the two declarations cannot drift into different bytes, since the
 * writer emits `url` then `hash` and nothing else.
 */
export interface FourBinaryAssetEntry {
  /** The URL the asset is fetched from (§79). */
  readonly url: string;
  /**
   * The content hash the bytes must have (§76's `"sha256-<hex>"` form), when
   * the build declares one. Omitted means "not verified", which is a different
   * statement from a hash that does not match.
   */
  readonly hash?: string;
}

/** §79's map from logical key to {@link FourBinaryAssetEntry}. */
export type FourBinaryAssetManifest = Readonly<
  Record<string, FourBinaryAssetEntry>
>;

/**
 * One embedded resource, written as a `BLOB` chunk.
 *
 * `key` must be declared by the package's manifest: a payload nothing refers to
 * is dead weight, and the guide refuses it on the loading side, so the writer
 * refuses it on the saving side.
 */
export interface FourBinaryBlob {
  /** The manifest key this resource belongs to. */
  readonly key: string;
  /** The resource's bytes, embedded verbatim. */
  readonly bytes: Uint8Array;
}

/**
 * Everything a version-1 package carries.
 *
 * `manifest`, `blobs` and `preserved` are optional: a scene with no embedded
 * asset is the common case, and it produces a package holding one `SCEN`
 * chunk. `preserved` exists for the re-save path — {@link decodeFourBinaryPackage}
 * hands back the extension and reserved chunks it read, and this writer puts
 * them back in their original positions without interpreting them (§80).
 */
export interface FourBinaryPackageInput {
  /** The §79 scene document; its canonical JSON bytes become `SCEN`. */
  readonly document: SceneDocument;
  /** The §79 asset manifest, written as `MANI` when it has at least one key. */
  readonly manifest?: FourBinaryAssetManifest;
  /**
   * The exact `MANI` payload bytes from a prior {@link decodeFourBinaryPackage}
   * read. Re-emitted only when {@link FourBinaryPackageInput.manifest} still
   * describes the same rows, so an edited map cannot keep stale on-disk text.
   */
  readonly manifestPayloadBytes?: Uint8Array;
  /** Embedded resources, written as `BLOB` chunks in ascending key order. */
  readonly blobs?: readonly FourBinaryBlob[];
  /**
   * Extension and reserved chunks read from an earlier package, re-emitted in
   * their original positions relative to the written sections. See
   * {@link FourBinaryPreservedChunk}.
   */
  readonly preserved?: readonly FourBinaryPreservedChunk[];
  /**
   * Header extension bytes that followed the fixed 16-byte header on read (bytes
   * `[16, headerBytes)`). Re-emitted as padding only; the 16-byte prefix
   * (`formatVersion`, `flags`, `headerBytes`, `chunkCount`, `byteLength`) is
   * always rewritten from the package being saved.
   */
  readonly headerExtensionBytes?: Uint8Array;
}

/** UTF-8 codec for section payloads; a module constant so nothing allocates twice. */
const encoder = /* @__PURE__ */ new TextEncoder();
let strictDecoder: TextDecoder | null = null;
function getStrictDecoder(): TextDecoder {
  return (strictDecoder ??= new TextDecoder("utf-8", { fatal: true }));
}

/**
 * Whether `text` is well-formed Unicode (no lone surrogate code units).
 *
 * Uses `String.prototype.isWellFormed` when the runtime provides it; otherwise
 * scans code units so UTF-8 encoding stays injective over accepted keys.
 */
function isWellFormedUnicode(text: string): boolean {
  const wellFormed = (text as string & { isWellFormed?: () => boolean })
    .isWellFormed;
  if (typeof wellFormed === "function") {
    return wellFormed.call(text);
  }
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const trail = text.charCodeAt(i + 1);
      if (!(trail >= 0xdc00 && trail <= 0xdfff)) {
        return false;
      }
      i += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return false;
    }
  }
  return true;
}

/**
 * Refuses manifest and `BLOB` keys that would not round-trip through UTF-8.
 *
 * Shared with the reader (#1407c): a `MANI` payload may carry a lone surrogate
 * through a `\udXXX` JSON escape, and the same gate applies on the way in.
 *
 * @param key the candidate key
 * @param kind which section named it, for the refusal message
 * @throws FourError `INVALID_SCENE_GRAPH` when `key` is not well-formed Unicode
 */
export function assertWellFormedKey(
  key: string,
  kind: "manifest" | "BLOB",
): void {
  if (isWellFormedUnicode(key)) {
    return;
  }
  const label = kind === "manifest" ? "Asset manifest" : "BLOB";
  throw refuse(
    `${label} key ${JSON.stringify(key)} is not well-formed Unicode; lone surrogate code units are refused.`,
    { key, kind },
  );
}

/**
 * The shared well-formed-key gate for manifest and `BLOB` keys — non-empty,
 * well-formed Unicode — used on write and read so neither side accepts a key the
 * other refuses.
 *
 * @param key the candidate key
 * @param kind which section named it, for the refusal message
 * @throws FourError `INVALID_SCENE_GRAPH` when `key` is empty or not well-formed
 */
export function assertPackageKey(key: string, kind: "manifest" | "BLOB"): void {
  if (key.length === 0) {
    if (kind === "BLOB") {
      throw refuse("A BLOB key must be a non-empty string.");
    }
    throw refuse(
      `Asset manifest key ${JSON.stringify(key)} is empty; empty keys are refused as empty, not as ill-formed.`,
      { key, kind },
    );
  }
  assertWellFormedKey(key, kind);
}

/** A structural refusal — the package input cannot describe a valid package. */
function refuse(message: string, context?: Record<string, unknown>): FourError {
  return new FourError(
    "INVALID_SCENE_GRAPH",
    `${message} (§79: a .four package is a scene document and its assets).`,
    context === undefined ? undefined : { context },
  );
}

/** The §96 refusal, shaped like `@fourjs/core`'s text-length guard. */
function refusedLimit(
  limitName: string,
  limit: number,
  observed: number,
): FourError {
  return new FourError(
    "UNTRUSTED_INPUT_REJECTED",
    `.four binary package ${limitName} is ${String(observed)}; this build writes at most ${String(limit)} (§96: a package no reader would accept is not written).`,
    {
      context: { document: ".four binary package", limitName, limit, observed },
    },
  );
}

/** Writes the four ASCII bytes of a chunk id directly into `target` at `offset`. */
function writeIdBytes(target: Uint8Array, offset: number, id: string): void {
  target[offset] = id.charCodeAt(0);
  target[offset + 1] = id.charCodeAt(1);
  target[offset + 2] = id.charCodeAt(2);
  target[offset + 3] = id.charCodeAt(3);
}

/** Lexicographic order over UTF-8 bytes — the order the guide's canonical form names. */
function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    if (a[i] !== b[i]) {
      return a[i] - b[i];
    }
  }
  return a.length - b.length;
}

/** The manifest's canonical text, and the keys it declares. */
interface PreparedManifest {
  readonly payload: Uint8Array;
  readonly keys: readonly string[];
}

/**
 * Validates a manifest row decoded from JSON or taken from a caller, refusing
 * anything that is not exactly `{ url, hash? }` with a non-empty `url`.
 *
 * Shared with the reader (#1407c): the `MANI` payload is the same mapping the
 * writer validates, so one function owns the row shape in both directions and
 * the two cannot drift into different bytes.
 *
 * @param key the manifest key, for the refusal message and context
 * @param value the candidate row
 * @returns the row as `{ url, hash? }`
 * @throws FourError `INVALID_SCENE_GRAPH` when the row is not an object of
 *   `{ url, hash? }` with a non-empty string `url` and, when present, a
 *   non-empty string `hash`
 */
export function prepareEntry(
  key: string,
  value: unknown,
): FourBinaryAssetEntry {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw refuse(
      `Asset manifest key ${JSON.stringify(key)} is not an object of { url, hash? }.`,
      { key },
    );
  }
  const record = value as Record<string, unknown>;
  for (const field of Object.keys(record)) {
    if (field !== "url" && field !== "hash") {
      throw refuse(
        `Asset manifest key ${JSON.stringify(key)} names field ${JSON.stringify(field)}; a manifest row is { url, hash? }.`,
        { key, field },
      );
    }
  }
  const url = record.url;
  if (typeof url !== "string" || url.length === 0) {
    throw refuse(`Asset manifest key ${JSON.stringify(key)} has no url.`, {
      key,
    });
  }
  const hash = record.hash;
  if (hash === undefined) {
    return { url };
  }
  if (typeof hash !== "string" || hash.length === 0) {
    throw refuse(
      `Asset manifest key ${JSON.stringify(key)} has a hash that is not a non-empty string.`,
      { key },
    );
  }
  return { url, hash };
}

/**
 * Validates the manifest and renders its canonical JSON, or `null` when it
 * declares no key.
 *
 * An absent manifest and an empty one mean the same thing — there is no section
 * to write — so neither produces a `MANI` chunk. A manifest that does have keys
 * is rebuilt in ascending UTF-8 byte order with `url` before `hash`, which is
 * what makes two callers who passed the same map in different insertion orders
 * produce the same bytes.
 */
function prepareManifest(
  manifest: FourBinaryAssetManifest | undefined,
): PreparedManifest | null {
  if (manifest === undefined) {
    return null;
  }
  if (typeof manifest !== "object" || manifest === null) {
    throw refuse(
      "A .four package's manifest must be an object of manifest rows.",
    );
  }
  if (Array.isArray(manifest)) {
    throw refuse("A .four package's manifest must be an object, not an array.");
  }
  const rows = Object.keys(manifest).map((key) => {
    assertPackageKey(key, "manifest");
    return {
      key,
      bytes: encoder.encode(key),
      entry: prepareEntry(key, manifest[key]),
    };
  });
  if (rows.length === 0) {
    return null;
  }
  rows.sort((a, b) => compareBytes(a.bytes, b.bytes));
  const keys = rows.map(({ key }) => key);
  const text = `{${rows
    .map(({ key, entry }) => {
      const hash =
        entry.hash === undefined ? "" : `,"hash":${JSON.stringify(entry.hash)}`;
      return `${JSON.stringify(key)}:{"url":${JSON.stringify(entry.url)}${hash}}`;
    })
    .join(",")}}`;
  return { payload: encoder.encode(text), keys };
}

/** Byte-wise equality for two UTF-8 payloads. */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Whether preserved `MANI` bytes describe the same rows as the live manifest.
 *
 * Whitespace and key order on disk may differ from canonical form; the live
 * map is the source of truth once a caller has edited it.
 */
function preservedManifestBytesMatchLive(
  payload: Uint8Array,
  live: PreparedManifest,
): boolean {
  let text: string;
  try {
    text = getStrictDecoder().decode(payload);
  } catch {
    return false;
  }
  let value: unknown;
  try {
    value = JSON.parse(text) as unknown;
  } catch {
    return false;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  try {
    const fromBytes = prepareManifest(value as FourBinaryAssetManifest);
    return fromBytes !== null && sameBytes(fromBytes.payload, live.payload);
  } catch {
    return false;
  }
}

/** A prepared `BLOB` chunk: its key bytes and uncopied resource bytes. */
interface PreparedBlob {
  readonly key: string;
  readonly keyBytes: Uint8Array;
  readonly data: Uint8Array;
  readonly payloadLength: number;
}

/**
 * Validates the embedded resources and prepares one record per `BLOB` chunk,
 * in ascending key order, without copying the resource bytes into an
 * intermediate buffer.
 */
function prepareBlobs(
  blobs: readonly FourBinaryBlob[] | undefined,
  manifest: PreparedManifest | null,
): readonly PreparedBlob[] {
  if (blobs === undefined) {
    return [];
  }
  if (!Array.isArray(blobs)) {
    throw refuse(
      "A .four package's blobs field must be an array of BLOB { key, bytes } entries.",
    );
  }
  for (let i = 0; i < blobs.length; i += 1) {
    if (!Object.hasOwn(blobs, i)) {
      throw refuse(
        "A .four package's blobs field must be a dense array of BLOB { key, bytes } entries.",
        { index: i },
      );
    }
  }
  if (blobs.length === 0) {
    return [];
  }
  const declared = new Set(manifest?.keys ?? []);
  const seen = new Set<string>();
  const list = blobs as readonly FourBinaryBlob[];
  const prepared: PreparedBlob[] = [];
  for (let i = 0; i < list.length; i += 1) {
    const blob = list[i];
    if (typeof blob !== "object" || blob === null || Array.isArray(blob)) {
      throw refuse("A BLOB entry must be an object of { key, bytes }.");
    }
    const key = blob.key;
    const bytes = blob.bytes;
    if (typeof key !== "string") {
      throw refuse("A BLOB key must be a non-empty string.");
    }
    assertPackageKey(key, "BLOB");
    if (!(bytes instanceof Uint8Array)) {
      throw refuse(
        `BLOB key ${JSON.stringify(key)} has bytes that are not a Uint8Array.`,
        { key },
      );
    }
    if (seen.has(key)) {
      throw refuse(
        `BLOB key ${JSON.stringify(key)} appears twice; one chunk per key (§79).`,
        { key },
      );
    }
    seen.add(key);
    const keyBytes = encoder.encode(key);
    if (keyBytes.length > FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES) {
      throw refuse(
        `BLOB key ${JSON.stringify(key)} is ${String(keyBytes.length)} UTF-8 bytes; the u16 prefix carries ${String(FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES)}.`,
        { key, bytes: keyBytes.length },
      );
    }
    if (!declared.has(key)) {
      throw refuse(
        `BLOB key ${JSON.stringify(key)} is not declared by the manifest; a payload nothing refers to is not written.`,
        { key },
      );
    }
    prepared.push({
      key,
      keyBytes,
      data: bytes,
      payloadLength: 2 + keyBytes.length + bytes.length,
    });
  }
  prepared.sort((a, b) => compareBytes(a.keyBytes, b.keyBytes));
  return prepared;
}

/** One prepared section: its id, its payload length, and either raw payload or direct BLOB parts. */
interface PreparedChunk {
  readonly id: string;
  readonly payloadLength: number;
  readonly payload?: Uint8Array;
  readonly keyBytes?: Uint8Array;
  readonly data?: Uint8Array;
}

/**
 * Validates the preserved extension chunks and groups them by position.
 *
 * `position` counts the written sections — `SCEN`, then the optional `MANI`,
 * then the key-ordered `BLOB`s — that precede the chunk, so re-emitting each
 * group just before written section `position` (and the last group after the
 * final written section) puts every preserved chunk back between the same
 * neighbours it was read between. Chunks sharing a position keep the order
 * they were handed in, which is the order the reader read them in.
 *
 * The bytes are never copied or interpreted here; the caller's `Uint8Array` is
 * written out verbatim, exactly as a reader preserved it.
 *
 * @param preserved the preserved chunks, or `undefined` when the package
 *   carries none
 * @param writtenCount how many written sections the package will hold
 * @returns each position mapped to the chunks that precede written section at
 *   that index, in input order
 * @throws FourError `INVALID_SCENE_GRAPH` when `preserved` is not a dense
 *   array, an entry is not `{ id, bytes, position }`, an id is not exactly
 *   four byte-sized characters, an id is a written section id, `bytes` is not
 *   a `Uint8Array`, or `position` is not an integer in `[0, writtenCount]`
 */
function preparePreserved(
  preserved: readonly FourBinaryPreservedChunk[] | undefined,
  writtenCount: number,
): Map<number, PreparedChunk[]> {
  const grouped = new Map<number, PreparedChunk[]>();
  if (preserved === undefined) {
    return grouped;
  }
  if (!Array.isArray(preserved)) {
    throw refuse(
      "A .four package's preserved field must be an array of preserved { id, bytes, position } chunks.",
    );
  }
  for (let i = 0; i < preserved.length; i += 1) {
    if (!Object.hasOwn(preserved, i)) {
      throw refuse(
        "A .four package's preserved field must be a dense array of preserved { id, bytes, position } chunks.",
        { index: i },
      );
    }
  }
  // `Array.isArray` narrows a readonly array to `any[]`, so the element type
  // is restated for the walk that follows.
  for (const chunk of preserved as readonly FourBinaryPreservedChunk[]) {
    if (typeof chunk !== "object" || chunk === null || Array.isArray(chunk)) {
      throw refuse(
        "A preserved chunk must be an object of { id, bytes, position }.",
      );
    }
    const id = chunk.id;
    const bytes = chunk.bytes;
    const position = chunk.position;
    if (typeof id !== "string" || id.length !== 4) {
      throw refuse(
        `A preserved chunk id must be exactly four characters; got ${JSON.stringify(id)}.`,
      );
    }
    for (let i = 0; i < id.length; i += 1) {
      if (id.charCodeAt(i) > 0xff) {
        throw refuse(
          `A preserved chunk id must spell four bytes; ${JSON.stringify(id)} carries a character outside Latin-1.`,
        );
      }
    }
    if ((FOUR_BINARY_SECTION_ORDER as readonly string[]).includes(id)) {
      throw refuse(
        `A preserved chunk id ${id} is a written section; SCEN, MANI and BLOB are re-emitted from their decoded content, never preserved.`,
      );
    }
    if (!(bytes instanceof Uint8Array)) {
      throw refuse(
        `Preserved chunk ${id} has bytes that are not a Uint8Array.`,
      );
    }
    if (
      typeof position !== "number" ||
      !Number.isInteger(position) ||
      position < 0 ||
      position > writtenCount
    ) {
      throw refuse(
        `Preserved chunk ${id}'s position must be an integer between 0 and ${String(writtenCount)}, the number of written sections this package holds.`,
      );
    }
    const at = grouped.get(position);
    const entry: PreparedChunk = {
      id,
      payloadLength: bytes.length,
      payload: bytes,
    };
    if (at === undefined) {
      grouped.set(position, [entry]);
    } else {
      at.push(entry);
    }
  }
  return grouped;
}

/** Total package length for a set of chunks, header included. */
function packageByteLength(
  chunks: readonly PreparedChunk[],
  headerBytes: number,
): number {
  let total = headerBytes;
  for (const chunk of chunks) {
    total += FOUR_BINARY_CHUNK_HEADER_BYTES + chunk.payloadLength;
  }
  return total;
}

/**
 * Encodes a `.four` binary package (§79) for one scene document and its assets.
 *
 * @param input the scene document, and optionally its manifest, embedded
 *   resources, and preserved extension chunks
 * @returns the package bytes: a 16-byte little-endian header, then a `SCEN`
 *   chunk, an optional `MANI` chunk, one `BLOB` chunk per embedded asset, and
 *   every preserved chunk between the written sections its `position` names
 * @throws FourError `INVALID_SCENE_GRAPH` for a package input that cannot be
 *   written — a manifest or `BLOB` key that is not well-formed Unicode, a
 *   `blobs` value that is not an array, a `BLOB` key the manifest does not
 *   declare, a duplicate key, a key longer than the `u16` prefix, a manifest
 *   entry that is not `{ url, hash? }`, or a preserved chunk that is not
 *   `{ id, bytes, position }` with a four-byte non-written id
 * @throws FourError `UNTRUSTED_INPUT_REJECTED` when the result would exceed
 *   {@link FOUR_BINARY_MAXIMUM_BYTES} or {@link FOUR_BINARY_MAXIMUM_CHUNKS}
 * @throws FourError `SERIALIZATION_VERSION_MISMATCH` when the document declares
 *   a scene format version this build does not write, and `TypeError` for a
 *   mistyped scene field — both from `encodeSceneDocument`
 */
export function encodeFourBinaryPackage(
  input: FourBinaryPackageInput,
): Uint8Array {
  if (typeof input !== "object" || input === null) {
    throw refuse(
      "A .four package input must be an object of { document, manifest?, blobs? }.",
    );
  }
  const manifest = prepareManifest(input.manifest);
  const blobs = prepareBlobs(input.blobs, manifest);
  const scene = encoder.encode(encodeSceneDocument(input.document));

  // Preserved on-disk MANI bytes are only a byte-identical shortcut for the
  // same live rows. An edited, added, or removed row must rebuild canonical
  // text — never re-emit stale payload bytes beside a different `manifest`.
  let maniPayload: Uint8Array | null =
    manifest === null ? null : manifest.payload;
  if (input.manifestPayloadBytes !== undefined) {
    if (!(input.manifestPayloadBytes instanceof Uint8Array)) {
      throw refuse(
        "A .four package's manifestPayloadBytes must be a Uint8Array from a prior decode.",
      );
    }
    if (
      manifest !== null &&
      preservedManifestBytesMatchLive(input.manifestPayloadBytes, manifest)
    ) {
      maniPayload = input.manifestPayloadBytes;
    }
  }

  const written: PreparedChunk[] = [
    { id: "SCEN", payloadLength: scene.length, payload: scene },
  ];
  if (maniPayload !== null) {
    written.push({
      id: "MANI",
      payloadLength: maniPayload.length,
      payload: maniPayload,
    });
  }
  for (const blob of blobs) {
    written.push({
      id: "BLOB",
      payloadLength: blob.payloadLength,
      keyBytes: blob.keyBytes,
      data: blob.data,
    });
  }
  const preserved = preparePreserved(input.preserved, written.length);

  const chunks: PreparedChunk[] = [];
  for (let i = 0; i < written.length; i += 1) {
    for (const chunk of preserved.get(i) ?? []) {
      chunks.push(chunk);
    }
    chunks.push(written[i]);
  }
  for (const chunk of preserved.get(written.length) ?? []) {
    chunks.push(chunk);
  }

  if (chunks.length > FOUR_BINARY_MAXIMUM_CHUNKS) {
    throw refusedLimit("chunkCount", FOUR_BINARY_MAXIMUM_CHUNKS, chunks.length);
  }
  const headerExtension = input.headerExtensionBytes;
  let headerBytes = FOUR_BINARY_HEADER_BYTES;
  if (headerExtension !== undefined) {
    if (!(headerExtension instanceof Uint8Array)) {
      throw refuse(
        "A .four package's headerExtensionBytes must be a Uint8Array from a prior decode.",
      );
    }
    headerBytes = FOUR_BINARY_HEADER_BYTES + headerExtension.length;
  }

  const total = packageByteLength(chunks, headerBytes);
  if (total > FOUR_BINARY_MAXIMUM_BYTES) {
    throw refusedLimit("byteLength", FOUR_BINARY_MAXIMUM_BYTES, total);
  }

  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);
  bytes.set(FOUR_BINARY_MAGIC_BYTES, 0);
  view.setUint16(4, FOUR_BINARY_FORMAT_VERSION, true);
  view.setUint16(6, FOUR_BINARY_RULES.flags, true);
  view.setUint16(8, headerBytes, true);
  view.setUint16(10, chunks.length, true);
  view.setUint32(12, total, true);
  if (headerExtension !== undefined && headerExtension.length > 0) {
    bytes.set(headerExtension, FOUR_BINARY_HEADER_BYTES);
  }

  let offset = headerBytes;
  for (const chunk of chunks) {
    writeIdBytes(bytes, offset, chunk.id);
    view.setUint32(offset + 4, chunk.payloadLength, true);
    const bodyOffset = offset + FOUR_BINARY_CHUNK_HEADER_BYTES;
    if (chunk.payload !== undefined) {
      bytes.set(chunk.payload, bodyOffset);
    } else if (chunk.keyBytes !== undefined && chunk.data !== undefined) {
      view.setUint16(bodyOffset, chunk.keyBytes.length, true);
      bytes.set(chunk.keyBytes, bodyOffset + 2);
      bytes.set(chunk.data, bodyOffset + 2 + chunk.keyBytes.length);
    }
    offset = bodyOffset + chunk.payloadLength;
  }
  return bytes;
}
