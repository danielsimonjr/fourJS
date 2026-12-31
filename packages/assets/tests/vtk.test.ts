import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { expect, it } from "vitest";
import { createVtkLoader, type VtkLoaderOptions } from "../src/index.js";

const hdr = "# vtk DataFile Version 3.0\nquad\nASCII\nDATASET POLYDATA\n";
const points = "POINTS 4 float\n0 0 0 1 0 0\n1 1 0 0 1 0\n";
const quad = hdr + points + "POLYGONS 1 5\n4 0 1 2 3\n";
const load = (body: string | ArrayBuffer, opts?: VtkLoaderOptions) =>
  createVtkLoader(opts).load(new Response(body), "model.vtk");
const fixture = readFileSync(
  new URL("./fixtures/vtk/cube_binary.vtp", import.meta.url),
  "utf8",
);

it("matches all positions, triangles and normals of the compressed upstream VTP through r187 VTKLoader", async () => {
  const mesh = await load(fixture);
  const hash = createHash("sha256");
  for (const arr of [mesh.positions, mesh.indices!, mesh.normals!]) {
    const bytes = Buffer.alloc(4 * arr.length);
    arr.forEach((v, i) =>
      arr === mesh.indices
        ? bytes.writeUInt32LE(v, 4 * i)
        : bytes.writeFloatLE(v, 4 * i),
    );
    hash.update(bytes);
  }
  expect(hash.digest("hex")).toBe(
    "6a1c9dbb3462d82b1baeef8827ba290509f748b137b03ff187db25bcb9cbfbd4",
  );
  expect(mesh.uvs?.length).toBe(48);
});

it("expands cell colors across polygons and alternating strips while preserving per-point normals and UVs", async () => {
  const mesh = await load(
    quad +
      "TRIANGLE_STRIPS 1 5\n4 0 1 2 3\nPOINT_DATA 4\nNORMALS N float\n" +
      "0 0 1 ".repeat(4) +
      "\nTEXTURE_COORDINATES uv 2 float\n0 0 1 0 1 1 0 1\nCELL_DATA 2\nCOLOR_SCALARS C 3\n1 0 0 0 .5 0\n",
  );
  expect(mesh.indices).toBeUndefined();
  expect(mesh.positions.length).toBe(36);
  expect([...mesh.positions.slice(-9)]).toEqual([1, 0, 0, 0, 1, 0, 1, 1, 0]);
  expect([...mesh.normals!.slice(-3)]).toEqual([0, 0, 1]);
  expect([...mesh.uvs!.slice(-6)]).toEqual([1, 0, 0, 1, 1, 1]);
  expect([...mesh.colors!.slice(0, 4)]).toEqual([1, 0, 0, 1]);
  expect(mesh.colors![25]).toBeCloseTo(0.214041);
});

it("reads legacy big-endian binary numbers with byte-valued point colors and safely consumes metadata", async () => {
  const ascii = (s: string) => Buffer.from(s);
  const p = Buffer.alloc(36);
  [0, 0, 0, -2.5, 0, 0, 0, 1, 0].forEach((v, i) => p.writeFloatBE(v, 4 * i));
  const cells = Buffer.alloc(16);
  [3, 1, 2, 0].forEach((v, i) => cells.writeInt32BE(v, 4 * i));
  const binary = Buffer.concat([
    ascii(hdr.replace("ASCII", "BINARY") + "POINTS 3 float\n"),
    p,
    ascii("\nPOLYGONS 1 4\n"),
    cells,
    ascii(
      "\nPOINT_DATA 3\nSCALARS arbitrary unsigned_char 1\nLOOKUP_TABLE default\n",
    ),
    Buffer.from([10, 13, 32]),
    ascii("\nCOLOR_SCALARS rgb 3\n"),
    Buffer.from([255, 128, 0, 0, 0, 255, 127, 0, 0]),
  ]);
  const mesh = await load(Uint8Array.from(binary).buffer);
  expect(mesh.positions[3]).toBe(-2.5);
  expect([...mesh.indices!]).toEqual([1, 2, 0]);
  expect(mesh.colors![1]).toBeCloseTo(0.21586);
});

function formatted(endian: boolean, appended: boolean, compressed: boolean) {
  const pack = (values: number[], type: "Float32" | "Int64") => {
    const out = Buffer.alloc(values.length * (type === "Float32" ? 4 : 8));
    values.forEach((v, i) =>
      type === "Float32"
        ? endian
          ? out.writeFloatLE(v, 4 * i)
          : out.writeFloatBE(v, 4 * i)
        : endian
          ? out.writeBigInt64LE(BigInt(v), 8 * i)
          : out.writeBigInt64BE(BigInt(v), 8 * i),
    );
    const words = (numbers: number[]) => {
      const b = Buffer.alloc(numbers.length * 8);
      numbers.forEach((v, i) =>
        endian
          ? b.writeBigUInt64LE(BigInt(v), 8 * i)
          : b.writeBigUInt64BE(BigInt(v), 8 * i),
      );
      return b;
    };
    if (!compressed)
      return Buffer.concat([words([out.length]), out]).toString("base64");
    const block = 8,
      parts = [];
    for (let at = 0; at < out.length; at += block)
      parts.push(deflateSync(out.subarray(at, at + block)));
    return (
      words([
        parts.length,
        block,
        out.length % block,
        ...parts.map((p) => p.length),
      ]).toString("base64") + Buffer.concat(parts).toString("base64")
    );
  };
  let appendedPayload = "";
  const arr = (
    name: string,
    values: number[],
    type: "Float32" | "Int64",
    components: number,
  ) => {
    const encoded = pack(values, type);
    const attrs = appended
      ? 'format="appended" offset="' + appendedPayload.length + '"'
      : 'format="binary"';
    appendedPayload += encoded;
    return (
      '<DataArray Name="' +
      name +
      '" NumberOfComponents="' +
      components +
      '" type="' +
      type +
      '" ' +
      attrs +
      ">" +
      (appended ? "" : encoded) +
      "</DataArray>"
    );
  };
  const pieces =
    "<Points>" +
    arr("Points", [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], "Float32", 3) +
    "</Points><Strips>" +
    arr("connectivity", [0, 1, 2, 3], "Int64", 1) +
    arr("offsets", [4], "Int64", 1) +
    "</Strips>";
  return (
    '<VTKFile type="PolyData" byte_order="' +
    (endian ? "LittleEndian" : "BigEndian") +
    '" header_type="UInt64"' +
    (compressed ? ' compressor="vtkZLibDataCompressor"' : "") +
    '><PolyData><Piece NumberOfPoints="4" NumberOfStrips="1">' +
    pieces +
    "</Piece></PolyData>" +
    (appended
      ? '<AppendedData encoding="base64">_' +
        appendedPayload +
        "</AppendedData>"
      : "") +
    "</VTKFile>"
  );
}

it.each([
  [false, false, false],
  [true, true, false],
  [false, true, true],
  [true, false, true],
])(
  "reads VTP endian %s, appended %s, compressed %s including UInt64 lengths and independent zlib blocks",
  async (little, appended, compressed) => {
    const mesh = await load(formatted(little, appended, compressed));
    expect(mesh.positions).toEqual(
      new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
    );
    expect([...mesh.indices!]).toEqual([0, 1, 2, 1, 3, 2]);
  },
);

const vtp =
  '<VTKFile type="PolyData" byte_order="LittleEndian"><PolyData><Piece NumberOfPoints="3" NumberOfPolys="1"><Points><DataArray type="Float32" NumberOfComponents="3" format="ascii">0 0 0 1 0 0 0 1 0</DataArray></Points><Polys><DataArray Name="connectivity" type="Int32">0 1 2</DataArray><DataArray Name="offsets" type="Int32">3</DataArray></Polys></Piece></PolyData></VTKFile>';
it("loads ASCII VTP arrays and enforces the encoded and decoded size limits", async () => {
  expect([...(await load(vtp)).indices!]).toEqual([0, 1, 2]);
  await expect(load(quad, { maximumBytes: 4 })).rejects.toThrow(/maximumBytes/);
  await expect(load(quad, { maximumDecodedBytes: 91 })).rejects.toThrow(
    /maximumDecodedBytes/,
  );
  expect((await load(quad, { maximumDecodedBytes: 92 })).indices?.length).toBe(
    6,
  );
  await expect(load(fixture, { maximumDecodedBytes: 128 })).rejects.toThrow(
    /maximumDecodedBytes/,
  );
});
it.each([
  quad.replace("POLYDATA", "STRUCTURED_POINTS"),
  quad.replace("4 0 1 2 3", "4 0 1 2 4"),
  quad.replace("4 0 1 2 3", "5 0 1 2 3"),
  quad.replace("0 1 0\nPOLYGONS", "0 1 NaN\nPOLYGONS"),
  quad + "POINT_DATA 5\n",
  quad + "POINT_DATA 4\nCOLOR_SCALARS c 2\n",
  vtp.replace("<VTKFile", "<!DOCTYPE VTKFile><VTKFile"),
  vtp.replace("</Piece>", "</Wrong>"),
  vtp.replace("0 1 2", "0 1 -2"),
  vtp.replace('NumberOfPoints="3"', 'NumberOfPoints="4"'),
  vtp.replace(">3</DataArray>", ">4</DataArray>"),
  fixture.replace("vtkZLibDataCompressor", "unknown"),
  fixture.replace("AQAAAACAAAAgAQAAGQAAAA==", "AQAAAACAAAAgAQAA/wAAAA=="),
  fixture.replace("eJxjYGjYzw", "eJybZZZZzw"),
  formatted(false, true, false).replace('offset="0"', 'offset="999999"'),
])("rejects malformed VTK or VTP input %#", async (input) => {
  await expect(load(input)).rejects.toThrow();
});

it("reads auxiliary VTK fields without losing the following attributes", async () => {
  const mesh = await load(
    quad +
      "POINT_DATA 4\nFIELD arbitrary 2\ntemp 1 4 int\n1 2 3 4\nlabels 1 4 unsigned_char\n0 0 0 0\nVECTORS v float\n" +
      "1 2 3 ".repeat(4) +
      "\nTENSORS t float\n" +
      "1 0 0 0 1 0 0 0 1 ".repeat(4) +
      "\nSCALARS p float\nLOOKUP_TABLE default\n0 0 0 0\nCOLOR_SCALARS p 4\n" +
      "1 0 1 .25 ".repeat(4) +
      "\nCELL_DATA 1\nNORMALS face double\n0 -1 0\n",
  );
  expect([...mesh.normals!.slice(0, 3)]).toEqual([0, -1, 0]);
  expect([...mesh.colors!.slice(0, 4)]).toEqual([1, 0, 1, 0.25]);
  expect(mesh.uvs).toBeUndefined();
});

it("preserves surface cell attributes after non-surface cell records", async () => {
  const mesh = await load(
    hdr +
      points +
      "VERTICES 1 2\n1 0\nLINES 1 3\n2 0 1\nPOLYGONS 1 5\n4 0 1 2 3\nCELL_DATA 3\nNORMALS n float\n1 0 0 0 1 0 0 0 -1\n",
  );
  expect([...mesh.normals!.slice(0, 3)]).toEqual([0, 0, -1]);
});

it.each([
  hdr.replace("3.0", "version"),
  hdr.replace("ASCII", "foo"),
  hdr + "POINTS 1 float\n1 2",
  hdr + "POINTS 1 float\n1 2 " + "9".repeat(129),
  hdr + "POINTS 1 float\n1e100 0 0",
  hdr + "POINTS 1 short\n0 0 0",
  hdr + "POINTS -1 float",
  hdr,
  quad + points,
  quad.replace("1 5\n4", "2 1\n4"),
  quad.replace("1 5\n4", "1 6\n4"),
  quad.replace("0 1 2 3\n", "0 1 1.5 3\n"),
  hdr + points + "POLYGONS 1 3\n2 0 1\n",
  quad + "NORMALS X float\n",
  quad + "POINT_DATA 4\nTEXTURE_COORDINATES uv 3 float\n",
  quad + "POINT_DATA 4\nCOLOR_SCALARS rgba 4\n1 2 3 4",
  quad + "SCALARS v float\n",
  quad + "POINT_DATA 4\nSCALARS v float\nNOT_A_TABLE\n",
  quad + "VECTORS v float\n",
  quad + "FIELD a 1\nv 1 1 string\n",
  quad + "unexpected",
  hdr + "#".repeat(4097),
  vtp.replace("PolyData", "UnstructuredGrid"),
  vtp.replace("LittleEndian", "middle"),
  vtp.replace("byte_order=", 'header_type="Int16" byte_order='),
  vtp.replace("<Piece ", "<NotPiece ").replace("</Piece>", "</NotPiece>"),
  vtp.replace('NumberOfComponents="3"', 'NumberOfComponents="2"'),
  vtp.replace('type="Float32"', 'type="Int8"'),
  vtp.replace('type="Int32"', 'type="Float32"'),
  vtp.replace("0 1 2", "0 inf 2"),
  vtp.replace("<Points>", '<PointData Normals="missing"/><Points>'),
  vtp.replace("<Polys>", "<Extra>").replace("</Polys>", "</Extra>"),
  vtp.replace('Name="connectivity"', 'Name="missing"'),
  vtp.replace('format="ascii"', 'format="other"'),
  vtp.replace("LittleEndian", 'LittleEndian" byte_order="LittleEndian'),
  "text before " + vtp,
  vtp + "text after",
  vtp + "<!--",
  vtp + "<abc",
  vtp.slice(0, -10),
  "<x>" + "<x>".repeat(20),
  "<foo a=no/>",
  vtp.replace("1 0 0", "1 1e100 0"),
])(
  "rejects invalid section headers, attribute associations and scalar declarations %#",
  async (input) => {
    await expect(load(input)).rejects.toThrow();
  },
);

it("reads comments, empty cell groups, additional XML metadata, and single-quoted VTP attributes", async () => {
  const source = vtp
    .replace("<PolyData>", "<!-- ignored --><PolyData>")
    .replaceAll('"', "'")
    .replace("<Polys>", "<Strips/><Polys>")
    .replace(
      "<Points>",
      "<FieldData><DataArray>arbitrary metadata</DataArray></FieldData><Points>",
    );
  expect((await load(source)).indices?.length).toBe(3);
});

it.each([
  "A",
  "A?AA",
  "AA=A",
  "A===",
  "AAAA",
  Buffer.alloc(4, 255).toString("base64"),
])("rejects invalid VTP base64 or binary length %s", async (payload) => {
  const document = vtp.replace(
    'format="ascii">0 0 0 1 0 0 0 1 0',
    'format="binary">' + payload,
  );
  await expect(load(document)).rejects.toThrow();
});

it("rejects invalid declared block sizes before retaining inflated data", async () => {
  function words(values: number[]) {
    const bytes = Buffer.alloc(4 * values.length);
    values.forEach((v, i) => bytes.writeUInt32LE(v, i * 4));
    return bytes;
  }
  const actual = deflateSync(Buffer.alloc(36));
  for (const [header, body] of [
    [words([0, 8, 0]), Buffer.from([1])],
    [words([1, 8, 9, 1]), Buffer.alloc(1)],
    [words([1, 0, 0, 1]), Buffer.alloc(1)],
    [words([1, 8, 8, 0]), Buffer.alloc(0)],
    [words([1, 40, 38, actual.length]), actual],
    [words([1, 40, 35, actual.length]), actual],
    [words([2, 40, 0]), Buffer.alloc(0)],
  ] as const) {
    const content = header.toString("base64") + body.toString("base64");
    const doc = vtp
      .replace(
        'byte_order="LittleEndian"',
        'byte_order="LittleEndian" compressor="vtkZLibDataCompressor"',
      )
      .replace(
        'format="ascii">0 0 0 1 0 0 0 1 0',
        'format="binary">' + content,
      );
    await expect(load(doc)).rejects.toThrow();
    expect(() =>
      createVtkLoader().parseSync(new TextEncoder().encode(doc)),
    ).toThrow();
  }
});

it("reads double points and unsigned 32/64-bit connectivity while validating appended maps", async () => {
  const from = formatted(true, true, false);
  await expect(
    load(from.replace('encoding="base64"', 'encoding="raw"')),
  ).rejects.toThrow();
  await expect(load(from.replace(">_", ">?"))).rejects.toThrow();
  const encode = (
    values: number[],
    size: number,
    method: "float" | "unsigned",
  ) => {
    const buf = Buffer.alloc(4 + values.length * size);
    buf.writeUInt32LE(values.length * size);
    values.forEach((v, i) =>
      method === "float"
        ? buf.writeDoubleLE(v, 4 + i * size)
        : size === 8
          ? buf.writeBigUInt64LE(BigInt(v), 4 + i * size)
          : buf.writeUInt32LE(v, 4 + i * size),
    );
    return buf.toString("base64");
  };
  const document = vtp
    .replace('type="Float32"', 'type="Float64"')
    .replace(
      'format="ascii">0 0 0 1 0 0 0 1 0',
      'format="binary">' + encode([0, 0, 0, 1, 0, 0, 0, 1, 0], 8, "float"),
    )
    .replace(
      'type="Int32">0 1 2',
      'type="UInt32" format="binary">' + encode([0, 1, 2], 4, "unsigned"),
    )
    .replace(
      'type="Int32">3',
      'type="UInt64" format="binary">' + encode([3], 8, "unsigned"),
    );
  expect((await load(document)).indices).toEqual(new Uint32Array([0, 1, 2]));
});

it("parses compressed XML synchronously with the same validation and bounded geometry", async () => {
  const bytes = new TextEncoder().encode(fixture);
  const loader = createVtkLoader();
  expect(loader.parseSync(bytes)).toEqual(await loader.parse(bytes));
  expect(loader.parseSync(new TextEncoder().encode(quad).buffer)).toEqual(
    await load(quad),
  );
  expect(() =>
    createVtkLoader({ maximumBytes: bytes.length - 1 }).parseSync(bytes),
  ).toThrow(/maximumBytes/);
  expect(() =>
    createVtkLoader({ maximumDecodedBytes: 16 }).parseSync(bytes),
  ).toThrow(/maximumDecodedBytes/);
});
