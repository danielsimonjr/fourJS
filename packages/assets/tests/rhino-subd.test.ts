import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { FourError } from "@fourjs/core";
import { describe, expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import {
  rhinoCrc32,
  RhinoArchiveReader,
  TCODE_ANONYMOUS_CHUNK,
} from "../src/rhino-archive.js";
import { decodeRhinoSubD, type RhinoSubDMesh } from "../src/rhino-subd.js";

/** Display meshes from rhino3dm, with full arrays up to level 1 and hashes above. */
const reference = recorded(import.meta.url);

/** SubD objects in the order of each fixture. Rhino3dm wrote every file. */
const FIXTURES = {
  "subd_creases.3dm": ["rhino model"],
  "subd_cases.3dm": [
    "corner with reversed edges",
    "darts and face colors",
    "crease loop",
    "9-gon caps with corners and darts",
    "nonmanifold edge",
    "wire edges",
    "boundary with triangles and a crease",
    "creases with fractional sharpness",
    "6-gon caps with sharpness",
  ],
  "subd_v7.3dm": ["version 7 darts on 7-gons"],
  "subd_v6.3dm": ["version 6 corner", "version 6 saved points"],
  // Generated cages that mix tags, sharpness, n-gons, holes and boundaries.
  "subd_mixed.3dm": [
    "mixed cage 1",
    "mixed cage 2",
    "mixed cage 3",
    "mixed cage 4",
    "mixed cage 5",
  ],
  "subd_mixed_v6.3dm": [
    "version 6 cage 1",
    "version 6 cage 2",
    "version 6 cage 3",
    "version 6 cage 4",
  ],
} as const;

/** Start of the class record header that names ON_SubD. */
const SUBD_RECORD = Buffer.from(
  "fbff02001400000000000000d9a49bf05b45c342ba3be6ccacef853b",
  "hex",
);

function load(file: string) {
  const bytes = readFileSync(
    new URL(`./fixtures/rhino/${file}`, import.meta.url),
  );
  const records: number[] = [];
  for (let at = 0; (at = bytes.indexOf(SUBD_RECORD, at)) >= 0; at++)
    records.push(at - 12);
  return {
    bytes,
    records,
    archiveVersion: Number(bytes.toString("latin1", 24, 32)),
  };
}

function decode(
  { bytes, archiveVersion }: { bytes: Uint8Array; archiveVersion: number },
  start: number,
  level: number,
  budget = 64 * 2 ** 20,
): { mesh: RhinoSubDMesh | undefined; used: number } {
  const reader = new RhinoArchiveReader(bytes, { archiveVersion, start });
  let used = 0;
  const mesh = reader.object(() =>
    decodeRhinoSubD(
      reader,
      level,
      (count) => {
        used += count;
        if (used > budget) throw new Error("over budget");
      },
      () => budget - used,
    ),
  );
  return { mesh, used };
}

/** Reduces large meshes to a hash of their exact bits. */
function summary(mesh: RhinoSubDMesh | undefined, level: number) {
  if (!mesh) return;
  const { positions, normals, indices, uvs, colors } = mesh;
  const bits = (a: Float32Array | Uint32Array) =>
    level < 2
      ? a
      : {
          length: a.length,
          sha256: createHash("sha256")
            .update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength))
            .digest("hex"),
        };
  return {
    positions: bits(positions),
    normals: bits(normals),
    indices: bits(indices),
    uvs,
    colors,
  };
}

describe("3DM SubD display meshes", () => {
  for (const [file, names] of Object.entries(FIXTURES))
    it(`matches rhino3dm bit for bit in ${file}`, () => {
      const fixture = load(file);
      expect(fixture.records).toHaveLength(names.length);
      names.forEach((name, i) => {
        const levels = [0, 1, 2, 3, 4].map((level) =>
          summary(decode(fixture, fixture.records[i], level).mesh, level),
        );
        expect(levels, name).toEqual(reference(name));
      });
    });

  it("refuses refinement before it allocates and charges the exact output", () => {
    const fixture = load("subd_creases.3dm"),
      [start] = fixture.records;
    for (const level of [0, 3, 64])
      expect(() => decode(fixture, start, level, 100)).toThrow(
        /^3DM SubD refinement exceeds maximumDecodedBytes\.$/,
      );
    const { mesh, used } = decode(fixture, start, 2);
    expect(used).toBe(
      4 *
        (mesh!.positions.length + mesh!.normals.length + mesh!.indices.length),
    );
    // Every one of the 24 corners becomes 32 triangles of 84 bytes at level 3.
    expect(() => decode(fixture, start, 3, 24 * 32 * 84)).not.toThrow();
    expect(() => decode(fixture, start, 3, 24 * 32 * 84 - 1)).toThrow(
      /refinement exceeds/,
    );
  });

  it("returns nothing for an empty SubD", () => {
    const empty = new RhinoArchiveReader(new Uint8Array(1), {
      archiveVersion: 80,
    });
    expect(
      decodeRhinoSubD(
        empty,
        2,
        () => undefined,
        () => 1000,
      ),
    ).toBeUndefined();
  });
});

describe("damaged 3DM SubD data", () => {
  const fixture = load("subd_cases.3dm");
  const start = fixture.records[0];
  /** Offsets within the class data: flag, model chunk, model header, level chunk. */
  const data = start + 12 + 32 + 12;
  const levelChunk = data + 1 + 12 + 8 + 4 + 12 + 48;
  const level = levelChunk + 12;
  const partition = level + 8 + 2 + 3 + 48;
  const firstVertex = partition + 16;

  /** Changes bytes in the level chunk and repairs its checksum. */
  function damage(at: number, ...values: number[]) {
    const bytes = Uint8Array.from(fixture.bytes);
    bytes.set(values, at);
    const view = new DataView(bytes.buffer);
    const end = level + view.getUint32(levelChunk + 4, true) - 4;
    view.setUint32(end, rhinoCrc32(bytes, level, end), true);
    return () =>
      decode({ bytes, archiveVersion: fixture.archiveVersion }, start, 1);
  }

  function expectRefused(run: () => unknown, message?: RegExp) {
    let error: unknown;
    try {
      run();
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(FourError);
    expect((error as FourError).code).toBe("UNTRUSTED_INPUT_REJECTED");
    if (message) expect((error as FourError).message).toMatch(message);
  }

  it("rejects bad counts, references and topology", () => {
    const view = new DataView(fixture.bytes.buffer, fixture.bytes.byteOffset);
    expect(view.getUint32(levelChunk, true)).toBe(TCODE_ANONYMOUS_CHUNK);
    expect(damage(partition, 1)).not.toThrow();
    // Partition: more vertices than the chunk can hold, then decreasing ids.
    expectRefused(
      damage(partition + 4, 255, 255, 255, 127, 255, 255, 255, 127),
      /Invalid 3DM SubD|count exceeds/,
    );
    expectRefused(damage(partition + 12, 1, 0, 0, 0), /Invalid 3DM SubD/);
    // First vertex: ids, level, three absent fields, end mark, tag, point,
    // edge and face counts, and a flag before the edge list.
    const tag = firstVertex + 4 + 4 + 2 + 3 + 1;
    const counts = tag + 1 + 24;
    const edges = counts + 4 + 1;
    expectRefused(damage(firstVertex, 9), /Invalid 3DM SubD/);
    expectRefused(damage(tag, 5), /Invalid 3DM SubD/);
    // The level of a component must match the level that holds it.
    expectRefused(damage(firstVertex + 8, 1), /Invalid 3DM SubD/);
    expectRefused(damage(counts, 255, 255), /Invalid 3DM SubD/);
    expectRefused(damage(edges, 9), /Invalid 3DM SubD/);
    // An edge reference that names a vertex, nothing, or an edge elsewhere.
    expectRefused(damage(edges + 2, 1), /component reference/);
    expectRefused(damage(edges + 2, 0), /component reference/);
    expectRefused(damage(edges + 2, 255, 255, 255, 255), /component reference/);
    const firstEdge = view.getUint32(partition + 4, true);
    const own = [0, 1, 2].map((i) => view.getUint32(edges + 2 + 5 * i, true));
    const other = [0, 1, 2, 3]
      .map((i) => firstEdge + i)
      .find((id) => !own.includes(id))!;
    expectRefused(damage(edges + 2, other), /Inconsistent 3DM SubD topology/);
    // A coordinate that is not finite.
    expectRefused(
      damage(tag + 1, 0, 0, 0, 0, 0, 0, 240, 127),
      /Invalid 3DM display mesh attributes/,
    );
  });

  it("only ever throws rejections for truncated and altered records", () => {
    const view = new DataView(fixture.bytes.buffer, fixture.bytes.byteOffset);
    const end = level + view.getUint32(levelChunk + 4, true) - 4;
    for (let cut = data; cut < end; cut += 13)
      expectRefused(() =>
        decode(
          {
            bytes: fixture.bytes.subarray(0, cut),
            archiveVersion: fixture.archiveVersion,
          },
          start,
          1,
        ),
      );
    for (let at = level; at < end; at += 3)
      for (const value of [0, 1, 255])
        try {
          damage(at, value)();
        } catch (e) {
          expectRefused(() => {
            throw e;
          });
        }
  });
});
