import { readFileSync } from "node:fs";
import { zip } from "./model-zip.js";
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

it("resolves ordered metallic display entries on individual bases or on their group", async () => {
  const xml = readFileSync(
    new URL("./fixtures/3mf/metallic-display.model", import.meta.url),
    "utf8",
  );
  const group = xml
    .replaceAll(' displaypropertiesid="9"', "")
    .replace(
      '<basematerials id="2"',
      '<basematerials id="2" displaypropertiesid="9"',
    );
  for (const source of [xml, group]) {
    const asset = await parse(source);
    expect([...asset.properties[0].metallicDisplay!.values()]).toEqual([
      { name: "Matte dielectric", metalness: 0, roughness: 0.8 },
      { name: "Smooth metal", metalness: 1, roughness: 0.25 },
    ]);
    expect(asset.ignoredExtensions).toEqual([]);
  }
  await expect(
    parse(xml.replace('roughness=".25"', 'roughness="2"')),
  ).rejects.toThrow(/factors/);
  await expect(
    parse(xml.replace(/<m:pbmetallic name="Smooth metal"[^>]*\/>/, "")),
  ).rejects.toThrow(/indexed/);
  expect(
    (
      await parse(
        xml.replaceAll('displaypropertiesid="9"', 'displaypropertiesid="12"'),
      )
    ).properties[0].metallicDisplay,
  ).toBeUndefined();
});

const production =
  "http://schemas.microsoft.com/3dmanufacturing/production/2015/06";
const productionAttrs =
  'unit="meter" xmlns:p="' + production + '" requiredextensions="p"';
const childPath = "/3D/parts/body.model";
const childTarget = 'p:path="' + childPath + '"';
const childRelation = rels.replace("/3D/a.model", "parts/body.model");
function assembly(root: string, child: string, relationship = childRelation) {
  return zip([
    ...entries(root),
    ["3D/_rels/a.model.rels", relationship],
    ["3D/parts/body.model", child],
  ]);
}
it("scopes colliding object and material IDs across production parts and ignores the child build", async () => {
  const bases = (color: string) =>
    '<basematerials id="2"><base name="paint" displaycolor="' +
    color +
    '"/></basematerials>';
  const leaf = object.replace('name="t"', 'name="t" pid="2" pindex="0"');
  const root = model(
    bases("#FF0000") +
      leaf +
      '<object id="3"><components><component objectid="1" ' +
      childTarget +
      ' transform="1 0 0 0 1 0 0 0 1 2 0 0"/></components></object>',
    '<item objectid="1"/><item objectid="3"/><item objectid="1" ' +
      childTarget +
      "/>",
    productionAttrs,
  );
  const child = model(
    bases("#0000FF") + leaf,
    '<item objectid="999"/>',
    'unit="centimeter"',
  );
  const asset = await load(assembly(root, child));
  const [local, remote] = asset.objects.filter((o) => o.geometry);
  expect(remote.source).toEqual({ part: "3D/parts/body.model", id: 1 });
  expect(asset.instances.map((i) => i.objectId)).toEqual([
    local.id,
    remote.id,
    remote.id,
  ]);
  expect(asset.instances[1].transform[12]).toBe(2);
  expect(local.geometry!.positions[3]).toBe(1);
  expect(remote.geometry!.positions[3]).toBeCloseTo(0.01);
  expect(local.geometry!.colors!.slice(0, 4)).toEqual(
    Float32Array.of(1, 0, 0, 1),
  );
  expect(remote.geometry!.colors!.slice(0, 4)).toEqual(
    Float32Array.of(0, 0, 1, 1),
  );
});
it("requires an internal model relationship and rejects references escaping a production part", async () => {
  const root = model(
    "",
    '<item objectid="1" ' + childTarget + "/>",
    productionAttrs,
  );
  const child = model();
  for (const path of [
    "relative.model",
    "//remote/model",
    "/../escape",
    "/3D/a.model",
    "https://example.net/part.model",
  ])
    await expect(
      load(assembly(root.replace(childPath, path), child)),
    ).rejects.toThrow();
  for (const rel of [
    childRelation.replace("parts/body.model", "other.model"),
    childRelation.replace("Target=", 'TargetMode="External" Target='),
  ])
    await expect(load(assembly(root, child, rel))).rejects.toThrow(
      /relationship/,
    );
  const nested = model(
    '<object id="1"><components><component objectid="1" ' +
      childTarget +
      "/></components></object>",
    "",
    productionAttrs,
  );
  await expect(load(assembly(root, nested))).rejects.toThrow(/path/);
  await expect(
    load(assembly(root.replace('objectid="1"', 'objectid="7"'), child)),
  ).rejects.toThrow(/object/);
});

it("resolves child texture bytes relative to their own model part", async () => {
  const image =
    '<m:texture2d id="2" path="texture.png" contenttype="image/png"/><m:texture2dgroup id="3" texid="2"><m:tex2coord u="0" v="1"/></m:texture2dgroup>';
  const leaf = object.replace('name="t"', 'name="t" pid="3" pindex="0"');
  const root = model(
    image + leaf,
    '<item objectid="1"/><item objectid="1" ' + childTarget + "/>",
    productionAttrs,
  );
  const asset = await load(
    zip([
      ...entries(root),
      ["3D/_rels/a.model.rels", childRelation],
      ["3D/parts/body.model", model(image + leaf, "")],
      ["3D/texture.png", Buffer.from([1])],
      ["3D/parts/texture.png", Buffer.from([2])],
    ]),
  );
  for (const [i, ref] of asset.instances.entries()) {
    const mesh = asset.objects.find((o) => o.id === ref.objectId)!.geometry!;
    const table = asset.properties.find(
      (p) => p.id === mesh.ranges[0].propertyId,
    );
    expect(asset.textures.find((t) => t.id === table?.textureId)?.data).toEqual(
      Uint8Array.of(i + 1),
    );
  }
});
