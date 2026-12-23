import { NodeMaterialBuilder } from "@fourjs/materials";
import { Texture } from "@fourjs/render";
import { expect, it } from "vitest";
import {
  parseThreeMaterial,
  parseThreeObject,
  parseThreeShaderNode,
  parseThreeTextureResources,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

// Records r187 wrote for TSL materials that sample a transformed 2x1 DataTexture
const reference = recorded(import.meta.url);

it("resolves Three TextureNode UUIDs once and applies the authored UV matrix only to automatic coordinates", () => {
  const native = new Texture({
    width: 2,
    height: 1,
    data: Uint8Array.of(255, 0, 0, 255, 0, 255, 0, 255),
  });
  const { material: json, map: mapUuid, matrix } = reference("sampled twice");
  const calls = [];
  const parsed = parseThreeMaterial(json, {
    resolveTexture(uuid) {
      calls.push(uuid);
      return native;
    },
  });
  try {
    expect(calls).toEqual([mapUuid]);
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
    const m = material.graph.nodes.find(
      (n) => n.kind === "constant" && n.type === "mat3",
    ).value;
    m.forEach((v, i) => expect(v).toBeCloseTo(matrix[i], 9));
  } finally {
    parsed.material.dispose();
    native.dispose();
  }
});
it("imports level, bias and gradient samples from standalone TSL JSON and resolves embedded scene images", () => {
  for (const [i, name] of ["level", "bias", "grad"].entries()) {
    const doc = reference(`${name} sample`),
      resources = parseThreeTextureResources(doc),
      builder = new NodeMaterialBuilder();
    const imported = parseThreeShaderNode(doc, builder, resources);
    builder.output.color = imported.expression;
    const material = builder.build({ textures: imported.textures });
    expect(material.getTexture("threeTexture0")).toBe(
      resources.textures.get(doc.textures[0].uuid),
    );
    expect(material.graph.nodes.at(-1)[name]).toBeDefined();
    material.dispose();
    resources.dispose();
  }
  const scene = reference("textured scene");
  const loaded = parseThreeObject(scene);
  expect(
    loaded.materials
      .get(scene.materials[0].uuid)
      .material.getTexture("threeTexture0"),
  ).toBe(loaded.textureResources.textures.get(scene.textures[0].uuid));
  loaded.dispose();
});
it("rejects unsupported or dangling texture sample inputs and keeps borrowed maps alive", () => {
  const data = reference("plain sample"),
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
      bindings: new Map([
        [data.textures[0].uuid, { mapping: 301, channel: 0 }],
      ]),
    }),
  ).toThrow(/mapping/);
  native.dispose();
  expect(() => parseThreeShaderNode(data, builder, resources)).toThrow(
    /storage/,
  );
});

it("accepts a scene node table larger than any individual material's graph budget", () => {
  // An r187 scene with one float(1 / 1024).add(float(1 / 2048)) material. The loop
  // repeats its mesh, material and nodes 360 times with new identifiers and constants.
  const scene = reference("one material");
  const [material] = scene.materials,
    [mesh] = scene.object.children,
    [sum, a, b] = scene.nodes;
  const source = { ...scene, materials: [], nodes: [] };
  source.object = { ...scene.object, children: [] };
  for (let i = 0; i < 360; i++) {
    const id = (name) => `${name}-${i}`;
    const nodeType = i ? "float" : null; // r187 reuses an untyped zero constant.
    source.materials.push({
      ...material,
      uuid: id("material"),
      inputNodes: { colorNode: id("sum") },
    });
    source.nodes.push(
      {
        ...sum,
        uuid: id("sum"),
        inputNodes: { aNode: id("a"), bNode: id("b") },
      },
      { ...a, uuid: id("a"), value: i / 1024, nodeType },
      { ...b, uuid: id("b"), value: i / 2048, nodeType },
    );
    source.object.children.push({
      ...mesh,
      uuid: id("mesh"),
      material: id("material"),
    });
  }
  expect(source.nodes.length).toBeGreaterThan(1024);
  const asset = parseThreeObject(source);
  expect(asset.materials.size).toBe(360);
  asset.dispose();
});
