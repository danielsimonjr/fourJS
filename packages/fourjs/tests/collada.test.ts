import { zip } from "../../assets/tests/model-zip.js";
import { expect, it } from "vitest";
import { createColladaSceneLoader } from "@fourjs/assets";
import { resolveWorldTransforms, Group } from "@fourjs/scene";
import {
  createKmzSceneLoader,
  createNativeColladaLoader,
  instantiateTexturedCollada,
  instantiateCollada,
} from "../src/index.js";
const pos =
  '<source id="p"><float_array id="a" count="9">0 0 0 1 0 0 0 1 0</float_array><technique_common><accessor source="#a" count="3" stride="3"><param name="X"/><param name="Y"/><param name="Z"/></accessor></technique_common></source>';
const geometry =
  '<library_geometries><geometry id="g"><mesh>' +
  pos +
  '<vertices id="v"><input semantic="POSITION" source="#p"/></vertices><triangles count="1" material="slot"><input semantic="VERTEX" source="#v" offset="0"/><input semantic="COLOR" source="#p" offset="0"/><input semantic="TEXCOORD" source="#p" offset="0" set="1"/><p>0 1 2</p></triangles></mesh></geometry></library_geometries>';
const material =
  '<library_images><image id="im"><init_from>x.png</init_from></image></library_images><library_effects><effect id="fx"><profile_COMMON><technique><phong><diffuse><texture texture="im" texcoord="uv"/></diffuse><transparent opaque="A_ONE"><color>1 1 1 0.5</color></transparent><shininess><float>30</float></shininess></phong></technique></profile_COMMON></effect></library_effects><library_materials><material id="m"><instance_effect url="#fx"/></material></library_materials>';
const instance =
  '<instance_geometry url="#g"><bind_material><technique_common><instance_material symbol="slot" target="#m"><bind_vertex_input semantic="uv" input_semantic="TEXCOORD" input_set="1"/></instance_material></technique_common></bind_material></instance_geometry>';
const xml =
  '<COLLADA><asset><unit meter="0.01"/><up_axis>Z_UP</up_axis></asset>' +
  geometry +
  material +
  '<library_nodes><node id="part"><translate>0 0 5</translate>' +
  instance +
  '</node></library_nodes><library_visual_scenes><visual_scene id="s"><node><instance_node url="#part"/><instance_node url="#part"/></node></visual_scene></library_visual_scenes><scene><instance_visual_scene url="#s"/></scene></COLLADA>';
it("instantiates shared native meshes with material-selected UVs, authored axes and units", async () => {
  const asset = await createColladaSceneLoader().load(
      new Response(xml),
      "test.dae",
    ),
    inst = instantiateCollada(asset);
  const [a, b] = inst.meshes;
  expect(a.geometry).toBe(b.geometry);
  expect(a.material).toBe(b.material);
  expect([...a.geometry.uvs!]).toEqual([0, 0, 1, 0, 0, 1]);
  expect([...a.geometry.normals!]).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  expect(a.geometry.colors![3]).toBe(1);
  expect(a.material.transparent).toBe(true);
  resolveWorldTransforms(inst.scene);
  expect(a.transform.worldMatrix.elements[13]).toBeCloseTo(0.05);
  asset.nodes[0].children[0].matrix[14] = 10;
  inst.syncTransforms();
  resolveWorldTransforms(inst.scene);
  expect(a.transform.worldMatrix.elements[13]).toBeCloseTo(0.1);
  expect(b.transform.worldMatrix.elements[13]).toBeCloseTo(0.05);
  const parent = new Group();
  parent.add(inst.scene);
  inst.dispose();
  expect(inst.scene.parent).toBeNull();
  expect(a.geometry.disposed).toBe(true);
});
it("maps constant color, luminance transparency, line lists and fallback material", async () => {
  const load = (s: string) =>
    createColladaSceneLoader().load(new Response(s), "test.dae");
  const constant = xml
    .replaceAll("phong", "constant")
    .replace(
      '<diffuse><texture texture="im" texcoord="uv"/></diffuse>',
      "<emission><color>0.4 0.2 0.1 1</color></emission>",
    )
    .replace("A_ONE", "RGB_ZERO")
    .replace("1 1 1 0.5", "0.5 0.5 0.5 1")
    .replace("Z_UP", "X_UP")
    .replace('<triangles count="1"', '<lines count="1"')
    .replace("0 1 2</p></triangles>", "1 2</p></lines>");
  const a = instantiateCollada(await load(constant));
  expect(a.meshes[0].material.unlit).toBe(true);
  expect(a.meshes[0].material.transparent).toBe(true);
  expect(a.meshes[0].geometry.mode).toBe("lines");
  a.dispose();
  const asset = await load(
    xml
      .replace(material, "")
      .replaceAll('target="#m"', 'target="#unknown"')
      .replace("Z_UP", "Y_UP"),
  );
  const d = asset.draws[0];
  d.attributes.delete("COLOR_0");
  d.attributes.set("NORMAL", {
    width: 3,
    array: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1),
  });
  const uvs = Float32Array.of(0, 0, 1, 0, 0, 1);
  d.attributes.set("TEXCOORD_0", { width: 2, array: uvs });
  const b = instantiateCollada(asset);
  expect(b.meshes[0].geometry.uvs).toEqual(uvs);
  expect(b.meshes[0].material.transparent).toBe(false);
  b.dispose();
  d.attributes.set("COLOR_0", {
    width: 4,
    array: new Float32Array(12).fill(1),
  });
  d.attributes.delete("POSITION");
  expect(() => instantiateCollada(asset)).toThrow(/position/);
});
it("keeps separate geometries for different material UV bindings and honors scalar transparency", async () => {
  const asset = await createColladaSceneLoader().load(
    new Response(
      xml.replace(
        "<shininess>",
        "<transparency><float>0.5</float></transparency><shininess>",
      ),
    ),
    "t",
  );
  const g = asset.nodes[0].children[1].geometries[0];
  asset.nodes[0].children[1].geometries = [
    { ...g, textureCoordinates: new Map() },
  ];
  const inst = instantiateCollada(asset);
  expect(inst.meshes[0].geometry).not.toBe(inst.meshes[1].geometry);
  expect(inst.meshes[1].geometry.uvs).toBeUndefined();
  inst.dispose();
});
it("loads textured KMZ and standalone DAE scenes with matching image ownership", async () => {
  const body = () =>
    new Response(
      Uint8Array.from(
        zip(
          [
            ["models/m.dae", xml],
            ["models/x.png", Buffer.from([1, 2, 3, 4])],
          ],
          true,
          true,
        ),
      ),
    );
  let calls = 0;
  const images = {
    decode(buffer: ArrayBuffer) {
      calls++;
      return { width: 1, height: 1, data: new Uint8Array(buffer) };
    },
  };
  const archive = await createKmzSceneLoader({ images }).load(
    body(),
    "model.kmz",
  );
  expect(calls).toBe(1);
  const packed = await createKmzSceneLoader({ images }).parse(
    await body().arrayBuffer(),
  );
  expect(packed.meshes[0].material.map?.data).toEqual(
    archive.meshes[0].material.map?.data,
  );
  packed.dispose();
  const map = archive.meshes[0].material.map!;
  expect(map.data).toEqual(Uint8Array.of(1, 2, 3, 4));
  expect(map.colorSpace).toBe("srgb");
  expect(map.wrapS).toBe("repeat");
  expect(archive.meshes[1].material.map).toBe(map);
  archive.dispose();
  expect(map.data?.length ?? 0).toBeLessThanOrEqual(4);
  const requests: string[][] = [];
  const documentLoader = createNativeColladaLoader({
    images: {
      ...images,
      readImage: (uri, url) => {
        requests.push([uri, url]);
        return Promise.resolve(Uint8Array.of(5, 6, 7, 8));
      },
    },
  });
  const raw = await documentLoader.load(new Response(xml), "dir/model.dae");
  expect(raw.meshes[0].material.map?.data).toEqual(Uint8Array.of(5, 6, 7, 8));
  expect(requests).toEqual([["x.png", "dir/model.dae"]]);
  const parsed = await documentLoader.parse(xml, "memory/model.dae");
  expect(parsed.meshes[0].material.map?.data).toEqual(
    raw.meshes[0].material.map?.data,
  );
  expect(requests.at(-1)).toEqual(["x.png", "memory/model.dae"]);
  parsed.dispose();
  raw.dispose();
  for (const scene of [
    await createNativeColladaLoader().load(new Response(xml), "dir/model.dae"),
    await createNativeColladaLoader().parse(xml),
    await createKmzSceneLoader().load(body(), "model.kmz"),
  ]) {
    expect(scene.meshes[0].material.map).toBeNull();
    scene.dispose();
  }
  await expect(
    createKmzSceneLoader({
      images: {
        decode() {
          throw new Error("decode error");
        },
      },
    }).load(body(), "model.kmz"),
  ).rejects.toThrow();
});
it("shares decoded pixels across sampler variants and respects their independent settings", async () => {
  const asset = await createColladaSceneLoader().load(
    new Response(xml),
    "t.dae",
  );
  const m = asset.materials.get("m")!,
    base = m.channels.get("diffuse")!;
  if (typeof base !== "object" || !("uri" in base))
    throw new Error("Expected texture");
  const materials = new Map(asset.materials);
  for (const [id, wrapS, wrapT, magFilter, minFilter] of [
    ["m", "MIRROR", "CLAMP", "NEAREST", "LINEAR_MIPMAP_LINEAR"],
    ["other", "WRAP", "MIRRORED_REPEAT", "LINEAR", "LINEAR"],
  ]) {
    const channels = new Map(m.channels);
    channels.set("diffuse", { ...base, wrapS, wrapT, magFilter, minFilter });
    materials.set(id, { ...m, id, channels });
  }
  const node = asset.nodes[0].children[1],
    i = node.geometries[0];
  node.geometries = [{ ...i, materials: new Map([["slot", "other"]]) }];
  asset.draws[0].attributes.delete("TEXCOORD_1");
  let calls = 0;
  const scene = await instantiateTexturedCollada(
    { ...asset, materials },
    {
      readImage: () => Promise.resolve(Uint8Array.of(42)),
      decode() {
        calls++;
        return { width: 1, height: 1, data: Uint8Array.of(4, 3, 2, 1) };
      },
    },
  );
  const [a, b] = scene.meshes.map((mesh) => mesh.material.map!);
  expect(calls).toBe(1);
  expect(scene.meshes[0].geometry.uvs).toEqual(new Float32Array(6));
  expect(a).not.toBe(b);
  expect(a.data).toBe(b.data);
  expect([a.wrapS, a.wrapT, a.filter, a.minFilter]).toEqual([
    "mirrored-repeat",
    "clamp-to-edge",
    "nearest",
    "linear-mipmap-linear",
  ]);
  expect([b.wrapS, b.wrapT, b.filter]).toEqual([
    "repeat",
    "mirrored-repeat",
    "linear",
  ]);
  scene.dispose();
});

it("deforms independent morph instances and retains their authored material symbols", async () => {
  const target =
    '<geometry id="target"><mesh>' +
    pos.replace("0 0 0 1 0 0 0 1 0", "0 0 1 1 0 1 0 1 1") +
    '<vertices id="v"><input semantic="POSITION" source="#p"/></vertices></mesh></geometry>';
  const controller =
    '<library_controllers><controller id="bend"><morph source="#g"><source id="ids"><IDREF_array id="names" count="1">target</IDREF_array><technique_common><accessor source="#names" count="1"><param name="MORPH_TARGET"/></accessor></technique_common></source><source id="w"><float_array id="ws" count="1">0.25</float_array><technique_common><accessor source="#ws" count="1"><param name="MORPH_WEIGHT"/></accessor></technique_common></source><targets><input semantic="MORPH_TARGET" source="#ids"/><input semantic="MORPH_WEIGHT" source="#w"/></targets></morph></controller></library_controllers>';
  const asset = await createColladaSceneLoader().load(
    new Response(
      xml
        .replace(
          "</library_geometries>",
          target + "</library_geometries>" + controller,
        )
        .replace(
          '<instance_geometry url="#g">',
          '<instance_controller url="#bend">',
        )
        .replace("</instance_geometry>", "</instance_controller>"),
    ),
    "bend.dae",
  );
  const inst = instantiateCollada(asset),
    [a, b] = inst.meshes;
  expect(inst.morphs).toHaveLength(2);
  expect(a.geometry).not.toBe(b.geometry);
  expect(a.material).toBe(b.material);
  expect(a.geometry.positions[2]).toBe(0.25);
  expect(a.geometry.uvs).toEqual(Float32Array.of(0, 0, 1, 0, 0, 1));
  inst.morphs[0].setWeights([0.75]);
  expect(a.geometry.positions[2]).toBe(0.75);
  expect(b.geometry.positions[2]).toBe(0.25);
  expect(asset.draws[0].attributes.get("POSITION")!.array[2]).toBe(0);
  expect(() => inst.morphs[0].setWeights([])).toThrow();
  expect(() => inst.morphs[0].setWeights([Number.MAX_VALUE])).toThrow(
    /overflow/,
  );
  expect(a.geometry.positions[2]).toBe(0.75);
  inst.dispose();
  expect(a.geometry.disposed).toBe(true);
  expect(b.geometry.disposed).toBe(true);
});
