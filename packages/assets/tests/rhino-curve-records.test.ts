import { expect, it } from "vitest";
import { createRhinoLoader } from "../src/rhino.js";
import {
  archive,
  bytes,
  chunk,
  f64,
  object,
  objectRecord,
  u32,
  type Part,
} from "./rhino-writer.js";

const parse = (...objects: Uint8Array[]) =>
  createRhinoLoader().parse(archive({ objects }));
const parseFile = (file: Uint8Array<ArrayBuffer>) =>
  createRhinoLoader().parse(file.buffer);
const NURBS = "4ed7d4dd-e947-11d3-bfe5-0010830122f0";
const ARC = "cf33be2a-09b4-11d4-bffb-0010830122f0";
const LINE = "4ed7d4db-e947-11d3-bfe5-0010830122f0";
const positions = (record: Uint8Array) => [
  ...parse(record).objects[0].primitives[0].positions,
];

interface Nurbs {
  dimension?: number;
  rational?: boolean;
  order?: number;
  knots: number[];
  vertices: number[];
}
/** ON_NurbsCurve */
function nurbs({
  dimension = 3,
  rational = false,
  order = 2,
  knots,
  vertices,
}: Nurbs) {
  const count = vertices.length / (dimension + (rational ? 1 : 0));
  return objectRecord(
    object(
      NURBS,
      ...[[0x10], u32(dimension, rational ? 1 : 0, order, count, 0, 0)],
      ...[new Uint8Array(48), u32(knots.length), f64(...knots)],
      ...[u32(count), f64(...vertices)],
    ),
  );
}

it("returns the vertices of linear NURBS curves in up to three dimensions", () => {
  expect(
    positions(
      nurbs({ dimension: 1, knots: [0, 1, 2, 3], vertices: [1, 2, 4, 1] }),
    ),
  ).toEqual([1, 0, 0, 2, 0, 0, 4, 0, 0, 1, 0, 0]);
  // The last vertex of a closed curve repeats the first exactly.
  const nearly = [0, 0, 1, 0, 1, 1, 1e-13, 0];
  expect(
    positions(nurbs({ dimension: 2, knots: [0, 1, 2, 3], vertices: nearly })),
  ).toEqual([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0]);
  // Both halves touch the start, so this is not a closed curve.
  const folded = [0, 0, 0, 0, 0, 0, 1e-13, 0];
  expect(
    positions(
      nurbs({ dimension: 2, knots: [0, 1, 2, 3], vertices: folded }),
    )[9],
  ).toBeCloseTo(1e-13, 20);
  const rational = { dimension: 2, rational: true, knots: [0, 1] };
  expect(
    positions(nurbs({ ...rational, vertices: [2, 4, 2, 9, 3, 3] })),
  ).toEqual([1, 2, 0, 3, 1, 0]);
});

it("skips linear curves that openNURBS considers invalid", () => {
  const line = [0, 0, 0, 1, 1, 1];
  const weighted = { rational: true, dimension: 2, knots: [0, 1] };
  for (const curve of [
    { knots: [1, 1], vertices: line },
    { knots: [0, 1], vertices: [NaN, 0, 0, 1, 1, 1] },
    { ...weighted, vertices: [0, 0, 1, 1, 1, -1] },
    { ...weighted, vertices: [1, 1, 1, 2, 2, 2] },
  ]) {
    const { objects, skipped } = parse(nurbs(curve));
    expect(objects).toEqual([]);
    expect(skipped).toHaveLength(1);
  }
});

it("refuses inconsistent NURBS curves", () => {
  const line = [0, 0, 0, 1, 1, 1];
  const quadratic = [0, 0, 0, 1, 1, 1, 2, 0, 0];
  for (const [curve, message] of [
    [{ order: 1, knots: [0], vertices: line }, /Invalid 3DM NURBS curve/],
    [{ knots: [0], vertices: line }, /knots/],
    [{ order: 3, knots: [1, 0, 0, 1], vertices: quadratic }, /knots/],
    [{ order: 3, knots: [0, 0, 0, 0], vertices: quadratic }, /domain/],
    [
      {
        ...{ order: 3, rational: true, dimension: 2, knots: [0, 0, 1, 1] },
        vertices: [0, 0, 0, 1, 1, 1, 2, 0, 0],
      },
      /weight/,
    ],
    [
      { order: 3, knots: [0, 0, 1, 1], vertices: [...line, NaN, 0, 0] },
      /curve point/,
    ],
    [
      {
        order: 200,
        knots: Array.from({ length: 398 }, (_, i) => i),
        vertices: Array.from({ length: 600 }, (_, i) => i),
      },
      /order is too large/,
    ],
  ] as [Nurbs, RegExp][])
    expect(() => parse(nurbs(curve))).toThrow(message);
});

it("places lines and arcs of two dimensions in the XY plane", () => {
  const line = (dimension: number, end = 1) =>
    objectRecord(
      object(LINE, [0x10], f64(0, 0, 5, 1, 1, 6, 0, end), u32(dimension)),
    );
  expect(positions(line(3))).toEqual([0, 0, 5, 1, 1, 6]);
  expect(positions(line(2))).toEqual([0, 0, 0, 1, 1, 0]);
  expect(() => parse(line(3, 0))).toThrow(/domain/);
  const arc = (from: number, to: number, dimension = 3) =>
    objectRecord(
      object(
        ARC,
        ...[[0x10], f64(0, 0, 5, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, -5)],
        ...[f64(2), new Uint8Array(72), f64(from, to, 0, 1), u32(dimension)],
      ),
    );
  // Multiples of a right angle are exact, on both sides of the circle.
  const circle = positions(arc(0, 2 * Math.PI));
  expect(circle.slice(0, 3)).toEqual([2, 0, 5]);
  expect(circle.slice(-3)).toEqual([2, 0, 5]);
  const half = positions(arc(Math.PI / 2, (3 * Math.PI) / 2, 2));
  expect(half.slice(0, 3)).toEqual([0, 2, 0]);
  expect(half.slice(-3)).toEqual([0, -2, 0]);
  expect(positions(arc(Math.PI, Math.PI))).toEqual([-2, 0, 5, -2, 0, 5]);
  expect(() => parse(arc(0, NaN))).toThrow(/arc/);
});

it("refuses record versions that it does not know", () => {
  const NEWER = [0x70];
  const record = (typecode: number, id: string, ...data: Part[]) =>
    chunk(typecode, object(id, ...data), false, 0);
  const LAYER = "95809813-e985-11d3-bfe5-0010830122f0",
    MATERIAL = "60b5dbbc-e660-11d3-bfe4-0010830122f0",
    DEFINITION = "26f8bff6-2618-417f-a158-153d64a94989",
    BREP = "60b5dbc5-e660-11d3-bfe4-0010830122f0",
    POINT = "c3101a1d-f157-11d3-bfe7-0010830122f0";
  const point = object(POINT, [0x10], f64(1, 2, 3));
  const read = (tables: Parameters<typeof archive>[0]) => () =>
    createRhinoLoader().parse(archive(tables));
  expect(read({ layers: [record(0x20008050, LAYER, NEWER)] })).toThrow(/layer/);
  expect(read({ materials: [record(0x20008040, MATERIAL, NEWER)] })).toThrow(
    /material/,
  );
  expect(
    read({ definitions: [record(0x20008076, DEFINITION, NEWER)] }),
  ).toThrow(/block definition/);
  expect(read({ objects: [objectRecord(point, bytes(NEWER))] })).toThrow(
    /attributes/,
  );
  for (const data of [NEWER, bytes([0x20], u32(0, 1, 1, 1, 0))])
    expect(read({ objects: [objectRecord(object(BREP, data))] })).toThrow(
      /Brep/,
    );
  for (const id of [NURBS, LINE, POINT])
    expect(read({ objects: [objectRecord(object(id, NEWER))] })).toThrow(
      /Unsupported/,
    );
  // A record of another kind within a table.
  expect(read({ layers: [record(0x20008040, LAYER, NEWER)] })).toThrow(
    /Unexpected 3DM chunk/,
  );
  // A table without its end mark, and other data between two tables.
  const file = new Uint8Array(archive({ objects: [objectRecord(point)] }));
  const start = 32 + 12;
  const table = file.subarray(start + 8, file.length - 12 - 8);
  const tail = file.subarray(-12);
  const reopened = (...parts: Part[]) =>
    parseFile(bytes(file.subarray(0, start), ...parts, tail));
  expect(() => reopened(chunk(0x10000013, table))).toThrow(/truncated/);
  expect(() =>
    reopened(file.subarray(start, -12), chunk(0x00010001, table)),
  ).toThrow(/tables are corrupt/);
});
