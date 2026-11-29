import { readFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { expect, it } from "vitest";
import {
  createThreeMfLoader,
  type ThreeMfLoaderOptions,
} from "../src/index.js";

const core = "http://schemas.microsoft.com/3dmanufacturing/core/2015/02";
const material =
  "http://schemas.microsoft.com/3dmanufacturing/material/2015/02";
const rels =
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/a.model" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';
const tri =
  '<mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh>';
const object = '<object id="1" name="t">' + tri + "</object>";
function model(
  resources = object,
  build = '<item objectid="1"/>',
  attrs = 'unit="millimeter"',
) {
  return (
    '<?xml version="1.0"?><model xmlns="' +
    core +
    '" xmlns:m="' +
    material +
    '" ' +
    attrs +
    "><resources>" +
    resources +
    "</resources><build>" +
    build +
    "</build></model>"
  );
}
function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc ^= b;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
/** Builds stored or deflated local records, a central directory and optional single-disk ZIP64 forms. */
function zip(
  entries: [string, string | Buffer][],
  deflate = false,
  zip64 = false,
): Buffer {
  const parts: Buffer[] = [],
    directory: Buffer[] = [];
  let offset = 0;
  for (const [name, value] of entries) {
    const path = Buffer.from(name),
      data = Buffer.from(value),
      bytes = deflate ? deflateRawSync(data) : data;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(bytes.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(path.length, 26);
    const central = Buffer.alloc(46),
      extra = Buffer.alloc(zip64 ? 28 : 0);
    if (zip64) {
      extra.writeUInt16LE(1);
      extra.writeUInt16LE(24, 2);
      [data.length, bytes.length, offset].forEach((n, i) =>
        extra.writeBigUInt64LE(BigInt(n), 4 + 8 * i),
      );
    }
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(zip64 ? 0xffffffff : bytes.length, 20);
    central.writeUInt32LE(zip64 ? 0xffffffff : data.length, 24);
    central.writeUInt16LE(path.length, 28);
    central.writeUInt16LE(extra.length, 30);
    central.writeUInt32LE(zip64 ? 0xffffffff : offset, 42);
    parts.push(local, path, bytes);
    directory.push(central, path, extra);
    offset += local.length + path.length + bytes.length;
  }
  const table = Buffer.concat(directory),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(zip64 ? 65535 : entries.length, 8);
  end.writeUInt16LE(zip64 ? 65535 : entries.length, 10);
  end.writeUInt32LE(zip64 ? 0xffffffff : table.length, 12);
  end.writeUInt32LE(zip64 ? 0xffffffff : offset, 16);
  if (zip64) {
    const footer = Buffer.alloc(56),
      locator = Buffer.alloc(20);
    footer.writeUInt32LE(0x06064b50);
    footer.writeBigUInt64LE(44n, 4);
    [entries.length, entries.length, table.length, offset].forEach((n, i) =>
      footer.writeBigUInt64LE(BigInt(n), 24 + 8 * i),
    );
    locator.writeUInt32LE(0x07064b50);
    locator.writeBigUInt64LE(BigInt(offset + table.length), 8);
    locator.writeUInt32LE(1, 16);
    return Buffer.concat([...parts, table, footer, locator, end]);
  }
  return Buffer.concat([...parts, table, end]);
}
const entries = (xml: string): [string, string][] => [
  ["_rels/.rels", rels],
  ["3D/a.model", xml],
];
const load = (b: Buffer, options?: ThreeMfLoaderOptions) =>
  createThreeMfLoader(options).load(
    new Response(Uint8Array.from(b).buffer),
    "sample.3mf",
  );
const parse = (xml: string) => load(zip(entries(xml)));

it("preserves the Consortium's indexed vertex-colored pyramid, its units, names and shared corners", async () => {
  const mesh = await load(
    readFileSync(
      new URL("./fixtures/3mf/pyramid_vertexcolor.3mf", import.meta.url),
    ),
  );
  expect(mesh.unit).toBe("millimeter");
  expect(mesh.metersPerUnit).toBe(0.001);
  expect(mesh.objects[0].geometry!.indices).toEqual(
    new Uint32Array([0, 1, 2, 2, 1, 3, 0, 2, 3, 0, 3, 1]),
  );
  expect(mesh.objects[0].geometry!.colors).toEqual(
    new Float32Array([1, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1]),
  );
  expect(mesh.objects[0].geometry!.positions[3]).toBeCloseTo(0.01);
  expect(mesh.objects[0].name).toBe("output_3mfbase8");
});

it.each([
  ["micron", 1e-6],
  ["millimeter", 0.001],
  ["centimeter", 0.01],
  ["inch", 0.0254],
  ["foot", 0.3048],
  ["meter", 1],
])(
  "converts %s coordinates and nested affine translations exactly once",
  async (unit, factor) => {
    const scale = Number(factor),
      m = await parse(
        model(
          object +
            '<object id="2"><components><component objectid="1" transform="1 0 0 0 1 0 0 0 1 2 0 0"/></components></object>',
          '<item objectid="2" transform="0 1 0 -1 0 0 0 0 1 10 20 30"/><item objectid="1"/>',
          'unit="' + unit + '"',
        ),
      );
    expect(m.instances.map((i) => i.objectId)).toEqual([1, 1]);
    expect(m.objects).toHaveLength(2);
    expect(m.instances[0].transform[12]).toBeCloseTo(10 * scale, 5);
    expect(m.instances[0].transform[13]).toBeCloseTo(22 * scale, 5);
    expect(m.objects[0].geometry!.positions[3]).toBeCloseTo(scale, 5);
    expect(m.objects[0].geometry!.colors).toBeUndefined();
    expect(m.objects[1].components).toHaveLength(1);
  },
);
it("retains named base colors, independent per-corner assignments and contiguous material spans", async () => {
  const bases =
    '<basematerials id="2"><base name="red &amp; &#83;" displaycolor="#FF000080"/><base name="g&#x72;ay" displaycolor="#808080"/></basematerials>';
  const source = object
    .replace('name="t"', 'pid="2" pindex="0"')
    .replace(
      "</triangles>",
      '<triangle v1="1" v2="2" v3="0" p1="1"/></triangles>',
    );
  const m = await parse(model(bases + source)),
    mesh = m.objects[0].geometry!;
  expect(m.properties[0].names).toEqual(["red & S", "gray"]);
  expect(mesh.indices).toEqual(new Uint32Array([0, 1, 2, 3, 4, 5]));
  expect(mesh.colors![3]).toBeCloseTo(128 / 255);
  expect(mesh.colors![12]).toBeCloseTo(0.21586);
  expect(
    mesh.ranges.map((g) => [
      g.firstIndex,
      g.indexCount,
      g.propertyId,
      g.materialIndex,
    ]),
  ).toEqual([
    [0, 3, 2, 0],
    [3, 3, 2, 1],
  ]);
});
it.each([false, true])(
  "reads embedded texture parts, UV seams and ZIP64 directory form %s",
  async (zip64) => {
    const resources =
      '<m:texture2d id="2" path="../Textures/p.png" contenttype="image/png" tilestyleu="mirror"/><m:texture2dgroup id="3" texid="2"><m:tex2coord u="0" v="0"/><m:tex2coord u="1" v=".5"/></m:texture2dgroup>';
    const source = object
      .replace('v3="2"', 'v3="2" pid="3" p1="0" p2="1"')
      .replace(
        "</triangles>",
        '<triangle v1="0" v2="2" v3="1" pid="3" p1="1"/></triangles>',
      );
    const m = await load(
      zip(
        [
          ...entries(model(resources + source)),
          ["Textures/p.png", Buffer.from([1, 2, 3])],
        ],
        true,
        zip64,
      ),
    );
    expect(m.textures[0]).toMatchObject({
      id: 2,
      path: "Textures/p.png",
      tileStyleU: "mirror",
      tileStyleV: "wrap",
    });
    expect([...m.textures[0].data]).toEqual([1, 2, 3]);
    expect(m.objects[0].geometry!.uvs!.slice(0, 4)).toEqual(
      new Float32Array([0, 0, 1, 0.5]),
    );
  },
);
it("reports ignored optional extensions and refuses unknown required geometry extensions", async () => {
  const text = model(
    object + "<custom:optional/>",
    '<item objectid="1"/>',
    'xmlns:custom="urn:extra" requiredextensions="m"',
  );
  expect((await parse(text)).ignoredExtensions).toEqual(["urn:extra"]);
  await expect(
    parse(
      text.replace('requiredextensions="m"', 'requiredextensions="custom"'),
    ),
  ).rejects.toThrow(/required/);
});
it("bounds package inflate and expansion of a repeated component DAG", async () => {
  const refs = Array.from(
    { length: 15 },
    (_, i) =>
      '<object id="' +
      (i + 2) +
      '"><components><component objectid="' +
      (i + 1) +
      '"/><component objectid="' +
      (i + 1) +
      '"/></components></object>',
  ).join("");
  const b = zip(entries(model(object + refs, '<item objectid="16"/>')), true);
  await expect(load(b, { maximumBytes: 20 })).rejects.toThrow(/maximumBytes/);
  await expect(load(b, { maximumDecodedBytes: 100000 })).rejects.toThrow(
    /maximumDecodedBytes/,
  );
});
it.each([
  model(object, '<item objectid="2"/>'),
  model(object + object),
  model(object.replace('id="1"', 'id="0"')),
  model(object.replace('x="1"', 'x="NaN"')),
  model(object.replace('x="1"', 'x="1e100"')),
  model(object.replace('v3="2"', 'v3="9"')),
  model(object.replace('v3="2"', 'v3="-1"')),
  model(object.replace('v3="2"', 'v3="2" pid="1234"')),
  model(object.replace("<mesh>", "<mesh/><mesh>")),
  model('<object id="1"/>'),
  model(
    '<object id="1"><components><component objectid="1"/></components></object>',
  ),
  model(
    '<object id="1"><components><component objectid="9"/></components></object>',
  ),
  model(object, '<item objectid="1" transform="1 2"/>'),
  model(object, '<item objectid="1" xmlns:p="urn:p" p:path="elsewhere"/>'),
  model(object, "", ""),
  model(object, '<item objectid="1"/>', 'unit="unsupported"'),
  model(
    object +
      '<basematerials id="2"><base displaycolor="#bad"/></basematerials>',
  ),
  model(object + '<m:texture2d id="2" path="/a" contenttype="image/bmp"/>'),
  model(object + '<m:texture2dgroup id="2" texid="9"/>'),
  model().replace("</model>", "</wrong>"),
  model().replace('name="t"', 'name="&external;"'),
  model().replace('name="t"', 'name="&#9999999;"'),
  model().replace('name="t"', "name=x"),
  model().replace('name="t"', 'name="x" name="y"'),
  model().replace("<vertex x=", "<undeclared:vertex x="),
  model().replace('<?xml version="1.0"?>', "<!DOCTYPE model>"),
  "before" + model(),
  model() + "after",
  model() + "<!--",
  "<model",
  model().slice(0, -8),
])(
  "rejects invalid resources, graph references and XML declarations %#",
  async (xml) => {
    await expect(parse(xml)).rejects.toThrow();
  },
);
it("rejects external, ambiguous and missing start relationships and zip member path escapes", async () => {
  for (const r of [
    rels.replace("Target=", 'TargetMode="External" Target='),
    rels.replace("/3D/a.model", "../../a.model"),
    rels.replace("/3D/a.model", "https://example.test/model"),
    rels.replace("/3D/a.model", "/"),
    rels.replace("/3D/a.model", "/missing.model"),
    rels.replace('/3dmodel"', '/other"'),
  ]) {
    await expect(
      load(
        zip([
          ["_rels/.rels", r],
          ["3D/a.model", model()],
        ]),
      ),
    ).rejects.toThrow();
  }
  await expect(load(zip([["../model", "x"]]))).rejects.toThrow();
  await expect(
    load(
      zip([
        ["_rels/.rels", rels],
        ["_rels/.rels", rels],
      ]),
    ),
  ).rejects.toThrow();
});
it("refuses corrupted compressed or stored ZIP members and inconsistent directory metadata", async () => {
  const base = zip(entries(model()));
  const central = base.indexOf(Buffer.from([80, 75, 1, 2])),
    end = base.length - 22;
  for (const [at, val] of [
    [0, 1],
    [central, 1],
    [central + 8, 1],
    [central + 10, 23],
    [central + 16, 19],
    [central + 20, 255],
    [central + 28, 0],
    [central + 42, 1],
    [end, 1],
    [end + 4, 1],
    [end + 10, 2],
    [end + 12, 2],
    [30, 55],
  ]) {
    const copy = Buffer.from(base);
    copy[at] = val === copy[at] ? val + 1 : val;
    await expect(load(copy)).rejects.toThrow();
  }
  await expect(load(Buffer.alloc(4))).rejects.toThrow();
  const bad = zip(entries(model()), true);
  bad.fill(255, 30 + "_rels/.rels".length, 36 + "_rels/.rels".length);
  await expect(load(bad)).rejects.toThrow();
});

it("preserves quoted delimiters in object names and ignores entire foreign subtrees", async () => {
  const m = await parse(
    model(
      object
        .replace('name="t"', 'name="3 > 2"')
        .replace(
          "<vertices>",
          '<vertices xmlns:q="urn:extra"><q:foreign><vertices><vertex x="9" y="9" z="9"/></vertices></q:foreign>',
        ),
    ),
  );
  expect(m.objects[0].name).toBe("3 > 2");
  expect(m.objects[0].geometry!.positions.length).toBe(9);
});

it("rejects cycles even in objects outside the printable build", async () => {
  await expect(
    parse(
      model(
        object +
          '<object id="2"><components><component objectid="2"/></components></object>',
      ),
    ),
  ).rejects.toThrow(/Cyclic/);
});
