import { expect, it } from "vitest";
import { createPlyLoader, type PlyLoaderOptions } from "../src/index.js";

const vertices =
  "element vertex 3\nproperty float x\nproperty float y\nproperty float z";
const face = "element face 1\nproperty list uchar int vertex_indices";
const triangle = "0 0 0 2 0 0 0 1 0";
const ascii = (schema: string, body: string) =>
  `ply\nformat ascii 1.0\n${schema}\nend_header\n${body}`;
const load = (body: string | ArrayBuffer, options?: PlyLoaderOptions) =>
  createPlyLoader(options).load(new Response(body), "sample.ply");

it("prefers canonical fields over earlier aliases when parsing bytes directly", () => {
  const text = ascii(
    "element vertex 1\nproperty float px\nproperty float z\nproperty float x\nproperty float y\nproperty float u\nproperty float s\nproperty float t",
    "99 3 1 2 0.8 0.25 0.75",
  );
  const bytes = new TextEncoder().encode(text);
  const mesh = createPlyLoader({ maximumBytes: bytes.length }).parse(bytes);
  expect([...mesh.positions]).toEqual([1, 2, 3]);
  expect([...mesh.uvs!]).toEqual([0.25, 0.75]);
  expect(() =>
    createPlyLoader({ maximumBytes: bytes.length - 1 }).parse(bytes),
  ).toThrow(/maximumBytes/);
});

it("reads reordered attributes, unknown lists, normalized vertex colors and native point topology", async () => {
  const mesh = await load(
    ascii(
      `comment points
obj_info metadata
element extra 1
property list uchar int ids
element vertex 1
property float z
property short x
property double y
property ushort red
property ushort green
property ushort blue
property uchar alpha
property float nx
property float ny
property float nz
property float texture_v
property float texture_u`,
      "2 42 43 3 -2 4 65535 32768 0 128 0 -1 0 .75 .25",
    ).replaceAll("\n", "\r\n"),
  );
  expect(mesh.mode).toBe("points");
  expect([...mesh.positions]).toEqual([-2, 4, 3]);
  expect([...mesh.normals!]).toEqual([0, -1, 0]);
  expect([...mesh.uvs!]).toEqual([0.25, 0.75]);
  expect(mesh.colors![0]).toBe(1);
  expect(mesh.colors![1]).toBeCloseTo(0.21405);
  expect(mesh.colors![3]).toBeCloseTo(128 / 255);
});

it.each([true, false])(
  "reads binary PLY integer, float and double positions with little endian %s",
  async (little) => {
    const header = new TextEncoder().encode(
      `ply\nformat binary_${little ? "little" : "big"}_endian 1.0\nelement vertex 3\nproperty short x\nproperty float y\nproperty double z\n${face}\nend_header\n`,
    );
    const bytes = new Uint8Array(header.length + 3 * 14 + 13);
    bytes.set(header);
    const view = new DataView(bytes.buffer);
    let offset = header.length;
    for (let i = 0; i < 3; i++) {
      view.setInt16(offset, -i, little);
      view.setFloat32(offset + 2, i + 0.5, little);
      view.setFloat64(offset + 6, i + 1.25, little);
      offset += 14;
    }
    bytes[offset++] = 3;
    for (const index of [0, 2, 1]) {
      view.setInt32(offset, index, little);
      offset += 4;
    }
    const mesh = await load(bytes.buffer);
    expect([...mesh.positions]).toEqual([
      0, 0.5, 1.25, -1, 1.5, 2.25, -2, 2.5, 3.25,
    ]);
    expect(mesh.indices).toEqual(new Uint16Array([0, 2, 1]));
    await expect(load(bytes.slice(0, -1).buffer)).rejects.toThrow(/truncated/i);
  },
);

it("expands face-local colors and quad UVs with faces preceding vertices", async () => {
  const mesh = await load(
    ascii(
      `element face 1
property list uchar float texcoord
property float red
property float green
property float blue
property list uchar uint vertex_index
${vertices.replace("vertex 3", "vertex 4")}`,
      "8 0 0 1 0 1 1 0 1 1 0 0 4 0 1 2 3   0 0 0 1 0 0 1 1 0 0 1 0",
    ),
  );
  expect(mesh.indices).toBeUndefined();
  expect([...mesh.positions]).toEqual([
    0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0,
  ]);
  expect([...mesh.uvs!]).toEqual([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]);
  expect([...mesh.colors!]).toEqual(
    Array.from({ length: 6 }, () => [1, 0, 0, 1]).flat(),
  );
});

it("enforces both input and aggregate allocation budgets before expansion", async () => {
  const body = ascii(vertices + "\n" + face, triangle + " 3 0 1 2");
  await expect(load(body, { maximumBytes: 5 })).rejects.toThrow(/maximumBytes/);
  await expect(load(body, { maximumDecodedBytes: 65 })).rejects.toThrow(
    /maximumDecodedBytes/,
  );
  expect((await load(body, { maximumDecodedBytes: 66 })).indices?.length).toBe(
    3,
  );
  await expect(
    load(ascii(vertices.replace("vertex 3", "vertex 999999999"), ""), {
      maximumDecodedBytes: 1024,
    }),
  ).rejects.toThrow(/maximumDecodedBytes/);
});

it.each([
  ["wrong identifier", ascii(vertices, triangle).replace("ply", "bad")],
  ["bad version", ascii(vertices, triangle).replace("1.0", "2.0")],
  ["unknown scalar", ascii(vertices, triangle).replace("float", "half")],
  ["duplicate name", ascii(vertices + "\nproperty double x", triangle)],
  ["missing position", ascii(vertices.replace("float z", "float q"), triangle)],
  [
    "float list count",
    ascii(vertices + "\n" + face.replace("uchar", "float"), triangle),
  ],
  [
    "float index",
    ascii(vertices + "\n" + face.replace(" int ", " float "), triangle),
  ],
  ["non-finite position", ascii(vertices, triangle.replace("2", "1e40"))],
  ["out-of-range index", ascii(vertices + "\n" + face, triangle + " 3 0 1 3")],
  ["small face", ascii(vertices + "\n" + face, triangle + " 2 0 1")],
  [
    "missing UV pair",
    ascii(
      vertices + "\n" + face + "\nproperty list uchar float texcoord",
      triangle + " 3 0 1 2 2 0 0",
    ),
  ],
  ["trailing data", ascii(vertices, triangle + " 5")],
  ["short file", ascii(vertices, "0")],
  [
    "oversized integer",
    ascii(vertices.replace("float x", "uchar x"), triangle.replace("2", "256")),
  ],
])("rejects %s", async (_, body) => {
  await expect(load(body)).rejects.toThrow();
});

it("retains requested scalar properties through face-corner expansion and bounds their storage", async () => {
  const text = [
    "ply",
    "format ascii 1.0",
    "element vertex 3",
    "property float x",
    "property float y",
    "property float z",
    "property float temperature",
    "element face 1",
    "property list uchar int vertex_indices",
    "property list uchar float texcoord",
    "end_header",
    "0 0 0 -1.5",
    "1 0 0 2",
    "0 1 0 4",
    "3 2 0 1 6 0 0 1 0 0 1",
  ].join("\n");
  const load = (vertexProperties: string[], maximumDecodedBytes?: number) =>
    createPlyLoader({ vertexProperties, maximumDecodedBytes }).load(
      new Response(text),
      "sample.ply",
    );
  const mesh = await load(["temperature", "temperature"]);
  expect(mesh.properties?.temperature).toEqual(new Float32Array([4, -1.5, 2]));
  await expect(load(["unknown"])).rejects.toThrow("Missing scalar");
  await expect(load(["temperature"], 156)).rejects.toThrow();
  expect((await load([], 156)).properties).toBeUndefined();
});

it("preserves full-width PLY identifiers and double measurements", async () => {
  const schema =
    vertices.replace("vertex 3", "vertex 1") +
    "\nproperty uint id\nproperty double measure";
  const asset = await load(ascii(schema, "0 0 0 4294967295 1.0000000001"), {
    vertexProperties: ["id", "measure"],
  });
  expect(asset.properties?.id).toEqual(Uint32Array.of(4294967295));
  expect(asset.properties?.measure).toEqual(Float64Array.of(1.0000000001));
});

it("maps vendor position, color and face-index names before geometry assembly", async () => {
  const text = ascii(
    "element vertex 3\nproperty float Xpos\nproperty float y\nproperty float z\nproperty uchar R\nproperty uchar G\nproperty uchar B\nelement face 1\nproperty list uchar int corners",
    "0 0 0 255 0 0 1 0 0 0 255 0 0 1 0 0 0 255 3 0 2 1",
  );
  const names = {
    Xpos: "x",
    R: "red",
    G: "green",
    B: "blue",
    corners: "vertex_indices",
  };
  const asset = await load(text, { propertyNames: names });
  expect(asset.indices).toEqual(Uint16Array.of(0, 2, 1));
  expect(asset.colors).toEqual(
    Float32Array.of(1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1),
  );
  await expect(
    load(text, { propertyNames: { ...names, Xpos: "y" } }),
  ).rejects.toThrow("duplicate PLY property");
});

it("retains per-polygon material slots after triangulation and attribute expansion", async () => {
  const ply = (property: string, slot: string) =>
    [
      "ply",
      "format ascii 1.0",
      "element vertex 4",
      "property float x",
      "property float y",
      "property float z",
      "element face 1",
      property,
      "property list uchar int vertex_indices",
      "property list uchar float texcoord",
      "end_header",
      "0 0 0",
      "1 0 0",
      "1 1 0",
      "0 1 0",
      slot + " 4 0 1 2 3 8 0 0 1 0 1 1 0 1",
      "",
    ].join("\n");
  const get = (text: string, maximumDecodedBytes?: number) =>
    createPlyLoader({ maximumDecodedBytes }).load(
      new Response(text),
      "quad.ply",
    );
  const asset = await get(ply("property uint material_index", "23"));
  expect(asset.materialIndices).toEqual(Uint32Array.of(23, 23));
  expect(asset.positions).toHaveLength(18);
  await expect(get(ply("property int material_index", "-2"))).rejects.toThrow(
    /nonnegative/,
  );
  for (const property of [
    "property float material_index",
    "property list uchar uint material_index",
  ])
    await expect(get(ply(property, "2"))).rejects.toThrow(/integer scalar/);
  // 48 B of vertex XYZ, 24 B temporary scalars, 12 B indices and 120 B expanded XYZ/UV, plus 8 B material slots.
  await expect(
    get(ply("property uint material_index", "1"), 211),
  ).rejects.toThrow(/maximumDecodedBytes/);
  expect(
    (await get(ply("property uint material_index", "1"), 212)).materialIndices
      ?.length,
  ).toBe(2);
});

it("packs ordered custom components at UV seams and preserves mixed numerical types", async () => {
  const text = ascii(
    vertices +
      "\nproperty short vx\nproperty short vy\nproperty uint id\n" +
      face +
      "\nproperty list uchar float texcoord",
    "0 0 0 -2 4 4294967295\n1 0 0 3 5 0\n0 1 0 -6 7 42\n3 2 0 1 6 0 0 1 0 0 1",
  );
  const options = {
    vertexProperties: { reversed: ["vy", "vx"], mixed: ["id", "vx"] },
  };
  const asset = await load(text, options);
  expect(asset.propertySizes).toEqual({ reversed: 2, mixed: 2 });
  expect(asset.properties?.reversed).toEqual(Int16Array.of(7, -6, 4, -2, 5, 3));
  expect(asset.properties?.mixed).toEqual(
    Float64Array.of(42, -6, 4294967295, -2, 0, 3),
  );
  await expect(
    load(text, { ...options, maximumDecodedBytes: 200 }),
  ).rejects.toThrow("maximumDecodedBytes");
  await expect(load(text, { vertexProperties: { empty: [] } })).rejects.toThrow(
    "component",
  );
});

/** A big-endian binary triangle with interleaved position, normal and texture data. */
function binaryTriangle(
  indexType: "short" | "uint" | "int",
  withMaterial = false,
) {
  const header = new TextEncoder().encode(
    `ply
format binary_big_endian 1.0
${vertices}
property float nx
property float ny
property float nz
property float s
property float t
element face 1
property list ushort ${indexType} vertex_indices
${withMaterial ? "property uchar material_index\n" : ""}end_header
`,
  );
  const indexSize = indexType === "short" ? 2 : 4;
  const data = new Uint8Array(
    header.length + 3 * 32 + 2 + 3 * indexSize + Number(withMaterial),
  );
  data.set(header);
  const view = new DataView(data.buffer);
  let offset = header.length;
  for (const [x, y] of [
    [0, 0],
    [1, 0],
    [0, 1],
  ]) {
    for (const value of [x, y, 0, 0, 0, 1, x, y]) {
      view.setFloat32(offset, value);
      offset += 4;
    }
  }
  const countOffset = offset;
  view.setUint16(offset, 3);
  offset += 2;
  for (const i of [2, 0, 1]) {
    if (indexSize === 2) view.setInt16(offset, i);
    else view.setUint32(offset, i);
    offset += indexSize;
  }
  if (withMaterial) data[offset] = 7;
  return { data, view, countOffset, start: header.length };
}

it.each(["short", "int", "uint"] as const)(
  "reads packed binary floats and validates %s indices before expansion",
  (indexType) => {
    const { data, view, countOffset } = binaryTriangle(indexType);
    const loader = createPlyLoader();
    const mesh = loader.parse(data);
    expect(mesh.positions).toEqual(Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0));
    expect(mesh.normals).toEqual(Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1));
    expect(mesh.uvs).toEqual(Float32Array.of(0, 0, 1, 0, 0, 1));
    expect(mesh.indices).toEqual(Uint16Array.of(2, 0, 1));
    view.setUint32(countOffset + 2, 0xffffffff);
    expect(() => loader.parse(data)).toThrow(/out of range/);
  },
);

it("checks both binary scan passes and the exact decoded triangle budget", () => {
  const { data, view, start, countOffset } = binaryTriangle("uint");
  const loader = createPlyLoader();
  for (const end of [start + 3, countOffset + 1, data.length - 1])
    expect(() => loader.parse(data.subarray(0, end))).toThrow(/Truncated/);
  expect(() => loader.parse(Uint8Array.from([...data, 0]))).toThrow(
    /Unexpected data/,
  );
  expect(() =>
    createPlyLoader({ maximumDecodedBytes: 165 }).parse(data),
  ).toThrow(/triangulation/);
  expect(
    createPlyLoader({ maximumDecodedBytes: 166 }).parse(data).indices,
  ).toHaveLength(3);
  view.setUint16(countOffset, 2);
  expect(() => loader.parse(data)).toThrow(/cardinality/);
  view.setUint16(countOffset, 3);
  view.setFloat32(start + 12, NaN);
  expect(() => loader.parse(data)).toThrow(/Non-finite/);
  expect(() =>
    createPlyLoader({ vertexProperties: ["nx"] }).parse(data),
  ).toThrow(/Nonfinite custom/);
});

it("preserves requested binary properties on faces with additional material fields", () => {
  const { data } = binaryTriangle("short", true);
  const mesh = createPlyLoader({ vertexProperties: ["nz"] }).parse(data);
  expect(mesh.materialIndices).toEqual(Uint32Array.of(7));
  expect(mesh.indices).toEqual(Uint16Array.of(2, 0, 1));
  expect(mesh.properties?.nz).toEqual(Float32Array.of(1, 1, 1));
});
