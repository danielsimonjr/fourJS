import { expect, it, vi } from "vitest";
import { liveMaterialCount, NodeMaterial } from "@fourjs/materials";
import { liveTextureCount } from "@fourjs/render";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";

const reference = recorded(
  new URL("./three-material-modes.test.mjs", import.meta.url),
);
const counts = () => [liveMaterialCount(), liveTextureCount()];
const texture = () =>
  new F.DataTexture(Uint8Array.of(255, 128, 128, 255), 1, 1);

it.each([
  "BasicDepthPacking",
  "RGBADepthPacking",
  "RGBDepthPacking",
  "RGDepthPacking",
  "TangentSpaceNormalMap",
  "ObjectSpaceNormalMap",
])("round trips the recorded r187 %s document and its shader mode", (name) => {
  const before = counts();
  const { document, glsl } = reference(name);
  const material = new F.MaterialLoader().parse(document);
  expect(material).toBeInstanceOf(F.Material);
  expect(material.toJSON()).toEqual(document);
  expect(material.native).toBeInstanceOf(NodeMaterial);
  if (material.isMeshDepthMaterial) {
    expect(material).toBeInstanceOf(F.MeshDepthMaterial);
    const { nodes, color } = material.native.graph;
    const dynamic = nodes[color].parts.filter(
      (i) => nodes[i].kind !== "constant",
    );
    expect(dynamic.length).toBe(glsl.packed || 3);
    expect(material.native.opacity).toBe(glsl.packed ? 1 : document.opacity);
  } else {
    expect(material).toBeInstanceOf(F.MeshNormalMaterial);
    expect(material.native.getTexture("normalMap")).toBe(
      material.normalMap.native,
    );
    expect(material.native.reflection.attributes.includes("normal")).toBe(
      glsl.tangent,
    );
    if (glsl.tangent)
      expect([...material.native.getUniform("normalScale")]).toEqual(
        document.normalScale,
      );
  }
  material.dispose();
  material.normalMap?.dispose();
  expect(counts()).toEqual(before);
});

it("updates scalar uniforms on retained normal graphs, switching variants only as required", () => {
  const before = counts();
  const map = texture();
  const normal = new F.MeshNormalMaterial({
    normalMap: map,
    bumpMap: map,
    displacementMap: map,
    flatShading: true,
    normalScale: new F.Vector2(1, 0.4),
    bumpScale: 2,
  });
  const clone = normal.clone();
  expect(clone.normalMap).toBe(map);
  expect(clone.normalScale).not.toBe(normal.normalScale);
  expect(clone.normalScale.toArray()).toEqual([1, 0.4]);
  const first = normal.native;
  expect(first.reflection.textures.map((t) => t.name)).toEqual([
    "displacementMap",
    "normalMap",
  ]);
  normal.normalScale.set(0.25, 0.5);
  normal.setValues({
    displacementScale: 2,
    displacementBias: -1,
    depthWrite: false,
  });
  expect(normal.native).toBe(first);
  expect(first.depthWrite).toBe(false);
  expect([...first.getUniform("normalScale")]).toEqual([0.25, 0.5]);
  expect([...first.getUniform("displacement")]).toEqual([2, -1]);
  normal.setValues({ normalMap: null, flatShading: false });
  const bumped = normal.native;
  expect(first.disposed).toBe(true);
  expect(bumped.getTexture("bumpMap")).toBe(map.native);
  normal.bumpScale = 0.25;
  expect(normal.native).toBe(bumped);
  expect(bumped.getUniform("bumpScale")[0]).toBe(0.25);
  normal.side = F.BackSide;
  const back = normal.native;
  expect(bumped.disposed).toBe(true);
  expect(back.side).toBe("back");
  normal.transparent = true;
  expect(normal.native.transparent).toBe(true);
  expect(back.disposed).toBe(true);
  normal.dispose();
  clone.dispose();
  expect(map.native.disposed).toBe(false);
  map.dispose();
  expect(counts()).toEqual(before);
});

it("replaces packed depth and coverage variants and preserves the last valid graph on a failed edit", () => {
  const before = counts();
  const map = texture();
  const depth = new F.MeshDepthMaterial({
    depthPacking: F.RGBADepthPacking,
    opacity: 0.4,
    map,
    alphaMap: map,
    alphaTest: 0.5,
  });
  const clone = depth.clone();
  expect(clone.map).toBe(map);
  expect(clone.depthPacking).toBe(F.RGBADepthPacking);
  const packed = depth.native;
  expect(packed.getTexture("map")).toBe(map.native);
  expect(packed.getTexture("alphaMap")).toBe(map.native);
  expect(packed.opacity).toBe(1);
  map.offset.x = 0.25;
  const moved = depth.native;
  expect(moved).not.toBe(packed);
  expect(packed.disposed).toBe(true);
  map.matrixAutoUpdate = false;
  map.matrix.elements[2] = 1;
  expect(() => depth.native).toThrow(/affine/);
  expect(moved.disposed).toBe(false);
  map.matrix.elements[2] = 0;
  expect(depth.native).toBe(moved);
  depth.depthPacking = F.BasicDepthPacking;
  const basic = depth.native;
  expect(moved.disposed).toBe(true);
  expect(basic.opacity).toBe(0.4);
  depth.alphaToCoverage = true;
  expect(depth.native.alphaToCoverage).toBe(true);
  expect(basic.disposed).toBe(true);
  depth.setValues({ alphaHash: true, alphaTest: 0, map: null });
  expect(depth.native.graph.alphaDiscard.hash).toBe(true);
  const hash = depth.native;
  depth.alphaHash = false;
  expect(depth.native.reflection.textures).toHaveLength(0);
  expect(hash.disposed).toBe(true);
  const listener = vi.fn();
  depth.addEventListener("dispose", listener);
  const last = depth.native;
  depth.dispose();
  expect(listener).toHaveBeenCalledOnce();
  expect(last.disposed).toBe(true);
  clone.dispose();
  map.dispose();
  expect(counts()).toEqual(before);
});

it("deduplicates embedded map slots and shared image sources with caller texture overrides", () => {
  const before = counts();
  const map = texture(),
    secondary = map.clone();
  const depth = new F.MeshDepthMaterial({
    map,
    alphaMap: secondary,
    displacementMap: map,
    alphaTest: 0.5,
    displacementScale: 3,
    displacementBias: 0.5,
    wireframeLinewidth: 2,
  });
  const data = depth.toJSON();
  expect(data.textures).toHaveLength(2);
  expect(data.images).toHaveLength(1);
  const loader = new F.MaterialLoader();
  const instance = loader.parse(data);
  expect(instance.map).toBe(instance.displacementMap);
  expect(instance.map.source).toBe(instance.alphaMap.source);
  expect(instance.alphaMap).not.toBe(instance.map);
  expect(instance.wireframeLinewidth).toBe(2);
  expect([...instance.native.getUniform("displacement")]).toEqual([3, 0.5]);
  const external = loader.setTextures({ [map.uuid]: map }).parse(data);
  expect(external.map).toBe(map);
  expect(external.displacementMap).toBe(map);
  expect(external.alphaMap).not.toBe(secondary);
  for (const item of [depth, instance, external]) item.dispose();
  for (const owned of [
    map,
    secondary,
    instance.map,
    instance.alphaMap,
    external.alphaMap,
  ])
    owned.dispose();
  expect(counts()).toEqual(before);
});

it("keeps a material shared across ObjectLoader meshes and publishes subsequent texture edits", () => {
  const before = counts();
  const material =
    F.MaterialLoader.createMaterialFromType("MeshNormalMaterial");
  const source = texture();
  material.setValues({ normalMap: source, bumpMap: source, bumpScale: 3 });
  const mesh = new F.Mesh(new F.PlaneGeometry(), material);
  const scene = new F.Scene().add(mesh, mesh.clone());
  const data = JSON.parse(JSON.stringify(scene));
  const [a, b] = new F.ObjectLoader().parse(data).children;
  expect(a.material).toBe(b.material);
  expect(a.material.normalMap).toBe(a.material.bumpMap);
  expect(a.material.bumpScale).toBe(3);
  const original = a.native.material;
  a.material.normalMap = null;
  a.syncResources();
  b.syncResources();
  expect(a.native.material).not.toBe(original);
  expect(a.native.material).toBe(b.native.material);
  expect(original.disposed).toBe(true);
  data.object.children[0].type = "InstancedMesh";
  expect(() => new F.ObjectLoader().parse(data)).toThrow(/InstancedMesh/);
  for (const child of [...scene.children, a, b]) child.native.dispose();
  mesh.geometry.dispose();
  a.geometry.dispose();
  source.dispose();
  a.material.bumpMap.dispose();
  material.dispose();
  a.material.dispose();
  expect(counts()).toEqual(before);
});

it("rejects unsupported pass fields, nonfinite uniforms and malformed texture tables", () => {
  const before = counts();
  const loader = new F.MaterialLoader();
  const depth = { type: "MeshDepthMaterial" };
  const normal = { type: "MeshNormalMaterial" };
  for (const invalid of [
    { ...depth, depthPacking: 3204 },
    { ...depth, alphaTest: -0.1 },
    { ...depth, alphaHash: "true" },
    { ...depth, flatShading: true },
    { ...depth, displacementBias: 1e99 },
    { ...normal, normalMapType: 2 },
    { ...normal, alphaTest: 0.5 },
    { ...normal, vertexColors: true },
    { ...normal, normalScale: [1] },
    { ...normal, alphaMap: "unused" },
  ])
    expect(() => loader.parse(invalid)).toThrow();
  const map = texture();
  const surface = new F.MeshNormalMaterial({ normalMap: map });
  expect(() => new F.MeshNormalMaterial({ flatShading: 1 })).toThrow(/boolean/);
  const first = surface.native;
  surface.normalScale.x = Infinity;
  expect(() => surface.native).toThrow(/finite/);
  surface.normalScale.x = 1;
  expect(surface.native).toBe(first);
  const data = surface.toJSON();
  expect(() => loader.parse({ ...data, bumpMap: "missing" })).toThrow(
    /Missing/,
  );
  map.channel = 1;
  expect(() => surface.native).toThrow(/primary UV/);
  map.channel = 0;
  map.native.dispose();
  expect(() => surface.native).toThrow(/disposed/);
  map.dispose();
  expect(() => new F.MeshDepthMaterial({ map })).toThrow(/live/);
  surface.dispose();
  expect(counts()).toEqual(before);
});

it("keeps authored normal settings before a map is assigned and can recompile after disposal", () => {
  const before = counts();
  const material = new F.MeshNormalMaterial();
  expect(material.toJSON().normalScale).toBeUndefined();
  const first = material.native;
  material.dispose();
  expect(first.disposed).toBe(true);
  expect(material.native).not.toBe(first);
  material.normalScale.y = -1;
  expect(material.toJSON().normalScale).toEqual([1, -1]);
  material.normalScale.x = 2;
  expect(material.toJSON().normalScale).toEqual([2, -1]);
  material.normalMapType = F.ObjectSpaceNormalMap;
  expect(material.toJSON().normalMapType).toBe(F.ObjectSpaceNormalMap);
  material.dispose();
  expect(counts()).toEqual(before);
});

it("binds the normal pass to the CPU-deformed geometry in a skinned scene", () => {
  const before = counts();
  const { scene, mesh } = recorded(
    new URL("./r187-pose-picking.test.mjs", import.meta.url),
  )("skinned scene");
  scene.materials = scene.materials.map(({ uuid }) => ({
    uuid,
    type: "MeshNormalMaterial",
  }));
  const model = new F.ObjectLoader().parse(scene);
  const skinned = model.getObjectByProperty("uuid", mesh);
  expect(skinned.material).toBeInstanceOf(F.MeshNormalMaterial);
  expect(skinned.native.skinningMode).toBe("cpu");
  expect(skinned.native.material).toBe(skinned.material.native);
  skinned.dispose();
  skinned.skeleton.dispose();
  skinned.material.dispose();
  skinned.geometry.dispose();
  expect(counts()).toEqual(before);
});
