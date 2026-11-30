import { deflateSync } from "node:zlib";
import { expect, it } from "vitest";
import { createFbxLoader } from "../src/index.js";

type Node = [string, Buffer[], Node[]];
function fixture(version: number, compressed: boolean, coordType = "d") {
  const wide = version >= 7500,
    width = wide ? 8 : 4,
    header = width * 3 + 1;
  const string = (value: string) => {
    const data = Buffer.from(value);
    const h = Buffer.alloc(5);
    h.write("S");
    h.writeUInt32LE(data.length, 1);
    return Buffer.concat([h, data]);
  };
  const array = (key: string, values: number[]) => {
    const stride = key === "d" || key === "l" ? 8 : 4,
      raw = Buffer.alloc(values.length * stride);
    values.forEach((v, i) =>
      key === "l"
        ? raw.writeBigInt64LE(BigInt(v), i * stride)
        : key === "d"
          ? raw.writeDoubleLE(v, i * stride)
          : key === "f"
            ? raw.writeFloatLE(v, i * stride)
            : raw.writeInt32LE(v, i * stride),
    );
    const data = compressed ? deflateSync(raw) : raw;
    const h = Buffer.alloc(13);
    h.write(key);
    h.writeUInt32LE(values.length, 1);
    h.writeUInt32LE(Number(compressed), 5);
    h.writeUInt32LE(data.length, 9);
    return Buffer.concat([h, data]);
  };
  const id = Buffer.alloc(9);
  id.write("L");
  id.writeBigInt64LE(9007199254740993n, 1);
  function node([name, props, children]: Node, at: number): Buffer {
    const body = [Buffer.alloc(header), Buffer.from(name), ...props];
    const propsLength = props.reduce((n, p) => n + p.length, 0);
    let end = at + header + name.length + propsLength;
    for (const child of children) {
      const encoded = node(child, end);
      body.push(encoded);
      end += encoded.length;
    }
    if (children.length) {
      body.push(Buffer.alloc(header));
      end += header;
    }
    [end, props.length, propsLength].forEach((v, i) =>
      wide
        ? body[0].writeBigUInt64LE(BigInt(v), width * i)
        : body[0].writeUInt32LE(v, width * i),
    );
    body[0][3 * width] = name.length;
    return Buffer.concat(body);
  }
  const h = Buffer.alloc(27);
  h.write("Kaydara FBX Binary  \0\x1a\0");
  h.writeUInt32LE(version, 23);
  const mesh: Node = [
    "Geometry",
    [id, string("test\0\x01Geometry"), string("Mesh")],
    [
      ["Vertices", [array(coordType, [0, 0, 0, 2, 0, 0, 0, 3, 0])], []],
      ["PolygonVertexIndex", [array("i", [0, 1, -3])], []],
    ],
  ];
  const raw = Buffer.from([82, 3, 0, 0, 0, 1, 2, 3]);
  const objects = node(
    [
      "Objects",
      [],
      [
        ["Model", [], []],
        mesh,
        [
          "AnimationCurve",
          [string("110"), string("curve")],
          [
            ["KeyTime", [array("l", [-46186158000, 0, 46186158000])], []],
            ["KeyValueFloat", [array("f", [0, 4, 8])], []],
          ],
        ],
        ["AnimationCurveNode", [string("111"), string("T")], []],
        ["AnimationLayer", [string("112"), string("layer")], []],
        ["AnimationStack", [string("113"), string("take\0\x01AnimStack")], []],

        [
          "Texture",
          [string("101")],
          [["FileName", [string("fallback.png")], []]],
        ],
        [
          "Video",
          [string("102")],
          [
            ["RelativeFilename", [string("relative.png")], []],
            ["Content", [raw], []],
          ],
        ],
      ],
    ],
    27,
  );
  const connections = node(
    [
      "Connections",
      [],
      [
        ["C", [string("OO"), string("112"), string("113")], []],
        ["C", [string("OO"), string("111"), string("112")], []],
        ["C", [string("OP"), string("110"), string("111"), string("d|X")], []],
        [
          "C",
          [
            string("OP"),
            string("111"),
            string("101"),
            string("Lcl Translation"),
          ],
          [],
        ],
        ["C", [string("OO"), string("102"), string("101")], []],
        [
          "C",
          [string("OP"), string("101"), string("103"), string("EmissiveColor")],
          [],
        ],
      ],
    ],
    27 + objects.length,
  );
  return Buffer.concat([h, objects, connections, Buffer.alloc(header)]);
}
const read = (buf: Buffer, opts = {}) =>
  createFbxLoader(opts).load(new Response(new Uint8Array(buf)), "mesh.fbx");
it.each([
  [7400, false, "f"],
  [7500, true, "d"],
] as const)(
  "reads FBX %s control points and geometry identifiers",
  async (version, compressed, type) => {
    const {
      meshes: [mesh],
      textureBindings,
      animations,
    } = await read(fixture(version, compressed, type));
    expect(animations![0].name).toBe("take");
    expect([...animations![0].tracks[0].axes[0]!.times]).toEqual([-1, 0, 1]);
    expect([...animations![0].tracks[0].axes[0]!.values]).toEqual([0, 4, 8]);
    const texture = textureBindings.get("103")!.get("emissiveMap")!;
    expect(texture.filename).toBe("relative.png");
    expect(texture.content).toEqual(new Uint8Array([1, 2, 3]));
    expect([mesh.id, mesh.name]).toEqual(["9007199254740993", "test"]);
    expect([...mesh.indices]).toEqual([0, 1, 2]);
    expect([...mesh.positions]).toEqual([0, 0, 0, 2, 0, 0, 0, 3, 0]);
  },
);
it("checks record and decoded-array extents", async () => {
  const good = fixture(7400, true);
  await expect(read(good.subarray(0, 25))).rejects.toThrow(/header/);
  await expect(read(good.subarray(0, 64))).rejects.toThrow(/extent/);
  await expect(read(good, { maximumDecodedBytes: 4 })).rejects.toThrow(
    /maximumDecodedBytes/,
  );
  for (const [offset, value] of [
    [1, 8],
    [1, 10],
    [5, 2],
    [9, 1],
  ]) {
    const bad = Buffer.from(good);
    const index = bad.indexOf("Vertices") + 8;
    bad.writeUInt32LE(value, index + offset);
    await expect(read(bad)).rejects.toThrow();
  }
});

it("validates typed object IDs, geometry names, null records and property extents", async () => {
  const original = fixture(7400, false);
  const props = original.indexOf("Geometry") + 8;
  const string = props + 9;
  const name = original.indexOf("Texture") + 7;
  const edits: [number, number, number, string][] = [
    [23, 4, 8000, "version"],
    [props, 1, 73, "identifier"],
    [original.indexOf("KeyTime") + 7, 1, 105, "numeric property"],
    [original.indexOf("Vertices") + 8, 1, 105, "numeric property"],
    [original.indexOf("PolygonVertexIndex") + 18, 1, 100, "numeric property"],
    [string, 1, 70, "geometry string"],
    [string + 1, 4, 10000, "geometry string"],
    [name, 1, 0, "model scalar"],
    [name + 1, 4, 128, "scalar"],
    [original.length - 9, 4, 1, "null record"],
    [original.lastIndexOf("Objects"), 1, 88, "Missing FBX Objects"],
  ];
  for (const [offset, width, value, message] of edits) {
    const b = Buffer.from(original);
    b.writeUIntLE(value, offset, width);
    await expect(read(b)).rejects.toThrow(message);
  }
  const short = original.subarray(0, original.length - 8);
  await expect(read(short)).rejects.toThrow("Truncated FBX record");
});
