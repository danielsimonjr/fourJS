/**
 * The §79 `.four` binary package's reader — bounded decoding of one scene
 * document, its asset manifest, its embedded resources, and the extension
 * chunks it must preserve.
 *
 * [`binary.ts`](./binary.ts) declares the container's numbers and
 * [`docs/guides/four-binary.md`](../../../docs/guides/four-binary.md) specifies
 * the layout; [`four-binary-writer.ts`](./four-binary-writer.ts) is the half
 * that emits bytes, this module the half that parses them back. A reader's job
 * is deliberately narrow: find a section, check it against the bounds §96
 * requires, and hand its payload to the function that already owns it — the
 * `SCEN` payload goes to `decodeSceneDocument` untouched, so the binary and
 * JSON spellings of a scene cannot validate differently.
 *
 * ```ts
 * const { document, manifest, blobs } = decodeFourBinaryPackage(bytes);
 * const scene = instantiateScene(document, registry);
 * ```
 *
 * ## Bounded decoding (§96)
 *
 * The container is external content, so every length in it is attacker-
 * controlled until it has been compared with bytes that are actually there,
 * and the comparison happens before anything is allocated from it. The order
 * the guide fixes: the input's own length against
 * {@link FOUR_BINARY_MAXIMUM_BYTES} before the header is read; the header
 * against its declared width; the declared `byteLength` against the bytes
 * actually handed in — a difference is truncation or trailing garbage, and
 * both mean the file is not what it says; then each chunk's `payloadBytes`
 * against the bytes that remain, with the walk required to end exactly at the
 * last byte. A package that fails any of these throws `FourError` with code
 * `UNTRUSTED_INPUT_REJECTED` — the same code `decodeSceneDocument` uses for
 * its §96 refusals, never a container-specific second code — and never
 * returns a partial scene.
 *
 * Version negotiation is part of the same gate: a `formatVersion` other than
 * {@link FOUR_BINARY_FORMAT_VERSION} is refused with
 * `SERIALIZATION_VERSION_MISMATCH` naming both numbers, and a non-zero
 * `flags` word is refused with `UNTRUSTED_INPUT_REJECTED`, because the file
 * asks for behaviour this reader does not have.
 *
 * ## Preservation, not interpretation
 *
 * Chunks whose id is reserved (`PHYS`, `ANIM`, `REPL`) or entirely unknown
 * are extension data (§79, §80): their payloads are kept as opaque bytes and
 * handed back in {@link FourBinaryDecodedPackage.preserved} with the position
 * they were read at, and a re-save through `encodeFourBinaryPackage` puts
 * them back between the same neighbours. Nothing in a payload is ever
 * executed, instantiated, or used as a scene node, a resource key, or code.
 *
 * The written sections are held to the guide's stricter rules: `SCEN` exactly
 * once and first, `MANI` at most once and before any `BLOB`, `BLOB` chunks in
 * ascending key order with every key the `MANI` payload declares, and no
 * zero-length payload for any of the three — each violation refused with
 * `INVALID_SCENE_GRAPH`, the structural code, rather than kept with a warning.
 */

import { FourError, parseUntrustedJson } from "@fourjs/core";

import {
  FOUR_BINARY_CHUNK_HEADER_BYTES,
  FOUR_BINARY_FORMAT_VERSION,
  FOUR_BINARY_HEADER_BYTES,
  FOUR_BINARY_MAGIC,
  FOUR_BINARY_MAGIC_BYTES,
  FOUR_BINARY_MAXIMUM_BYTES,
  FOUR_BINARY_MAXIMUM_CHUNKS,
  FOUR_BINARY_RULES,
  type FourBinaryPreservedChunk,
} from "./binary.js";
import { decodeSceneDocument, type SceneDocument } from "./format.js";
import { assertManifestTextHasNoDuplicateKeys } from "./four-binary-manifest-payload.js";
import {
  type FourBinaryAssetEntry,
  type FourBinaryAssetManifest,
  type FourBinaryBlob,
  assertPackageKey,
  prepareEntry,
} from "./four-binary-writer.js";

/** Everything {@link decodeFourBinaryPackage} reads out of a package. */
export interface FourBinaryDecodedPackage {
  /** The §79 scene document, decoded from the `SCEN` payload. */
  readonly document: SceneDocument;
  /** The §79 asset manifest, decoded from the `MANI` payload when one is present. */
  readonly manifest?: FourBinaryAssetManifest;
  /**
   * The exact `MANI` payload bytes read from the package, for byte-identical
   * re-save when the on-disk manifest text is valid but not canonical.
   */
  readonly manifestPayloadBytes?: Uint8Array;
  /**
   * Header extension bytes read after the fixed 16-byte header (`[16, headerBytes)`),
   * for byte-identical re-save when the header is wider than version 1's 16 bytes.
   */
  readonly headerExtensionBytes?: Uint8Array;
  /**
   * The embedded resources, one per `BLOB` chunk in ascending key order, when
   * the package carries any. Each `bytes` view aliases the package bytes
   * handed in — copy before mutating either side.
   */
  readonly blobs?: readonly FourBinaryBlob[];
  /**
   * The reserved and unknown chunks the package carried, in the order they
   * were read, each with the number of written sections that preceded it.
   * Re-encoding the decoded package puts them back verbatim (§80).
   */
  readonly preserved?: readonly FourBinaryPreservedChunk[];
}

/** The strict UTF-8 decoder for section payloads — guide rule 5. */
const strictText = /* @__PURE__ */ new TextDecoder("utf-8", { fatal: true });

/** A structural refusal — the bytes cannot describe a valid §79 package. */
function refuse(message: string, context?: Record<string, unknown>): FourError {
  return new FourError(
    "INVALID_SCENE_GRAPH",
    `${message} (§79: a .four package is a scene document and its assets).`,
    context === undefined ? undefined : { context },
  );
}

/**
 * The §96 refusal, shaped like `@fourjs/core`'s text-length guard: the
 * `context` names the `limitName`, its `limit`, and the `observed` measurement
 * that broke it, so a host can log the policy that fired without parsing the
 * message.
 */
function refused(
  message: string,
  limitName: string,
  limit: number | string,
  observed: number | string,
  cause?: unknown,
): FourError {
  return new FourError(
    "UNTRUSTED_INPUT_REJECTED",
    `${message} (§96: external content is untrusted).`,
    {
      context: {
        document: ".four binary package",
        limitName,
        limit,
        observed,
      },
      cause,
    },
  );
}

/** One walked chunk record: its id, and where its payload starts and ends. */
interface WalkedChunk {
  readonly id: string;
  /** Offset of the payload's first byte, from the view's start. */
  readonly payloadStart: number;
  readonly payloadBytes: number;
}

/** The payload bytes of a walked record, as a view over the input. */
function payloadOf(bytes: Uint8Array, record: WalkedChunk): Uint8Array {
  return bytes.subarray(
    record.payloadStart,
    record.payloadStart + record.payloadBytes,
  );
}

/**
 * Rule 5: decodes a section payload as UTF-8 with errors fatal, so invalid
 * bytes are a refusal and not a replacement character that quietly becomes
 * part of a node name or a resource key.
 */
function strictTextOf(payload: Uint8Array, id: string): string {
  try {
    return strictText.decode(payload);
  } catch (cause) {
    throw refused(
      `the ${id} payload is not valid UTF-8; invalid bytes are a refusal, not a replacement character`,
      "utf-8",
      "well-formed",
      "invalid",
      cause,
    );
  }
}

/** The id characters of the record at `offset`, as a four-character string. */
function idAt(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3],
  );
}

/** Byte-wise lexicographic comparison, for the `BLOB` key order check. */
function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    if (a[i] !== b[i]) {
      return a[i] - b[i];
    }
  }
  return a.length - b.length;
}

/**
 * Decodes the `MANI` payload into the §79 manifest, validating each row with
 * the same function the writer validates its input with.
 *
 * The payload must be strict UTF-8 (guide rule 5) and an object of
 * `{ url, hash? }` rows; a manifest that declares no key is refused, because
 * the canonical form writes no `MANI` chunk for an empty manifest and an
 * accepted package that could not be re-saved byte-identically would break
 * the guide's load/save property.
 *
 * @param payload the `MANI` chunk's bytes
 * @returns the frozen manifest record
 * @throws FourError `UNTRUSTED_INPUT_REJECTED` for invalid UTF-8, and the
 *   `parseUntrustedJson` refusals for a payload over the §96 text bounds
 * @throws SyntaxError when the payload is not JSON, exactly as
 *   `decodeSceneDocument` propagates one for a corrupt `SCEN` payload
 * @throws FourError `INVALID_SCENE_GRAPH` when the payload is not an object
 *   of valid rows, a key is not well-formed Unicode, or it declares no key
 */
function decodeManifest(payload: Uint8Array): FourBinaryAssetManifest {
  const text = strictTextOf(payload, "MANI");
  // `parseUntrustedJson` is the §96 size/depth gate (`JSON.parse` plus bounds).
  // `cloneJsonValue` cannot rebuild this map: it refuses a `__proto__` own key,
  // and a `.four` MANI row of that name is an ordinary asset key (guide).
  // `parseAssetManifest` lives in `@fourjs/assets`, which this package must not
  // import (§3.1), rebuilds into `Object.create(null)` (the challenger pins
  // `Object.prototype`), and applies a same-origin URL policy the container
  // does not own. Rows are therefore copied here with `Object.defineProperty`.
  const value = parseUntrustedJson(text, ".four asset manifest");
  assertManifestTextHasNoDuplicateKeys(text);
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw refuse(
      "A .four package's MANI payload must be a JSON object of { url, hash? } manifest rows.",
    );
  }
  const source = value as Record<string, unknown>;
  const manifest: Record<string, FourBinaryAssetEntry> = {};
  let rowCount = 0;
  for (const key in source) {
    if (!Object.hasOwn(source, key)) continue;
    assertPackageKey(key, "manifest");
    const entry = prepareEntry(key, source[key]);
    if (key === "__proto__") {
      Object.defineProperty(manifest, key, {
        value: entry,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    } else {
      manifest[key] = entry;
    }
    rowCount += 1;
  }
  if (rowCount === 0) {
    throw refuse(
      "A .four package's MANI payload declares no key; the canonical form writes no MANI chunk for an empty manifest, so a package carrying one could not be re-saved byte-identically.",
    );
  }
  return Object.freeze(manifest);
}

/** Whether `id` names a written section rather than a reserved or unknown one. */
function isWrittenSectionId(id: string): boolean {
  return id === "SCEN" || id === "MANI" || id === "BLOB";
}

/**
 * Decodes a `.four` binary package (§79): the header, each chunk record, and
 * the scene document its `SCEN` payload carries.
 *
 * The result is directly encodable: passing it back to
 * `encodeFourBinaryPackage` reproduces the package byte for byte, as long as
 * the `SCEN` payload was canonical scene text — which every package this
 * build's writer produced is.
 *
 * @param bytes the package bytes; a view with a non-zero `byteOffset` is read
 *   through its own window, so a slice of a larger buffer is fine
 * @returns the decoded scene document, manifest, embedded resources and
 *   preserved chunks; `manifest`, `blobs` and `preserved` are absent when the
 *   package carries none
 * @throws FourError `UNTRUSTED_INPUT_REJECTED` when the input is not bytes at
 *   all, exceeds {@link FOUR_BINARY_MAXIMUM_BYTES}, has a bad magic, non-zero
 *   `flags`, a truncated header, a `byteLength` that disagrees with the bytes
 *   handed in, a chunk record or `BLOB` key prefix that runs past the bytes
 *   that remain, a walk that does not end exactly at the last byte, more than
 *   {@link FOUR_BINARY_MAXIMUM_CHUNKS} chunk records, or a section payload
 *   that is not valid UTF-8
 * @throws FourError `SERIALIZATION_VERSION_MISMATCH` when the header declares
 *   a container version other than {@link FOUR_BINARY_FORMAT_VERSION}, with
 *   `context: { expected, found }`
 * @throws FourError `INVALID_SCENE_GRAPH` when the written sections are
 *   structurally wrong — no `SCEN`, a second `SCEN` or `MANI`, sections out
 *   of canonical order, a zero-length `SCEN`/`MANI`/`BLOB` payload, a `BLOB`
 *   payload too short for its key prefix, a `BLOB` key the manifest does not
 *   declare, a duplicate `BLOB` key, or a `MANI` payload that is not an
 *   object of valid manifest rows
 * @throws FourError `SERIALIZATION_VERSION_MISMATCH`, `TypeError` and
 *   `SyntaxError` from `decodeSceneDocument` when the `SCEN` payload is text
 *   that is not a §79 document — the container does not pre-validate the
 *   scene, because the function that owns the schema is the only place that
 *   can say what a valid scene is
 */
export function decodeFourBinaryPackage(
  bytes: Uint8Array,
): FourBinaryDecodedPackage {
  if (!(bytes instanceof Uint8Array)) {
    throw refuse("A .four package is decoded from a Uint8Array of bytes.");
  }
  // Rule 1: length first, before the header is read and before anything is
  // allocated from a value inside the file.
  const total = bytes.byteLength;
  if (total > FOUR_BINARY_MAXIMUM_BYTES) {
    throw refused(
      `a package of ${String(total)} bytes is over the ${String(FOUR_BINARY_MAXIMUM_BYTES)}-byte ceiling`,
      "byteLength",
      FOUR_BINARY_MAXIMUM_BYTES,
      total,
    );
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, total);

  // Rule 2: the header must be complete before any field of it is believed.
  if (total < FOUR_BINARY_HEADER_BYTES) {
    throw refused(
      `the header needs ${String(FOUR_BINARY_HEADER_BYTES)} bytes and the input has ${String(total)}`,
      "headerBytes",
      FOUR_BINARY_HEADER_BYTES,
      total,
    );
  }
  for (let i = 0; i < FOUR_BINARY_MAGIC_BYTES.length; i += 1) {
    if (bytes[i] !== FOUR_BINARY_MAGIC_BYTES[i]) {
      const observed = Array.from(bytes.subarray(0, 4), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join(" ");
      throw refused(
        `does not start with the FOUR magic (observed ${observed})`,
        "magic",
        FOUR_BINARY_MAGIC,
        observed,
      );
    }
  }
  const formatVersion = view.getUint16(4, true);
  if (formatVersion !== FOUR_BINARY_FORMAT_VERSION) {
    throw new FourError(
      "SERIALIZATION_VERSION_MISMATCH",
      `.four binary package declares formatVersion ${String(formatVersion)}; this build reads ${String(FOUR_BINARY_FORMAT_VERSION)} only (§80: never migrated implicitly, never partially read).`,
      {
        context: {
          expected: FOUR_BINARY_FORMAT_VERSION,
          found: formatVersion,
        },
      },
    );
  }
  const flags = view.getUint16(6, true);
  if (flags !== FOUR_BINARY_RULES.flags) {
    throw refused(
      `flags are ${String(flags)}; this build reads only the zero-flags package, because a flag names behaviour it does not have`,
      "flags",
      FOUR_BINARY_RULES.flags,
      flags,
    );
  }
  const headerBytes = view.getUint16(8, true);
  const chunkCount = view.getUint16(10, true);
  const byteLength = view.getUint32(12, true);
  if (headerBytes < FOUR_BINARY_HEADER_BYTES) {
    throw refused(
      `the header declares ${String(headerBytes)} bytes, below the ${String(FOUR_BINARY_HEADER_BYTES)} this version reads`,
      "headerBytes",
      FOUR_BINARY_HEADER_BYTES,
      headerBytes,
    );
  }
  if (total < headerBytes) {
    throw refused(
      `the header declares ${String(headerBytes)} bytes and the input has ${String(total)}`,
      "headerBytes",
      headerBytes,
      total,
    );
  }
  // Rule 2 continues: the header must fit inside the package it declares,
  // before rule 3 compares that declaration with the bytes handed in.
  if (headerBytes > byteLength) {
    throw refused(
      `the header declares ${String(headerBytes)} bytes, past the package's own ${String(byteLength)}`,
      "headerBytes",
      byteLength,
      headerBytes,
    );
  }
  // Rule 3: the declared length must agree with the bytes handed in — a
  // difference is truncation or trailing garbage, and both mean the file is
  // not what it says.
  if (byteLength !== total) {
    throw refused(
      `declares byteLength ${String(byteLength)} but carries ${String(total)} bytes`,
      "byteLength",
      byteLength,
      total,
    );
  }
  if (chunkCount > FOUR_BINARY_MAXIMUM_CHUNKS) {
    throw refused(
      `declares ${String(chunkCount)} chunk records, over the ${String(FOUR_BINARY_MAXIMUM_CHUNKS)} ceiling`,
      "chunkCount",
      FOUR_BINARY_MAXIMUM_CHUNKS,
      chunkCount,
    );
  }

  // Rule 4: each record header and each payload must fit inside the bytes
  // that remain, and the declared chunk count must be reached exactly at the
  // last byte — no gap, no trailing garbage, no padding to absorb either.
  const records: WalkedChunk[] = [];
  let offset = headerBytes;
  for (let index = 0; index < chunkCount; index += 1) {
    const remaining = byteLength - offset;
    if (remaining < FOUR_BINARY_CHUNK_HEADER_BYTES) {
      throw refused(
        `chunk record ${String(index)} needs ${String(FOUR_BINARY_CHUNK_HEADER_BYTES)} bytes and ${String(remaining)} remain`,
        "byteLength",
        byteLength,
        offset,
      );
    }
    const payloadBytes = view.getUint32(offset + 4, true);
    if (payloadBytes > remaining - FOUR_BINARY_CHUNK_HEADER_BYTES) {
      throw refused(
        `chunk record ${String(index)} declares a ${String(payloadBytes)}-byte payload and ${String(remaining - FOUR_BINARY_CHUNK_HEADER_BYTES)} bytes remain`,
        "payloadBytes",
        remaining - FOUR_BINARY_CHUNK_HEADER_BYTES,
        payloadBytes,
      );
    }
    records.push({
      id: idAt(bytes, offset),
      payloadStart: offset + FOUR_BINARY_CHUNK_HEADER_BYTES,
      payloadBytes,
    });
    offset += FOUR_BINARY_CHUNK_HEADER_BYTES + payloadBytes;
  }
  if (offset !== byteLength) {
    throw refused(
      `the ${String(chunkCount)} chunk records end at byte ${String(offset)}, but the package declares byteLength ${String(byteLength)}; the remainder is neither a chunk record nor padding, because the format has none`,
      "byteLength",
      byteLength,
      offset,
    );
  }

  // Interpretation: written sections are checked against the guide's
  // structural rules; every other chunk is preserved, never interpreted.
  const preserved: FourBinaryPreservedChunk[] = [];
  const blobs: { key: string; keyBytes: Uint8Array; resource: Uint8Array }[] =
    [];
  let scen: WalkedChunk | undefined;
  let mani: WalkedChunk | undefined;
  let writtenCount = 0;
  let blobCount = 0;
  let previousKeyBytes: Uint8Array | undefined;
  for (const record of records) {
    if (!isWrittenSectionId(record.id)) {
      preserved.push({
        id: record.id,
        bytes: payloadOf(bytes, record),
        position: writtenCount,
      });
      continue;
    }
    if (record.id === "SCEN") {
      if (scen !== undefined) {
        throw refuse(
          "A second SCEN chunk is refused; the reader does not keep the first and warn, and it does not return a partial scene.",
        );
      }
      if (writtenCount !== 0) {
        throw refuse(
          "SCEN must be the first written section, before any MANI or BLOB.",
        );
      }
      if (record.payloadBytes === 0) {
        throw refuse(
          "A SCEN chunk with a zero-length payload is refused; an empty scene is not a §79 document.",
        );
      }
      scen = record;
      writtenCount += 1;
      continue;
    }
    if (record.id === "MANI") {
      if (mani !== undefined) {
        throw refuse(
          "A second MANI chunk is refused; the manifest is at most once per package.",
        );
      }
      if (blobCount > 0) {
        throw refuse(
          "MANI must come before any BLOB chunk, in FOUR_BINARY_SECTION_ORDER.",
        );
      }
      if (record.payloadBytes === 0) {
        throw refuse(
          "A MANI chunk with a zero-length payload is refused; an empty manifest is not a §79 document.",
        );
      }
      mani = record;
      writtenCount += 1;
      continue;
    }
    // BLOB.
    if (scen === undefined) {
      throw refuse(
        "SCEN must come before any MANI or BLOB chunk, in FOUR_BINARY_SECTION_ORDER.",
      );
    }
    if (record.payloadBytes === 0) {
      throw refuse(
        "A BLOB chunk with a zero-length payload is refused; it cannot even carry its two-byte key-length prefix.",
      );
    }
    if (record.payloadBytes < 2) {
      throw refuse(
        `A BLOB payload is a u16 key length, the key's UTF-8 bytes, then the resource; ${String(record.payloadBytes)} bytes cannot hold the prefix.`,
      );
    }
    const keyLength = view.getUint16(record.payloadStart, true);
    if (keyLength > record.payloadBytes - 2) {
      throw refused(
        `a BLOB key-length prefix names ${String(keyLength)} bytes and the payload holds ${String(record.payloadBytes - 2)} after it`,
        "blobKeyBytes",
        record.payloadBytes - 2,
        keyLength,
      );
    }
    const keyBytes = bytes.subarray(
      record.payloadStart + 2,
      record.payloadStart + 2 + keyLength,
    );
    let key: string;
    try {
      key = strictText.decode(keyBytes);
    } catch (cause) {
      throw refused(
        "a BLOB key is not valid UTF-8; invalid bytes are a refusal, not a replacement character that quietly becomes a resource key",
        "utf-8",
        "well-formed",
        "invalid",
        cause,
      );
    }
    assertPackageKey(key, "BLOB");
    if (previousKeyBytes !== undefined) {
      const order = compareBytes(previousKeyBytes, keyBytes);
      if (order > 0) {
        throw refuse(
          "BLOB chunks must appear in ascending key order, as FOUR_BINARY_SECTION_ORDER's canonical form writes them.",
        );
      }
      if (order === 0) {
        throw refuse(
          `BLOB key ${JSON.stringify(key)} appears twice; one chunk per key (§79).`,
        );
      }
    }
    previousKeyBytes = keyBytes;
    blobs.push({
      key,
      keyBytes,
      resource: bytes.subarray(
        record.payloadStart + 2 + keyLength,
        record.payloadStart + record.payloadBytes,
      ),
    });
    blobCount += 1;
    writtenCount += 1;
  }

  if (scen === undefined) {
    throw refuse(
      "A package with no SCEN chunk is refused; the scene is the one section every §79 package carries, and the reader does not return a partial scene.",
    );
  }
  const document = decodeSceneDocument(
    strictTextOf(payloadOf(bytes, scen), "SCEN"),
  );

  // Canonical order puts MANI before every BLOB, so the manifest is decoded
  // before the declared-key check runs against any of them.
  const headerExtensionBytes =
    headerBytes > FOUR_BINARY_HEADER_BYTES
      ? bytes.subarray(FOUR_BINARY_HEADER_BYTES, headerBytes)
      : undefined;

  const manifest =
    mani === undefined ? undefined : decodeManifest(payloadOf(bytes, mani));
  const manifestPayloadBytes =
    mani === undefined ? undefined : payloadOf(bytes, mani);
  for (const blob of blobs) {
    if (manifest === undefined || !Object.hasOwn(manifest, blob.key)) {
      throw refuse(
        `BLOB key ${JSON.stringify(blob.key)} is not declared by the manifest; a payload nothing refers to is dead weight a reader would silently keep.`,
        { key: blob.key },
      );
    }
  }

  const decoded: {
    -readonly [
      K in keyof FourBinaryDecodedPackage
    ]: FourBinaryDecodedPackage[K];
  } = { document };
  if (manifest !== undefined) {
    decoded.manifest = manifest;
    decoded.manifestPayloadBytes = manifestPayloadBytes;
  }
  if (headerExtensionBytes !== undefined && headerExtensionBytes.length > 0) {
    decoded.headerExtensionBytes = headerExtensionBytes;
  }
  if (blobs.length > 0) {
    decoded.blobs = Object.freeze(
      blobs.map(({ key, resource }) => Object.freeze({ key, bytes: resource })),
    );
  }
  if (preserved.length > 0) {
    decoded.preserved = Object.freeze(
      preserved.map((chunk) => Object.freeze({ ...chunk })),
    );
  }
  return Object.freeze(decoded);
}
