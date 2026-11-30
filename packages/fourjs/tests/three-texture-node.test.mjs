import { DataTexture, Scene, Mesh, PlaneGeometry } from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { texture, uv, vec2, float } from "three/tsl";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Texture } from "@fourjs/render";
import { expect, it } from "vitest";
import {
  parseThreeMaterial,
  parseThreeObject,
  parseThreeShaderNode,
  parseThreeTextureResources,
} from "../src/index.js";
function fixture() {
  const map = new DataTexture(
    Uint8Array.of(255, 0, 0, 255, 0, 255, 0, 255),
    2,
    1,
  );
  map.channel = 1;
  map.repeat.set(0.5, 1);
  map.center.set(0.5, 0.5);
  map.rotation = 0.4;
  map.offset.x = 0.125;
  return map;
}
it("resolves Three TextureNode UUIDs once and applies the authored UV matrix only to automatic coordinates", () => {
  const map = fixture(),
    native = new Texture({ width: 2, height: 1, data: map.image.data }),
    source = new MeshBasicNodeMaterial();
  source.colorNode = texture(map).add(texture(map, uv().mul(0.5)));
  const calls = [];
  const parsed = parseThreeMaterial(source.toJSON(), {
    resolveTexture(uuid) {
      calls.push(uuid);
      return native;
    },
  });
  try {
    expect(calls).toEqual([map.uuid]);
    const { material } = parsed;
    expect(material.reflection.textures).toHaveLength(1);
    const samplers = material.graph.nodes.filter((n) => n.kind === "texture");
    expect(samplers).toHaveLength(2);
    expect(samplers[0].name).toBe(samplers[1].name);
    expect(material.getTexture(samplers[0].name)).toBe(native);
    expect(
      material.graph.nodes
        .filter((n) => n.kind === "attribute")
        .map((n) => n.name),
    ).toEqual(["uv1", "uv"]);
    map.updateMatrix();
    const m = material.graph.nodes.find(
      (n) => n.kind === "constant" && n.type === "mat3",
    ).value;
    m.forEach((v, i) => expect(v).toBeCloseTo(map.matrix.elements[i], 9));
  } finally {
    parsed.material.dispose();
    map.dispose();
    native.dispose();
    source.dispose();
  }
});
it("imports level, bias and gradient samples from standalone TSL JSON and resolves embedded scene images", () => {
  const map = fixture(),
    nodes = [
      texture(map).level(float(1)),
      texture(map).bias(float(0.5)),
      texture(map).grad(vec2(0.25, 0), vec2(0, 0.25)),
    ];
  for (const [i, node] of nodes.entries()) {
    const doc = node.toJSON(),
      resources = parseThreeTextureResources(doc),
      builder = new NodeMaterialBuilder();
    const imported = parseThreeShaderNode(doc, builder, resources);
    builder.output.color = imported.expression;
    const material = builder.build({ textures: imported.textures });
    expect(material.getTexture("threeTexture0")).toBe(
      resources.textures.get(map.uuid),
    );
    expect(
      material.graph.nodes.at(-1)[["level", "bias", "grad"][i]],
    ).toBeDefined();
    material.dispose();
    resources.dispose();
  }
  const reference = new MeshBasicNodeMaterial();
  reference.colorNode = texture(map);
  const mesh = new Mesh(new PlaneGeometry(2, 2), reference);
  const loaded = parseThreeObject(new Scene().add(mesh).toJSON());
  expect(
    loaded.materials.get(reference.uuid).material.getTexture("threeTexture0"),
  ).toBe(loaded.textureResources.textures.get(map.uuid));
  loaded.dispose();
  mesh.geometry.dispose();
  reference.dispose();
  map.dispose();
});
it("rejects unsupported or dangling texture sample inputs and keeps borrowed maps alive", () => {
  const map = fixture(),
    data = texture(map).toJSON(),
    builder = new NodeMaterialBuilder();
  const native = new Texture({ width: 1, height: 1 });
  const resources = { resolveTexture: () => native, bindings: new Map() };
  for (const bad of [
    { ...data, sampler: false },
    { ...data, inputNodes: { levelNode: "level", gradNode: [] } },
    { ...data, inputNodes: { referenceNode: data.inputNodes.groupNode } },
    { ...data, inputNodes: { ...data.inputNodes, compareNode: "bool" } },
    { ...data, inputNodes: { ...data.inputNodes, gradNode: [] } },
  ])
    expect(() => parseThreeShaderNode(bad, builder, resources)).toThrow();
  expect(() => parseThreeShaderNode(data, builder)).toThrow(/unresolved/);
  expect(() =>
    parseThreeShaderNode(data, builder, {
      ...resources,
      bindings: new Map([[map.uuid, { mapping: 301, channel: 0 }]]),
    }),
  ).toThrow(/mapping/);
  native.dispose();
  expect(() => parseThreeShaderNode(data, builder, resources)).toThrow(
    /storage/,
  );
  map.dispose();
});

it("accepts a scene node table larger than any individual material's graph budget", () => {
  const geometry = new PlaneGeometry(1, 1),
    root = new Scene(),
    materials = [];
  for (let i = 0; i < 360; i++) {
    const material = new MeshBasicNodeMaterial();
    material.colorNode = float(i / 1024).add(float(i / 2048));
    root.add(new Mesh(geometry, material));
    materials.push(material);
  }
  const source = root.toJSON();
  expect(source.nodes.length).toBeGreaterThan(1024);
  const asset = parseThreeObject(source);
  expect(asset.materials.size).toBe(360);
  asset.dispose();
  materials.forEach((m) => m.dispose());
  geometry.dispose();
});
