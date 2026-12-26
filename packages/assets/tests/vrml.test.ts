import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createVrmlLoader } from "../src/index.js";
const header = "#VRML V2.0 utf8\n";
const source = readFileSync(
  new URL("./fixtures/vrml/shared-shapes.wrl", import.meta.url),
  "utf8",
);
const load = (
  text: string,
  options: Parameters<typeof createVrmlLoader>[0] = {},
) => createVrmlLoader(options).load(new Response(text), "scene.wrl");
const face =
  "Shape { geometry IndexedFaceSet { coord Coordinate { point [0 0 0,1 0 0,1 1 0,0 1 0] } coordIndex [0 1 2 -1,0 2 3] } }";
it("loads nested DEF/USE faces and emissive indexed polylines from a VRML97 scene", async () => {
  const root = (await load(source)).nodes[0];
  const [a, b, l] = root.children;
  expect(a.children[0].geometry).toBe(b.children[0].geometry);
  expect(a.children[0].appearance).toBe(b.children[0].appearance);
  expect(a.children[0].name).toBe("Tile");
  expect(a.transform!.translation).toEqual([-0.6, -0.3, 0]);
  expect(b.transform!.scale).toEqual([0.65, 0.8, 1]);
  expect(
    [...a.children[0].geometry!.normals!].filter((_, i) => i % 3 === 2),
  ).toEqual([1, 1, 1, 1, 1, 1]);
  expect(l.geometry!.positions.length).toBe(12);
  expect(l.geometry!.mode).toBe("lines");
  expect(l.appearance!.emissive).toEqual([0, 1, 0]);
});
it("associates independent attribute indices and face colors with triangulated corners, including reversed winding", async () => {
  const attrs =
    " ccw FALSE solid FALSE colorPerVertex FALSE color Color {color [1 0 0,0 1 0]} colorIndex [1 0] normal Normal {vector [1 0 0,0 0 1]} normalIndex [0 1 1 -1,1 1 0] texCoord TextureCoordinate {point [0 0,1 0,1 1,0 1]} texCoordIndex [0 1 2 -1,0 2 3] ";
  const g = (
    await load(header + face.replace(" coordIndex", attrs + "coordIndex"))
  ).nodes[0].geometry!;
  expect(g.solid).toBe(false);
  expect([...g.positions.slice(0, 9)]).toEqual([0, 0, 0, 1, 1, 0, 1, 0, 0]);
  expect([...g.colors!.slice(0, 4)]).toEqual([0, 1, 0, 1]);
  expect([...g.colors!.slice(-4)]).toEqual([1, 0, 0, 1]);
  expect([...g.normals!.slice(0, 6)]).toEqual([1, 0, 0, 0, 0, 1]);
  expect([...g.uvs!.slice(0, 6)]).toEqual([0, 0, 1, 1, 1, 0]);
  const flat = (
    await load(
      header +
        face.replace(
          " coordIndex",
          " normalPerVertex FALSE normal Normal {vector [1 0 0,0 0 1]} coordIndex",
        ),
    )
  ).nodes[0].geometry!;
  expect([...flat.normals!.slice(-3)]).toEqual([0, 0, 1]);
});
it("smooths indexed shared corners and preserves creases and concave outlines", async () => {
  const geo = face
    .replace("0 1 0]", "0 1 1]")
    .replace(" coordIndex", " creaseAngle 3.14 coordIndex");
  const g = (await load(header + geo)).nodes[0].geometry!;
  expect(g.normals![0]).toBeGreaterThan(0);
  expect(g.normals![2]).toBeGreaterThan(0.8);
  const concave = face
    .replace("1 1 0,0 1 0", "1 1 0,0.5 0.4 0,0 1 0")
    .replace("0 1 2 -1,0 2 3", "0 1 2 3 4 -1")
    .replace(" coordIndex", " convex FALSE coordIndex");
  expect(
    (await load(header + concave)).nodes[0].geometry!.positions.length,
  ).toBe(27);
});
it("resolves texture URL alternatives, defaults and material units", async () => {
  const a = (
    await load(
      header +
        face.replace(
          "Shape {",
          'Shape {appearance Appearance {textureTransform TextureTransform {center 1 1 rotation 1.57079632679 scale 2 1 translation 3 4} texture ImageTexture {url ["a.png","b.png"] repeatS FALSE} material Material {diffuseColor .5 .5 .5 shininess 1 transparency .25}}',
        ),
    )
  ).nodes[0].appearance!;
  expect(a.urls).toEqual(["a.png", "b.png"]);
  expect(a.repeatS).toBe(false);
  expect(a.textureTransform!.offset[0]).toBeCloseTo(5);
  expect(a.textureTransform!.offset[1]).toBeCloseTo(3);
  expect(a.diffuse[0]).toBeCloseTo(0.21404);
  expect(a.opacity).toBe(0.75);
  expect(
    (
      await load(
        header +
          "Group {children []} Shape {geometry NULL} NavigationInfo {} Viewpoint {}",
      )
    ).nodes.length,
  ).toBe(1);
});
it("rejects malformed syntax, invalid tuples, mismatched independent indices and oversized expansion", async () => {
  for (const text of [
    "not VRML",
    header + "DEF 4 Shape {}",
    header + "Group {children USE absent}",
    header + 'WorldInfo {title "bad}',
    header + "Group {children [",
    header + "Group {foo TRUE foo FALSE}",
    header + "Unknown {}",
    header + "Group {children [1]}",
    header + "Transform {scale 1 2}",
    header + "Group {translation [1e99]}",
    header + "Shape {geometry UnsupportedShape {}}",
    header + "Shape {geometry [1]}",
    header + "Shape {geometry IndexedFaceSet {coord Color {}}}",
    header +
      "Shape {appearance Appearance {texture ImageTexture {url [1]}} geometry IndexedLineSet {}}",
    ...[
      ["0 1 2 -1,0 2 3", "0 1"],
      ["0 1 2 -1,0 2 3", "0 -1"],
      ["0 1 2 -1,0 2 3", "0 -2 2"],
      ["0 1 2 -1,0 2 3", "0 1 99"],
      ["0 1 0]", "0 1]"],
      [" coordIndex", " creaseAngle -1 coordIndex"],
      [" coordIndex", " solid 1 coordIndex"],
      [" coordIndex", " color Color {color [1 2]} coordIndex"],
      [" coordIndex", " color Color {color [2 0 0]} coordIndex"],
      [" coordIndex", " color Color {color [1 0 0]} coordIndex"],
      [
        " coordIndex",
        " color Color {color [1 0 0]} colorIndex [0 0 0 -1] coordIndex",
      ],
      [
        " coordIndex",
        " color Color {color [1 0 0]} colorIndex [0 0 0 0 -1 0 0 0] coordIndex",
      ],
      [
        " coordIndex",
        " colorPerVertex FALSE color Color {color [1 0 0]} colorIndex [0] coordIndex",
      ],
    ].map(([a, b]) => header + face.replace(a, b)),
    header +
      face.replace(
        "geometry IndexedFaceSet",
        "appearance Appearance { material Material { transparency 2 }} geometry IndexedFaceSet",
      ),
  ])
    await expect(load(text)).rejects.toThrow();
  await expect(load(source, { maximumBytes: 20 })).rejects.toThrow();
  const nested = "Group {children ".repeat(130) + "Group {}" + "}".repeat(130);
  await expect(load(header + nested)).rejects.toThrow();
  const dag = ["DEF G0 Group {}"];
  for (let i = 1; i < 16; i++)
    dag.push(
      "DEF G" +
        i +
        " Group {children [USE G" +
        (i - 1) +
        " USE G" +
        (i - 1) +
        "]}",
    );
  await expect(
    load(header + dag.join("\n"), { maximumDecodedBytes: 20000 }),
  ).rejects.toThrow();
});

it("validates inline optics, WorldInfo strings and ordered sky and ground stops", () => {
  const loader = createVrmlLoader();
  for (const body of [
    "WorldInfo { info [1] }",
    'WorldInfo {title ["one", "two"]}',
    "PerspectiveCamera {heightAngle 3.2}",
    "OrthographicCamera {height 0}",
    "PerspectiveCamera {orientation 0 0 0 1}",
    "PerspectiveCamera {focalDistance [2 3]}",
    "Background {skyAngle [0.4]}",
    "Background {skyColor [1 -1 0]}",
    "Background {skyAngle [.5,.3] skyColor [1 0 0, 1 1 0, 0 0 0]}",
    "Background {groundAngle [1.7] groundColor [0 1 0, 0 0 1]}",
  ])
    expect(() => loader.parse(header + body)).toThrow();
  expect(
    loader.parse(
      header +
        'WorldInfo {} Group { children [WorldInfo {title "Inner"}] } Background {}',
    ).worldInfo,
  ).toEqual({});
  expect(() =>
    createVrmlLoader({ maximumDecodedBytes: 4000 }).parse(
      header + "Background {skyColor [1 1 1]}",
    ),
  ).toThrow(/maximumDecodedBytes/);
});

it("keeps static geometry when an authored scene also declares sensors, lights, event routes or Text", () => {
  const loader = createVrmlLoader();
  const source =
    header +
    `
    DEF Clock TimeSensor { cycleInterval 2 }
    DEF Spin OrientationInterpolator { key [0,1] keyValue [0 1 0 0, 0 1 0 3] }
    ROUTE Clock.fraction_changed TO Spin.set_fraction
    Group { children [Fog {} PointLight {} Shape {geometry Text {string ["caption"]}} Shape {geometry Box {}}] }`;
  const asset = loader.parse(source);
  expect(asset.nodes).toHaveLength(1);
  expect(asset.nodes[0].children.map((n) => n.primitive?.kind)).toEqual([
    "Box",
  ]);
  for (const route of [
    "ROUTE Clock TO Spin.fraction",
    "ROUTE Clock.value Spin.fraction",
    "ROUTE Clock.value TO .fraction",
  ])
    expect(() => loader.parse(header + route)).toThrow();
});

it("preserves geometry at VRML field depth 128", async () => {
  const { nodes } = await load(
    header + "Group {children ".repeat(126) + face + "}".repeat(126),
  );
  let node = nodes[0];
  for (let i = 0; i < 126; i++) node = node.children[0];
  expect(node.geometry!.positions.length).toBe(18);
});
