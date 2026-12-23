import { expect, it } from "vitest";
import { createRhinoLoader } from "../src/rhino.js";
import {
  archive,
  bytes,
  chunk,
  f64,
  legacyAttributes,
  object,
  objectRecord,
  string,
  u32,
  uuid,
  type Part,
} from "./rhino-writer.js";

const parse = (...objects: Uint8Array[]) =>
  createRhinoLoader().parse(archive({ objects }));
const MESH = "4ed7d4e4-e947-11d3-bfe5-0010830122f0";
const floats = (...values: number[]) =>
  new Uint8Array(Float32Array.from(values).buffer);

interface MeshOptions {
  version?: number;
  vertices?: number;
  faces?: number;
  size?: number;
  corners?: Part;
  attributes?: Part;
}
const SQUARE = floats(0, 0, 0, 2, 0, 0, 2, 2, 0, 0, 2, 0);
const NONE = u32(0);
/** ON_Mesh in its first version, which stores plain arrays. */
function meshObject({
  version = 0x10,
  vertices = 4,
  faces = 1,
  size = 1,
  corners = [0, 1, 2, 3],
  attributes = bytes(u32(4), SQUARE, NONE, NONE, NONE, NONE),
}: MeshOptions = {}) {
  const domains = new Uint8Array(4 * 16 + 16 + 24 + 24 + 16 + 4);
  const head = bytes([version], u32(vertices, faces), domains);
  const data = [head, new Uint8Array(5), u32(size), corners, attributes];
  return object(MESH, ...data);
}
const mesh = (options?: MeshOptions) => objectRecord(meshObject(options));
const decode = (options?: MeshOptions) =>
  parse(mesh(options)).objects[0]?.primitives[0];

it("reads plain mesh arrays with every face index size", () => {
  const flat = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
  const wide = bytes([0, 0, 1, 0, 2, 0, 3, 0]);
  for (const options of [
    {},
    { size: 2, corners: wide },
    { size: 4, corners: u32(0, 1, 2, 3) },
  ]) {
    const primitive = decode(options);
    expect([...primitive.indices!]).toEqual([0, 1, 2, 2, 3, 0]);
    expect([...primitive.normals!]).toEqual(flat);
    expect(primitive.uvs).toBeUndefined();
  }
  const uvs = floats(0, 0, 1, 0, 1, 1, 0, 1);
  const surface = f64(0, 0);
  const full = decode({
    attributes: bytes(
      ...[u32(4), SQUARE, u32(4), SQUARE, u32(4), uvs, u32(1), surface],
      ...[u32(4), [255, 0, 0, 0], [0, 255, 0, 0], new Uint8Array(8)],
    ),
  });
  expect(full.normals).toEqual(full.positions);
  expect([...full.uvs!]).toEqual([0, 0, 1, 0, 1, 1, 0, 1]);
  expect([...full.colors!.slice(0, 8)]).toEqual([1, 0, 0, 1, 0, 1, 0, 1]);
  // Attributes of another length do not belong to the vertices.
  const short = bytes(u32(4), SQUARE, u32(1), floats(1, 0, 0), u32(1), surface);
  expect(decode({ attributes: bytes(short, NONE, NONE) }).normals![2]).toBe(1);
});

it("gives degenerate and unused vertices a unit normal", () => {
  const flat = floats(0, 0, 0, 1, 0, 0, 2, 0, 0, 0, 9, 0);
  const primitive = decode({
    corners: [0, 1, 2, 2],
    attributes: bytes(u32(4), flat, NONE, NONE, NONE, NONE),
  });
  expect([...primitive.indices!]).toEqual([0, 1, 2]);
  expect([...primitive.normals!.slice(0, 3)]).toEqual([0, 0, 1]);
  // The longest component of a normal can lie on any axis.
  for (const [axis, square] of [
    [0, floats(0, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1)],
    [1, floats(0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0, 0)],
  ] as const) {
    const attributes = bytes(u32(4), square, NONE, NONE, NONE, NONE);
    expect(decode({ attributes }).normals![axis]).toBe(1);
  }
});

it("skips meshes without faces and refuses inconsistent ones", () => {
  expect(parse(mesh({ faces: 0, corners: [] })).skipped).toHaveLength(1);
  const refused: [MeshOptions, RegExp][] = [
    [{ version: 0x20 }, /Unsupported 3DM mesh/],
    [{ vertices: -1 }, /mesh size/],
    [{ size: 3 }, /index size/],
    [{ faces: 1e6 }, /count exceeds/],
    [
      { faces: 2, corners: [0, 1, 2, 3, 0, 1, 1, 1] },
      /Invalid 3DM display mesh faces/,
    ],
    [{ attributes: NONE }, /no vertices/],
    [
      {
        attributes: bytes(
          ...[u32(4), floats(NaN), SQUARE.subarray(4)],
          ...[NONE, NONE, NONE, NONE],
        ),
      },
      /display mesh attributes/,
    ],
  ];
  for (const [options, message] of refused)
    expect(() => decode(options)).toThrow(message);
  // A mesh whose only face is out of range has nothing to display.
  expect(parse(mesh({ corners: [0, 1, 2, 9] })).skipped).toHaveLength(1);
});

it("reads the face meshes that follow the trimmed surfaces of Rhino 2", () => {
  // ON_Brep::ReadOld200(). The curves and surfaces only have to be skipped.
  const curve = bytes([0x10], u32(1), new Uint8Array(56), u32(2), f64(0, 1));
  const segment = chunk(0x00020001, new Uint8Array(3));
  const surface = (rational: number) =>
    bytes(
      ...[[0x10], u32(3, rational), new Uint8Array(16 + 8 + 48)],
      ...[u32(2), f64(0, 1), u32(2), f64(0, 1), u32(4)],
      new Uint8Array(8 * 4 * (3 + rational)),
    );
  const face = bytes(
    ...[new Uint8Array(16 + 48), u32(1), new Uint8Array(8 + 32)],
    ...[u32(1), new Uint8Array(41)],
  );
  const brep = (minor: number, ...meshes: (Part | { nested: Part })[]) =>
    parse(
      objectRecord(
        object(
          "2d4cfedb-3e2a-11d4-800e-0010830122f0",
          ...[[0x20 + minor], u32(2, 1, 2, 1), new Uint8Array(52)],
          ...[curve, { nested: segment }, curve, { nested: segment }],
          ...[surface(0), surface(1), face, face, ...meshes],
        ),
      ),
    );
  const stored = [[1], { nested: meshObject() }] as const;
  // The analysis mesh only counts for a face without a render mesh.
  const { objects } = brep(1, ...stored, [0], ...stored, ...stored);
  expect(objects[0].primitives.map((p) => [...p.indices!])).toEqual([
    [0, 1, 2, 2, 3, 0],
    [0, 1, 2, 2, 3, 0],
  ]);
  expect(brep(0, [0], [0]).skipped).toHaveLength(1);
});

it("reads point clouds of both versions and refuses invalid points", () => {
  const cloud = (version: number, ...data: Part[]) =>
    objectRecord(
      object("2488f347-f8fa-11d3-bfec-0010830122f0", [version], ...data),
    );
  const frame = new Uint8Array(16 * 8 + 48 + 4);
  const plain = parse(cloud(0x10, u32(1), f64(1, 2, 3), frame));
  expect([...plain.objects[0].primitives[0].positions]).toEqual([1, 2, 3]);
  // Normals and colors of another length do not belong to the points.
  const odd = [u32(1), f64(1, 2, 3), frame, u32(2), new Uint8Array(48), NONE];
  expect(
    parse(cloud(0x11, ...odd)).objects[0].primitives[0].normals,
  ).toBeUndefined();
  expect(() => parse(cloud(0x20, u32(0)))).toThrow(/Unsupported/);
  expect(() => parse(cloud(0x10, u32(1), f64(NaN, 0, 0), frame))).toThrow(
    /Invalid 3DM point cloud/,
  );
});

it("falls back to openNURBS text dot defaults and skips blocks without a definition", () => {
  const dot = (point: Part, height: number) =>
    objectRecord(
      object(
        "74198302-cdf4-4f95-9609-6d684f22ab37",
        ...[[0x10], point, u32(height), string("Tag"), string(" "), u32(0)],
      ),
    );
  expect(parse(dot(f64(1, 2, 3), 2)).objects[0].textDot).toMatchObject({
    fontFace: "Arial",
    fontHeight: 14,
  });
  expect(() => parse(dot(f64(NaN, 2, 3), 20))).toThrow(/text dot/);
  const block = objectRecord(
    object(
      "f9cfb638-b9d4-4340-87e3-c56e7865d96a",
      ...[[0x10], uuid(MESH), new Uint8Array(176)],
    ),
  );
  expect(parse(block).skipped).toHaveLength(1);
});

it("resolves layer, object and material colors of early archives", () => {
  const LOOP = "33333333-3333-4333-8333-333333333333";
  const NIL = "00000000-0000-0000-0000-000000000000";
  const layer = (minor: number, index: number, name: string, rest: Part[]) =>
    chunk(
      0x20008050,
      object(
        "95809813-e985-11d3-bfe5-0010830122f0",
        ...[[0x10 + minor], u32(0, index, 0, 1, 0), [9, 8, 7, 255]],
        ...[new Uint8Array(20), string(name), ...rest],
      ),
      false,
      0,
    );
  const material = (index: number, red: number) =>
    chunk(
      0x20008040,
      object(
        "60b5dbbc-e660-11d3-bfe4-0010830122f0",
        ...[[0x10], new Uint8Array(4), [red, 0, 0, 0], new Uint8Array(52)],
        ...[u32(0), new Uint8Array(8), u32(0), new Uint8Array(16)],
        ...[u32(0), new Uint8Array(8), u32(index)],
        // Plug-in, library and material name.
        ...[new Uint8Array(16), u32(0), u32(0)],
      ),
      false,
      0,
    );
  const extended = (id: string, parent: string) => [
    ...[[1], new Uint8Array(16), [0], uuid(id), uuid(parent), [1]],
  ];
  const A = "11111111-1111-4111-8111-111111111111",
    B = "22222222-2222-4222-8222-222222222222";
  const point = object(
    "c3101a1d-f157-11d3-bfe7-0010830122f0",
    [0x10],
    f64(1, 2, 3),
  );
  const attributes = [
    { layer: 0 },
    { layer: 1, colorSource: 2 },
    { layer: 0, colorSource: 2, material: 0, materialSource: 1 },
    { layer: 0, colorSource: 2, material: 4, materialSource: 3 },
    { layer: 77, colorSource: 1 },
  ];
  const { layers, objects } = createRhinoLoader().parse(
    archive({
      // The toolkit version decides whether parent identifiers are usable.
      properties: [u32(0xa0000026, 200606060)],
      materials: [material(3, 255), material(7, 128)],
      layers: [
        layer(0, 5, "First", []),
        layer(1, 9, "Hidden", [[0]]),
        layer(6, 12, "Parent", extended(A, NIL)),
        layer(6, 13, "Child", extended(B, A)),
        layer(6, 14, "Child", extended(B, A)),
        layer(0, 15, "First", []),
        layer(6, 16, "Loop", extended(LOOP, LOOP)),
      ],
      objects: attributes.map((a) => objectRecord(point, legacyAttributes(a))),
    }),
  );
  expect(layers.map(({ index, name, visible }) => [index, name, visible]))
    // Positions replace the stored layer numbers.
    .toEqual([
      [0, "First", true],
      [1, "Hidden", false],
      [2, "Parent", true],
      [3, "Child", true],
      // openNURBS keeps names unique.
      [4, "Child 01", true],
      [5, "First 01", true],
      [6, "Loop", true],
    ]);
  expect(layers[3]).toMatchObject({ id: B, parentId: A });
  // A layer cannot contain itself.
  expect(layers[6]).toMatchObject({ id: LOOP, parentId: NIL });
  expect(objects.map((o) => o.layerIndex)).toEqual([0, 1, 0, 0, 0]);
  const reds = objects.map((o) => o.color[0]);
  expect(reds[0]).toBeCloseTo(0.00273, 5);
  expect(reds[1]).toBeCloseTo(0.21586, 5);
  expect(reds[2]).toBe(1);
  expect(reds[3]).toBeCloseTo(0.95597, 5);
  expect(reds[4]).toBeCloseTo(0.0003, 4);
  expect(objects.every((o) => o.color[3] === 1)).toBe(true);
});
