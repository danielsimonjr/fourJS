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
