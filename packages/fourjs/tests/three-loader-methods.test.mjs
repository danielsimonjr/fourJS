import { it, expect } from "vitest";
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
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

function serve(payload) {
  return new AssetManager({
    fetch: async () => new Response(JSON.stringify(payload)),
  });
}

it("loads standalone indexed geometry, bounds decoded storage and owns release", async () => {
  // An r187 geometry document, and what BufferGeometryLoader reads from it.
  const { document, positions, indices } = reference("geometry");
  const url = "https://models.test/geometry.json";
  const manager = serve(document),
    loader = createThreeBufferGeometryLoader();
  try {
    const a = await manager.load(url, loader);
    expect(a.geometry.positions).toEqual(positions);
    expect(a.geometry.indices).toEqual(indices);
    expect(a.uuid).toBe(document.uuid); // r187 allocates a fresh instance ID when parsing standalone geometry.
    await expect(
      manager.load(
        url,
        createThreeBufferGeometryLoader({ maximumDecodedBytes: 4 }),
      ),
    ).rejects.toThrow();
    manager.release(url, loader);
    expect(a.geometry.disposed).toBe(true);
  } finally {
    manager.dispose();
  }
});

it("loads animation arrays and material colors via callbacks and managed decoders", async () => {
  // r187 documents, and what AnimationLoader and MaterialLoader read from them.
  const animation = reference("animation");
  const material = reference("material");
  const url = "https://models.test/clip.json";
  const manager = serve(animation.document);
  const [actual] = await manager.load(url, createThreeAnimationLoader());
  expect(actual.tracks[0].sample(0.25, 0)).toBe(animation.sample);
  manager.dispose();
  const next = serve(material.document);
  const target = "https://models.test/material.json";
  const native = await next.load(target, createThreeMaterialLoader());
  expect(native.material.opacity).toBe(material.opacity);
  material.color.forEach((v, i) =>
    expect(native.material.color[i]).toBeCloseTo(v, 8),
  );
  // The instance and static r187 createMaterialFromType return the same defaults.
  const defaults = parseThreeMaterial(reference("default material"));
  expect(defaults.material.opacity).toBe(1);
  expect(defaults.material.constructor).toBe(native.material.constructor);
  defaults.material.dispose();
  native.material.dispose();
  next.dispose();
});

it("compares async scene requests and composed shape, material, animation and target tables", async () => {
  // An r187 scene of an animated ShapeGeometry mesh that a light targets.
  const wire = reference("scene");
  const url = "https://models.test/scene.json";
  const manager = serve(wire);
  const native = await manager.load(url, createThreeObjectLoader());
  try {
    const actual = native.nodes.get(wire.object.children[0].uuid);
    const written = writeThreeObject(native.root).object;
    // The mesh from each r187 loading route: the public parse methods called in
    // sequence, parseAsync, load and loadAsync.
    for (const route of ["composed", "parseAsync", "load", "loadAsync"]) {
      const draw = reference(`scene mesh from ${route}`);
      expect(written.children[1].target).toBe(written.children[0].uuid);
      expect(native.geometries.get(draw.geometry).geometry.positions).toEqual(
        draw.positions,
      );
      expect(native.materials.get(draw.material).material.opacity).toBe(
        draw.opacity,
      );
      expect(
        native.nodeAnimations.get(actual)[0].tracks[0].sample(0.5, 0),
      ).toBe(draw.sample);
    }
  } finally {
    manager.dispose();
  }
});

it("parses embedded data images with matching bytes", () => {
  // An r187 textured mesh, and the bytes ObjectLoader.parseImagesAsync reads.
  const source = reference("embedded image");
  const asset = parseThreeObject(source.document);
  expect(
    asset.textureResources.resolveTexture(source.texture).source.data,
  ).toEqual(source.bytes);
  asset.dispose();
});

it("resolves typed node records, including those whose read-only node UUID r187 loaders reject", () => {
  // uniform(0.25) as r187 JSON: alone, as the opacityNode of a
  // MeshBasicNodeMaterial, and in a mesh with that material. NodeLoader and
  // NodeObjectLoader throw on these records because a node's uuid is read-only.
  // NodeMaterialLoader reads the material when it is given the live node.
  const { uuid, node, material, opacity, mesh } = reference("opacity node");
  const native = parseThreeShaderNode(node, new NodeMaterialBuilder());
  expect(native.uniforms[native.uniformNames.get(uuid)]).toBe(0.25);
  const actual = parseThreeMaterial(material);
  expect(actual.material.getUniform(actual.nodeUniforms.get(uuid))[0]).toBe(
    opacity,
  );
  const asset = parseThreeObject(mesh);
  const mat = asset.materials.get(material.uuid);
  expect(mat.material.getUniform(mat.nodeUniforms.get(uuid))[0]).toBe(0.25);
  delete mesh.nodes;
  delete mesh.materials[0].inputNodes;
  // NodeObjectLoader.parseAsync reads the mesh without its node records.
  const simple = parseThreeObject(mesh);
  expect(simple.materials.get(material.uuid).material.opacity).toBe(
    reference("opacity without nodes"),
  );
  simple.dispose();
  asset.dispose();
  actual.material.dispose();
});

it("binds bones to a skinned mesh after parsing standalone component tables", () => {
  // An r187 skinned mesh with one bone, and its skeleton after parseSkeletons
  // and bindSkeletons.
  const source = reference("skinned mesh");
  const actual = parseThreeObject(source.document);
  expect(actual.root.skeleton.bones.map((b) => b.id)).toEqual(source.bones);
  expect(actual.root.skeleton.inverseBindMatrices).toEqual(source.inverses);
  actual.dispose();
});

it("resolves image dependencies relative to an explicit resource directory", () => {
  const base = "https://cdn.test/tiles/";
  const images = [{ uuid: "albedo", url: "brick.png" }];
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
  // r187 ObjectLoader requests the same URL after setResourcePath(base).
  expect(fetched).toEqual(["https://cdn.test/tiles/brick.png"]);
  assets.dispose();
});

it("keeps r187 registered material constructors outside the native serialized material contract", () => {
  // r187 MaterialLoader reads this record after registerMaterial adds the type.
  const document = {
    ...reference("basic material"),
    type: "TestR187RegisteredMaterial",
  };
  expect(() => parseThreeMaterial(document)).toThrow();
});

it("resolves the same texture UUID even though r187 fails before built-in TextureNode deserialization", () => {
  // r187 texture(map).toJSON() with its texture tables. NodeLoader finds the
  // texture by UUID, then throws while restoring the node's read-only uuid.
  const { tables, node, map } = reference("texture node");
  const resources = parseThreeTextureResources(tables);
  const native = parseThreeShaderNode(
    node,
    new NodeMaterialBuilder(),
    resources,
  );
  expect(Object.values(native.textures)).toEqual([
    resources.resolveTexture(map),
  ]);
  resources.dispose();
});
