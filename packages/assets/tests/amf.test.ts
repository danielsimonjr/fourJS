import { expect, it } from "vitest";
import { createAmfLoader, type AmfLoaderOptions } from "../src/index.js";
import { zip } from "./model-zip.js";

const name = (s: string) => '<metadata type="name">' + s + "</metadata>";
const color = (r: number, a = 1) =>
  "<color><r>" + r + "</r><g>0.25</g><b>1</b><a>" + a + "</a></color>";
const normal = "<normal><nx>0</nx><ny>0</ny><nz>1</nz></normal>";
const triangle = "<triangle><v1>0</v1><v2>1</v2><v3>2</v3></triangle>";
const vertices = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
]
  .map(
    ([x, y, z]) =>
      "<vertex><coordinates><x>" +
      x +
      "</x><y>" +
      y +
      "</y><z>" +
      z +
      "</z></coordinates>" +
      normal +
      "</vertex>",
  )
  .join("");
const obj =
  '<object id="1">' +
  name("Obj") +
  "<mesh><vertices>" +
  vertices +
  '</vertices><volume materialid="7">' +
  name("Shell") +
  triangle +
  "</volume></mesh></object>";
const mat =
  '<material id="7">' + name("Paint") + color(0.5, 0.75) + "</material>";
const xml = '<amf unit="inch">' + name("Tom &amp; Lee") + obj + mat + "</amf>";
const load = (data: string | Buffer, options?: AmfLoaderOptions) =>
  createAmfLoader(options).load(
    new Response(
      typeof data === "string" ? data : Uint8Array.from(data).buffer,
    ),
    "test.amf",
  );

it.each([false, true])(
  "loads named AMF surfaces from ZIP with deflate %s",
  async (compressed) => {
    const model = await load(zip([["part/FILE.AMF", xml]], compressed, true));
    expect(model.name).toBe("Tom & Lee");
    expect(model.materials[0].name).toBe("Paint");
    expect(model.objects[0].name).toBe("Obj");
    const [volume] = model.objects[0].volumes;
    expect(volume.name).toBe("Shell");
    expect([...volume.indices]).toEqual([0, 1, 2]);
    expect(volume.positions[3]).toBeCloseTo(0.0254);
    expect([...volume.normals!]).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    expect(volume.color).toEqual([0.5, 0.25, 1, 0.75]);
  },
);
it("splits shared vertices at painted face boundaries and honors vertex/volume color", async () => {
  const model = await load(
    xml
      .replace("</vertex>", color(0.2) + "</vertex>")
      .replace(
        triangle,
        color(0.1) +
          triangle +
          triangle.replace("</triangle>", color(0.8) + "</triangle>") +
          triangle,
      ),
  );
  const [v] = model.objects[0].volumes;
  expect([...v.indices]).toEqual([0, 1, 2, 3, 4, 5, 0, 1, 2]);
  expect(v.normals?.length).toBe(18);
  expect(v.colors?.[0]).toBeCloseTo(0.2);
  expect(v.colors?.[4]).toBeCloseTo(0.1);
  expect(v.colors?.[12]).toBeCloseTo(0.8);
});
it("retains the upstream missing-material fallback, object tint and implicit millimetres", async () => {
  const parsed = await load("<amf>" + obj.replaceAll(normal, "") + "</amf>");
  const [v] = parsed.objects[0].volumes;
  expect(parsed.metersPerUnit).toBe(0.001);
  expect(v.materialId).toBe(7);
  expect(v.color[0]).toBeCloseTo(0.40197778);
  expect(v.normals).toBeUndefined();
  expect(
    (
      await load(
        "<amf>" + obj.replace("<mesh>", color(0.7) + "<mesh>") + "</amf>",
      )
    ).objects[0].volumes[0].color[0],
  ).toBe(0.7);
});
it("rejects malformed geometry, unsupported features and unbounded data", async () => {
  for (const bad of [
    xml.replace("inch", "mile"),
    xml.replace("<v1>0", "<v1>-1"),
    xml.replace("<v3>2", "<v3>3"),
    xml.replace("<x>0", "<x>NaN"),
    xml.replace(normal, ""),
    xml.replace("<ny>0</ny>", ""),
    xml.replace("<x>0</x>", ""),
    xml.replace("<v1>0</v1>", ""),
    xml.replace("<b>1", "<b>2"),
    xml.replace(triangle, ""),
    xml.replace(obj, obj + obj),
    xml.replace(mat, mat + mat),
    xml.replace("<mesh>", "<constellation/><mesh>"),
    xml.replace(obj, ""),
    xml.replace("<amf", "<!DOCTYPE amf><amf"),
    xml.replace("Tom &amp; Lee", "x".repeat(8200)),
    xml.replace("Obj", "&unknown;"),
    "<svg/>",
    '<amf><object id="1"/></amf>',
  ])
    await expect(load(bad)).rejects.toThrow();
  await expect(load(xml, { maximumBytes: 8 })).rejects.toThrow();
  await expect(
    load(xml, { maximumDecodedBytes: xml.length * 2 + 5 }),
  ).rejects.toThrow();
  await expect(load(zip([["a.txt", xml]]))).rejects.toThrow();
  await expect(
    load(
      zip([
        ["a.amf", xml],
        ["b.amf", xml],
      ]),
    ),
  ).rejects.toThrow();
});

it("rejects misplaced scalar and color channels and finite coordinates outside float32 range", async () => {
  for (const invalid of [
    xml.replace(/<object id="[^"]*"/, "<object"),
    xml.replace(/<material id="[^"]*"/, '<material id="4294967296"'),
    xml.replace("<mesh>", "<mesh><material><color><r>1</r></color></material>"),
    xml.replace("<mesh>", "<mesh><object><vertex><color/></vertex></object>"),
    xml.replace("<mesh>", "<mesh><coordinates><x>2</x></coordinates>"),
    xml.replace("<x>0", "<x>1e300"),
    xml.replace("<mesh>", "<mesh><color><r>1</r></color>"),
    xml.replace("<mesh>", "<mesh><x>12</x>"),
    xml.replace("<mesh>", "<mesh><normal><nx>1</nx></normal>"),
    xml.replace("<mesh>", "<mesh><triangle><v1>0</v1></triangle>"),
    xml.replace(
      "<mesh>",
      "<mesh><vertices><vertex><coordinates><a>1</a></coordinates></vertex></vertices>",
    ),
  ])
    await expect(load(invalid)).rejects.toThrow();
});

it("preserves literal CDATA and joins adjacent AMF metadata text", async () => {
  const model = await load(
    xml.replace("Tom &amp; Lee", "A &amp; <![CDATA[<B> &amp;]]> C"),
  );
  expect(model.name).toBe("A & <B> &amp; C");
  for (const invalid of [
    "<![CDATA[]]>" + xml,
    xml + "<![CDATA[x]]>",
    xml.replace("Obj", "<![CDATA[x"),
  ])
    await expect(load(invalid)).rejects.toThrow(/CDATA/);
});
