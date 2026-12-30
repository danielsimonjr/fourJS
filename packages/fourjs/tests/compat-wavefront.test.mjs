import { afterEach, expect, it, vi } from "vitest";
import { liveGeometryCount } from "@fourjs/geometry";
import { liveMaterialCount } from "@fourjs/materials";
import { OBJLoader } from "../src/compat/addons/loaders/OBJLoader.js";
import { MTLLoader } from "../src/compat/addons/loaders/MTLLoader.js";
import { OBJExporter } from "../src/compat/addons/exporters/OBJExporter.js";
import { DataTexture } from "../src/compat/texture.js";

const obj = `mtllib paint.mtl
o Panel
g face outer
v 0 0 0 1 0 0
v 1 0 0 0 1 0
v 0 1 0 0 0 1
vt 0 0
vt 1 0
vt 0 1
s off
usemtl Red
f -3/1 -2/2 -1/3
l 1 2 3
p 3`;
const mtl = `newmtl Red
Kd 0.5 0 0
Ke 0 0.2 0
Ns 30
Tr 0.25
map_Kd -s 2 1 1 paint.png
newmtl Blue
Kd 0 0 1`;
function release(group) {
  for (const child of group.children) {
    child.material.dispose();
    child.geometry.dispose();
    child.dispose();
  }
}
afterEach(() => vi.unstubAllGlobals());

it("disposes a parsed group that loses the race with cancellation", async () => {
  const counts = () => [liveGeometryCount(), liveMaterialCount()];
  const before = counts();
  const reader = new OBJLoader();
  vi.spyOn(reader, "fetchAndParse").mockImplementationOnce(async () => {
    const model = reader.parse(obj);
    reader.abort();
    return model;
  });
  await expect(reader.loadAsync("late.obj")).rejects.toThrow(/abort/i);
  expect(counts()).toEqual(before);
});

it("shares loaded materials by name, keeps mesh edits local and imports mixed primitives", () => {
  const map = new DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
  const resolveMap = vi.fn(() => map);
  const library = new MTLLoader()
    .setMaterialOptions({ resolveMap })
    .parse(mtl, "local/");
  expect(resolveMap).not.toHaveBeenCalled();
  expect(library.getIndex("Blue")).toBe(1);
  library.preload();
  const [red, blue] = library.getAsArray();
  expect(library.create("Red")).toBe(red);
  expect(resolveMap).toHaveBeenCalledWith(
    "local/paint.png",
    expect.objectContaining({ scale: [2, 1, 1] }),
  );
  expect(blue.color.getHex()).toBe(255);
  expect(red.color.r).toBeCloseTo(0.214, 3);
  expect(red.emissive.g).toBeCloseTo(0.0331, 3);
  expect(red.opacity).toBeCloseTo(0.75);
  expect(red.transparent).toBe(true);
  expect(red.roughness).toBe(0.25);
  const group = new OBJLoader().setMaterials(library).parse(obj);
  expect(group.materialLibraries).toEqual(["paint.mtl"]);
  const [mesh, line, point] = group.children;
  expect(mesh.name).toBe("Panel");
  expect(mesh.userData.groups).toEqual(["face", "outer"]);
  expect(mesh.material).not.toBe(red);
  expect(mesh.material.map).toBe(map);
  expect(mesh.material.flatShading).toBe(true);
  expect(mesh.material.vertexColors).toBe(true);
  expect(mesh.geometry.attributes.color.itemSize).toBe(3);
  expect(mesh.geometry.attributes.uv.getX(1)).toBe(1);
  expect(line.isLineSegments).toBe(true);
  expect(line.geometry.attributes.position.count).toBe(4);
  expect(point.isPoints).toBe(true);
  expect(point.geometry.attributes.position.count).toBe(1);
  expect(point.material.color.getHex()).toBe(red.color.getHex());
  library.dispose();
  expect(mesh.material.native.disposed).toBe(false);
  const result = new OBJLoader().parse(new OBJExporter().parse(group));
  expect(result.children.map((n) => n.type)).toEqual([
    "Mesh",
    "LineSegments",
    "Points",
  ]);
  release(group);
  release(result);
  map.dispose();
});

it("balances async transfers without fetching library or texture references implicitly", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(mtl))
    .mockResolvedValueOnce(new Response(obj));
  vi.stubGlobal("fetch", fetch);
  const library = await new MTLLoader()
    .setPath("models/")
    .loadAsync("paint.mtl");
  expect(library.baseUrl).toBe("models/");
  const progress = vi.fn();
  const group = await new OBJLoader()
    .setMaterials(library)
    .loadAsync("panel.obj", progress);
  expect(progress).toHaveBeenCalled();
  expect(group.children[0].material.color.getHex()).toBe(0x800000);
  expect(fetch.mock.calls.map((call) => call[0])).toEqual([
    "models/paint.mtl",
    "panel.obj",
  ]);
  release(group);
  library.dispose();
});

it("handles reserved material names, conversion options and bad inputs", () => {
  const loader = new MTLLoader()
    .setResourcePath("override/")
    .setMaterialOptions({ normalizeRGB: true, invertTrProperty: true });
  const library = loader.parse(
    "newmtl __proto__\nKd 0 255 0\nTr .4",
    "ignored/",
  );
  expect(library.baseUrl).toBe("override/");
  const green = library.create("__proto__");
  expect(green.color.getHex()).toBe(0x00ff00);
  expect(green.opacity).toBeCloseTo(0.4);
  expect(library.create("constructor").color.getHex()).toBe(0xffffff);
  library.dispose();
  expect(() =>
    loader.setMaterialOptions({ maximumBytes: 1 }).parse(mtl),
  ).toThrow();
  expect(() => new OBJLoader().parse("f 0 1 2")).toThrow();
  const ranges =
    "v 1 0 0\n" +
    Array.from({ length: 10001 }, (_, i) => "o " + i + "\np 1").join("\n");
  expect(() => new OBJLoader().parse(ranges)).toThrow(/ranges/);
  const materials = Array.from(
    { length: 10001 },
    (_, i) => "newmtl m" + i,
  ).join("\n");
  expect(() => new MTLLoader().parse(materials)).toThrow(/materials/);
});

it("releases partially constructed geometry when a supplied map resolver throws", () => {
  const library = new MTLLoader()
    .setMaterialOptions({
      resolveMap() {
        throw new Error("missing map");
      },
    })
    .parse(mtl);
  const counts = () => [liveGeometryCount(), liveMaterialCount()];
  const before = counts();
  expect(() => new OBJLoader().setMaterials(library).parse(obj)).toThrow(
    "missing map",
  );
  expect(counts()).toEqual(before);
  library.dispose();
});
