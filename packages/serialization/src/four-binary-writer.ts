/**
 * The §79 `.four` binary package's writer — one scene document, its asset
 * manifest, and its embedded resources as a single byte sequence.
 *
 * [`binary.ts`](./binary.ts) declares the container's numbers and
 * [`docs/guides/four-binary.md`](../../../docs/guides/four-binary.md) specifies
 * the layout. This module is the half that emits bytes: a 16-byte
 * little-endian header, then one 8-byte record and payload per section, with no
 * padding between them. The reader is #1407c, and it is not here.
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
 * ids in version 1 and this writer emits none of them.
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
 * dense array, an entry that is not `{ url, hash? }` — are refused with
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
 * `manifest` and `blobs` are optional: a scene with no embedded asset is the
 * common case, and it produces a package holding one `SCEN` chunk.
 */
export interface FourBinaryPackageInput {
  /** The §79 scene document; its canonical JSON bytes become `SCEN`. */
  readonly document: SceneDocument;
  /** The §79 asset manifest, written as `MANI` when it has at least one key. */
  readonly manifest?: FourBinaryAssetManifest;
  /** Embedded resources, written as `BLOB` chunks in ascending key order. */
  readonly blobs?: readonly FourBinaryBlob[];
}

/** UTF-8 codec for section payloads; a module constant so nothing allocates twice. */
const encoder = new TextEncoder();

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
      if (trail < 0xdc00 || trail > 0xdfff) {
        return false;
      }
      i += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return false;
    }
  }
  return true;
}

/** Refuses manifest and `BLOB` keys that would not round-trip through UTF-8. */
function assertWellFormedKey(key: string, kind: "manifest" | "BLOB"): void {
  if (isWellFormedUnicode(key)) {
    return;
  }
  const label = kind === "manifest" ? "Asset manifest" : "BLOB";
  throw refuse(
    `${label} key ${JSON.stringify(key)} is not well-formed Unicode; lone surrogate code units are not written.`,
    { key, kind },
  );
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

/** ASCII bytes of a four-character chunk id. */
function idBytes(id: string): Uint8Array {
  const bytes = new Uint8Array(id.length);
  for (let i = 0; i < id.length; i += 1) {
    bytes[i] = id.charCodeAt(i);
  }
  return bytes;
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

/** Refuses a manifest entry that is not exactly `{ url, hash? }`. */
function prepareEntry(key: string, value: unknown): FourBinaryAssetEntry {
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
    assertWellFormedKey(key, "manifest");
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

/** A prepared `BLOB` chunk: its key bytes and its complete payload. */
interface PreparedBlob {
  readonly key: string;
  readonly payload: Uint8Array;
}

/**
 * Validates the embedded resources and renders one payload per `BLOB` chunk,
 * in ascending key order.
 *
 * Each payload is the `u16` key length, the key's UTF-8 bytes, then the
 * resource bytes for the rest of it — the guide's layout, with no padding and
 * no terminator.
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
  const prepared = blobs.map((blob: FourBinaryBlob) => {
    if (typeof blob !== "object" || blob === null || Array.isArray(blob)) {
      throw refuse("A BLOB entry must be an object of { key, bytes }.");
    }
    const key = blob.key;
    const bytes = blob.bytes;
    if (typeof key !== "string" || key.length === 0) {
      throw refuse("A BLOB key must be a non-empty string.");
    }
    assertWellFormedKey(key, "BLOB");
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
    const payload = new Uint8Array(2 + keyBytes.length + bytes.length);
    new DataView(payload.buffer).setUint16(0, keyBytes.length, true);
    payload.set(keyBytes, 2);
    payload.set(bytes, 2 + keyBytes.length);
    return { key, keyBytes, payload };
  });
  return prepared
    .sort((a, b) => compareBytes(a.keyBytes, b.keyBytes))
    .map(({ key, payload }) => ({ key, payload }));
}

/** One prepared section: its id, its payload, and the offset it starts at. */
interface PreparedChunk {
  readonly id: string;
  readonly payload: Uint8Array;
}

/** Total package length for a set of chunks, header included. */
function packageByteLength(chunks: readonly PreparedChunk[]): number {
  let total = FOUR_BINARY_HEADER_BYTES;
  for (const chunk of chunks) {
    total += FOUR_BINARY_CHUNK_HEADER_BYTES + chunk.payload.length;
  }
  return total;
}

/**
 * Encodes a `.four` binary package (§79) for one scene document and its assets.
 *
 * @param input the scene document, and optionally its manifest and embedded
 *   resources
 * @returns the package bytes: a 16-byte little-endian header, then a `SCEN`
 *   chunk, an optional `MANI` chunk, and one `BLOB` chunk per embedded asset
 * @throws FourError `INVALID_SCENE_GRAPH` for a package input that cannot be
 *   written — a manifest or `BLOB` key that is not well-formed Unicode, a
 *   `blobs` value that is not an array, a `BLOB` key the manifest does not
 *   declare, a duplicate key, a key longer than the `u16` prefix, or a
 *   manifest entry that is not `{ url, hash? }`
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

  const chunks: PreparedChunk[] = [{ id: "SCEN", payload: scene }];
  if (manifest !== null) {
    chunks.push({ id: "MANI", payload: manifest.payload });
  }
  for (const blob of blobs) {
    chunks.push({ id: "BLOB", payload: blob.payload });
  }

  if (chunks.length > FOUR_BINARY_MAXIMUM_CHUNKS) {
    throw refusedLimit("chunkCount", FOUR_BINARY_MAXIMUM_CHUNKS, chunks.length);
  }
  const total = packageByteLength(chunks);
  if (total > FOUR_BINARY_MAXIMUM_BYTES) {
    throw refusedLimit("byteLength", FOUR_BINARY_MAXIMUM_BYTES, total);
  }

  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);
  bytes.set(FOUR_BINARY_MAGIC_BYTES, 0);
  view.setUint16(4, FOUR_BINARY_FORMAT_VERSION, true);
  view.setUint16(6, FOUR_BINARY_RULES.flags, true);
  view.setUint16(8, FOUR_BINARY_HEADER_BYTES, true);
  view.setUint16(10, chunks.length, true);
  view.setUint32(12, total, true);

  let offset = FOUR_BINARY_HEADER_BYTES;
  for (const chunk of chunks) {
    bytes.set(idBytes(chunk.id), offset);
    view.setUint32(offset + 4, chunk.payload.length, true);
    bytes.set(chunk.payload, offset + FOUR_BINARY_CHUNK_HEADER_BYTES);
    offset += FOUR_BINARY_CHUNK_HEADER_BYTES + chunk.payload.length;
  }
  return bytes;
}
