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

const binaryFormats = ["binary_little_endian", "binary_big_endian"] as const;
const bodyOffset = (file: ArrayBuffer) =>
  new TextDecoder().decode(file).indexOf("end_header\n") + 11;

it.each(binaryFormats)(
  "retains all custom scalar widths and promotes mixed types in %s",
  (format) => {
    const geometry = new BufferGeometry({
      mode: "points",
      positions: Float32Array.of(1, 2, 3),
    });
    const properties = {
      a: Int8Array.of(-8),
      b: Uint8Array.of(250),
      c: Int16Array.of(-30000),
      d: Uint16Array.of(60000),
      e: Int32Array.of(-2000000000),
      f: Uint32Array.of(4000000000),
      g: Float32Array.of(0.25),
      h: Float64Array.of(1.0000000001),
      i: Uint32Array.of(4000000001),
    };
    const output = exportPly(
      [
        { geometry, properties },
        { geometry, properties: { i: [1.125] } },
      ],
      format,
    );
    const first = bodyOffset(output) + 12;
    const little = format === "binary_little_endian";
    const data = new DataView(output);
    expect([
      data.getInt8(first),
      data.getUint8(first + 1),
      data.getInt16(first + 2, little),
      data.getUint16(first + 4, little),
      data.getInt32(first + 6, little),
      data.getUint32(first + 10, little),
      data.getFloat32(first + 14, little),
      data.getFloat64(first + 18, little),
      data.getFloat64(first + 26, little),
    ]).toEqual(Object.values(properties).map((values) => values[0]));
    expect(data.getFloat64(output.byteLength - 8, little)).toBe(1.125);
    geometry.dispose();
  },
);

it.each(["uchar", "ushort", "float", "double"] as const)(
  "encodes %s colors with linear alpha, white defaults and sRGB values",
  (colorType) => {
    const geometry = triangle();
    const missing = new BufferGeometry({
      positions: geometry.positions.slice(),
    });
    const meshes = [{ geometry }, { geometry: missing }];
    const options = { colorType };
    const body = exportPly(meshes, "ascii", options)
      .split("end_header\n")[1]
      .trim()
      .split("\n");
    const first = body[0].split(" ").map(Number).slice(-4);
    const scale =
      colorType === "uchar" ? 255 : colorType === "ushort" ? 65535 : 1;
    expect(first[0] / scale).toBeCloseTo(1.055 * 0.5 ** (1 / 2.4) - 0.055, 2);
    expect(first[3]).toBe(scale === 1 ? 0.5 : Math.round(0.5 * scale));
    for (const format of binaryFormats) {
      const output = exportPly(meshes, format, options);
      const data = new DataView(output);
      const little = format === "binary_little_endian";
      const start = bodyOffset(output);
      const width = { uchar: 1, ushort: 2, float: 4, double: 8 }[colorType];
      const read = (at: number) =>
        colorType === "uchar"
          ? data.getUint8(at)
          : colorType === "ushort"
            ? data.getUint16(at, little)
            : colorType === "float"
              ? data.getFloat32(at, little)
              : data.getFloat64(at, little);
      expect(first.map((_, i) => read(start + 32 + i * width))).toEqual(first);
      const fallback = start + 3 * (32 + 4 * width);
      expect(
        Array.from({ length: 5 }, (_, i) =>
          data.getFloat32(fallback + 12 + 4 * i, little),
        ),
      ).toEqual([0, 0, 0, 0, 0]);
      for (let c = 0; c < 4; c++)
        expect(read(fallback + 32 + c * width)).toBeCloseTo(scale, 6);
      geometry.colors![3] = NaN;
      expect(() => exportPly(meshes, format, options)).toThrow(/unit range/);
      geometry.colors![3] = 0.5;
    }
    const rgb = exportPly(meshes, "ascii", {
      colorType,
      excludeAttributes: ["alpha"],
    });
    expect(rgb).not.toContain(" alpha\n");
    geometry.dispose();
    missing.dispose();
  },
);

it.each(["ascii", ...binaryFormats] as const)(
  "keeps mirrored, rebased material faces and validates every %s stream",
  (format) => {
    const geometry = triangle();
    geometry.normals!.fill(0);
    geometry.addGroup(0, 3, 7);
    const groups = geometry.groups;
    const transform = new Matrix4().makeScale(-2, 1, 1);
    const plain = new BufferGeometry({ positions: geometry.positions.slice() });
    const meshes = [{ geometry, groups, transform }, { geometry: plain }];
    const file = exportPly(meshes, format);
    const expected = [3, 0, 1, 2, 7, 3, 3, 4, 5, 0];
    if (typeof file === "string") {
      expect(
        file.trim().split("\n").slice(-2).join(" ").split(" ").map(Number),
      ).toEqual(expected);
    } else {
      const view = new DataView(file);
      const little = format === "binary_little_endian";
      const faces = [file.byteLength - 34, file.byteLength - 17].flatMap(
        (at) => [
          view.getUint8(at),
          ...[1, 5, 9, 13].map((d) => view.getUint32(at + d, little)),
        ],
      );
      expect(faces).toEqual(expected);
    }
    groups[0].materialIndex = -1;
    expect(() => exportPly(meshes, format)).toThrow(/material indices/);
    groups[0].materialIndex = 7;
    geometry.indices![2] = 9;
    expect(() => exportPly(meshes, format)).toThrow(/index/);
    geometry.indices![2] = 1;
    expect(() =>
      exportPly([{ geometry, properties: { sample: [NaN, 1, 2] } }], format),
    ).toThrow(/finite/);
    transform.elements[12] = Infinity;
    expect(() => exportPly(meshes, format)).toThrow(/affine/);
    geometry.positions[0] = Infinity;
    expect(() =>
      exportPly([{ geometry }], format, { positionType: "double" }),
    ).toThrow(/finite/);
    geometry.dispose();
    plain.dispose();
  },
);

it.each(["ascii", ...binaryFormats] as const)(
  "respects duplicate samples and unindexed points in %s",
  (format) => {
    const indexed = new BufferGeometry({
      positions: Float32Array.of(1, 0, 0, 2, 0, 0),
      indices: Uint16Array.of(1, 0, 1),
      mode: "points",
    });
    const plain = new BufferGeometry({
      positions: Float32Array.of(3, 0, 0),
      mode: "points",
    });
    const meshes = [{ geometry: indexed }, { geometry: plain }];
    const file = exportPly(meshes, format);
    if (typeof file === "string") {
      expect(file.split("end_header\n")[1]).toBe(
        "2 0 0\n1 0 0\n2 0 0\n3 0 0\n",
      );
    } else {
      const view = new DataView(file);
      const start = bodyOffset(file);
      expect(
        [0, 1, 2, 3].map((i) =>
          view.getFloat32(start + 12 * i, format === "binary_little_endian"),
        ),
      ).toEqual([2, 1, 2, 3]);
    }
    indexed.indices![0] = 2;
    expect(() => exportPly(meshes, format)).toThrow(/index/);
    indexed.dispose();
    plain.dispose();
  },
);

it("rejects unsupported runtime PLY encoding and storage settings even on empty submissions", () => {
  expect(() => exportPly([], "invalid" as "ascii")).toThrow(/encoding/);
  expect(() =>
    exportPly([], "ascii", { positionType: "int" as "float" }),
  ).toThrow(/position storage/);
  expect(() =>
    exportPly([], "ascii", { colorType: "short" as "uchar" }),
  ).toThrow(/color storage/);
  const geometry = triangle();
  geometry.setDrawRange(1, 1);
  expect(exportPly([{ geometry }])).toContain("element vertex 0\n");
  geometry.dispose();
});
