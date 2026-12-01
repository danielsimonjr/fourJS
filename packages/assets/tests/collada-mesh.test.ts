import { expect, it } from "vitest";
import { createColladaMeshLoader } from "../src/index.js";
const source =
  '<source id="pos"><float_array id="data" count="13">9 0 0 0 8 1 0 0 8 0 1 0 8</float_array><technique_common><accessor source="#data" offset="1" stride="4" count="3"><param name="X"/><param name="Y"/><param name="Z"/><param/></accessor></technique_common></source>';
const vertices =
  '<vertices id="v"><input semantic="POSITION" source="#pos"/></vertices>';
const inputs =
  '<input offset="0" semantic="VERTEX" source="#v"/><input offset="2" semantic="COLOR" set="1" source="#pos"/>';
const doc =
  '<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema"><library_geometries><geometry id="mesh"><mesh>' +
  source +
  vertices +
  '<triangles count="1" material="paint">' +
  inputs +
  '<p>0 7 2 1 7 0 2 7 1</p></triangles><lines count="1">' +
  inputs +
  "<p>2 7 1 0 7 2</p></lines></mesh></geometry></library_geometries><extra><geometry/></extra></COLLADA>";
const load = (text: string, maximumDecodedBytes?: number) =>
  createColladaMeshLoader({ maximumDecodedBytes }).load(
    new Response(text),
    "model.dae",
  );
it("expands independent indices with gaps and padded accessors in both draw modes", async () => {
  const [face, line] = await load(doc);
  expect(face.geometry).toBe("mesh");
  expect(face.material).toBe("paint");
  expect(face.mode).toBe("triangles");
  expect(line.mode).toBe("lines");
  expect([...face.attributes.get("POSITION")!.array]).toEqual([
    0, 0, 0, 1, 0, 0, 0, 1, 0,
  ]);
  expect([...face.attributes.get("COLOR_1")!.array]).toEqual([
    0, 1, 0, 0, 0, 0, 1, 0, 0,
  ]);
  expect([...line.attributes.get("POSITION")!.array]).toEqual([
    0, 1, 0, 0, 0, 0,
  ]);
});
it("rejects unresolved references, invalid accessors and malformed draws", async () => {
  for (const [from, to] of [
    ['source="#data"', 'source="#other"'],
    ['source="#pos"', 'source="external"'],
    ['source="#pos"', 'source="#missing"'],
    ['source="#v"', 'source="#missing"'],
    ['stride="4"', 'stride="2"'],
    ["0 7 2", "3 7 2"],
    ["0 7 2", "0 2"],
    ["0 7 2", "-1 7 2"],
    ["9 0", "NaN 0"],
    ['semantic="COLOR"', 'semantic="POSITION"'],
    ['semantic="POSITION"', 'semantic="NORMAL"'],
    ['<param name="X"/>', '<param name="X"/><param/>'],
  ]) {
    await expect(load(doc.replace(from, to))).rejects.toThrow();
  }
  await expect(load(doc, 512)).rejects.toThrow(/maximumDecodedBytes/);
  await expect(load("<other/>")).rejects.toThrow(/COLLADA/);
});

it("reads scoped vertex references and scalar accessor counts in exported robot meshes", async () => {
  const robot = doc
    .replaceAll('source="#v"', 'source="#mesh/v"')
    .replace('stride="4" count="3"', 'stride="4" count="13"');
  expect(await load(robot)).toHaveLength(2);
  await expect(load(robot.replace("0 7 2", "3 7 2"))).rejects.toThrow(/range/);
});

it.each([
  ["tristrips", "<p>0 1 2 0</p><p>2 1 0</p>", 2, [0, 1, 2, 2, 1, 0, 2, 1, 0]],
  ["trifans", "<p>0 1 2 0</p>", 1, [0, 1, 2, 0, 2, 0]],
  ["linestrips", "<p>0 1 2</p><p>2 0</p>", 2, [0, 1, 1, 2, 2, 0]],
  [
    "polylist",
    "<vcount>4 3</vcount><p>0 1 2 0 2 1 0</p>",
    2,
    [0, 1, 0, 1, 2, 0, 2, 1, 0],
  ],
] as const)(
  "expands %s in authored corner order",
  async (tag, content, count, order) => {
    const primitive =
      "<" +
      tag +
      ' count="' +
      count +
      '"><input offset="0" semantic="VERTEX" source="#v"/>' +
      content +
      "</" +
      tag +
      ">";
    const [draw] = await load(
      doc.replace(/<triangles.*?<\/triangles>/, primitive),
    );
    const points = [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
    ];
    expect([...draw.attributes.get("POSITION")!.array]).toEqual(
      order.flatMap((i) => points[i]),
    );
  },
);

it.each(["polygons", "polylist"])(
  "triangulates a concave %s in its authored plane",
  async (tag) => {
    const coords = "0 0 0 0 3 0 0 3 3 0 1 1 0 0 3";
    const positions = source
      .replace(
        /<float_array.*?<\/float_array>/,
        '<float_array id="data" count="15">' + coords + "</float_array>",
      )
      .replace('offset="1" stride="4" count="3"', 'stride="3" count="5"')
      .replace("<param/>", "");
    const face =
      "<" +
      tag +
      ' count="1"><input offset="0" semantic="VERTEX" source="#v"/>' +
      (tag === "polylist" ? "<vcount>5</vcount>" : "") +
      "<p>0 1 2 3 4</p></" +
      tag +
      ">";
    const [draw] = await load(
      doc
        .replace(source, positions)
        .replace(/<triangles.*?<\/triangles>/, face),
    );
    const array = draw.attributes.get("POSITION")!.array;
    expect(array.length).toBe(27);
    let area = 0;
    for (let i = 0; i < array.length; i += 9) {
      const cross =
        (array[i + 4] - array[i + 1]) * (array[i + 8] - array[i + 2]) -
        (array[i + 5] - array[i + 2]) * (array[i + 7] - array[i + 1]);
      expect(cross).toBeGreaterThan(0);
      area += cross / 2;
    }
    expect(area).toBe(6);
  },
);
it.each(["polygons", "polylist"])(
  "uses the interior diagonal of a concave %s quad in either winding",
  async (tag) => {
    const coords = "0 0 0 3 0 0 1 1 0 0 3 0";
    const points = source
      .replace(
        /<float_array.*?<\/float_array>/,
        `<float_array id="data" count="12">${coords}</float_array>`,
      )
      .replace('offset="1" stride="4" count="3"', 'stride="3" count="4"')
      .replace("<param/>", "");
    for (const [indices, sign] of [
      ["0 1 2 3", 1],
      ["0 3 2 1", -1],
    ] as const) {
      const record = `<${tag} count="1"><input semantic="VERTEX" source="#v" offset="0"/>${tag === "polylist" ? "<vcount>4</vcount>" : ""}<p>${indices}</p></${tag}>`;
      const [draw] = await load(
        doc
          .replace(source, points)
          .replace(/<triangles.*?<\/triangles>/, record),
      );
      const p = draw.attributes.get("POSITION")!.array;
      const areas = [];
      for (let i = 0; i < p.length; i += 9)
        areas.push(
          (sign *
            ((p[i + 3] - p[i]) * (p[i + 7] - p[i + 1]) -
              (p[i + 4] - p[i + 1]) * (p[i + 6] - p[i]))) /
            2,
        );
      expect(areas).toEqual([1.5, 1.5]);
    }
  },
);
it("rejects incomplete indexed polygons and strips before emitting draw data", async () => {
  const primitive = (tag: string, body: string, count = 1) =>
    doc.replace(
      /<triangles.*?<\/triangles>/,
      `<${tag} count="${count}"><input offset="0" semantic="VERTEX" source="#v"/>${body}</${tag}>`,
    );
  for (const [xml, error] of [
    [primitive("polygons", "<p>0 1</p>"), /polygon size/],
    [primitive("polylist", "<vcount>3</vcount><p>0 1</p>"), /polygon counts/],
    [
      primitive("polylist", "<vcount>3</vcount><p>0 1 2</p>", 2),
      /polygon counts/,
    ],
    [primitive("trifans", "<p>0 1</p>"), /strip or fan length/],
    [primitive("linestrips", "<p>0</p>"), /strip or fan length/],
    [primitive("tristrips", "<p>0 1 2</p>", 2), /strip or fan count/],
    [primitive("polygons", "<p>0 1 2 0 4</p>"), /out of range/],
    [
      primitive("polygons", "<p>0 1 2 0 1</p>").replace(
        '<param name="Z"/>',
        "<param/>",
      ),
      /3D COLLADA polygon/,
    ],
  ] as const)
    await expect(load(xml)).rejects.toThrow(error);
  await expect(
    createColladaMeshLoader({ maximumBytes: 8 }).load(
      new Response(doc),
      "large.dae",
    ),
  ).rejects.toThrow(/size limit/);
});
it("validates accessor extents and distinguishes absent named inputs from padding", async () => {
  for (const [from, to] of [
    ['offset="1" stride="4"', 'offset="14" stride="4"'],
    ['stride="4"', 'stride="0"'],
    ['count="13"', 'count="12"'],
    [
      '<param name="X"/><param name="Y"/><param name="Z"/>',
      "<param/><param/><param/>",
    ],
  ])
    await expect(load(doc.replace(from, to))).rejects.toThrow(/accessor/);
  await expect(
    load(doc.replace('semantic="COLOR"', 'other="COLOR"')),
  ).rejects.toThrow(/missing COLLADA input semantic/);
});

it("parses decoded XML directly and charges text expansion against the same scene budget", async () => {
  const loader = createColladaMeshLoader({
    decodeText() {
      throw new Error("unexpected decoder");
    },
  });
  expect(loader.parse(doc)).toEqual(await load(doc));
  expect(() => loader.parse("<invalid/>")).toThrow(/COLLADA/);
  const bounded = createColladaMeshLoader({
    maximumDecodedBytes: 64,
    decodeText: () => " ".repeat(80) + "<COLLADA/>",
  });
  expect(() => bounded.parse(" ".repeat(80))).toThrow(/maximumDecodedBytes/);
  await expect(bounded.load(new Response("x"), "input.dae")).rejects.toThrow(
    /maximumDecodedBytes/,
  );
});
