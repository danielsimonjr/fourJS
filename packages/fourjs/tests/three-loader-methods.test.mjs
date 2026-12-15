import { it, expect, vi, afterEach } from "vitest";
import * as T from "three";
import {
  NodeLoader,
  NodeMaterialLoader,
  NodeObjectLoader,
  UniformNode,
  TextureNode,
  MeshBasicNodeMaterial,
} from "three/webgpu";
import { uniform, texture } from "three/tsl";
import { AssetManager, resolveAssetUri } from "@fourjs/assets";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  parseThreeTextureResources,
  writeThreeObject,
  createThreeAnimationLoader,
  createThreeBufferGeometryLoader,
  createThreeMaterialLoader,
  createThreeObjectLoader,
  parseThreeObject,
  parseThreeShaderNode,
  parseThreeMaterial,
} from "../src/index.js";

afterEach(() => vi.unstubAllGlobals());
function serve(payload) {
  const text = JSON.stringify(payload);
  vi.stubGlobal("fetch", async () => ({ status: 200, text: async () => text }));
  return new AssetManager({ fetch: async () => new Response(text) });
}

it("loads standalone indexed geometry, bounds decoded storage and owns release", async () => {
  const g = new T.BufferGeometry();
  g.setAttribute(
    "position",
    new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  g.setIndex([0, 2, 1]);
  const url = "https://models.test/geometry.json";
  const manager = serve(g.toJSON()),
    loader = createThreeBufferGeometryLoader();
  try {
    const ref = await new Promise((resolve, reject) =>
      new T.BufferGeometryLoader().load(url, resolve, undefined, reject),
    );
    const a = await manager.load(url, loader);
    expect(a.geometry.positions).toEqual(ref.attributes.position.array);
    expect(a.geometry.indices).toEqual(ref.index.array);
    expect(a.uuid).toBe(g.uuid); // r187 allocates a fresh instance ID when parsing standalone geometry.
    await expect(
      manager.load(
        url,
        createThreeBufferGeometryLoader({ maximumDecodedBytes: 4 }),
      ),
    ).rejects.toThrow();
    manager.release(url, loader);
    expect(a.geometry.disposed).toBe(true);
    ref.dispose();
  } finally {
    manager.dispose();
    g.dispose();
  }
});

it("loads animation arrays and material colors via callbacks and managed decoders", async () => {
  const clip = new T.AnimationClip("jump", 1, [
    new T.NumberKeyframeTrack(".x", [0, 1], [4, 12]),
  ]);
  const url = "https://models.test/clip.json";
  const manager = serve([clip.toJSON()]);
  const ref = await new Promise((resolve, reject) =>
    new T.AnimationLoader().load(url, resolve, undefined, reject),
  );
  const [actual] = await manager.load(url, createThreeAnimationLoader());
  expect(actual.tracks[0].sample(0.25, 0)).toBe(
    ref[0].tracks[0].createInterpolant().evaluate(0.25)[0],
  );
  manager.dispose();
  const material = new T.MeshBasicMaterial({ color: 0x775522, opacity: 0.5 });
  const next = serve(material.toJSON());
  const loader = new T.MaterialLoader();
  const target = "https://models.test/material.json";
  const loaded = await new Promise((resolve, reject) =>
    loader.load(target, resolve, undefined, reject),
  );
  const native = await next.load(target, createThreeMaterialLoader());
  expect(native.material.opacity).toBe(loaded.opacity);
  loaded.color
    .toArray()
    .forEach((v, i) => expect(native.material.color[i]).toBeCloseTo(v, 8));
  const standard = loader.createMaterialFromType("MeshBasicMaterial");
  const other = T.MaterialLoader.createMaterialFromType("MeshBasicMaterial");
  for (const m of [standard, other]) {
    const defaults = parseThreeMaterial(m.toJSON());
    expect(defaults.material.opacity).toBe(m.opacity);
    expect(defaults.material.constructor).toBe(native.material.constructor);
    defaults.material.dispose();
    m.dispose();
  }
  native.material.dispose();
  material.dispose();
  loaded.dispose();
  next.dispose();
});

it("compares async scene requests and composed shape, material, animation and target tables", async () => {
  const shape = new T.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(0, 2);
  shape.lineTo(1, 0);
  shape.closePath();
  const mesh = new T.Mesh(
    new T.ShapeGeometry(shape),
    new T.MeshBasicMaterial({ opacity: 0.5 }),
  );
  const clip = new T.AnimationClip("jump", 1, [
    new T.NumberKeyframeTrack(".position[x]", [0, 1], [0, 8]),
  ]);
  mesh.animations = [clip];
  const light = new T.DirectionalLight();
  light.target = mesh;
  const root = new T.Group();
  root.add(mesh, light);
  const wire = root.toJSON(),
    url = "https://models.test/scene.json";
  const manager = serve(wire),
    loader = new T.ObjectLoader();
  const native = await manager.load(url, createThreeObjectLoader());
  try {
    const shapes = loader.parseShapes(wire.shapes),
      geometries = loader.parseGeometries(wire.geometries, shapes);
    const materials = loader.parseMaterials(wire.materials, {}),
      animations = loader.parseAnimations(wire.animations);
    const composed = loader.parseObject(
      wire.object,
      geometries,
      materials,
      {},
      animations,
    );
    loader.bindLightTargets(composed);
    const asyncRoot = await loader.parseAsync(wire);
    const callback = await new Promise((resolve, reject) =>
      loader.load(url, resolve, undefined, reject),
    );
    const fetched = await loader.loadAsync(url);
    const actual = native.nodes.get(mesh.uuid);
    const written = writeThreeObject(native.root).object;
    for (const ref of [composed, asyncRoot, callback, fetched]) {
      const [draw, sun] = ref.children;
      expect(sun.target).toBe(draw);
      expect(written.children[1].target).toBe(written.children[0].uuid);
      expect(
        native.geometries.get(draw.geometry.uuid).geometry.positions,
      ).toEqual(draw.geometry.attributes.position.array);
      expect(native.materials.get(draw.material.uuid).material.opacity).toBe(
        draw.material.opacity,
      );
      expect(
        native.nodeAnimations.get(actual)[0].tracks[0].sample(0.5, 0),
      ).toBe(draw.animations[0].tracks[0].createInterpolant().evaluate(0.5)[0]);
      draw.geometry.dispose();
      draw.material.dispose();
    }
  } finally {
    manager.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});

it("parses embedded data images asynchronously with matching bytes", async () => {
  const texture = new T.DataTexture(Uint8Array.of(45, 23, 7, 128), 1, 1);
  const mesh = new T.Mesh(
    new T.BoxGeometry(),
    new T.MeshBasicMaterial({ map: texture }),
  );
  const wire = mesh.toJSON(),
    asset = parseThreeObject(wire);
  const loader = new T.ObjectLoader(),
    images = await loader.parseImagesAsync(wire.images);
  expect(
    asset.textureResources.resolveTexture(texture.uuid).source.data,
  ).toEqual(images[texture.source.uuid].data.data);
  asset.dispose();
  mesh.geometry.dispose();
  mesh.material.dispose();
  texture.dispose();
});

it("compares typed node material resolution and r187 read-only node UUID failures", async () => {
  const alpha = uniform(0.25),
    wire = alpha.toJSON(),
    raw = new NodeLoader();
  raw.setNodes({ UniformNode });
  const manager = serve(wire);
  expect(raw.createNodeFromType("UniformNode")).toBeInstanceOf(UniformNode);
  expect(() => raw.parse(wire)).toThrow(/uuid/);
  expect(() => raw.parseNodes([wire])).toThrow(/uuid/);
  await expect(
    new Promise((resolve, reject) =>
      raw.load("https://models.test/node.json", resolve, undefined, reject),
    ),
  ).rejects.toThrow(/uuid/);
  const native = parseThreeShaderNode(wire, new NodeMaterialBuilder());
  expect(native.uniforms[native.uniformNames.get(alpha.uuid)]).toBe(
    alpha.value,
  );
  const material = new MeshBasicNodeMaterial({ transparent: true });
  material.opacityNode = alpha;
  const importer = new NodeMaterialLoader();
  importer.setNodes({ [alpha.uuid]: alpha });
  importer.setNodeMaterials({ MeshBasicNodeMaterial });
  const typed = importer.createMaterialFromType("MeshBasicNodeMaterial");
  const json = material.toJSON();
  const parsed = importer.parse(json),
    actual = parseThreeMaterial(json);
  expect(parsed.constructor).toBe(typed.constructor);
  expect(
    actual.material.getUniform(actual.nodeUniforms.get(alpha.uuid))[0],
  ).toBe(parsed.opacityNode.value);
  const scene = new NodeObjectLoader();
  scene.setNodes({ UniformNode });
  scene.setNodeMaterials({ MeshBasicNodeMaterial });
  const mesh = new T.Mesh(new T.BoxGeometry(), material);
  const data = mesh.toJSON();
  expect(() => scene.parseNodes(data.nodes, {})).toThrow(/uuid/);
  expect(() => scene.parse(data)).toThrow(/uuid/);
  await expect(scene.parseAsync(data)).rejects.toThrow(/uuid/);
  const asset = parseThreeObject(data);
  const mat = asset.materials.get(material.uuid);
  expect(mat.material.getUniform(mat.nodeUniforms.get(alpha.uuid))[0]).toBe(
    alpha.value,
  );
  delete data.nodes;
  delete data.materials[0].inputNodes;
  const objects = new NodeObjectLoader();
  objects.setNodeMaterials({ MeshBasicNodeMaterial });
  // r187 requires a populated nodes table when called outside its parse lifecycle.
  expect(() => objects.parseMaterials(data.materials, {})).toThrow(/iterable/);
  const ref = await objects.parseAsync(data),
    simple = parseThreeObject(data);
  expect(simple.materials.get(material.uuid).material.opacity).toBe(
    ref.material.opacity,
  );

  simple.dispose();
  asset.dispose();
  manager.dispose();
  actual.material.dispose();
  for (const m of [
    material,
    typed,
    parsed,
    mesh.geometry,
    ref.geometry,
    ref.material,
  ])
    m.dispose();
});

it("binds bones to a skinned mesh after parsing standalone component tables", () => {
  const g = new T.BufferGeometry();
  g.setAttribute(
    "position",
    new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  g.setAttribute(
    "skinIndex",
    new T.Uint16BufferAttribute(new Uint16Array(12), 4),
  );
  g.setAttribute(
    "skinWeight",
    new T.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
  );
  const bone = new T.Bone(),
    mesh = new T.SkinnedMesh(g, new T.MeshBasicMaterial());
  mesh.add(bone);
  mesh.bind(new T.Skeleton([bone]));
  const data = mesh.toJSON(),
    loader = new T.ObjectLoader();
  const ref = loader.parseObject(
    data.object,
    loader.parseGeometries(data.geometries),
    loader.parseMaterials(data.materials, {}),
    {},
    {},
  );
  const skeletons = loader.parseSkeletons(data.skeletons, ref);
  loader.bindSkeletons(ref, skeletons);
  const actual = parseThreeObject(data);
  expect(actual.root.skeleton.bones.map((b) => b.id)).toEqual(
    ref.skeleton.bones.map((b) => b.uuid),
  );
  expect(actual.root.skeleton.inverseBindMatrices).toEqual(
    Float32Array.from(ref.skeleton.boneInverses.flatMap((m) => m.elements)),
  );
  actual.dispose();
  ref.geometry.dispose();
  ref.material.dispose();
  mesh.geometry.dispose();
  mesh.material.dispose();
});

it("resolves image dependencies relative to an explicit resource directory", async () => {
  const base = "https://cdn.test/tiles/";
  class Image extends EventTarget {
    set src(value) {
      this.url = value;
      queueMicrotask(() => this.dispatchEvent(new Event("load")));
    }
  }
  vi.stubGlobal("document", { createElementNS: () => new Image() });
  const images = [{ uuid: "albedo", url: "brick.png" }],
    loader = new T.ObjectLoader();
  loader.setResourcePath(base);
  const ref = await loader.parseImagesAsync(images);
  const fetched = [];
  const assets = parseThreeTextureResources(
    { images, textures: [{ uuid: "texture", image: "albedo" }] },
    {
      resolveImage(path) {
        fetched.push(resolveAssetUri(base, path));
        return { width: 1, height: 1, data: new Uint8Array(4) };
      },
    },
  );
  expect(fetched).toEqual([ref.albedo.data.url]);
  assets.dispose();
});

it("keeps r187 registered material constructors outside the native serialized material contract", () => {
  class TestMaterial extends T.MeshBasicMaterial {}
  const type = "TestR187RegisteredMaterial";
  T.MaterialLoader.registerMaterial(type, TestMaterial);
  const json = { ...new T.MeshBasicMaterial().toJSON(), type };
  const ref = new T.MaterialLoader().parse(json);
  expect(ref).toBeInstanceOf(TestMaterial);
  expect(() => parseThreeMaterial(json)).toThrow();
  ref.dispose();
});

it("resolves the same texture UUID even though r187 fails before built-in TextureNode deserialization", () => {
  const map = new T.DataTexture(Uint8Array.of(1, 2, 3, 255), 1, 1);
  const meta = { textures: {}, images: {} };
  map.toJSON(meta);
  const resources = parseThreeTextureResources({
    textures: Object.values(meta.textures),
    images: Object.values(meta.images),
  });
  const loader = new NodeLoader();
  loader.setTextures({ [map.uuid]: map });
  loader.setNodes({ TextureNode });
  const data = texture(map).toJSON();
  expect(loader.textures[data.value]).toBe(map);
  expect(() => loader.parse(data)).toThrow(/uuid/);
  const node = parseThreeShaderNode(data, new NodeMaterialBuilder(), resources);
  expect(Object.values(node.textures)).toEqual([
    resources.resolveTexture(map.uuid),
  ]);
  resources.dispose();
  map.dispose();
});
