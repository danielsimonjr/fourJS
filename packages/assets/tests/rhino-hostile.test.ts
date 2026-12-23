import { FourError } from "@fourjs/core";
import { expect, it, vi } from "vitest";
import { createRhinoLoader } from "../src/rhino.js";
import { rhinoCrc32 } from "../src/rhino-archive.js";
import { rhinoSha1 } from "../src/rhino-sha1.js";
import { rhinoUniqueIds } from "../src/rhino-tables.js";
import { rhinoFreeNumbers, rhinoUniqueNames } from "../src/rhino-text.js";
import {
  archive,
  bytes,
  chunk,
  f64,
  object,
  objectRecord,
  u32,
  uuid,
  type Part,
} from "./rhino-writer.js";

vi.mock("../src/rhino-sha1.js", async (load) => {
  const real = await load<typeof import("../src/rhino-sha1.js")>();
  return { rhinoSha1: vi.fn(real.rhinoSha1) };
});

/** Small files that once took minutes or gigabytes to refuse or decode. */
const NIL = "00000000-0000-0000-0000-000000000000";
const MESH = "4ed7d4e4-e947-11d3-bfe5-0010830122f0";
const POINT = "c3101a1d-f157-11d3-bfe7-0010830122f0";
const PROXY = "2868b9cd-28ae-4ea7-8073-bd390b3e97c8";
const TOOLKIT = 200606010;

type Data = Part | { nested: Part };
/** A chunk whose CRC leaves out the chunks nested inside it. */
function outer(typecode: number, ...data: Data[]) {
  const own = data.filter((part): part is Part => !("nested" in part));
  const all = data.map((part) => ("nested" in part ? part.nested : part));
  return chunk(typecode, bytes(...all), false, rhinoCrc32(bytes(...own)));
}
const anonymous = (...data: Data[]) => ({
  nested: outer(0x40008000, u32(1, 0), ...data),
});
const empty = { nested: outer(0x40008000) };
/** A triangle in the layout of mesh version 3.`minor`. */
function triangle(minor: number, ...rest: Data[]): Data[] {
  const vertices = new Uint8Array(
    Float32Array.of(0, 0, 0, 1, 0, 0, 1, 1, 0).buffer,
  );
  return [
    [0x30 + minor],
    u32(3, 1),
    new Uint8Array(148 + 5),
    u32(1),
    [0, 1, 2, 2],
    u32(vertices.length, rhinoCrc32(vertices)),
    [0],
    vertices,
    u32(0, 0, 0, 0),
    ...rest,
  ];
}
const parse = (records: Uint8Array[], options = {}) =>
  createRhinoLoader(options).parse(
    archive({ properties: [u32(0xa0000026, TOOLKIT)], objects: records }, "4"),
  );

it("skips double precision vertices that do not match the mesh", () => {
  // Claims 60 MB. The stream is not even valid, so expanding it would fail.
  const claimed = anonymous(u32(2_500_000, 60_000_000, 0), [1], {
    nested: outer(0x40008000, [1, 2, 3, 4]),
  });
  const mesh = object(
    MESH,
    ...triangle(
      7,
      new Uint8Array(20),
      u32(0),
      empty,
      new Uint8Array(3),
      [0, 1],
      claimed,
    ),
  );
  const { objects } = parse([objectRecord(mesh)], {
    maximumDecodedBytes: 1024,
  });
  expect(objects[0].primitives[0]).toMatchObject({
    indices: Uint32Array.of(0, 1, 2),
    normals: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1),
  });
});

it("fingerprints a mesh once for any number of proxies", () => {
  const faces = Uint8Array.from(rhinoSha1(new Uint8Array(4)));
  const proxy = (digest: Uint8Array) =>
    outer(
      0x27ffd,
      [0x22],
      {
        nested: outer(
          0x2fff9,
          uuid(PROXY),
          uuid(PROXY),
          u32(1),
          new Uint8Array(16 * 8 + 16),
          [0],
          u32(4, TOOLKIT),
        ),
      },
      {
        nested: outer(
          0x40008000,
          anonymous(
            [1, 1],
            empty,
            u32(1, 3),
            anonymous(digest),
            anonymous(new Uint8Array(20)),
            [0],
          ),
        ),
      },
    );
  const data = outer(0x2fffc, ...triangle(5));
  const record = chunk(
    0x27ffa,
    bytes(
      chunk(0x2fffb, uuid(MESH)),
      data,
      ...Array.from({ length: 8 }, () => proxy(faces)),
      u32(0x80027fff, 0),
    ),
  );
  vi.mocked(rhinoSha1).mockClear();
  const { objects } = parse([objectRecord(record)]);
  expect(objects[0].primitives).toHaveLength(1);
  // One digest for the faces and one for the vertices.
  expect(rhinoSha1).toHaveBeenCalledTimes(2);
});

it("remembers taken numbers wherever a search starts", () => {
  const taken = new Set<number>();
  const search = rhinoFreeNumbers();
  const isTaken = vi.fn((n: number) => taken.has(n));
  const next = (start: number) => {
    const n = search(start, isTaken);
    taken.add(n);
    return n;
  };
  expect([next(1), next(1), next(5), next(1), next(5)]).toEqual([
    1, 2, 5, 3, 6,
  ]);
  expect([next(1), next(1)]).toEqual([4, 7]);
  isTaken.mockClear();
  for (let i = 0; i < 1000; i++) next(i % 2 ? 1 : 500);
  // Each search asks about its result, and each number is found taken once.
  expect(isTaken.mock.calls.length).toBeLessThan(2100);
});

it("names crowded layers and identifiers without repeated searches", () => {
  const unique = rhinoUniqueNames("Layer");
  const count = 20_000;
  for (let i = 1; i <= count; i++)
    unique(`Layer ${String(i).padStart(2, "0")}`, NIL);
  let last = "";
  for (let i = 0; i < count; i++) {
    unique("", NIL);
    // Any mix of upper and lower case competes for the same numbers.
    last = unique(["Layer 01", "LAYER 01", "lAYER 01"][i % 3], NIL);
  }
  expect(last).toBe(`LAYER ${String(3 * count)}`);
  // A long run of digits in front of a letter is not a number at the end.
  const long = "1".repeat(200_000) + "x";
  unique(long, NIL);
  expect(unique(long, NIL)).toBe(`${long} 01`);

  const id = (n: number) =>
    `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
  const ids = rhinoUniqueIds();
  for (let i = 0; i < count; i++) ids(id(count + i));
  expect(ids(NIL)).toBe(id(2 * count));
  for (let i = 0; i < count; i++) last = ids(NIL);
  expect(last).toBe(id(3 * count));
});

it("refuses points that single precision cannot hold", () => {
  const ARROW = "8bd94e1a-59e1-11d4-8018-0010830122f0";
  for (const value of [NaN, Infinity, 1e300])
    for (const record of [
      object(POINT, [0x10], f64(value, 2, 3)),
      object(ARROW, [0x10], f64(0, 0, 0, 1, value, 0)),
    ])
      expect(() => parse([objectRecord(record)])).toThrow(FourError);
});

/** ON_NurbsCurve with clamped knots, which is evaluated as one Bezier span. */
function bezier(dimension: number, order: number, vertices: Float64Array) {
  const knots = Float64Array.from({ length: 2 * order - 2 }, (_, i) =>
    i < order - 1 ? 0 : 1,
  );
  return objectRecord(
    object(
      "4ed7d4dd-e947-11d3-bfe5-0010830122f0",
      [0x10],
      u32(dimension, 0, order, order, 0, 0),
      new Uint8Array(48),
      u32(knots.length),
      new Uint8Array(knots.buffer),
      u32(order),
      new Uint8Array(vertices.buffer),
    ),
  );
}

it("samples a curve of many dimensions through its three coordinates alone", () => {
  const order = 6;
  const wide = Float64Array.from({ length: order * 7 }, (_, i) =>
    Math.sin(i * 1.7),
  );
  const narrow = Float64Array.from(
    { length: order * 3 },
    (_, i) => wide[Math.floor(i / 3) * 7 + (i % 3)],
  );
  const sampled = (record: Uint8Array) =>
    parse([record]).objects[0].primitives[0].positions;
  expect(sampled(bezier(7, order, wide))).toEqual(
    sampled(bezier(3, order, narrow)),
  );
  // Evaluation once cost the order squared for every coordinate of each sample.
  const dimension = 4096;
  const record = [
    bezier(dimension, 128, new Float64Array(128 * dimension).fill(1)),
  ];
  const file = archive(
    { properties: [u32(0xa0000026, TOOLKIT)], objects: record },
    "4",
  );
  const started = performance.now();
  const curve =
    createRhinoLoader().parse(file).objects[0].primitives[0].positions;
  expect(curve.length).toBe(300);
  expect(performance.now() - started).toBeLessThan(2000);
}, 60000);

it("charges the triangles of a mesh before it makes room for their indices", () => {
  const quads = 50000;
  const faces = new Uint8Array(4 * quads);
  for (let i = 0; i < faces.length; i++) faces[i] = i % 4;
  const record = objectRecord(
    object(MESH, [0x35], u32(4, quads), new Uint8Array(148 + 5), u32(1), faces),
  );
  const made: number[] = [];
  const original = globalThis.Uint32Array;
  globalThis.Uint32Array = new Proxy(original, {
    construct(target, parameters: unknown[], self) {
      if (typeof parameters[0] === "number") made.push(parameters[0]);
      return Reflect.construct(target, parameters, self) as object;
    },
  });
  try {
    expect(() => parse([record], { maximumDecodedBytes: 4096 })).toThrow(
      /maximumDecodedBytes/,
    );
  } finally {
    globalThis.Uint32Array = original;
  }
  expect(made).not.toContain(6 * quads);
});

it("charges the member identifiers of a block definition", () => {
  const members = 20000;
  const definition = chunk(
    0x20008076,
    object(
      "26f8bff6-2618-417f-a158-153d64a94989",
      [0x10],
      uuid("11111111-1111-4111-8111-111111111111"),
      u32(members),
      new Uint8Array(16 * members),
    ),
    false,
    0,
  );
  const load = (maximumDecodedBytes: number) =>
    createRhinoLoader({ maximumDecodedBytes }).parse(
      archive({ definitions: [definition] }, "4"),
    );
  expect(() => load(1 << 16)).toThrow(/maximumDecodedBytes/);
  expect(load(1 << 22).definitions!.size).toBe(1);
});
