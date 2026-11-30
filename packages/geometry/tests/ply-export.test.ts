import { Matrix4 } from "@fourjs/math";
import { expect, it } from "vitest";
import { BufferGeometry, exportPly } from "../src/index.js";

const triangle = () =>
  new BufferGeometry({
    positions: new Float32Array([-2.5, 0.25, 4, 0, 1, 0, 1, 0, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    uvs: new Float32Array([0.25, 0.5, 0.5, 0.75, 1, 1]),
    colors: new Float32Array([0.5, 0.0031308, 1, 0.5, 1, 0, 0, 1, 0, 0, 0, 0]),
    indices: new Uint16Array([0, 2, 1]),
  });

it.each(["binary_little_endian", "binary_big_endian"] as const)(
  "writes scalar bytes and face indices according to the independent %s layout",
  (format) => {
    const mesh = triangle();
    const output = exportPly([{ geometry: mesh }], format);
    const expectedHeader = [
      "ply",
      "format " + format + " 1.0",
      "element vertex 3",
      ...["x", "y", "z", "nx", "ny", "nz", "s", "t"].map(
        (name) => "property float " + name,
      ),
      ...["red", "green", "blue", "alpha"].map(
        (name) => "property uchar " + name,
      ),
      "element face 1",
      "property list uchar int vertex_indices",
      "end_header",
      "",
    ].join("\n");
    const bytes = new Uint8Array(output);
    expect(
      String.fromCharCode(...bytes.subarray(0, expectedHeader.length)),
    ).toBe(expectedHeader);
    const start = expectedHeader.length,
      little = format === "binary_little_endian";
    expect(output.byteLength).toBe(start + 3 * 36 + 13);
    expect([...bytes.subarray(start, start + 4)]).toEqual(
      little ? [0, 0, 32, 192] : [192, 32, 0, 0],
    );
    const reader = new DataView(output);
    expect(reader.getFloat32(start + 28, little)).toBe(0.5);
    expect([...bytes.subarray(start + 32, start + 36)]).toEqual([
      188, 10, 255, 128,
    ]);
    const face = start + 3 * 36;
    expect(bytes[face]).toBe(3);
    expect(
      [1, 5, 9].map((offset) => reader.getInt32(face + offset, little)),
    ).toEqual([0, 2, 1]);
    mesh.dispose();
  },
);

it("offsets unindexed triangles, fills missing attributes and reverses mirrored face winding", () => {
  const a = triangle(),
    b = new BufferGeometry({
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    });
  const transform = new Matrix4();
  transform.elements[0] = -2;
  transform.elements[12] = 10;
  const text = exportPly([{ geometry: a, transform }, { geometry: b }]);
  const body = text.split("end_header\n")[1].trim().split("\n");
  expect(body[0]).toBe("15 0.25 4 0 0 1 0.25 0.5 188 10 255 128");
  expect(body[3]).toBe("0 0 0 0 0 0 0 0 255 255 255 255");
  expect(body.slice(-2)).toEqual(["3 0 1 2", "3 3 4 5"]);
  a.dispose();
  b.dispose();
});

it("writes indexed points in draw order and preserves repeated samples", () => {
  const points = new BufferGeometry({
    mode: "points",
    positions: new Float32Array([0, 1, 2, 3, 4, 5]),
    indices: new Uint16Array([1, 0, 1]),
  });
  const text = exportPly([{ geometry: points }]);
  expect(text).toContain("element vertex 3\n");
  expect(text).not.toContain("element face");
  expect(text.split("end_header\n")[1]).toBe("3 4 5\n0 1 2\n3 4 5\n");
  points.dispose();
});

it("rejects incompatible topology, invalid placement, color components and mutated indices", () => {
  const tri = triangle();
  const point = new BufferGeometry({
    mode: "points",
    positions: new Float32Array(3),
  });
  const line = new BufferGeometry({
    mode: "lines",
    positions: new Float32Array(6),
  });
  expect(() => exportPly([{ geometry: line }])).toThrow(/topology/);
  expect(exportPly([{ geometry: point }, { geometry: tri }])).not.toContain(
    "element face",
  );
  const m = new Matrix4();
  m.elements[15] = 2;
  expect(() => exportPly([{ geometry: tri, transform: m }])).toThrow(/affine/);
  m.identity();
  m.elements[0] = 0;
  expect(() => exportPly([{ geometry: tri, transform: m }])).toThrow(
    /invertible/,
  );
  tri.colors![0] = 1.01;
  expect(() => exportPly([{ geometry: tri }])).toThrow(/unit range/);
  tri.colors![0] = 1;
  tri.indices![0] = 80;
  expect(() => exportPly([{ geometry: tri }])).toThrow(/index/);
  tri.positions[0] = NaN;
  expect(() => exportPly([{ geometry: tri }])).toThrow(/finite/);
  tri.dispose();
  point.dispose();
  line.dispose();
});

it("writes named scalar streams and omits selected built-in fields", () => {
  const geometry = triangle();
  const meshes = [
    { geometry, properties: { temperature: Float32Array.of(-3, 2, 6) } },
    { geometry },
  ];
  const options = {
    excludeAttributes: ["normal", "color", "uv", "index"] as const,
  };
  const ascii = exportPly(meshes, "ascii", options);
  const [header, body] = ascii.split("end_header\n");
  expect(header).toContain("property float temperature");
  expect(header).not.toMatch(
    /element face|property float nx|property float s\n|property uchar red/,
  );
  expect(
    body
      .trim()
      .split("\n")
      .map((row) => Number(row.split(" ").at(-1))),
  ).toEqual([-3, 2, 6, 0, 0, 0]);
  for (const format of ["binary_little_endian", "binary_big_endian"] as const) {
    const binary = exportPly(meshes, format, options);
    const first = new TextDecoder().decode(binary).indexOf("end_header\n") + 11;
    expect(
      new DataView(binary).getFloat32(
        first + 12,
        format === "binary_little_endian",
      ),
    ).toBe(-3);
  }
  const invalid: Record<string, number[]>[] = [
    { x: [1, 2, 3] },
    { "bad\nname": [1, 2, 3] },
    { radius: [1] },
  ];
  for (const properties of invalid)
    expect(() => exportPly([{ geometry, properties }])).toThrow();
});

it("encodes the selected slot as a uint32 face property in each endianness", () => {
  const geometry = triangle();
  geometry.addGroup(0, 3, 0x01020304);
  const groups = geometry.groups;
  for (const format of ["binary_little_endian", "binary_big_endian"] as const) {
    const bytes = new Uint8Array(exportPly([{ geometry, groups }], format));
    expect(
      new TextDecoder().decode(bytes.subarray(0, bytes.indexOf(0))),
    ).toContain("property uint material_index");
    expect([...bytes.slice(-4)]).toEqual(
      format === "binary_little_endian" ? [4, 3, 2, 1] : [1, 2, 3, 4],
    );
  }
  for (const slot of [-1, 0x100000000, 1.5]) {
    geometry.clearGroups();
    geometry.addGroup(0, 3, slot);
    expect(() => exportPly([{ geometry, groups }])).toThrow(/material indices/);
  }
  geometry.dispose();
});

it.each(["ascii", "binary_big_endian", "binary_little_endian"] as const)(
  "retains transformed double precision positions in %s",
  (format) => {
    const mesh = {
      geometry: triangle(),
      transform: new Matrix4().makeTranslation(2 ** 25, 0, 0),
    };
    const output = exportPly([mesh], format, { positionType: "double" });
    const text =
      typeof output === "string"
        ? output
        : new TextDecoder("latin1").decode(output);
    expect(text).toContain(
      "property double x\nproperty double y\nproperty double z\nproperty float nx",
    );
    const start = text.indexOf("end_header\n") + 11;
    const firstX =
      typeof output === "string"
        ? Number(text.slice(start).split(" ")[0])
        : new DataView(output).getFloat64(
            start,
            format === "binary_little_endian",
          );
    expect(firstX).toBe(2 ** 25 - 2.5);
  },
);
