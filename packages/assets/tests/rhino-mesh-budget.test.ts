import { expect, it } from "vitest";
import {
  RhinoArchiveReader,
  TCODE_ANONYMOUS_CHUNK,
  rhinoCrc32,
} from "../src/rhino-archive.js";
import { readRhinoMesh, readRhinoMeshUserData } from "../src/rhino-mesh.js";
import { bytes, chunk, u32 } from "./rhino-writer.js";

function reader(data: Uint8Array, remaining: number) {
  return new RhinoArchiveReader(data, {
    archiveVersion: 4,
    openNurbsVersion: 200606010,
    reserve(size) {
      if (size > remaining) throw new RangeError("mesh budget");
      remaining -= size;
    },
    remaining: () => remaining,
  });
}

function buffer(size: number) {
  const raw = new Uint8Array(size);
  return bytes(u32(size, rhinoCrc32(raw)), [0], raw);
}

// One triangle, byte indices, no stored normals or texture coordinates.
const mesh = bytes(
  [0x37],
  u32(3, 1),
  new Uint8Array(153),
  u32(1),
  [0, 1, 2, 2],
  buffer(36),
  u32(0, 0, 0, 0),
  new Uint8Array(20),
  u32(0),
  chunk(TCODE_ANONYMOUS_CHUNK, new Uint8Array(0)),
  [0, 0, 0, 0, 1],
  chunk(TCODE_ANONYMOUS_CHUNK, bytes(u32(1, 0, 3), buffer(72))),
);
const budget = 16 + 12 + 36 + 36 + 72; // faces, indices, normals, positions, exact vertices

it("charges expanded faces before triangulation and exact positions before decompression", () => {
  const short = reader(mesh, 15);
  expect(() => readRhinoMesh(short)).toThrow("mesh budget");
  expect(short.offset).toBe(166);
  expect(() => readRhinoMesh(reader(mesh, budget - 1))).toThrow("mesh budget");
  const exact = reader(mesh, budget);
  expect(readRhinoMesh(exact)?.exact).toHaveLength(9);
  expect(exact.remaining()).toBe(0);
});
it("charges legacy double vertices once, only when used", () => {
  const data = readRhinoMesh(reader(mesh, budget))!;
  data.exact = undefined;
  const legacy = chunk(
    TCODE_ANONYMOUS_CHUNK,
    bytes(u32(1, 0), new Uint8Array(16), u32(3), new Uint8Array(72)),
  );
  const header = {
    classId: "17f24e75-21be-4a7b-9f3d-7f85225247e3",
    itemId: "",
    transform: [],
  };
  expect(() => readRhinoMeshUserData(reader(legacy, 71), data, header)).toThrow(
    "mesh budget",
  );
  const full = reader(legacy, 72);
  readRhinoMeshUserData(full, data, header);
  expect(full.remaining()).toBe(0);
  expect(data.exact).toHaveLength(9);
  readRhinoMeshUserData(reader(legacy, 0), data, header);
});
