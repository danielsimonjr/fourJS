import { FourError } from "@fourjs/core";
import { describe, expect, it } from "vitest";

import {
  FOUR_BINARY_CHUNK_HEADER_BYTES,
  FOUR_BINARY_FORMAT_VERSION,
  FOUR_BINARY_HEADER_BYTES,
  FOUR_BINARY_MAGIC_BYTES,
  FOUR_BINARY_MAXIMUM_BYTES,
  SCENE_FORMAT_VERSION,
  decodeFourBinaryPackage,
  decodeSceneDocument,
  encodeFourBinaryPackage,
  encodeSceneDocument,
  type SceneDocument,
} from "../src/index.js";

/**
 * Challenger probes for the `.four` binary reader (#1407c) and the writer's
 * `preserved` re-save path.
 *
 * Two kinds of test live here, and they are told apart by their names:
 *
 * - `holds:` — a target the packet names that the shipped code *does* satisfy;
 *   the test pins it so a later refactor cannot regress it silently.
 * - `DEFECT` — a target the shipped code *does not* satisfy. These are left
 *   failing on purpose (a challenger does not fix implementation code); each
 *   one names the contract it breaks in its own title.
 *
 * Every adversarial package here is assembled by the independent little-endian
 * builder below rather than by `encodeFourBinaryPackage`, so a reader defect
 * cannot hide behind a writer coincidence.
 */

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

const sceneText = encodeSceneDocument(document);
const encoder = new TextEncoder();

/** A little-endian view over a package, so offsets read like the guide's table. */
function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** One raw chunk: a four-character id and its payload bytes. */
interface RawChunk {
  readonly id: string;
  readonly payload: Uint8Array;
}

/**
 * Builds a package from raw chunks with an independent little-endian writer.
 *
 * `headerBytes: 16` and `chunkCount: chunks.length` are the defaults; a caller
 * overrides one field at a time.
 */
function buildPackage(
  chunks: readonly RawChunk[],
  overrides: {
    readonly headerBytes?: number;
    readonly chunkCount?: number;
  } = {},
): Uint8Array {
  const headerBytes = overrides.headerBytes ?? FOUR_BINARY_HEADER_BYTES;
  const total =
    headerBytes +
    chunks.reduce(
      (sum, chunk) =>
        sum + FOUR_BINARY_CHUNK_HEADER_BYTES + chunk.payload.length,
      0,
    );
  const bytes = new Uint8Array(total);
  const view = viewOf(bytes);
  bytes.set(FOUR_BINARY_MAGIC_BYTES, 0);
  view.setUint16(4, FOUR_BINARY_FORMAT_VERSION, true);
  view.setUint16(6, 0, true);
  view.setUint16(8, headerBytes, true);
  view.setUint16(10, overrides.chunkCount ?? chunks.length, true);
  view.setUint32(12, total, true);
  let offset = headerBytes;
  for (const chunk of chunks) {
    for (let i = 0; i < 4; i += 1) {
      bytes[offset + i] = chunk.id.charCodeAt(i);
    }
    view.setUint32(offset + 4, chunk.payload.length, true);
    bytes.set(chunk.payload, offset + FOUR_BINARY_CHUNK_HEADER_BYTES);
    offset += FOUR_BINARY_CHUNK_HEADER_BYTES + chunk.payload.length;
  }
  return bytes;
}

/** A `BLOB` payload: the u16 key length, the key's UTF-8 bytes, the resource. */
function blobPayload(key: string, resource: readonly number[]): Uint8Array {
  const keyBytes = encoder.encode(key);
  const payload = new Uint8Array(2 + keyBytes.length + resource.length);
  viewOf(payload).setUint16(0, keyBytes.length, true);
  payload.set(keyBytes, 2);
  payload.set(Uint8Array.from(resource), 2 + keyBytes.length);
  return payload;
}

/** The four ASCII characters at `offset`. */
function idAt(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + 4));
}

/** Walks the chunk table independently of the reader, for layout assertions. */
function chunkIds(bytes: Uint8Array): string[] {
  const view = viewOf(bytes);
  const count = view.getUint16(10, true);
  const ids: string[] = [];
  let offset = view.getUint16(8, true);
  for (let i = 0; i < count; i += 1) {
    const payloadBytes = view.getUint32(offset + 4, true);
    ids.push(idAt(bytes, offset));
    offset += FOUR_BINARY_CHUNK_HEADER_BYTES + payloadBytes;
  }
  return ids;
}

/** Byte-exact comparison — `toEqual` on typed arrays is not what a reviewer assumes. */
function expectSameBytes(actual: Uint8Array, expected: Uint8Array): void {
  expect(actual.length).toBe(expected.length);
  const firstDifference = (() => {
    for (let i = 0; i < Math.min(actual.length, expected.length); i += 1) {
      if (actual[i] !== expected[i]) {
        return i;
      }
    }
    return -1;
  })();
  expect(firstDifference, `first differing byte index`).toBe(-1);
  for (let i = 0; i < expected.length; i += 1) {
    expect(actual[i], `byte ${String(i)}`).toBe(expected[i]);
  }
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

const scen: RawChunk = { id: "SCEN", payload: encoder.encode(sceneText) };

describe("holds: hostile length fields near 2^32 (challenger)", () => {
  it("holds: payloadBytes of 0xffffffff, 0xfffffffc and 0xfffffff8 are refused, never wrapped", () => {
    // A 32-bit `offset + 8 + payloadBytes` addition wraps for every one of
    // these; each must still be refused because `payloadBytes` is compared
    // with the bytes that remain, not with a wrapped sum.
    for (const declared of [0xffffffff, 0xfffffffe, 0xfffffffc, 0xfffffff8]) {
      const bytes = buildPackage([scen]);
      viewOf(bytes).setUint32(FOUR_BINARY_HEADER_BYTES + 4, declared, true);
      const error = refusal(
        () => decodeFourBinaryPackage(bytes),
        "UNTRUSTED_INPUT_REJECTED",
      );
      expect(
        error.context?.limitName,
        `payloadBytes 0x${declared.toString(16)}`,
      ).toBe("payloadBytes");
      expect(error.context?.observed).toBe(declared);
    }
  });

  it("holds: payloadBytes of exactly the remaining bytes is accepted, one more is refused", () => {
    const bytes = buildPackage([scen]);
    const remaining =
      bytes.length - FOUR_BINARY_HEADER_BYTES - FOUR_BINARY_CHUNK_HEADER_BYTES;
    viewOf(bytes).setUint32(FOUR_BINARY_HEADER_BYTES + 4, remaining, true);
    const decoded = decodeFourBinaryPackage(bytes);
    expect(decoded.document.nodes.length).toBe(1);

    viewOf(bytes).setUint32(FOUR_BINARY_HEADER_BYTES + 4, remaining + 1, true);
    refusal(() => decodeFourBinaryPackage(bytes), "UNTRUSTED_INPUT_REJECTED");
  });

  it("holds: a byteLength of 0xffffffff is refused as a disagreement, not read up to", () => {
    const bytes = buildPackage([scen]);
    viewOf(bytes).setUint32(12, 0xffffffff, true);
    const error = refusal(
      () => decodeFourBinaryPackage(bytes),
      "UNTRUSTED_INPUT_REJECTED",
    );
    expect(error.context?.limitName).toBe("byteLength");
    expect(error.context?.observed).toBe(bytes.length);
  });

  it("holds: a chunkCount that implies more records than bytes is refused before walking", () => {
    const bytes = buildPackage([], { chunkCount: 4096 });
    const error = refusal(
      () => decodeFourBinaryPackage(bytes),
      "UNTRUSTED_INPUT_REJECTED",
    );
    expect(error.context?.limitName).toBe("byteLength");
    // The walk stopped at record 0, not at record 4096: the first record
    // already needed more bytes than the package holds.
    expect(error.message).toContain("chunk record 0");
  });

  it("holds: a headerBytes below 16, past the buffer, or past the declared byteLength is refused", () => {
    // Below the width this version reads: mutate only the field, so the rest of
    // the package stays a valid one and the refusal is unambiguously about
    // `headerBytes`.
    for (const headerBytes of [0, 1, 8, 15]) {
      const bytes = buildPackage([scen]);
      viewOf(bytes).setUint16(8, headerBytes, true);
      const error = refusal(
        () => decodeFourBinaryPackage(bytes),
        "UNTRUSTED_INPUT_REJECTED",
      );
      expect(
        error.context?.limitName,
        `headerBytes ${String(headerBytes)}`,
      ).toBe("headerBytes");
      expect(error.context?.observed).toBe(headerBytes);
    }
    // Past the bytes that exist.
    const bytes = buildPackage([scen]);
    viewOf(bytes).setUint16(8, bytes.length + 1, true);
    const pastBuffer = refusal(
      () => decodeFourBinaryPackage(bytes),
      "UNTRUSTED_INPUT_REJECTED",
    );
    expect(pastBuffer.context?.limitName).toBe("headerBytes");
    // Past the package's own declared length.
    const narrow = buildPackage([scen]);
    viewOf(narrow).setUint16(8, 100, true);
    viewOf(narrow).setUint32(12, 50, true);
    const pastLength = refusal(
      () => decodeFourBinaryPackage(narrow),
      "UNTRUSTED_INPUT_REJECTED",
    );
    expect(pastLength.message).toContain("past the package");
  });

  it("holds: a byteLength smaller than the header is refused, not clamped", () => {
    const bytes = buildPackage([], { chunkCount: 0 });
    viewOf(bytes).setUint32(12, 8, true);
    const error = refusal(
      () => decodeFourBinaryPackage(bytes),
      "UNTRUSTED_INPUT_REJECTED",
    );
    expect(error.message).toContain("past the package");
  });

  it("holds: a package of exactly 32 MiB is accepted and one byte more is refused", () => {
    // The §96 ceiling is inclusive: a package that measures exactly
    // FOUR_BINARY_MAXIMUM_BYTES is inside the budget.
    const scenBytes = encoder.encode(sceneText);
    const fillerBytes =
      FOUR_BINARY_MAXIMUM_BYTES -
      FOUR_BINARY_HEADER_BYTES -
      2 * FOUR_BINARY_CHUNK_HEADER_BYTES -
      scenBytes.length;
    const bytes = buildPackage([
      { id: "SCEN", payload: scenBytes },
      { id: "XXXX", payload: new Uint8Array(fillerBytes) },
    ]);
    expect(bytes.length).toBe(FOUR_BINARY_MAXIMUM_BYTES);
    const decoded = decodeFourBinaryPackage(bytes);
    expect(decoded.preserved?.[0]?.bytes.length).toBe(fillerBytes);

    const over = new Uint8Array(FOUR_BINARY_MAXIMUM_BYTES + 1);
    const error = refusal(
      () => decodeFourBinaryPackage(over),
      "UNTRUSTED_INPUT_REJECTED",
    );
    expect(error.context?.observed).toBe(FOUR_BINARY_MAXIMUM_BYTES + 1);
  });
});

describe("holds: overlapping and aliased chunks are refused (challenger)", () => {
  it("holds: a record whose payload swallows the next record header is refused", () => {
    const bytes = buildPackage([
      scen,
      { id: "XXXX", payload: Uint8Array.from([1]) },
    ]);
    // SCEN claims one byte past its own end, into the following record header.
    viewOf(bytes).setUint32(
      FOUR_BINARY_HEADER_BYTES + 4,
      sceneText.length + 1,
      true,
    );
    const error = refusal(
      () => decodeFourBinaryPackage(bytes),
      "UNTRUSTED_INPUT_REJECTED",
    );
    expect(error.context?.limitName).toBe("payloadBytes");
  });

  it("holds: a record whose payload stops one byte short leaves a gap the walk refuses", () => {
    const bytes = buildPackage([
      scen,
      { id: "XXXX", payload: Uint8Array.from([1]) },
    ]);
    viewOf(bytes).setUint32(
      FOUR_BINARY_HEADER_BYTES + 4,
      sceneText.length - 1,
      true,
    );
    refusal(() => decodeFourBinaryPackage(bytes), "UNTRUSTED_INPUT_REJECTED");
  });

  it("holds: trailing bytes after the last recorded chunk are refused, not dropped", () => {
    const bytes = buildPackage(
      [scen, { id: "XXXX", payload: Uint8Array.from([1]) }],
      {
        chunkCount: 1,
      },
    );
    const error = refusal(
      () => decodeFourBinaryPackage(bytes),
      "UNTRUSTED_INPUT_REJECTED",
    );
    expect(error.message).toContain("neither a chunk record nor padding");
  });

  it("holds: a BLOB cannot alias its key prefix out of the preceding record", () => {
    // A BLOB payload of exactly two bytes reads its u16 prefix from inside its
    // own payload; a key length that names bytes past the payload is refused
    // rather than read from the next record.
    const bytes = buildPackage([
      scen,
      { id: "BLOB", payload: Uint8Array.from([9, 0]) },
    ]);
    const error = refusal(
      () => decodeFourBinaryPackage(bytes),
      "UNTRUSTED_INPUT_REJECTED",
    );
    expect(error.context?.limitName).toBe("blobKeyBytes");
  });
});

describe("holds: a non-zero byteOffset and a SharedArrayBuffer-backed view (challenger)", () => {
  it("holds: a package inside a larger buffer decodes and re-saves to the same window", () => {
    const original = encodeFourBinaryPackage({
      document,
      manifest: { robot: { url: "/robot.glb" } },
      blobs: [{ key: "robot", bytes: Uint8Array.from([1, 2, 3]) }],
    });
    for (const offset of [1, 7, 13]) {
      const padded = new Uint8Array(offset + original.length + 5);
      padded.set(original, offset);
      const window = padded.subarray(offset, offset + original.length);
      const decoded = decodeFourBinaryPackage(window);
      expect(decoded.document).toEqual(document);
      expectSameBytes(encodeFourBinaryPackage(decoded), original);
      // The reader must not read or write outside its own window.
      expect(padded.subarray(0, offset).every((byte) => byte === 0)).toBe(true);
      expect(
        padded.subarray(offset + original.length).every((byte) => byte === 0),
      ).toBe(true);
    }
  });

  it("holds: a view over a SharedArrayBuffer decodes through its own window", () => {
    const original = encodeFourBinaryPackage({ document });
    const shared = new SharedArrayBuffer(original.length + 4);
    const view = new Uint8Array(shared, 2, original.length);
    view.set(original);
    const decoded = decodeFourBinaryPackage(view);
    expect(decoded.document).toEqual(document);
    expectSameBytes(encodeFourBinaryPackage(decoded), original);
    // The two bytes either side of the window are untouched.
    expect(new Uint8Array(shared, 0, 2)).toEqual(Uint8Array.from([0, 0]));
    expect(new Uint8Array(shared, 2 + original.length)).toEqual(
      Uint8Array.from([0, 0]),
    );
  });
});

describe("holds: invalid UTF-8, wrong-shaped MANI, and undeclared BLOB keys (challenger)", () => {
  it("holds: a UTF-8 overlong encoding in a BLOB key is refused by the fatal decoder", () => {
    // 0xc0 0xaf is an overlong encoding of "/" — a non-fatal decoder would
    // accept it and produce a key that does not match its own bytes.
    const bytes = buildPackage([
      scen,
      { id: "MANI", payload: encoder.encode('{"a":{"url":"/a"}}') },
      { id: "BLOB", payload: Uint8Array.from([2, 0, 0xc0, 0xaf]) },
    ]);
    const error = refusal(
      () => decodeFourBinaryPackage(bytes),
      "UNTRUSTED_INPUT_REJECTED",
    );
    expect(error.context?.limitName).toBe("utf-8");
  });

  it("holds: a surrogate half encoded as UTF-8 (0xed 0xa0 0x80) in SCEN is refused", () => {
    const bytes = buildPackage([
      { id: "SCEN", payload: Uint8Array.from([0x7b, 0xed, 0xa0, 0x80, 0x7d]) },
    ]);
    refusal(() => decodeFourBinaryPackage(bytes), "UNTRUSTED_INPUT_REJECTED");
  });

  it("holds: valid JSON of the wrong MANI shape is refused for each wrong shape", () => {
    const cases: [string, string][] = [
      ["scalar", "7"],
      ["string", '"x"'],
      ["null", "null"],
      ["array", "[]"],
      ["row is a string", '{"a":"/a"}'],
      ["row has no url", '{"a":{}}'],
      ["row url is empty", '{"a":{"url":""}}'],
      ["row url is not a string", '{"a":{"url":7}}'],
      ["row hash is empty", '{"a":{"url":"/a","hash":""}}'],
      ["row has an extra field", '{"a":{"url":"/a","hash":"h","x":1}}'],
      ["manifest is empty", "{}"],
    ];
    for (const [label, text] of cases) {
      const error = refusal(
        () =>
          decodeFourBinaryPackage(
            buildPackage([scen, { id: "MANI", payload: encoder.encode(text) }]),
          ),
        "INVALID_SCENE_GRAPH",
      );
      expect(error.code, label).toBe("INVALID_SCENE_GRAPH");
    }
  });

  it("holds: a BLOB the manifest does not declare is refused, with and without a MANI", () => {
    const noMani = refusal(
      () =>
        decodeFourBinaryPackage(
          buildPackage([scen, { id: "BLOB", payload: blobPayload("a", [1]) }]),
        ),
      "INVALID_SCENE_GRAPH",
    );
    expect(noMani.context?.key).toBe("a");
    const declaredElsewhere = refusal(
      () =>
        decodeFourBinaryPackage(
          buildPackage([
            scen,
            { id: "MANI", payload: encoder.encode('{"a":{"url":"/a"}}') },
            { id: "BLOB", payload: blobPayload("b", [1]) },
          ]),
        ),
      "INVALID_SCENE_GRAPH",
    );
    expect(declaredElsewhere.context?.key).toBe("b");
  });

  it("holds: duplicate and out-of-order BLOB keys are refused, adjacent keys included", () => {
    const mani = {
      id: "MANI",
      payload: encoder.encode('{"a":{"url":"/a"},"ab":{"url":"/ab"}}'),
    };
    // "a" then "a" — duplicate.
    refusal(
      () =>
        decodeFourBinaryPackage(
          buildPackage([
            scen,
            mani,
            { id: "BLOB", payload: blobPayload("a", [1]) },
            { id: "BLOB", payload: blobPayload("a", [2]) },
          ]),
        ),
      "INVALID_SCENE_GRAPH",
    );
    // "ab" then "a" — descending.
    refusal(
      () =>
        decodeFourBinaryPackage(
          buildPackage([
            scen,
            mani,
            { id: "BLOB", payload: blobPayload("ab", [1]) },
            { id: "BLOB", payload: blobPayload("a", [2]) },
          ]),
        ),
      "INVALID_SCENE_GRAPH",
    );
  });

  it("holds: BLOB key order is UTF-8 byte order, not UTF-16 code-unit order", () => {
    // U+FFFD encodes as ef bf bd and U+10000 as f0 90 80 80, so UTF-8 puts
    // U+FFFD first; `Array.prototype.sort` on the strings puts U+10000 first
    // because its leading surrogate (d800) is below fffd. A reader that sorted
    // by code unit would accept the second package.
    const replacement = "\uFFFD";
    const supplemental = "\u{10000}";
    const manifestText = `{${JSON.stringify(replacement)}:{"url":"/a"},${JSON.stringify(supplemental)}:{"url":"/b"}}`;
    const accepted = buildPackage([
      scen,
      { id: "MANI", payload: encoder.encode(manifestText) },
      { id: "BLOB", payload: blobPayload(replacement, [1]) },
      { id: "BLOB", payload: blobPayload(supplemental, [2]) },
    ]);
    expect(
      decodeFourBinaryPackage(accepted).blobs?.map(({ key }) => key),
    ).toEqual([replacement, supplemental]);
    const reversed = buildPackage([
      scen,
      { id: "MANI", payload: encoder.encode(manifestText) },
      { id: "BLOB", payload: blobPayload(supplemental, [2]) },
      { id: "BLOB", payload: blobPayload(replacement, [1]) },
    ]);
    refusal(() => decodeFourBinaryPackage(reversed), "INVALID_SCENE_GRAPH");
  });
});

describe("holds: unknown and reserved chunk preservation (challenger)", () => {
  it("holds: several adjacent unknown chunks, one zero-length, survive at exact positions", () => {
    const bytes = buildPackage([
      { id: "AAAA", payload: Uint8Array.from([1]) },
      { id: "BBBB", payload: new Uint8Array(0) },
      scen,
      { id: "CCCC", payload: new Uint8Array(0) },
      { id: "DDDD", payload: Uint8Array.from([2, 3]) },
    ]);
    const decoded = decodeFourBinaryPackage(bytes);
    expect(
      decoded.preserved?.map(({ id, position, bytes: payload }) => ({
        id,
        position,
        length: payload.length,
      })),
    ).toEqual([
      { id: "AAAA", position: 0, length: 1 },
      { id: "BBBB", position: 0, length: 0 },
      { id: "CCCC", position: 1, length: 0 },
      { id: "DDDD", position: 1, length: 2 },
    ]);
    expectSameBytes(encodeFourBinaryPackage(decoded), bytes);
  });

  it("holds: an unknown chunk between two BLOBs keeps its exact place on re-save", () => {
    const bytes = buildPackage([
      scen,
      {
        id: "MANI",
        payload: encoder.encode('{"a":{"url":"/a"},"b":{"url":"/b"}}'),
      },
      { id: "BLOB", payload: blobPayload("a", [1]) },
      { id: "MIDX", payload: Uint8Array.from([0xaa, 0xbb]) },
      { id: "BLOB", payload: blobPayload("b", [2]) },
    ]);
    const decoded = decodeFourBinaryPackage(bytes);
    expect(
      decoded.preserved?.map(({ id, position }) => ({ id, position })),
    ).toEqual([{ id: "MIDX", position: 3 }]);
    expect(chunkIds(encodeFourBinaryPackage(decoded))).toEqual([
      "SCEN",
      "MANI",
      "BLOB",
      "MIDX",
      "BLOB",
    ]);
    expectSameBytes(encodeFourBinaryPackage(decoded), bytes);
  });

  it("holds: a reserved chunk carrying scene text is preserved opaquely, never decoded", () => {
    const bytes = buildPackage([
      scen,
      { id: "PHYS", payload: encoder.encode(sceneText) },
      { id: "REPL", payload: Uint8Array.from([0x7f, 0x45, 0x4c, 0x46]) },
    ]);
    const decoded = decodeFourBinaryPackage(bytes);
    expect(decoded.preserved?.map(({ id }) => id)).toEqual(["PHYS", "REPL"]);
    // Opaque: the payload is returned as the very bytes that were read.
    expect(new TextDecoder().decode(decoded.preserved?.[0]?.bytes)).toBe(
      sceneText,
    );
    expectSameBytes(encodeFourBinaryPackage(decoded), bytes);
    // The scene came only from SCEN: a preserved payload adds no node.
    expect(decoded.document).toEqual(
      decodeFourBinaryPackage(encodeFourBinaryPackage({ document })).document,
    );
  });

  it("holds: a preserved chunk cannot be smuggled in under a written id", () => {
    for (const id of ["SCEN", "MANI", "BLOB"]) {
      const error = refusal(
        () =>
          encodeFourBinaryPackage({
            document,
            preserved: [{ id, bytes: Uint8Array.from([1]), position: 0 }],
          }),
        "INVALID_SCENE_GRAPH",
      );
      expect(error.message, id).toContain("written section");
    }
  });

  it("holds: a payload-less preserved chunk is refused rather than sized from nothing", () => {
    refusal(
      () =>
        encodeFourBinaryPackage({
          document,
          preserved: [
            { id: "EXTN", bytes: [1] as unknown as Uint8Array, position: 0 },
          ],
        }),
      "INVALID_SCENE_GRAPH",
    );
  });
});

describe("holds: truncation refuses with the JSON reader's code, never a partial scene (challenger)", () => {
  it("holds: truncation inside the SCEN payload specifically is UNTRUSTED_INPUT_REJECTED", () => {
    // Cut five bytes off the end: the SCEN payload is what is missing, and the
    // declared byteLength is what notices.
    const bytes = buildPackage([scen]);
    const error = refusal(
      () => decodeFourBinaryPackage(bytes.subarray(0, bytes.length - 5)),
      "UNTRUSTED_INPUT_REJECTED",
    );
    expect(error.context?.limitName).toBe("byteLength");
    expect(error.context?.limit).toBe(bytes.length);
  });

  it("holds: every prefix of a package with preserved chunks is refused, none decoded", () => {
    const bytes = buildPackage([
      { id: "EXTN", payload: Uint8Array.from([1, 2]) },
      scen,
      { id: "PHYS", payload: Uint8Array.from([3]) },
    ]);
    for (let length = 0; length < bytes.length; length += 1) {
      const error = refusal(
        () => decodeFourBinaryPackage(bytes.subarray(0, length)),
        "UNTRUSTED_INPUT_REJECTED",
      );
      expect(error.code, `prefix of ${String(length)} bytes`).toBe(
        "UNTRUSTED_INPUT_REJECTED",
      );
    }
  });

  it("holds: the truncation code is the one the JSON reader already uses", () => {
    // `decodeSceneDocument`'s §96 guard and the binary reader must agree, or a
    // host's `catch (e) { if (e.code === "UNTRUSTED_INPUT_REJECTED") … }` would
    // handle a corrupt `.four.json` and not a corrupt `.four`.
    const jsonCode = (() => {
      try {
        decodeSceneDocument(" ".repeat(33_554_433));
        return "ACCEPTED";
      } catch (error) {
        return (error as FourError).code;
      }
    })();
    expect(jsonCode).toBe("UNTRUSTED_INPUT_REJECTED");

    const bytes = buildPackage([scen]);
    const binaryError = refusal(
      () => decodeFourBinaryPackage(bytes.subarray(0, bytes.length - 1)),
      "UNTRUSTED_INPUT_REJECTED",
    );
    expect(binaryError.code).toBe(jsonCode);
    // And the §96 context has the same shape the JSON guard uses, so one host
    // handler can log either.
    expect(binaryError.context?.document).toBe(".four binary package");
    expect(typeof binaryError.context?.limitName).toBe("string");
    expect(binaryError.context?.observed).toBeDefined();
  });
});

describe("holds: the double round trip really is byte-identical, full buffers (challenger)", () => {
  const input = {
    document,
    manifest: {
      zebra: { url: "/zebra.png" },
      apple: { url: "/apple.png", hash: "sha256-aa" },
    },
    blobs: [
      { key: "zebra", bytes: Uint8Array.from([9, 8]) },
      { key: "apple", bytes: Uint8Array.from([1, 2, 3]) },
    ],
    preserved: [
      { id: "EXTN", bytes: Uint8Array.from([7]), position: 0 },
      { id: "ANIM", bytes: new Uint8Array(0), position: 2 },
      { id: "ZZZZ", bytes: Uint8Array.from([5, 5]), position: 3 },
    ],
  } as const;

  it("holds: three generations of write/read are the same bytes, element by element", () => {
    const first = encodeFourBinaryPackage(input);
    const second = encodeFourBinaryPackage(decodeFourBinaryPackage(first));
    const third = encodeFourBinaryPackage(decodeFourBinaryPackage(second));
    expectSameBytes(second, first);
    expectSameBytes(third, first);
    // A length-only comparison would pass for a header that changed width while
    // the payload compensated; compare every byte.
    expect(first.length).toBeGreaterThan(0);
  });

  it("holds: children, both blobs and the manifest all survive the round trip", () => {
    const first = encodeFourBinaryPackage(input);
    const decoded = decodeFourBinaryPackage(first);
    expect(decoded.document).toEqual(document);
    expect(decoded.document.nodes[0]?.children?.[0]).toEqual({
      type: "group",
      id: "child",
      name: "Child",
    });
    expect(decoded.manifest).toEqual(input.manifest);
    expect(decoded.blobs?.map(({ key, bytes }) => [key, [...bytes]])).toEqual([
      ["apple", [1, 2, 3]],
      ["zebra", [9, 8]],
    ]);
    expect(
      decoded.preserved?.map(({ id, position }) => [id, position]),
    ).toEqual([
      ["EXTN", 0],
      ["ANIM", 2],
      ["ZZZZ", 3],
    ]);
  });
});

describe("holds: the reader does not execute bytes from the file (challenger)", () => {
  it("holds: a reserved payload that looks like script is opaque bytes only", () => {
    const source = "globalThis.__fourBinaryPwned = true;";
    const bytes = buildPackage([
      scen,
      { id: "ANIM", payload: encoder.encode(source) },
    ]);
    const decoded = decodeFourBinaryPackage(bytes);
    expect(
      (globalThis as Record<string, unknown>).__fourBinaryPwned,
    ).toBeUndefined();
    expect(new TextDecoder().decode(decoded.preserved?.[0]?.bytes)).toBe(
      source,
    );
    // And a re-save does not evaluate it either.
    encodeFourBinaryPackage(decoded);
    expect(
      (globalThis as Record<string, unknown>).__fourBinaryPwned,
    ).toBeUndefined();
  });
});

describe("DEFECT: a manifest key of __proto__ re-parents the decoded manifest", () => {
  it('DEFECT: MANI {"__proto__":{...}} must not install a prototype on the manifest object', () => {
    // The reader copies `MANI` rows into a plain `{}` one key at a time. A
    // `__proto__` own key does not create an entry: it replaces the new
    // object's prototype, so the row vanishes from `Object.keys`, survives in
    // `manifest.url`, and is silently dropped by the re-save (the package is not
    // byte-identical). `@fourjs/core`'s own `cloneJsonValue` refuses a
    // `__proto__` own key for exactly this reason, and `@fourjs/assets`'
    // `parseAssetManifest` rebuilds into `Object.create(null)`.
    const bytes = buildPackage([
      scen,
      {
        id: "MANI",
        payload: encoder.encode(
          '{"a":{"url":"/a"},"__proto__":{"url":"/evil"}}',
        ),
      },
    ]);
    const decoded = decodeFourBinaryPackage(bytes);

    // The manifest must be a self-contained map: only rows it carries, and no
    // inherited row.
    expect(Object.keys(decoded.manifest ?? {})).toEqual(["a", "__proto__"]);
    expect(
      Object.getPrototypeOf(decoded.manifest as object),
      "a decoded manifest must not carry a custom prototype",
    ).toBe(Object.prototype);
    expect("a" in (decoded.manifest as object)).toBe(true);
    expect(Object.hasOwn(decoded.manifest as object, "__proto__")).toBe(true);
    const spread = { ...(decoded.manifest as Record<string, { url: string }>) };
    expect(Object.hasOwn(spread, "__proto__")).toBe(true);
    expect(Object.getOwnPropertyDescriptor(spread, "__proto__")?.value).toEqual(
      {
        url: "/evil",
      },
    );
    expect(
      Object.getOwnPropertyDescriptor(Object.prototype, "polluted"),
    ).toBeUndefined();
    expect(
      (Object.prototype as unknown as { url?: string }).url,
    ).toBeUndefined();
    // And the guide's load/save property must hold.
    expectSameBytes(encodeFourBinaryPackage(decoded), bytes);
  });
});

describe("DEFECT: the writer accepts a manifest the reader refuses (asymmetry)", () => {
  it("DEFECT: an own __proto__ manifest row must not be silently dropped on write", () => {
    // An application reads its manifest as untrusted JSON (§96) and hands the
    // parsed value to `encodeFourBinaryPackage`. `JSON.parse` makes `__proto__`
    // an own enumerable key, `Object.keys` lists it, and the writer emits it —
    // so the package carries a row that the reader then drops into the
    // manifest's prototype. The writer must refuse it, or the round trip must
    // keep it; today it writes bytes the reader cannot reproduce.
    const parsed = JSON.parse(
      '{"__proto__":{"url":"/evil"},"robot":{"url":"/robot.glb"}}',
    ) as Record<string, { url: string }>;
    expect(Object.hasOwn(parsed, "__proto__")).toBe(true);
    expect(Object.keys(parsed)).toEqual(["__proto__", "robot"]);

    const bytes = encodeFourBinaryPackage({ document, manifest: parsed });
    const decoded = decodeFourBinaryPackage(bytes);
    expectSameBytes(encodeFourBinaryPackage(decoded), bytes);
  });

  it("DEFECT: a lone __proto__ manifest is written and then refused on read", () => {
    const parsed = JSON.parse('{"__proto__":{"url":"/evil"}}') as Record<
      string,
      { url: string }
    >;
    const bytes = encodeFourBinaryPackage({ document, manifest: parsed });
    expect(() => decodeFourBinaryPackage(bytes)).not.toThrow();
  });

  it("DEFECT: a BLOB keyed __proto__ the writer accepted must read back", () => {
    const parsed = JSON.parse(
      '{"__proto__":{"url":"/evil"},"robot":{"url":"/robot.glb"}}',
    ) as Record<string, { url: string }>;
    const bytes = encodeFourBinaryPackage({
      document,
      manifest: parsed,
      blobs: [{ key: "__proto__", bytes: Uint8Array.from([1]) }],
    });
    expect(() => decodeFourBinaryPackage(bytes)).not.toThrow();
  });
});

describe("DEFECT: an accepted package is not always byte-identical on re-save", () => {
  it("DEFECT: non-canonical MANI text (unsorted keys) must be refused or preserved", () => {
    // The guide's load/save property says an accepted package re-saves
    // byte-identically. The reader re-derives `MANI` from the decoded map, so a
    // payload whose keys are not in ascending UTF-8 order decodes fine and then
    // re-saves in a different order.
    const bytes = buildPackage([
      scen,
      {
        id: "MANI",
        payload: encoder.encode('{"zebra":{"url":"/z"},"apple":{"url":"/a"}}'),
      },
    ]);
    const decoded = decodeFourBinaryPackage(bytes);
    expectSameBytes(encodeFourBinaryPackage(decoded), bytes);
  });

  it("DEFECT: duplicate MANI keys must be refused, not silently collapsed", () => {
    const bytes = buildPackage([
      scen,
      {
        id: "MANI",
        payload: encoder.encode('{"a":{"url":"/1"},"a":{"url":"/2"}}'),
      },
    ]);
    expect(() => decodeFourBinaryPackage(bytes)).toThrow(FourError);
    try {
      decodeFourBinaryPackage(bytes);
    } catch (error) {
      expect(error).toBeInstanceOf(FourError);
      expect((error as FourError).code).toBe("INVALID_SCENE_GRAPH");
      expect((error as FourError).message).toContain("repeats manifest key");
    }
  });

  it("DEFECT: a MANI payload with whitespace must be refused or preserved", () => {
    const bytes = buildPackage([
      scen,
      { id: "MANI", payload: encoder.encode('{ "a" : { "url" : "/a" } }') },
    ]);
    const decoded = decodeFourBinaryPackage(bytes);
    expectSameBytes(encodeFourBinaryPackage(decoded), bytes);
  });

  it("DEFECT: a header wider than 16 bytes is not preserved through re-save", () => {
    // The guide says `headerBytes` exists so a later version can widen the
    // header, and that a version-1 reader "skips the bytes it does not know".
    // The reader skips them on the way in and then emits a 16-byte header, so
    // the round trip is not byte-identical.
    const bytes = buildPackage([scen], { headerBytes: 20 });
    const decoded = decodeFourBinaryPackage(bytes);
    expectSameBytes(encodeFourBinaryPackage(decoded), bytes);
  });
});

describe("DEFECT: an empty BLOB key decodes but cannot be re-saved", () => {
  it('DEFECT: BLOB key "" must be refused on read or writable on save', () => {
    const bytes = buildPackage([
      scen,
      { id: "MANI", payload: encoder.encode('{"":{"url":"/a"}}') },
      { id: "BLOB", payload: Uint8Array.from([0, 0, 5]) },
    ]);
    expect(() => decodeFourBinaryPackage(bytes)).toThrow(FourError);
    try {
      decodeFourBinaryPackage(bytes);
    } catch (error) {
      expect(error).toBeInstanceOf(FourError);
      expect((error as FourError).code).toBe("INVALID_SCENE_GRAPH");
      expect((error as FourError).message).toContain("non-empty");
    }
  });
});
