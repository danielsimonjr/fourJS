import { FourError } from "@fourjs/core";
import { describe, expect, it } from "vitest";

import {
  FOUR_BINARY_CHUNK_HEADER_BYTES,
  FOUR_BINARY_FORMAT_VERSION,
  FOUR_BINARY_HEADER_BYTES,
  FOUR_BINARY_MAGIC_BYTES,
  FOUR_BINARY_MAXIMUM_BYTES,
  FOUR_BINARY_MAXIMUM_CHUNKS,
  SCENE_FORMAT_VERSION,
  decodeFourBinaryPackage,
  decodeSceneDocument,
  encodeFourBinaryPackage,
  encodeSceneDocument,
  type FourBinaryPackageInput,
  type FourBinaryPreservedChunk,
  type SceneDocument,
} from "../src/index.js";

/**
 * The `.four` binary reader (§79) against
 * [four-binary.md](../../../docs/guides/four-binary.md).
 *
 * The reader's contract has three halves, and each gets its own block: the
 * happy path — a package this build's writer produced decodes back into the
 * same document, manifest and blobs, and re-encoding the decoded package
 * reproduces the original bytes (twice over); the §96 gate — truncation at
 * every boundary, every hostile length field, and a bad magic or version or
 * flags word is refused with the JSON reader's own code and never yields a
 * partial scene; and preservation — reserved and unknown chunks come back as
 * opaque bytes at their original positions and survive a load/save cycle
 * unchanged (§80).
 *
 * Adversarial packages are built by an independent little-endian writer in
 * this file, not by `encodeFourBinaryPackage`, so a reader defect cannot hide
 * behind a writer coincidence.
 */

/** The canonical document most tests decode. */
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

/** The scene text the writer puts in `SCEN`. */
const sceneText = encodeSceneDocument(document);

/** A little-endian view over a package, so offsets read like the guide's table. */
function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** The four ASCII characters at `offset`. */
function idAt(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + 4));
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

/** Asserts a call throws the §96 refusal, and returns it. */
function untrusted(run: () => unknown): FourError {
  return refusal(run, "UNTRUSTED_INPUT_REJECTED");
}

/** Asserts a call throws the structural refusal, and returns it. */
function invalid(run: () => unknown): FourError {
  return refusal(run, "INVALID_SCENE_GRAPH");
}

/** One raw chunk: a four-character id and its payload bytes. */
interface RawChunk {
  readonly id: string;
  readonly payload: Uint8Array;
}

/** Overrides for the adversarial package builder's header fields. */
interface HeaderOverride {
  readonly magic?: Uint8Array;
  readonly formatVersion?: number;
  readonly flags?: number;
  readonly headerBytes?: number;
  readonly chunkCount?: number;
  readonly byteLength?: number;
}

/**
 * Builds a package from raw chunks with an independent little-endian writer —
 * header overrides let a test corrupt one field while the rest stay valid.
 */
function buildPackage(
  chunks: readonly RawChunk[],
  overrides: HeaderOverride = {},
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
  bytes.set(overrides.magic ?? Uint8Array.from(FOUR_BINARY_MAGIC_BYTES), 0);
  view.setUint16(
    4,
    overrides.formatVersion ?? FOUR_BINARY_FORMAT_VERSION,
    true,
  );
  view.setUint16(6, overrides.flags ?? 0, true);
  view.setUint16(8, headerBytes, true);
  view.setUint16(10, overrides.chunkCount ?? chunks.length, true);
  view.setUint32(12, overrides.byteLength ?? total, true);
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
  const keyBytes = new TextEncoder().encode(key);
  const payload = new Uint8Array(2 + keyBytes.length + resource.length);
  viewOf(payload).setUint16(0, keyBytes.length, true);
  payload.set(keyBytes, 2);
  payload.set(resource, 2 + keyBytes.length);
  return payload;
}

/** The manifest JSON text for one or two rows, in the given key order. */
function manifestText(rows: [string, string][]): Uint8Array {
  const text = `{${rows
    .map(
      ([key, url]) => `${JSON.stringify(key)}:{"url":${JSON.stringify(url)}}`,
    )
    .join(",")}}`;
  return new TextEncoder().encode(text);
}

describe("decodeFourBinaryPackage reads a written package back", () => {
  const bytes = encodeFourBinaryPackage({ document });

  it("returns the same document decodeSceneDocument yields from SCEN", () => {
    const decoded = decodeFourBinaryPackage(bytes);
    expect(decoded.document).toEqual(document);
    expect(decoded.document).toEqual(decodeSceneDocument(sceneText));
  });

  it("carries no manifest, blobs or preserved keys when the package has none", () => {
    const decoded = decodeFourBinaryPackage(bytes);
    expect(Object.keys(decoded)).toEqual(["document"]);
    expect(decoded.manifest).toBeUndefined();
    expect(decoded.blobs).toBeUndefined();
    expect(decoded.preserved).toBeUndefined();
  });

  it("decodes a view with a non-zero byteOffset through its own window", () => {
    const padded = new Uint8Array(7 + bytes.length);
    padded.set(bytes, 7);
    const decoded = decodeFourBinaryPackage(padded.subarray(7));
    expect(decoded.document).toEqual(document);
  });
});

describe("the round trip is byte-identical, twice", () => {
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
  const first = encodeFourBinaryPackage(input);

  it("write, read, write — same bytes", () => {
    const decoded = decodeFourBinaryPackage(first);
    expect(decoded.document).toEqual(document);
    expect(decoded.manifest).toEqual(input.manifest);
    expect(encodeFourBinaryPackage(decoded)).toEqual(first);
  });

  it("read, write, read, write — still the same bytes", () => {
    const second = encodeFourBinaryPackage(decodeFourBinaryPackage(first));
    const third = encodeFourBinaryPackage(decodeFourBinaryPackage(second));
    expect(third).toEqual(first);
  });

  it("decodes each blob's key and exact resource bytes", () => {
    const decoded = decodeFourBinaryPackage(first);
    const [apple, zebra] = decoded.blobs ?? [];
    expect(apple?.key).toBe("apple");
    expect([...(apple?.bytes ?? [])]).toEqual([1, 2, 3]);
    expect(zebra?.key).toBe("zebra");
    expect([...(zebra?.bytes ?? [])]).toEqual([9, 8]);
  });

  it("round-trips an empty blob resource", () => {
    const withEmpty = encodeFourBinaryPackage({
      document,
      manifest: { empty: { url: "/empty.bin" } },
      blobs: [{ key: "empty", bytes: new Uint8Array(0) }],
    });
    const decoded = decodeFourBinaryPackage(withEmpty);
    expect(decoded.blobs?.[0]?.bytes.length).toBe(0);
    expect(encodeFourBinaryPackage(decoded)).toEqual(withEmpty);
  });

  it("the same scene written twice is byte-identical (challenger)", () => {
    expect(encodeFourBinaryPackage(input)).toEqual(
      encodeFourBinaryPackage(input),
    );
  });
});

describe("every truncation is refused with the JSON reader's §96 code", () => {
  const packages = [
    ["scene only", encodeFourBinaryPackage({ document })],
    [
      "scene, manifest and blobs",
      encodeFourBinaryPackage({
        document,
        manifest: { robot: { url: "/robot.glb" } },
        blobs: [{ key: "robot", bytes: Uint8Array.from([1, 2, 3]) }],
      }),
    ],
  ] as const;

  for (const [label, bytes] of packages) {
    it(`refuses every prefix of a package with ${label}`, () => {
      for (let length = 0; length < bytes.length; length += 1) {
        const error = untrusted(() =>
          decodeFourBinaryPackage(bytes.subarray(0, length)),
        );
        expect(error.code, `truncated to ${String(length)} bytes`).toBe(
          "UNTRUSTED_INPUT_REJECTED",
        );
      }
    });
  }

  it("truncation never yields a one-node scene (challenger)", () => {
    const bytes = encodeFourBinaryPackage({ document });
    for (let length = 0; length < bytes.length; length += 1) {
      expect(() =>
        decodeFourBinaryPackage(bytes.subarray(0, length)),
      ).toThrow();
    }
  });

  it("a prefix that ends inside the header names the missing bytes", () => {
    const bytes = encodeFourBinaryPackage({ document });
    const error = untrusted(() =>
      decodeFourBinaryPackage(bytes.subarray(0, 9)),
    );
    expect(error.message).toContain("header");
    expect(error.context?.limitName).toBe("headerBytes");
    expect(error.context?.observed).toBe(9);
  });

  it("a prefix that ends inside a payload names the declared length", () => {
    const bytes = encodeFourBinaryPackage({
      document,
      manifest: { robot: { url: "/robot.glb" } },
    });
    const error = untrusted(() =>
      decodeFourBinaryPackage(bytes.subarray(0, 20)),
    );
    expect(error.message).toContain("byteLength");
    expect(error.context?.limitName).toBe("byteLength");
  });
});

describe("a hostile header field is refused before anything is decoded", () => {
  const chunks: RawChunk[] = [
    { id: "SCEN", payload: new TextEncoder().encode(sceneText) },
  ];

  it("refuses input that is not a Uint8Array at all", () => {
    const error = invalid(() =>
      decodeFourBinaryPackage({ nodes: [] } as unknown as Uint8Array),
    );
    expect(error.message).toContain("Uint8Array");
  });

  it("refuses a JSON object as the binary format (challenger)", () => {
    // The JSON spelling is `{...}` text, and the container is bytes — neither
    // the live object nor its UTF-8 spelling is a package.
    invalid(() => decodeFourBinaryPackage({} as unknown as Uint8Array));
    const jsonBytes = new TextEncoder().encode(sceneText);
    const error = untrusted(() => decodeFourBinaryPackage(jsonBytes));
    expect(error.message).toContain("magic");
  });

  it("refuses a bad magic with the observed bytes in context", () => {
    const error = untrusted(() =>
      decodeFourBinaryPackage(
        buildPackage(chunks, {
          magic: Uint8Array.from([0x46, 0x4f, 0x55, 0x53]),
        }),
      ),
    );
    expect(error.message).toContain("magic");
    expect(error.context?.limitName).toBe("magic");
    expect(error.context?.observed).toBe("46 4f 55 53");
  });

  it("refuses an unsupported format version naming both numbers", () => {
    for (const found of [0, 2, 0xffff]) {
      const error = refusal(
        () =>
          decodeFourBinaryPackage(
            buildPackage(chunks, { formatVersion: found }),
          ),
        "SERIALIZATION_VERSION_MISMATCH",
      );
      expect(error.context).toEqual({
        expected: FOUR_BINARY_FORMAT_VERSION,
        found,
      });
      expect(error.message).toContain(String(found));
    }
  });

  it("refuses a non-zero flags word with the third state's context", () => {
    const error = untrusted(() =>
      decodeFourBinaryPackage(buildPackage(chunks, { flags: 1 })),
    );
    expect(error.context).toEqual({
      document: ".four binary package",
      limitName: "flags",
      limit: 0,
      observed: 1,
    });
  });

  it("refuses a header narrower than the version reads", () => {
    const error = untrusted(() =>
      decodeFourBinaryPackage(buildPackage(chunks, { headerBytes: 15 })),
    );
    expect(error.message).toContain("16");
  });

  it("refuses a header that reaches past the package's own byteLength", () => {
    const error = untrusted(() =>
      decodeFourBinaryPackage(
        buildPackage(chunks, { headerBytes: 100, byteLength: 50 }),
      ),
    );
    expect(error.message).toContain("100");
    expect(error.message).toContain("past the package");
  });

  it("refuses a header wider than the bytes that exist", () => {
    // A header that names more bytes than were handed in is truncated, even
    // though its declared byteLength is internally consistent.
    const bytes = buildPackage(chunks);
    viewOf(bytes).setUint16(8, bytes.length + 1, true);
    const error = untrusted(() => decodeFourBinaryPackage(bytes));
    expect(error.message).toContain(String(bytes.length + 1));
    expect(error.context?.limitName).toBe("headerBytes");
  });

  it("skips header bytes it does not know when the header is wider but complete", () => {
    const bytes = buildPackage(chunks, { headerBytes: 20 });
    expect(bytes[16]).toBe(0);
    const decoded = decodeFourBinaryPackage(bytes);
    expect(decoded.document).toEqual(document);
  });

  it("refuses a declared byteLength that disagrees with the input", () => {
    const short = untrusted(() =>
      decodeFourBinaryPackage(buildPackage(chunks, { byteLength: 20 })),
    );
    expect(short.message).toContain("declares byteLength 20");
    const long = untrusted(() =>
      decodeFourBinaryPackage(buildPackage(chunks, { byteLength: 999 })),
    );
    expect(long.message).toContain("999");
  });

  it("refuses a chunkCount over the §96 ceiling", () => {
    const error = untrusted(() =>
      decodeFourBinaryPackage(
        buildPackage(chunks, { chunkCount: FOUR_BINARY_MAXIMUM_CHUNKS + 1 }),
      ),
    );
    expect(error.context?.limitName).toBe("chunkCount");
    expect(error.context?.limit).toBe(FOUR_BINARY_MAXIMUM_CHUNKS);
  });
});

describe("a hostile chunk table is refused without allocating a payload", () => {
  const scen: RawChunk = {
    id: "SCEN",
    payload: new TextEncoder().encode(sceneText),
  };

  it("refuses a record header that does not fit in the remaining bytes", () => {
    const error = untrusted(() =>
      decodeFourBinaryPackage(buildPackage([scen], { chunkCount: 2 })),
    );
    expect(error.message).toContain("chunk record 1");
  });

  it("refuses a payload length larger than the remaining bytes", () => {
    const bytes = buildPackage([
      { id: "SCEN", payload: Uint8Array.from([1, 2, 3]) },
    ]);
    viewOf(bytes).setUint32(
      FOUR_BINARY_HEADER_BYTES + 4,
      FOUR_BINARY_MAXIMUM_BYTES,
      true,
    );
    const error = untrusted(() => decodeFourBinaryPackage(bytes));
    expect(error.message).toContain("payload and 3 bytes remain");
    expect(error.context?.limitName).toBe("payloadBytes");
    expect(error.context?.observed).toBe(FOUR_BINARY_MAXIMUM_BYTES);
  });

  it("refuses a length prefix that swallows the bytes after it", () => {
    const bytes = buildPackage([
      { id: "SCEN", payload: new Uint8Array([1, 2, 3]) },
      { id: "MANI", payload: manifestText([["a", "/a"]]) },
    ]);
    // SCEN's payload length now claims one byte past its own record's end,
    // into the MANI record that follows it.
    viewOf(bytes).setUint32(
      FOUR_BINARY_HEADER_BYTES + 4,
      bytes.length -
        FOUR_BINARY_HEADER_BYTES -
        FOUR_BINARY_CHUNK_HEADER_BYTES +
        1,
      true,
    );
    const error = untrusted(() => decodeFourBinaryPackage(bytes));
    expect(error.message).toContain("chunk record 0");
  });

  it("refuses trailing bytes no record accounts for", () => {
    // Two chunks exist; the header declares one, so the walk ends early with
    // bytes left over and no padding rule to explain them.
    const error = untrusted(() =>
      decodeFourBinaryPackage(
        buildPackage([scen, { id: "EXTN", payload: Uint8Array.from([1]) }], {
          chunkCount: 1,
        }),
      ),
    );
    expect(error.message).toContain("neither a chunk record nor padding");
  });

  it("refuses a walk that ends before the declared byteLength", () => {
    const error = untrusted(() =>
      decodeFourBinaryPackage(
        buildPackage([{ id: "EXTN", payload: new Uint8Array(0) }], {
          chunkCount: 0,
        }),
      ),
    );
    expect(error.message).toContain("end at byte");
  });
});

describe("the written sections follow the guide's structural rules", () => {
  const scen: RawChunk = {
    id: "SCEN",
    payload: new TextEncoder().encode(sceneText),
  };
  const mani: RawChunk = { id: "MANI", payload: manifestText([["a", "/a"]]) };
  const blob: RawChunk = { id: "BLOB", payload: blobPayload("a", [1]) };

  it("refuses a package with no SCEN chunk", () => {
    const empty = invalid(() => decodeFourBinaryPackage(buildPackage([])));
    expect(empty.message).toContain("no SCEN chunk");
    const maniOnly = invalid(() =>
      decodeFourBinaryPackage(buildPackage([mani])),
    );
    expect(maniOnly.message).toContain("no SCEN chunk");
  });

  it("refuses a second SCEN and a second MANI", () => {
    const secondScen = invalid(() =>
      decodeFourBinaryPackage(buildPackage([scen, scen])),
    );
    expect(secondScen.message).toContain("second SCEN");
    const secondMani = invalid(() =>
      decodeFourBinaryPackage(buildPackage([scen, mani, mani])),
    );
    expect(secondMani.message).toContain("second MANI");
  });

  it("refuses MANI or BLOB before SCEN", () => {
    const maniFirst = invalid(() =>
      decodeFourBinaryPackage(buildPackage([mani, scen])),
    );
    expect(maniFirst.message).toContain("first written section");
    const blobFirst = invalid(() =>
      decodeFourBinaryPackage(buildPackage([blob, scen])),
    );
    expect(blobFirst.message).toContain("SCEN must come before");
  });

  it("refuses MANI after a BLOB", () => {
    const error = invalid(() =>
      decodeFourBinaryPackage(buildPackage([scen, blob, mani])),
    );
    expect(error.message).toContain("before any BLOB");
  });

  it("refuses a zero-length SCEN, MANI or BLOB payload", () => {
    const emptyScen = invalid(() =>
      decodeFourBinaryPackage(
        buildPackage([{ id: "SCEN", payload: new Uint8Array(0) }]),
      ),
    );
    expect(emptyScen.message).toContain("SCEN");
    const emptyMani = invalid(() =>
      decodeFourBinaryPackage(
        buildPackage([scen, { id: "MANI", payload: new Uint8Array(0) }]),
      ),
    );
    expect(emptyMani.message).toContain("MANI");
    const emptyBlob = invalid(() =>
      decodeFourBinaryPackage(
        buildPackage([scen, { id: "BLOB", payload: new Uint8Array(0) }]),
      ),
    );
    expect(emptyBlob.message).toContain("BLOB");
  });

  it("refuses a BLOB payload that cannot hold its key prefix", () => {
    const oneByte = invalid(() =>
      decodeFourBinaryPackage(
        buildPackage([scen, { id: "BLOB", payload: Uint8Array.from([1]) }]),
      ),
    );
    expect(oneByte.message).toContain("prefix");
  });

  it("refuses a BLOB key-length prefix larger than the remaining payload", () => {
    const error = untrusted(() =>
      decodeFourBinaryPackage(
        buildPackage([
          scen,
          { id: "BLOB", payload: Uint8Array.from([9, 0, 1]) },
        ]),
      ),
    );
    // keyLength 9 against one remaining payload byte: a length prefix larger
    // than the remaining bytes throws.
    expect(error.message).toContain("key-length prefix");
    expect(error.context?.observed).toBe(9);
  });

  it("refuses BLOB keys out of ascending order and duplicate keys", () => {
    const disorder = invalid(() =>
      decodeFourBinaryPackage(
        buildPackage([
          scen,
          mani,
          { id: "BLOB", payload: blobPayload("z", [1]) },
          { id: "BLOB", payload: blobPayload("a", [2]) },
        ]),
      ),
    );
    expect(disorder.message).toContain("ascending key order");
    const duplicate = invalid(() =>
      decodeFourBinaryPackage(
        buildPackage([
          scen,
          mani,
          { id: "BLOB", payload: blobPayload("a", [1]) },
          { id: "BLOB", payload: blobPayload("a", [2]) },
        ]),
      ),
    );
    expect(duplicate.message).toContain("appears twice");
  });

  it("refuses a BLOB key the manifest does not declare", () => {
    const noMani = invalid(() =>
      decodeFourBinaryPackage(
        buildPackage([scen, { id: "BLOB", payload: blobPayload("a", [1]) }]),
      ),
    );
    expect(noMani.message).toContain("not declared by the manifest");
    const otherKey = invalid(() =>
      decodeFourBinaryPackage(
        buildPackage([
          scen,
          mani,
          { id: "BLOB", payload: blobPayload("ghost", [1]) },
        ]),
      ),
    );
    expect(otherKey.message).toContain("not declared by the manifest");
  });

  it("refuses BLOB keys that are not valid UTF-8", () => {
    const error = untrusted(() =>
      decodeFourBinaryPackage(
        buildPackage([
          scen,
          mani,
          { id: "BLOB", payload: Uint8Array.from([2, 0, 0xff, 0xfe]) },
        ]),
      ),
    );
    expect(error.message).toContain("UTF-8");
  });
});

describe("the MANI payload is validated like the writer's manifest input", () => {
  const scen: RawChunk = {
    id: "SCEN",
    payload: new TextEncoder().encode(sceneText),
  };

  it("refuses a payload that is not a JSON object", () => {
    for (const text of ["[]", "7", "null", '"x"']) {
      const error = invalid(() =>
        decodeFourBinaryPackage(
          buildPackage([
            scen,
            { id: "MANI", payload: new TextEncoder().encode(text) },
          ]),
        ),
      );
      expect(error.message).toContain("MANI payload");
    }
  });

  it("refuses an empty manifest object, which the canonical form never writes", () => {
    const error = invalid(() =>
      decodeFourBinaryPackage(
        buildPackage([
          scen,
          { id: "MANI", payload: new TextEncoder().encode("{}") },
        ]),
      ),
    );
    expect(error.message).toContain("declares no key");
  });

  it("refuses duplicate top-level MANI keys before JSON.parse can last-win them", () => {
    const error = invalid(() =>
      decodeFourBinaryPackage(
        buildPackage([
          scen,
          {
            id: "MANI",
            payload: new TextEncoder().encode(
              '{"a":{"url":"/1"},"a":{"url":"/2"}}',
            ),
          },
        ]),
      ),
    );
    expect(error.message).toContain("repeats manifest key");
  });

  it("refuses a row that is not exactly { url, hash? }", () => {
    for (const text of [
      '{"a":{"url":""}}',
      '{"a":{"url":"/a","extra":1}}',
      '{"a":{"url":"/a","hash":7}}',
      '{"a":"/a"}',
      // The key arrives as a \udXXX JSON escape (the writer's path for a lone
      // surrogate), and the manifest gate refuses it on the way in too.
      '{"\\ud800":{"url":"/a"}}',
    ]) {
      const error = invalid(() =>
        decodeFourBinaryPackage(
          buildPackage([
            scen,
            { id: "MANI", payload: new TextEncoder().encode(text) },
          ]),
        ),
      );
      expect(error.message).toContain("manifest");
    }
  });

  it("refuses a MANI payload that is not valid UTF-8", () => {
    const error = untrusted(() =>
      decodeFourBinaryPackage(
        buildPackage([scen, { id: "MANI", payload: Uint8Array.from([0xff]) }]),
      ),
    );
    expect(error.message).toContain("UTF-8");
  });

  it("propagates a SyntaxError for manifest text that is not JSON", () => {
    expect(() =>
      decodeFourBinaryPackage(
        buildPackage([
          scen,
          { id: "MANI", payload: new TextEncoder().encode("{not json") },
        ]),
      ),
    ).toThrow(SyntaxError);
  });
});

describe("the SCEN payload goes to the scene decoder untouched", () => {
  it("refuses a SCEN payload that is not valid UTF-8", () => {
    const error = untrusted(() =>
      decodeFourBinaryPackage(
        buildPackage([{ id: "SCEN", payload: Uint8Array.from([0xff, 0xfe]) }]),
      ),
    );
    expect(error.message).toContain("SCEN");
    expect(error.message).toContain("UTF-8");
  });

  it("propagates the scene decoder's own version refusal", () => {
    // Built as raw JSON — encodeSceneDocument would refuse version 2 itself.
    const text = JSON.stringify({ ...document, formatVersion: 2 });
    const error = refusal(
      () =>
        decodeFourBinaryPackage(
          buildPackage([
            { id: "SCEN", payload: new TextEncoder().encode(text) },
          ]),
        ),
      "SERIALIZATION_VERSION_MISMATCH",
    );
    expect(error.context).toEqual({ expected: SCENE_FORMAT_VERSION, found: 2 });
  });

  it("propagates a SyntaxError for scene text that is not JSON", () => {
    expect(() =>
      decodeFourBinaryPackage(
        buildPackage([
          { id: "SCEN", payload: new TextEncoder().encode("{not json") },
        ]),
      ),
    ).toThrow(SyntaxError);
  });

  it("refuses well-formed JSON that is not a §79 scene document", () => {
    expect(() =>
      decodeFourBinaryPackage(
        buildPackage([
          { id: "SCEN", payload: new TextEncoder().encode('{"nodes":[]}') },
        ]),
      ),
    ).toThrow(TypeError);
  });
});

describe("reserved and unknown chunks are preserved, not interpreted", () => {
  const scen: RawChunk = {
    id: "SCEN",
    payload: new TextEncoder().encode(sceneText),
  };
  const mani: RawChunk = {
    id: "MANI",
    payload: manifestText([
      ["a", "/a"],
      ["b", "/b"],
    ]),
  };

  const input: FourBinaryPackageInput = {
    document,
    manifest: { robot: { url: "/robot.glb" } },
    blobs: [{ key: "robot", bytes: Uint8Array.from([1, 2]) }],
    preserved: [
      { id: "EXTN", bytes: Uint8Array.from([3, 4, 5]), position: 0 },
      { id: "PHYS", bytes: Uint8Array.from([9]), position: 1 },
      { id: "ANIM", bytes: new Uint8Array(0), position: 2 },
      { id: "ZZZZ", bytes: Uint8Array.from([7, 8]), position: 3 },
      { id: "REPL", bytes: Uint8Array.from([6]), position: 3 },
    ],
  };
  const bytes = encodeFourBinaryPackage(input);
  const expectedOrder = [
    "EXTN",
    "SCEN",
    "PHYS",
    "MANI",
    "ANIM",
    "BLOB",
    "ZZZZ",
    "REPL",
  ];

  /** Walks the chunk table independently, for the layout assertions. */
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

  it("the writer re-emits preserved chunks between their original neighbours", () => {
    expect(chunkIds(bytes)).toEqual(expectedOrder);
  });

  it("the reader hands them back as opaque bytes at their positions", () => {
    const decoded = decodeFourBinaryPackage(bytes);
    expect(decoded.preserved?.map(({ id }) => id)).toEqual([
      "EXTN",
      "PHYS",
      "ANIM",
      "ZZZZ",
      "REPL",
    ]);
    expect(decoded.preserved?.map(({ position }) => position)).toEqual([
      0, 1, 2, 3, 3,
    ]);
    expect([...(decoded.preserved?.[0]?.bytes ?? [])]).toEqual([3, 4, 5]);
    expect(decoded.preserved?.[2]?.bytes.length).toBe(0);
  });

  it("a load/save cycle on the extended package is byte-identical", () => {
    const decoded = decodeFourBinaryPackage(bytes);
    const resaved = encodeFourBinaryPackage(decoded);
    expect(resaved).toEqual(bytes);
    const again = encodeFourBinaryPackage(decodeFourBinaryPackage(resaved));
    expect(again).toEqual(bytes);
  });

  it("a hand-built package with unknown chunks in every position round-trips", () => {
    const handBuilt = buildPackage([
      { id: "EXTN", payload: Uint8Array.from([1]) },
      scen,
      { id: "PHYS", payload: Uint8Array.from([2]) },
      mani,
      { id: "ANIM", payload: new Uint8Array(0) },
      { id: "BLOB", payload: blobPayload("a", [3]) },
      // A preserved id may carry non-ASCII bytes; it stays outside the
      // written-section set and round-trips byte for byte.
      { id: "EX\u00ffN", payload: Uint8Array.from([4]) },
      { id: "BLOB", payload: blobPayload("b", [5]) },
      { id: "REPL", payload: Uint8Array.from([6]) },
    ]);
    const decoded = decodeFourBinaryPackage(handBuilt);
    expect(
      decoded.preserved?.map(({ id, position }) => ({ id, position })),
    ).toEqual([
      { id: "EXTN", position: 0 },
      { id: "PHYS", position: 1 },
      { id: "ANIM", position: 2 },
      { id: "EX\u00ffN", position: 3 },
      { id: "REPL", position: 4 },
    ]);
    expect(encodeFourBinaryPackage(decoded)).toEqual(handBuilt);
  });

  it("a zero-length unknown payload is preserved and re-emitted", () => {
    const withEmpty = buildPackage([
      { id: "XXXX", payload: new Uint8Array(0) },
      scen,
    ]);
    const decoded = decodeFourBinaryPackage(withEmpty);
    expect(decoded.preserved?.[0]?.bytes.length).toBe(0);
    expect(encodeFourBinaryPackage(decoded)).toEqual(withEmpty);
  });
});

describe("the writer refuses a preserved chunk no reader would re-read", () => {
  const base: Omit<FourBinaryPackageInput, "document"> = {
    manifest: { robot: { url: "/robot.glb" } },
    blobs: [{ key: "robot", bytes: Uint8Array.from([1]) }],
  };
  const encode = (preserved: unknown) =>
    encodeFourBinaryPackage({
      document,
      ...base,
      preserved: preserved as readonly FourBinaryPreservedChunk[],
    });

  it("refuses a preserved field that is not a dense array", () => {
    const error = invalid(() => encode({ length: 1 }));
    expect(error.message).toContain("preserved field must be an array");
    const sparse = new Array<FourBinaryPreservedChunk>(2);
    sparse[1] = { id: "EXTN", bytes: new Uint8Array(0), position: 0 };
    const sparseError = invalid(() => encode(sparse));
    expect(sparseError.message).toContain("dense array");
  });

  it("refuses a preserved chunk that is not { id, bytes, position }", () => {
    for (const chunk of [null, 7, ["EXTN"]]) {
      const error = invalid(() => encode([chunk]));
      expect(error.message).toContain("object of { id, bytes, position }");
    }
  });

  it("refuses a preserved id that is not exactly four byte-sized characters", () => {
    const short = invalid(() =>
      encode([{ id: "EXT", bytes: new Uint8Array(0), position: 0 }]),
    );
    expect(short.message).toContain("exactly four characters");
    const long = invalid(() =>
      encode([{ id: "EXTNX", bytes: new Uint8Array(0), position: 0 }]),
    );
    expect(long.message).toContain("exactly four characters");
    const wide = invalid(() =>
      encode([{ id: "E\u0100TX", bytes: new Uint8Array(0), position: 0 }]),
    );
    expect(wide.message).toContain("outside Latin-1");
  });

  it("refuses a preserved id that names a written section", () => {
    for (const id of ["SCEN", "MANI", "BLOB"]) {
      const error = invalid(() =>
        encode([{ id, bytes: new Uint8Array(0), position: 0 }]),
      );
      expect(error.message).toContain("written section");
    }
  });

  it("refuses preserved bytes that are not a Uint8Array", () => {
    const error = invalid(() =>
      encode([
        { id: "EXTN", bytes: [1, 2] as unknown as Uint8Array, position: 0 },
      ]),
    );
    expect(error.message).toContain("Uint8Array");
  });

  it("refuses a position that is not an integer inside the written range", () => {
    for (const position of [-1, 1.5, 4, Number.NaN]) {
      const error = invalid(() =>
        encode([{ id: "EXTN", bytes: new Uint8Array(0), position }]),
      );
      expect(error.message).toContain("position");
    }
  });

  it("refuses a package whose preserved chunks push it past the §96 ceilings", () => {
    const big = refusal(
      () =>
        encode([
          {
            id: "EXTN",
            bytes: new Uint8Array(FOUR_BINARY_MAXIMUM_BYTES),
            position: 0,
          },
        ]),
      "UNTRUSTED_INPUT_REJECTED",
    );
    expect(big.context?.limitName).toBe("byteLength");
    const many: FourBinaryPreservedChunk[] = Array.from(
      { length: FOUR_BINARY_MAXIMUM_CHUNKS },
      () => ({ id: "EXTN", bytes: new Uint8Array(0), position: 0 }),
    );
    const error = refusal(() => encode(many), "UNTRUSTED_INPUT_REJECTED");
    expect(error.context?.limitName).toBe("chunkCount");
    // SCEN, MANI and one BLOB on top of the preserved ceiling.
    expect(error.context?.observed).toBe(FOUR_BINARY_MAXIMUM_CHUNKS + 3);
  });
});

describe("the §96 byte ceiling applies to reads too", () => {
  it("refuses an oversized input before the header is read", () => {
    const bytes = new Uint8Array(FOUR_BINARY_MAXIMUM_BYTES + 1);
    const error = untrusted(() => decodeFourBinaryPackage(bytes));
    expect(error.context?.limitName).toBe("byteLength");
    expect(error.context?.limit).toBe(FOUR_BINARY_MAXIMUM_BYTES);
    expect(error.context?.observed).toBe(FOUR_BINARY_MAXIMUM_BYTES + 1);
  });
});

describe("the decoded package is frozen but its blob views alias the input", () => {
  it("freezes the result, its arrays and its manifest", () => {
    const bytes = encodeFourBinaryPackage({
      document,
      manifest: { robot: { url: "/robot.glb" } },
      blobs: [{ key: "robot", bytes: Uint8Array.from([1]) }],
      preserved: [{ id: "EXTN", bytes: Uint8Array.from([2]), position: 0 }],
    });
    const decoded = decodeFourBinaryPackage(bytes);
    expect(Object.isFrozen(decoded)).toBe(true);
    expect(Object.isFrozen(decoded.manifest)).toBe(true);
    expect(Object.isFrozen(decoded.blobs)).toBe(true);
    expect(Object.isFrozen(decoded.blobs?.[0])).toBe(true);
    expect(Object.isFrozen(decoded.preserved)).toBe(true);
    expect(Object.isFrozen(decoded.preserved?.[0])).toBe(true);
  });

  it("the re-encode copies blob bytes, so later input mutation cannot reach it", () => {
    const bytes = encodeFourBinaryPackage({
      document,
      manifest: { robot: { url: "/robot.glb" } },
      blobs: [{ key: "robot", bytes: Uint8Array.from([1, 2, 3]) }],
    });
    const decoded = decodeFourBinaryPackage(bytes);
    const resaved = encodeFourBinaryPackage(decoded);
    expect(resaved).toEqual(bytes);
    (decoded.blobs?.[0]?.bytes as Uint8Array).set([9, 9, 9]);
    expect(encodeFourBinaryPackage(decoded)).not.toEqual(resaved);
    // The view writes into the caller's input, which is the documented alias.
    expect(bytes.subarray(bytes.length - 3)).toEqual(
      Uint8Array.from([9, 9, 9]),
    );
  });
});
