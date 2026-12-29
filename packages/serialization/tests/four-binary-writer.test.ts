import { FourError } from "@fourjs/core";
import { describe, expect, it } from "vitest";

import {
  FOUR_BINARY_CHUNK_HEADER_BYTES,
  FOUR_BINARY_FORMAT_VERSION,
  FOUR_BINARY_HEADER_BYTES,
  FOUR_BINARY_MAGIC,
  FOUR_BINARY_MAGIC_BYTES,
  FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES,
  FOUR_BINARY_MAXIMUM_BYTES,
  FOUR_BINARY_MAXIMUM_CHUNKS,
  SCENE_FORMAT_VERSION,
  decodeFourBinaryPackage,
  encodeFourBinaryPackage,
  encodeSceneDocument,
  type FourBinaryAssetManifest,
  type FourBinaryBlob,
  type FourBinaryPackageInput,
  type SceneDocument,
} from "../src/index.js";

/**
 * The `.four` binary writer (§79) against
 * [four-binary.md](../../../docs/guides/four-binary.md).
 *
 * The package is a framing format, so the assertions are about bytes: the magic
 * and version a reader checks first, every header field including a
 * `byteLength` that equals the array actually returned, each chunk record's id,
 * offset and length, and — the design's whole point — a `SCEN` payload that is
 * byte-equal to `encodeSceneDocument` for the same document rather than a second
 * spelling of it.
 *
 * One document is reused throughout: a scene with one child node, the shape the
 * #1407b packet names. A larger graph would add nodes, not assertions, and the
 * byte offsets would stop being readable.
 */

/** The canonical document every test in this file writes. */
const document: SceneDocument = {
  formatVersion: SCENE_FORMAT_VERSION,
  nodes: [
    {
      type: "scene",
      id: "scene-main",
      children: [{ type: "group", id: "child", name: "Child" }],
    },
  ],
};

/** The UTF-8 bytes of the canonical scene text. */
const sceneBytes = new TextEncoder().encode(encodeSceneDocument(document));

/** A little-endian view over the package, so offsets read like the guide's table. */
function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** The four ASCII characters at `offset`. */
function idAt(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + 4));
}

/** One chunk record, as a reader would walk it. */
interface ChunkRecord {
  readonly id: string;
  readonly offset: number;
  readonly payloadBytes: number;
  readonly payload: Uint8Array;
}

/** Walks the chunk table from the header, exactly as the guide specifies. */
function chunkRecords(bytes: Uint8Array): ChunkRecord[] {
  const view = viewOf(bytes);
  const count = view.getUint16(10, true);
  const records: ChunkRecord[] = [];
  let offset = view.getUint16(8, true);
  for (let i = 0; i < count; i += 1) {
    const payloadBytes = view.getUint32(offset + 4, true);
    records.push({
      id: idAt(bytes, offset),
      offset,
      payloadBytes,
      payload: bytes.subarray(
        offset + FOUR_BINARY_CHUNK_HEADER_BYTES,
        offset + FOUR_BINARY_CHUNK_HEADER_BYTES + payloadBytes,
      ),
    });
    offset += FOUR_BINARY_CHUNK_HEADER_BYTES + payloadBytes;
  }
  return records;
}

/** A `BLOB` record's `u16` key length, and its key. */
function blobKey(record: ChunkRecord): string {
  const length = new DataView(
    record.payload.buffer,
    record.payload.byteOffset,
  ).getUint16(0, true);
  return new TextDecoder().decode(record.payload.subarray(2, 2 + length));
}

/** Asserts a call throws a `FourError` with `code`, and returns it. */
function refusal(run: () => unknown, code: string): FourError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(FourError);
    const failure = error as FourError;
    expect(failure.code).toBe(code);
    return failure;
  }
  throw new Error(`expected FourError ${code}`);
}

describe("encodeFourBinaryPackage writes the §79 header", () => {
  const bytes = encodeFourBinaryPackage({ document });
  const view = viewOf(bytes);

  it("starts with the FOUR magic and format version 1", () => {
    expect(bytes.subarray(0, 4)).toEqual(
      Uint8Array.from(FOUR_BINARY_MAGIC_BYTES),
    );
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe(
      FOUR_BINARY_MAGIC,
    );
    expect(view.getUint16(4, true)).toBe(1);
    expect(view.getUint16(4, true)).toBe(FOUR_BINARY_FORMAT_VERSION);
  });

  it("writes zero flags and the fixed 16-byte header width", () => {
    expect(view.getUint16(6, true)).toBe(0);
    expect(view.getUint16(8, true)).toBe(FOUR_BINARY_HEADER_BYTES);
  });

  it("declares one chunk and a byteLength equal to the real buffer length", () => {
    expect(view.getUint16(10, true)).toBe(1);
    expect(view.getUint32(12, true)).toBe(bytes.length);
    expect(bytes.length).toBe(
      FOUR_BINARY_HEADER_BYTES +
        FOUR_BINARY_CHUNK_HEADER_BYTES +
        sceneBytes.length,
    );
  });
});

describe("the SCEN chunk is exactly encodeSceneDocument's bytes", () => {
  const bytes = encodeFourBinaryPackage({ document });
  const [scen] = chunkRecords(bytes);

  it("puts the SCEN record at headerBytes with the payload after its record", () => {
    expect(scen.id).toBe("SCEN");
    expect(scen.offset).toBe(FOUR_BINARY_HEADER_BYTES);
    expect(scen.payloadBytes).toBe(sceneBytes.length);
    expect(scen.payload).toEqual(sceneBytes);
  });

  it("decodes as the canonical JSON text of the document", () => {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(scen.payload);
    expect(text).toBe(encodeSceneDocument(document));
    expect(JSON.parse(text)).toEqual({
      formatVersion: SCENE_FORMAT_VERSION,
      nodes: [
        {
          type: "scene",
          id: "scene-main",
          children: [{ type: "group", id: "child", name: "Child" }],
        },
      ],
    });
  });

  it("ends exactly at the last byte of the last chunk", () => {
    expect(
      scen.offset + FOUR_BINARY_CHUNK_HEADER_BYTES + scen.payloadBytes,
    ).toBe(bytes.length);
  });

  it("writes the same document twice to the same bytes", () => {
    expect(encodeFourBinaryPackage({ document })).toEqual(
      encodeFourBinaryPackage({ document }),
    );
  });
});

describe("MANI and BLOB chunks follow SCEN in canonical order", () => {
  // Keys are deliberately not in byte order, so the writer's sort fixes them.
  const input: FourBinaryPackageInput = {
    document,
    manifest: {
      zebra: { url: "/zebra.png" },
      apple: { url: "/apple.png", hash: "sha256-aa" },
    },
    blobs: [
      { key: "zebra", bytes: Uint8Array.from([9, 8]) },
      { key: "apple", bytes: Uint8Array.from([1, 2, 3]) },
    ],
  };
  const bytes = encodeFourBinaryPackage(input);
  const records = chunkRecords(bytes);

  it("writes one SCEN, one MANI and one BLOB per key", () => {
    expect(viewOf(bytes).getUint16(10, true)).toBe(4);
    expect(records.map((record) => record.id)).toEqual([
      "SCEN",
      "MANI",
      "BLOB",
      "BLOB",
    ]);
    expect(records[0].payload).toEqual(sceneBytes);
  });

  it("keeps byteLength equal to the array length across every record", () => {
    expect(viewOf(bytes).getUint32(12, true)).toBe(bytes.length);
    const last = records[records.length - 1];
    expect(
      last.offset + FOUR_BINARY_CHUNK_HEADER_BYTES + last.payloadBytes,
    ).toBe(bytes.length);
  });

  it("places each record where the previous payload ended", () => {
    for (let i = 1; i < records.length; i += 1) {
      const previous = records[i - 1];
      expect(records[i].offset).toBe(
        previous.offset +
          FOUR_BINARY_CHUNK_HEADER_BYTES +
          previous.payloadBytes,
      );
    }
  });

  it("writes the manifest as canonical JSON with keys in byte order", () => {
    expect(new TextDecoder().decode(records[1].payload)).toBe(
      '{"apple":{"url":"/apple.png","hash":"sha256-aa"},"zebra":{"url":"/zebra.png"}}',
    );
  });

  it("prefixes each BLOB payload with its u16 key length and key bytes", () => {
    const [apple, zebra] = records.slice(2);
    expect([blobKey(apple), blobKey(zebra)]).toEqual(["apple", "zebra"]);
    expect(apple.payloadBytes).toBe(2 + 5 + 3);
    expect([...apple.payload.subarray(7)]).toEqual([1, 2, 3]);
    expect(zebra.payloadBytes).toBe(2 + 5 + 2);
    expect([...zebra.payload.subarray(7)]).toEqual([9, 8]);
  });

  it("writes blob order from the key, not from the caller's array order", () => {
    const reversed = encodeFourBinaryPackage({
      ...input,
      blobs: [...(input.blobs ?? [])].reverse(),
    });
    expect(reversed).toEqual(bytes);
  });

  it("orders a key before a longer key it prefixes", () => {
    const prefixInput: FourBinaryPackageInput = {
      document,
      manifest: { ab: { url: "/ab" }, a: { url: "/a" } },
      blobs: [
        { key: "ab", bytes: Uint8Array.from([2]) },
        { key: "a", bytes: Uint8Array.from([1]) },
      ],
    };
    expect(
      chunkRecords(encodeFourBinaryPackage(prefixInput)).slice(2).map(blobKey),
    ).toEqual(["a", "ab"]);
  });

  it("omits MANI for an empty manifest, and BLOBs when there are none", () => {
    const bare = encodeFourBinaryPackage({ document, manifest: {}, blobs: [] });
    expect(bare).toEqual(encodeFourBinaryPackage({ document }));
    expect(viewOf(bare).getUint16(10, true)).toBe(1);
  });

  it("writes a MANI with no BLOB when the manifest names no embedded asset", () => {
    const remoteOnly = encodeFourBinaryPackage({
      document,
      manifest: { robot: { url: "/robot.glb" } },
    });
    expect(chunkRecords(remoteOnly).map((record) => record.id)).toEqual([
      "SCEN",
      "MANI",
    ]);
  });
});

describe("the writer refuses a package no reader would accept (§96, §79)", () => {
  /** A package whose single manifest row is `robot`, with the given blobs. */
  const withRobot = (blobs: readonly FourBinaryBlob[]) =>
    encodeFourBinaryPackage({
      document,
      manifest: { robot: { url: "/robot.glb" } },
      blobs,
    });

  it("refuses BLOB keys that are empty, duplicated, or undeclared", () => {
    const empty = refusal(
      () => withRobot([{ key: "", bytes: new Uint8Array(0) }]),
      "INVALID_SCENE_GRAPH",
    );
    expect(empty.message).toContain("non-empty string");
    const duplicate = refusal(
      () =>
        withRobot([
          { key: "robot", bytes: Uint8Array.from([1]) },
          { key: "robot", bytes: Uint8Array.from([2]) },
        ]),
      "INVALID_SCENE_GRAPH",
    );
    expect(duplicate.message).toContain("twice");
    const undeclared = refusal(
      () => withRobot([{ key: "ghost", bytes: Uint8Array.from([1]) }]),
      "INVALID_SCENE_GRAPH",
    );
    expect(undeclared.message).toContain("not declared by the manifest");
  });

  it("refuses a BLOB key past the u16 prefix but accepts the exact ceiling", () => {
    const tooLong = "k".repeat(FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES + 1);
    const error = refusal(
      () =>
        encodeFourBinaryPackage({
          document,
          manifest: { [tooLong]: { url: "/x" } },
          blobs: [{ key: tooLong, bytes: new Uint8Array(0) }],
        }),
      "INVALID_SCENE_GRAPH",
    );
    expect(error.message).toContain(String(FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES));
    const ceiling = "k".repeat(FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES);
    const record = chunkRecords(
      encodeFourBinaryPackage({
        document,
        manifest: { [ceiling]: { url: "/x" } },
        blobs: [{ key: ceiling, bytes: Uint8Array.from([7]) }],
      }),
    )[2];
    expect(blobKey(record)).toHaveLength(FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES);
  });

  it("refuses a manifest row that is not exactly { url, hash? }", () => {
    const cases: [string, FourBinaryAssetManifest][] = [
      [
        "not an object",
        { robot: "/robot.glb" } as unknown as FourBinaryAssetManifest,
      ],
      ["no url", { robot: { url: "" } }],
      [
        '"size"',
        {
          robot: { url: "/robot.glb", size: 3 },
        } as unknown as FourBinaryAssetManifest,
      ],
      [
        "hash",
        {
          robot: { url: "/robot.glb", hash: 7 },
        } as unknown as FourBinaryAssetManifest,
      ],
    ];
    for (const [expected, manifest] of cases) {
      const error = refusal(
        () => encodeFourBinaryPackage({ document, manifest }),
        "INVALID_SCENE_GRAPH",
      );
      expect(error.message).toContain(expected);
    }
  });

  it("refuses BLOB entries that are not { key, bytes } with Uint8Array bytes", () => {
    const badBytes = refusal(
      () =>
        withRobot([{ key: "robot", bytes: [1, 2] as unknown as Uint8Array }]),
      "INVALID_SCENE_GRAPH",
    );
    expect(badBytes.message).toContain("Uint8Array");
    const badEntry = refusal(
      () => withRobot([null as unknown as FourBinaryBlob]),
      "INVALID_SCENE_GRAPH",
    );
    expect(badEntry.message).toContain("object of { key, bytes }");
    const badKey = refusal(
      () =>
        withRobot([
          { key: 7, bytes: new Uint8Array(0) } as unknown as FourBinaryBlob,
        ]),
      "INVALID_SCENE_GRAPH",
    );
    expect(badKey.message).toContain("non-empty string");
  });

  it("refuses a manifest or package input that is not an object", () => {
    const notAnObject = refusal(
      () =>
        encodeFourBinaryPackage({
          document,
          manifest: null as unknown as FourBinaryAssetManifest,
        }),
      "INVALID_SCENE_GRAPH",
    );
    expect(notAnObject.message).toContain("manifest must be an object");
    const anArray = refusal(
      () =>
        encodeFourBinaryPackage({
          document,
          manifest: [] as unknown as FourBinaryAssetManifest,
        }),
      "INVALID_SCENE_GRAPH",
    );
    expect(anArray.message).toContain("not an array");
    const noInput = refusal(
      () => encodeFourBinaryPackage(null as unknown as FourBinaryPackageInput),
      "INVALID_SCENE_GRAPH",
    );
    expect(noInput.message).toContain("package input must be an object");
    const badManiBytes = refusal(
      () =>
        encodeFourBinaryPackage({
          document,
          manifest: { robot: { url: "/robot.glb" } },
          manifestPayloadBytes: "not bytes" as unknown as Uint8Array,
        }),
      "INVALID_SCENE_GRAPH",
    );
    expect(badManiBytes.message).toContain("manifestPayloadBytes");
    const badHeaderPad = refusal(
      () =>
        encodeFourBinaryPackage({
          document,
          headerExtensionBytes: 0 as unknown as Uint8Array,
        }),
      "INVALID_SCENE_GRAPH",
    );
    expect(badHeaderPad.message).toContain("headerExtensionBytes");
  });

  it("refuses a package past FOUR_BINARY_MAXIMUM_BYTES boundedly", () => {
    const error = refusal(
      () =>
        encodeFourBinaryPackage({
          document,
          manifest: { big: { url: "/big.bin" } },
          blobs: [
            { key: "big", bytes: new Uint8Array(FOUR_BINARY_MAXIMUM_BYTES) },
          ],
        }),
      "UNTRUSTED_INPUT_REJECTED",
    );
    expect(error.context?.limitName).toBe("byteLength");
    expect(error.context?.limit).toBe(FOUR_BINARY_MAXIMUM_BYTES);
    expect(error.context?.observed).toBeGreaterThan(FOUR_BINARY_MAXIMUM_BYTES);
  });

  it("refuses more than FOUR_BINARY_MAXIMUM_CHUNKS chunks boundedly", () => {
    const blobs = Array.from(
      { length: FOUR_BINARY_MAXIMUM_CHUNKS + 1 },
      (_, i) => {
        const key = `k${String(i).padStart(4, "0")}`;
        return { key, bytes: new Uint8Array(0) };
      },
    );
    const manifest = Object.fromEntries(
      blobs.map(({ key }) => [key, { url: `/${key}` }]),
    );
    const error = refusal(
      () => encodeFourBinaryPackage({ document, manifest, blobs }),
      "UNTRUSTED_INPUT_REJECTED",
    );
    expect(error.context?.limitName).toBe("chunkCount");
    expect(error.context?.limit).toBe(FOUR_BINARY_MAXIMUM_CHUNKS);
    // SCEN, MANI, and one BLOB past the ceiling.
    expect(error.context?.observed).toBe(FOUR_BINARY_MAXIMUM_CHUNKS + 3);
  });

  it("refuses a scene version this build does not write, through encodeSceneDocument", () => {
    const error = refusal(
      () =>
        encodeFourBinaryPackage({
          document: { ...document, formatVersion: 2 },
        }),
      "SERIALIZATION_VERSION_MISMATCH",
    );
    expect(error.context).toEqual({ expected: SCENE_FORMAT_VERSION, found: 2 });
  });
});

/* Challenger tests (the C-Team relay). Each target below is an adversarial
 * probe the packet's own tests do not make; a test left failing marks a
 * defect, not a TODO. */

describe("the bytes parse independently, field by field (DataView, little-endian)", () => {
  // A package with every section kind, so the walk crosses records of all ids.
  const bytes = encodeFourBinaryPackage({
    document,
    manifest: {
      alpha: { url: "/alpha.png", hash: "sha256-01" },
      beta: { url: "/beta.png" },
    },
    blobs: [
      { key: "beta", bytes: Uint8Array.from([4, 5, 6, 7]) },
      { key: "alpha", bytes: Uint8Array.from([8]) },
    ],
  });

  /** A fully independent little-endian parse of the whole package. */
  function parse(bytes: Uint8Array) {
    const read = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    const header = {
      magic,
      formatVersion: read.getUint16(4, true),
      flags: read.getUint16(6, true),
      headerBytes: read.getUint16(8, true),
      chunkCount: read.getUint16(10, true),
      byteLength: read.getUint32(12, true),
    };
    const chunks: {
      id: string;
      start: number;
      end: number;
      payloadBytes: number;
    }[] = [];
    let offset = header.headerBytes;
    for (let i = 0; i < header.chunkCount; i += 1) {
      const id = String.fromCharCode(
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3],
      );
      const payloadBytes = read.getUint32(offset + 4, true);
      const start = offset;
      const end = offset + 8 + payloadBytes;
      expect(end).toBeLessThanOrEqual(header.byteLength);
      chunks.push({ id, start, end, payloadBytes });
      offset = end;
    }
    return { header, chunks, walkEnd: offset };
  }

  const { header, chunks, walkEnd } = parse(bytes);

  it("decodes every header field as the guide's table spells it", () => {
    expect(header).toEqual({
      magic: "FOUR",
      formatVersion: 1,
      flags: 0,
      headerBytes: 16,
      chunkCount: 4,
      byteLength: bytes.length,
    });
    expect(header.byteLength).toBe(bytes.length);
    expect(bytes.byteOffset).toBe(0);
  });

  it("walks the records with no gap, no overlap, and no byte left over", () => {
    expect(chunks[0].start).toBe(header.headerBytes);
    for (let i = 1; i < chunks.length; i += 1) {
      expect(chunks[i].start).toBe(chunks[i - 1].end);
    }
    expect(walkEnd).toBe(header.byteLength);
    expect(header.byteLength).toBe(bytes.length);
  });

  it("emits every chunk id as four uppercase ASCII characters in canonical order", () => {
    expect(chunks.map(({ id }) => id)).toEqual([
      "SCEN",
      "MANI",
      "BLOB",
      "BLOB",
    ]);
    for (const { id } of chunks) {
      expect(id).toMatch(/^[A-Z]{4}$/);
    }
  });

  it("carries a BLOB key prefix whose two parts sum to the payload length", () => {
    for (const chunk of chunks.filter(({ id }) => id === "BLOB")) {
      const keyBytes = new DataView(
        bytes.buffer,
        bytes.byteOffset + chunk.start + 8,
      ).getUint16(0, true);
      expect(2 + keyBytes).toBeLessThanOrEqual(chunk.payloadBytes);
    }
  });
});

describe("MANI and BLOB order keys by UTF-8 bytes, not by UTF-16 code units", () => {
  // U+FF61 (HALFWIDTH IDEOGRAPHIC FULL STOP) encodes to `EF BD A1`; U+1F600
  // (an astral-plane emoji) encodes to `F0 9F 98 80`. UTF-8 byte order puts
  // U+FF61 first. UTF-16 *code-unit* order puts U+1F600 first, because its
  // lead surrogate 0xD83D is below 0xFF61 — the exact case where the two
  // orders disagree, and the one a plain `Array.prototype.sort` gets wrong.
  const halfwidth = "\uFF61";
  const astral = "\u{1F600}";
  const canonicalOrder = ["a", halfwidth, astral];

  const manifest = {
    [astral]: { url: "/astral.png" },
    [halfwidth]: { url: "/halfwidth.png" },
    a: { url: "/a.png" },
  };
  const bytes = encodeFourBinaryPackage({
    document,
    manifest,
    blobs: [
      { key: astral, bytes: Uint8Array.from([3]) },
      { key: halfwidth, bytes: Uint8Array.from([2]) },
      { key: "a", bytes: Uint8Array.from([1]) },
    ],
  });
  const records = chunkRecords(bytes);

  // Non-vacuousness guard: if these keys ever stop distinguishing the two
  // orders, this test no longer tests UTF-8 ordering and must be re-keyed.
  it("uses keys whose UTF-16 order genuinely differs from their UTF-8 order", () => {
    const codeUnitOrder = [astral, halfwidth].sort();
    expect(codeUnitOrder).toEqual([astral, halfwidth]);
    expect(canonicalOrder.slice(1)).toEqual([halfwidth, astral]);
  });

  it("writes the manifest keys in ascending UTF-8 byte order", () => {
    const text = new TextDecoder().decode(records[1].payload);
    expect(text).toBe(
      `{"a":{"url":"/a.png"},"${halfwidth}":{"url":"/halfwidth.png"},"${astral}":{"url":"/astral.png"}}`,
    );
    expect(JSON.parse(text) && Object.keys(JSON.parse(text))).toEqual(
      canonicalOrder,
    );
  });

  it("writes the BLOB chunks in the same UTF-8 byte order", () => {
    expect(records.slice(2).map(blobKey)).toEqual(canonicalOrder);
  });
});

describe("the u16 BLOB-key ceiling is a UTF-8 byte count, not a UTF-16 length", () => {
  /** The longest key of `bytesPerChar`-byte characters that fits 65 535 bytes. */
  const keyOf = (chars: number, character: string) => character.repeat(chars);

  it("accepts a three-byte-character key of exactly 65 535 UTF-8 bytes", () => {
    // 21 845 × U+FF61 = 65 535 UTF-8 bytes; its UTF-16 length is 21 845.
    const key = keyOf(21_845, "\uFF61");
    expect(new TextEncoder().encode(key).length).toBe(
      FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES,
    );
    const record = chunkRecords(
      encodeFourBinaryPackage({
        document,
        manifest: { [key]: { url: "/max" } },
        blobs: [{ key, bytes: Uint8Array.from([1]) }],
      }),
    )[2];
    expect(blobKey(record)).toBe(key);
    expect(record.payloadBytes).toBe(
      2 + FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES + 1,
    );
  });

  it("refuses 65 536 UTF-8 bytes of the same three-byte characters", () => {
    const key = keyOf(21_845, "\uFF61") + "a";
    expect(new TextEncoder().encode(key).length).toBe(
      FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES + 1,
    );
    refusal(
      () =>
        encodeFourBinaryPackage({
          document,
          manifest: { [key]: { url: "/over" } },
          blobs: [{ key, bytes: Uint8Array.from([1]) }],
        }),
      "INVALID_SCENE_GRAPH",
    );
  });

  it("refuses an astral key whose UTF-16 length is far below the ceiling but whose UTF-8 length is over it", () => {
    // 16 384 × U+1F600 = 65 536 UTF-8 bytes; the UTF-16 length is only
    // 32 768 code units, which a code-unit check would wrongly accept.
    const key = keyOf(16_384, "\u{1F600}");
    expect(key.length).toBe(32_768);
    expect(key.length).toBeLessThan(FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES);
    expect(new TextEncoder().encode(key).length).toBe(
      FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES + 1,
    );
    refusal(
      () =>
        encodeFourBinaryPackage({
          document,
          manifest: { [key]: { url: "/over" } },
          blobs: [{ key, bytes: Uint8Array.from([1]) }],
        }),
      "INVALID_SCENE_GRAPH",
    );
  });
});

describe("the §96 byte ceiling is measured on the final byte length, headers and records included", () => {
  /** Overhead of the fixed parts of the exact-limit package below. */
  function overheadFor(manifestText: string, key: string): number {
    const sceneBytes = new TextEncoder().encode(
      encodeSceneDocument(document),
    ).length;
    const manifestBytes = new TextEncoder().encode(manifestText).length;
    return (
      FOUR_BINARY_HEADER_BYTES +
      (FOUR_BINARY_CHUNK_HEADER_BYTES + sceneBytes) +
      (FOUR_BINARY_CHUNK_HEADER_BYTES + manifestBytes) +
      (FOUR_BINARY_CHUNK_HEADER_BYTES + 2 + key.length)
    );
  }

  it("accepts a package whose final byte length is exactly FOUR_BINARY_MAXIMUM_BYTES", () => {
    const manifestText = '{"big":{"url":"/big.bin"}}';
    const key = "big";
    const blobBytes =
      FOUR_BINARY_MAXIMUM_BYTES - overheadFor(manifestText, key);
    expect(blobBytes).toBeGreaterThan(0);
    const bytes = encodeFourBinaryPackage({
      document,
      manifest: { [key]: { url: "/big.bin" } },
      blobs: [{ key, bytes: new Uint8Array(blobBytes) }],
    });
    // Both the field and the array sit exactly on the ceiling: an off-by-one
    // anywhere in the measurement (a forgotten record header, the package
    // header, or the key prefix) moves one of these two numbers off it.
    expect(
      new DataView(bytes.buffer, bytes.byteOffset).getUint32(12, true),
    ).toBe(FOUR_BINARY_MAXIMUM_BYTES);
    expect(bytes.length).toBe(FOUR_BINARY_MAXIMUM_BYTES);
  });

  it("refuses one byte past it, reporting the final byte length as observed", () => {
    const manifestText = '{"big":{"url":"/big.bin"}}';
    const key = "big";
    const blobBytes =
      FOUR_BINARY_MAXIMUM_BYTES - overheadFor(manifestText, key) + 1;
    const error = refusal(
      () =>
        encodeFourBinaryPackage({
          document,
          manifest: { [key]: { url: "/big.bin" } },
          blobs: [{ key, bytes: new Uint8Array(blobBytes) }],
        }),
      "UNTRUSTED_INPUT_REJECTED",
    );
    expect(error.context?.limitName).toBe("byteLength");
    expect(error.context?.observed).toBe(FOUR_BINARY_MAXIMUM_BYTES + 1);
  });

  it("accepts exactly FOUR_BINARY_MAXIMUM_CHUNKS chunks and refuses one more", () => {
    const build = (extra: number) => {
      const blobs = Array.from(
        { length: FOUR_BINARY_MAXIMUM_CHUNKS - 2 + extra },
        (_, i) => {
          const key = `k${String(i).padStart(4, "0")}`;
          return { key, bytes: new Uint8Array(0) };
        },
      );
      const manifest = Object.fromEntries(
        blobs.map(({ key }) => [key, { url: `/${key}` }]),
      );
      return encodeFourBinaryPackage({ document, manifest, blobs });
    };
    const bytes = build(0);
    expect(
      new DataView(bytes.buffer, bytes.byteOffset).getUint16(10, true),
    ).toBe(FOUR_BINARY_MAXIMUM_CHUNKS);
    const error = refusal(() => build(1), "UNTRUSTED_INPUT_REJECTED");
    expect(error.context?.limitName).toBe("chunkCount");
    expect(error.context?.observed).toBe(FOUR_BINARY_MAXIMUM_CHUNKS + 1);
  });
});

describe("the output does not alias the caller's input", () => {
  it("does not change when the caller mutates its blob bytes after encoding", () => {
    const callerBytes = Uint8Array.from([1, 2, 3, 4]);
    const bytes = encodeFourBinaryPackage({
      document,
      manifest: { v: { url: "/v" } },
      blobs: [{ key: "v", bytes: callerBytes }],
    });
    const snapshot = Uint8Array.from(bytes);
    callerBytes.set([9, 9, 9, 9]);
    expect(bytes).toEqual(snapshot);
    // And the package does not share memory with the caller's buffer at all.
    expect(bytes.buffer).not.toBe(callerBytes.buffer);
  });

  it("embeds only a nonzero-byteOffset view's bytes, not its backing buffer's", () => {
    const backing = new Uint8Array(12);
    backing.set([7, 8, 9, 10], 4);
    const view = new Uint8Array(backing.buffer, 4, 4);
    const bytes = encodeFourBinaryPackage({
      document,
      manifest: { v: { url: "/v" } },
      blobs: [{ key: "v", bytes: view }],
    });
    const record = chunkRecords(bytes)[2];
    expect([...record.payload.subarray(2 + 1)]).toEqual([7, 8, 9, 10]);
    expect(record.payloadBytes).toBe(2 + 1 + 4);
    backing.set([1, 1, 1, 1], 4);
    expect([...bytes.subarray(bytes.length - 4)]).toEqual([7, 8, 9, 10]);
  });
});

describe("the bytes type is exactly what the guide says", () => {
  it("accepts a Buffer (a Uint8Array subclass) and writes the same bytes as a plain Uint8Array", () => {
    const resource = [11, 22, 33];
    // A pooled Buffer also has a nonzero byteOffset into its backing pool.
    const buffer = Buffer.allocUnsafe(8);
    buffer.set(resource, 0);
    const fromBuffer = encodeFourBinaryPackage({
      document,
      manifest: { b: { url: "/b" } },
      blobs: [{ key: "b", bytes: buffer.subarray(0, 3) }],
    });
    const fromPlain = encodeFourBinaryPackage({
      document,
      manifest: { b: { url: "/b" } },
      blobs: [{ key: "b", bytes: Uint8Array.from(resource) }],
    });
    expect(fromBuffer).toEqual(fromPlain);
  });

  it("refuses a DataView and an ArrayBuffer as blob bytes", () => {
    for (const bad of [
      new DataView(new ArrayBuffer(4)),
      new ArrayBuffer(4),
    ] as unknown[]) {
      const error = refusal(
        () =>
          encodeFourBinaryPackage({
            document,
            manifest: { b: { url: "/b" } },
            blobs: [{ key: "b", bytes: bad as Uint8Array }],
          }),
        "INVALID_SCENE_GRAPH",
      );
      expect(error.message).toContain("Uint8Array");
    }
  });
});

describe("the same input in a different insertion order gives byte-identical output", () => {
  it("reorders manifest rows and entry fields, and blob chunks, canonically", () => {
    const astral = "\u{1F600}";
    const halfwidth = "\uFF61";
    const first = encodeFourBinaryPackage({
      document,
      manifest: {
        [astral]: { url: "/astral", hash: "sha256-b" },
        [halfwidth]: { hash: "sha256-a", url: "/halfwidth" },
      },
      blobs: [
        { key: astral, bytes: Uint8Array.from([2]) },
        { key: halfwidth, bytes: Uint8Array.from([1]) },
      ],
    });
    const second = encodeFourBinaryPackage({
      document,
      manifest: {
        [halfwidth]: { url: "/halfwidth", hash: "sha256-a" },
        [astral]: { hash: "sha256-b", url: "/astral" },
      },
      blobs: [
        { key: halfwidth, bytes: Uint8Array.from([1]) },
        { key: astral, bytes: Uint8Array.from([2]) },
      ],
    });
    expect(second).toEqual(first);
  });

  it("keeps output identical when two distinct keys UTF-8-encode to the same bytes", () => {
    // A lone surrogate encodes to exactly U+FFFD's bytes (EF BF BD), so two
    // *distinct* manifest keys could collide on the wire if both were written.
    // The writer refuses the ill-formed key so collation stays total.
    const surrogate = "\uD800";
    const replacement = "\uFFFD";
    expect(new TextEncoder().encode(surrogate)).toEqual(
      new TextEncoder().encode(replacement),
    );
    const base = {
      document,
      manifest: {
        [surrogate]: { url: "/x" },
        [replacement]: { url: "/y" },
      },
    };
    const swapped = {
      document,
      manifest: {
        [replacement]: { url: "/y" },
        [surrogate]: { url: "/x" },
      },
    };
    const first = refusal(
      () => encodeFourBinaryPackage(base),
      "INVALID_SCENE_GRAPH",
    );
    const second = refusal(
      () => encodeFourBinaryPackage(swapped),
      "INVALID_SCENE_GRAPH",
    );
    expect(first.message).toContain("well-formed Unicode");
    expect(second.message).toContain("well-formed Unicode");
  });
});

describe("the writer refuses to emit a package its own reader must reject", () => {
  it("emits a BLOB whose key bytes decode back to a key the manifest declares", () => {
    // Challenger 09aac95ca: a lone surrogate cannot be written as UTF-8;
    // TextEncoder silently replaces it with U+FFFD. Refusing the key is the
    // complete gate (the original also accepted a self-consistent package).
    const error = refusal(
      () =>
        encodeFourBinaryPackage({
          document,
          manifest: { ["\uD800"]: { url: "/surrogate" } },
          blobs: [{ key: "\uD800", bytes: Uint8Array.from([5]) }],
        }),
      "INVALID_SCENE_GRAPH",
    );
    expect(error.message).toContain("well-formed Unicode");
  });

  it("refuses a blobs field that is not an array", () => {
    // The manifest's own not-an-object / not-an-array refusals are
    // INVALID_SCENE_GRAPH; the blobs container gets the same question.
    const error = refusal(
      () =>
        encodeFourBinaryPackage({
          document,
          blobs: {} as unknown as readonly FourBinaryBlob[],
        }),
      "INVALID_SCENE_GRAPH",
    );
    expect(error.message).toContain("BLOB");
  });
});

describe("isWellFormedUnicode covers unpaired surrogates, pairs, and the empty-key rule", () => {
  it("refuses a trailing high surrogate and a leading low surrogate in keys", () => {
    const trailingHigh = "ok\uD800";
    const leadingLow = "\uDC00ok";
    for (const key of [trailingHigh, leadingLow]) {
      const asManifest = refusal(
        () =>
          encodeFourBinaryPackage({
            document,
            manifest: { [key]: { url: "/x" } },
          }),
        "INVALID_SCENE_GRAPH",
      );
      expect(asManifest.message).toContain("well-formed Unicode");
      const asBlob = refusal(
        () =>
          encodeFourBinaryPackage({
            document,
            manifest: { robot: { url: "/robot.glb" } },
            blobs: [{ key, bytes: Uint8Array.from([1]) }],
          }),
        "INVALID_SCENE_GRAPH",
      );
      expect(asBlob.message).toContain("well-formed Unicode");
    }
  });

  it("accepts a valid surrogate pair as a manifest and BLOB key", () => {
    const pair = "\uD83D\uDE00";
    expect(pair).toBe("\u{1F600}");
    const bytes = encodeFourBinaryPackage({
      document,
      manifest: { [pair]: { url: "/pair.png" } },
      blobs: [{ key: pair, bytes: Uint8Array.from([9]) }],
    });
    expect(blobKey(chunkRecords(bytes)[2])).toBe(pair);
    const text = new TextDecoder().decode(chunkRecords(bytes)[1].payload);
    expect(JSON.parse(text)).toEqual({ [pair]: { url: "/pair.png" } });
  });

  it("refuses an empty BLOB key as empty, not as ill-formed Unicode", () => {
    const error = refusal(
      () =>
        encodeFourBinaryPackage({
          document,
          manifest: { robot: { url: "/robot.glb" } },
          blobs: [{ key: "", bytes: new Uint8Array(0) }],
        }),
      "INVALID_SCENE_GRAPH",
    );
    expect(error.message).toContain("non-empty string");
    expect(error.message).not.toContain("well-formed Unicode");
  });
});

describe("JSON.stringify paths round-trip a lone surrogate without U+FFFD", () => {
  const replacementUtf8 = new TextEncoder().encode("\uFFFD");

  function payloadText(record: ChunkRecord): string {
    return new TextDecoder().decode(record.payload);
  }

  function containsReplacement(bytes: Uint8Array): boolean {
    for (let i = 0; i <= bytes.length - replacementUtf8.length; i += 1) {
      if (
        bytes[i] === replacementUtf8[0] &&
        bytes[i + 1] === replacementUtf8[1] &&
        bytes[i + 2] === replacementUtf8[2]
      ) {
        return true;
      }
    }
    return false;
  }

  it("escapes a lone surrogate in a MANI url and hash as \\udXXX", () => {
    const url = "/asset\uD800.bin";
    const hash = "sha256-\uDC00";
    expect(JSON.stringify(url)).toContain("\\ud800");
    expect(JSON.stringify(hash)).toContain("\\udc00");
    const bytes = encodeFourBinaryPackage({
      document,
      manifest: { robot: { url, hash } },
    });
    const text = payloadText(chunkRecords(bytes)[1]);
    expect(text).toBe(JSON.stringify({ robot: { url, hash } }));
    expect(text).toContain("\\ud800");
    expect(text).toContain("\\udc00");
    expect(containsReplacement(chunkRecords(bytes)[1].payload)).toBe(false);
    const parsed = JSON.parse(text) as {
      robot: { url: string; hash: string };
    };
    expect(parsed.robot.url).toBe(url);
    expect(parsed.robot.hash).toBe(hash);
  });

  it("escapes a lone surrogate in the scene document the same way encodeSceneDocument does", () => {
    const named: SceneDocument = {
      formatVersion: SCENE_FORMAT_VERSION,
      nodes: [
        {
          type: "scene",
          id: "scene-main",
          children: [{ type: "group", id: "child", name: "Child\uD800" }],
        },
      ],
    };
    const canonical = encodeSceneDocument(named);
    expect(canonical).toContain("\\ud800");
    expect(canonical).not.toContain("\uFFFD");
    const bytes = encodeFourBinaryPackage({ document: named });
    const payload = chunkRecords(bytes)[0].payload;
    const text = payloadText(chunkRecords(bytes)[0]);
    expect([...payload]).toEqual([...new TextEncoder().encode(canonical)]);
    expect(text).toBe(canonical);
    expect(containsReplacement(payload)).toBe(false);
    expect(
      (JSON.parse(text) as SceneDocument).nodes[0]?.children?.[0]?.name,
    ).toBe("Child\uD800");
  });
});

describe("container guards cover manifest, entries, blobs, and blob entries", () => {
  it("refuses a manifest that is a number", () => {
    const error = refusal(
      () =>
        encodeFourBinaryPackage({
          document,
          manifest: 7 as unknown as FourBinaryAssetManifest,
        }),
      "INVALID_SCENE_GRAPH",
    );
    expect(error.message).toContain("manifest must be an object");
  });

  it("refuses a manifest entry that is null, a number, or an array", () => {
    for (const entry of [null, 7, []] as unknown[]) {
      const error = refusal(
        () =>
          encodeFourBinaryPackage({
            document,
            manifest: { robot: entry } as unknown as FourBinaryAssetManifest,
          }),
        "INVALID_SCENE_GRAPH",
      );
      expect(error.message).toContain("not an object of { url, hash? }");
    }
  });

  it("refuses blobs that are null, a number, or a non-array object", () => {
    for (const blobs of [null, 7, { key: "robot" }] as unknown[]) {
      const error = refusal(
        () =>
          encodeFourBinaryPackage({
            document,
            manifest: { robot: { url: "/robot.glb" } },
            blobs: blobs as readonly FourBinaryBlob[],
          }),
        "INVALID_SCENE_GRAPH",
      );
      expect(error.message).toContain("blobs field must be an array");
    }
  });

  it("refuses a sparse blobs array", () => {
    const sparse = new Array<FourBinaryBlob>(2);
    sparse[1] = { key: "robot", bytes: Uint8Array.from([1]) };
    const error = refusal(
      () =>
        encodeFourBinaryPackage({
          document,
          manifest: { robot: { url: "/robot.glb" } },
          blobs: sparse,
        }),
      "INVALID_SCENE_GRAPH",
    );
    expect(error.message).toContain("dense array");
  });

  it("refuses a blob entry that is a number or an array", () => {
    for (const blob of [7, ["robot", Uint8Array.from([1])]] as unknown[]) {
      const error = refusal(
        () =>
          encodeFourBinaryPackage({
            document,
            manifest: { robot: { url: "/robot.glb" } },
            blobs: [blob as FourBinaryBlob],
          }),
        "INVALID_SCENE_GRAPH",
      );
      expect(error.message).toContain("object of { key, bytes }");
    }
  });
});

describe("reserved sections stay reserved", () => {
  it("ignores PHYS, ANIM and REPL fields on the input and emits none of them", () => {
    const plain = encodeFourBinaryPackage({ document });
    const withReserved = encodeFourBinaryPackage({
      document,
      phys: { adapter: "rapier", bytes: Uint8Array.from([1, 2, 3]) },
      anim: Uint8Array.from([1]),
      repl: Uint8Array.from([2]),
    } as unknown as FourBinaryPackageInput);
    expect(withReserved).toEqual(plain);
    const ids = chunkRecords(withReserved).map(({ id }) => id);
    expect(ids).not.toContain("PHYS");
    expect(ids).not.toContain("ANIM");
    expect(ids).not.toContain("REPL");
  });

  it("emits no reserved id in any section of a package with manifest and blobs", () => {
    const ids = chunkRecords(
      encodeFourBinaryPackage({
        document,
        manifest: { robot: { url: "/robot.glb" } },
        blobs: [{ key: "robot", bytes: Uint8Array.from([1]) }],
      }),
    ).map(({ id }) => id);
    expect(ids).toEqual(["SCEN", "MANI", "BLOB"]);
  });
});

describe("preserved payload bytes must not go stale (#1407c closer)", () => {
  it("rebuilds MANI when the live manifest adds, changes, or drops a row", () => {
    const original = encodeFourBinaryPackage({
      document,
      manifest: { a: { url: "/a" } },
    });
    const paddedMani = new TextEncoder().encode('{ "a" : { "url" : "/a" } }');
    const decoded = decodeFourBinaryPackage(original);
    const withPad = encodeFourBinaryPackage({
      ...decoded,
      manifestPayloadBytes: paddedMani,
    });
    const mani = chunkRecords(withPad).find((chunk) => chunk.id === "MANI");
    expect(mani).toBeDefined();
    expect(new TextDecoder().decode(mani!.payload)).toBe(
      '{ "a" : { "url" : "/a" } }',
    );

    const changed = encodeFourBinaryPackage({
      ...decoded,
      manifest: { a: { url: "/edited" } },
      manifestPayloadBytes: paddedMani,
    });
    const changedMani = chunkRecords(changed).find(
      (chunk) => chunk.id === "MANI",
    );
    expect(new TextDecoder().decode(changedMani!.payload)).toBe(
      '{"a":{"url":"/edited"}}',
    );

    const added = encodeFourBinaryPackage({
      ...decoded,
      manifest: { a: { url: "/a" }, b: { url: "/b" } },
      manifestPayloadBytes: paddedMani,
    });
    expect(
      new TextDecoder().decode(
        chunkRecords(added).find((chunk) => chunk.id === "MANI")!.payload,
      ),
    ).toBe('{"a":{"url":"/a"},"b":{"url":"/b"}}');

    const removed = encodeFourBinaryPackage({
      ...decoded,
      manifest: undefined,
      manifestPayloadBytes: paddedMani,
    });
    expect(chunkRecords(removed).map(({ id }) => id)).toEqual(["SCEN"]);

    const garbage = encodeFourBinaryPackage({
      document,
      manifest: { a: { url: "/a" } },
      manifestPayloadBytes: Uint8Array.from([0xff, 0xfe, 0xfd]),
    });
    expect(
      new TextDecoder().decode(
        chunkRecords(garbage).find((chunk) => chunk.id === "MANI")!.payload,
      ),
    ).toBe('{"a":{"url":"/a"}}');
    const notObject = encodeFourBinaryPackage({
      document,
      manifest: { a: { url: "/a" } },
      manifestPayloadBytes: new TextEncoder().encode("[]"),
    });
    expect(
      new TextDecoder().decode(
        chunkRecords(notObject).find((chunk) => chunk.id === "MANI")!.payload,
      ),
    ).toBe('{"a":{"url":"/a"}}');
    const truncated = encodeFourBinaryPackage({
      document,
      manifest: { a: { url: "/a" } },
      manifestPayloadBytes: new TextEncoder().encode("{"),
    });
    expect(
      new TextDecoder().decode(
        chunkRecords(truncated).find((chunk) => chunk.id === "MANI")!.payload,
      ),
    ).toBe('{"a":{"url":"/a"}}');
  });

  it("rewrites header fields when the chunk table changes, keeping only the pad", () => {
    const wide = encodeFourBinaryPackage({
      document,
      headerExtensionBytes: Uint8Array.from([9, 8, 7, 6]),
    });
    const decoded = decodeFourBinaryPackage(wide);
    expect(decoded.headerExtensionBytes).toEqual(Uint8Array.from([9, 8, 7, 6]));
    const originalView = viewOf(wide);
    expect(originalView.getUint16(10, true)).toBe(1);

    const grown = encodeFourBinaryPackage({
      ...decoded,
      manifest: { robot: { url: "/robot.glb" } },
      blobs: [{ key: "robot", bytes: Uint8Array.from([1, 2, 3]) }],
    });
    const grownView = viewOf(grown);
    expect(grownView.getUint16(8, true)).toBe(20);
    expect(grownView.getUint16(10, true)).toBe(3);
    expect(grownView.getUint16(10, true)).not.toBe(
      originalView.getUint16(10, true),
    );
    expect(grownView.getUint32(12, true)).toBe(grown.byteLength);
    expect(grownView.getUint32(12, true)).not.toBe(
      originalView.getUint32(12, true),
    );
    expect(grown.subarray(16, 20)).toEqual(Uint8Array.from([9, 8, 7, 6]));
    expect(chunkRecords(grown).map(({ id }) => id)).toEqual([
      "SCEN",
      "MANI",
      "BLOB",
    ]);
  });
});

it("checks surrogate pairs on runtimes without String.prototype.isWellFormed", () => {
  const descriptor = Object.getOwnPropertyDescriptor(
    String.prototype,
    "isWellFormed",
  );
  if (descriptor)
    Object.defineProperty(String.prototype, "isWellFormed", {
      value: undefined,
    });
  try {
    for (const key of ["\ud800", "\udc00", "\ud800x", "\ud800\ue000"]) {
      expect(() =>
        encodeFourBinaryPackage({
          document,
          manifest: { [key]: { url: "/a" } },
        }),
      ).toThrow(/well-formed Unicode/);
    }
    expect(() =>
      encodeFourBinaryPackage({ document, manifest: { "a🌙": { url: "/a" } } }),
    ).not.toThrow();
  } finally {
    if (descriptor)
      Object.defineProperty(String.prototype, "isWellFormed", descriptor);
  }
});
