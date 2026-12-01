import { expect, it, vi } from "vitest";
import { createKmzLoader } from "../src/index.js";
import { zip } from "./model-zip.js";
const dae =
  '<COLLADA><library_visual_scenes><visual_scene id="box"><node id="cube"/></visual_scene></library_visual_scenes><scene><instance_visual_scene url="#box"/></scene></COLLADA>';
const kml =
  "<kml><Placemark><description>hello</description><Model><Link><href>models/My%20Box.dae</href></Link><ResourceMap><Alias><sourceHref>C:/old/brick.jpg</sourceHref><targetHref>textures/red.jpg</targetHref></Alias></ResourceMap></Model></Placemark><Placemark><Model><Link><href>unused.dae</href></Link></Model></Placemark></kml>";
function load(entries: [string, string][], compressed = false, opts = {}) {
  return createKmzLoader(opts).load(
    new Response(Uint8Array.from(zip(entries, compressed, compressed))),
    "box.kmz",
  );
}
it.each([false, true])(
  "selects the linked DAE and resolves packed resources (compressed %s)",
  async (compressed) => {
    const model = await load(
      [
        ["unused.dae", "invalid"],
        ["models/My Box.dae", dae],
        ["doc.kml", kml],
        ["textures/red.jpg", "red"],
        ["models/blue.jpg", "blue"],
      ],
      compressed,
    );
    expect(model.modelPath).toBe("models/My Box.dae");
    expect(model.scene.nodes[0].id).toBe("cube");
    expect(await model.readResource("C:/old/brick.jpg")).toEqual(
      new TextEncoder().encode("red"),
    );
    expect(await model.readResource("blue.jpg")).toBe(
      await model.readResource("./blue.jpg"),
    );
    await expect(model.readResource("missing")).rejects.toThrow(/Missing/);
  },
);
it("uses a DAE fallback and rejects incomplete manifests, invalid URIs and exhausted budgets", async () => {
  expect((await load([["A.DAE", dae]])).scene.scene).toBe("box");
  for (const s of [
    "<svg/>",
    "<kml/>",
    kml.replace("models/My%20Box", "../../bad"),
    kml.replace("%20", "%xx"),
    kml.replace("textures/red.jpg", ""),
  ])
    await expect(load([["doc.kml", s]])).rejects.toThrow();
  await expect(load([["a", ""]])).rejects.toThrow(/Missing/);
  await expect(
    load([["a.dae", dae]], false, { maximumBytes: 16 }),
  ).rejects.toThrow();
  await expect(
    load([["a.dae", dae]], false, { maximumDecodedBytes: 32 }),
  ).rejects.toThrow();
});
it("resolves a named KML manifest and its aliases from its containing directory", async () => {
  const entries: [string, string][] = [
    ["unused.dae", "invalid"],
    ["site/Building.KML", kml],
    ["site/models/My Box.dae", dae],
    ["site/textures/red.jpg", "paint"],
  ];
  const model = await load(entries);
  expect(model.modelPath).toBe("site/models/My Box.dae");
  expect(await model.readResource("C:/old/brick.jpg")).toEqual(
    new TextEncoder().encode("paint"),
  );
  const root = await load([
    ...entries,
    ["doc.kml", kml.replace("models/My%20Box", "root")],
    ["root.dae", dae],
  ]);
  expect(root.modelPath).toBe("root.dae");
});

it("keeps lazy resources readable after the caller transfers its archive and rejects over-limit bytes", async () => {
  const bytes = Uint8Array.from(
    zip([
      ["model.dae", dae],
      ["map.png", "pixels"],
    ]),
  );
  vi.stubGlobal("Response", undefined);
  try {
    const pending = createKmzLoader().parse(bytes.buffer);
    structuredClone(bytes.buffer, { transfer: [bytes.buffer] });
    const asset = await pending;
    expect(asset.scene.scene).toBe("box");
    expect(await asset.readResource("map.png")).toEqual(
      new TextEncoder().encode("pixels"),
    );
  } finally {
    vi.unstubAllGlobals();
  }
  await expect(
    createKmzLoader({ maximumBytes: 1 }).parse(new ArrayBuffer(2)),
  ).rejects.toThrow(/input limit/);
});
