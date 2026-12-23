import { Group } from "@fourjs/scene";
import { Texture } from "@fourjs/render";
import { NodeMaterial, NodeMaterialBuilder } from "@fourjs/materials";
import { expect, it } from "vitest";
import {
  parseThreeShaderNode,
  parseThreeMaterial,
  parseThreeObject,
  writeThreeObject,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

/** The UUID of the only uniform in a saved material or scene */
function uniformUuid({ nodes }) {
  const uniforms = nodes.filter((node) => node.type === "UniformNode");
  expect(uniforms).toHaveLength(1);
  return uniforms[0].uuid;
}

it("resolves r187 standalone and object graph UUIDs independently of record order and preserves shared uniforms", () => {
  // A material with a graph over one uniform, and a scene that shares the
  // uniform with a second material
  const source = reference("shared uniform");
  const doc = reference("shared uniform scene");
  const gainUuid = uniformUuid(source);
  expect(uniformUuid(doc)).toBe(gainUuid);
  const [basicUuid, secondUuid] = doc.materials.map(({ uuid }) => uuid);
  expect(source.uuid).toBe(basicUuid);
  source.nodes.reverse();
  const single = parseThreeMaterial(source);
  expect(single.material).toBeInstanceOf(NodeMaterial);
  const name = single.nodeUniforms.get(gainUuid);
  expect([...single.material.getUniform(name)]).toEqual([0.25]);
  expect(
    single.material.graph.nodes.filter((n) => n.kind === "uniform"),
  ).toHaveLength(1);
  single.material.setUniform(name, 0.75);
  expect([...single.material.getUniform(name)]).toEqual([0.75]);
  const loaded = parseThreeObject(doc);
  expect(loaded.materials.size).toBe(2);
  const firstNative = loaded.materials.get(basicUuid),
    otherNative = loaded.materials.get(secondUuid);
  firstNative.material.setUniform(
    firstNative.nodeUniforms.get(gainUuid),
    0.625,
  );
  expect(
    otherNative.material.getUniform(otherNative.nodeUniforms.get(gainUuid))[0],
  ).toBe(0.625);
  expect(loaded.materials.get(basicUuid).material.graph).toEqual(
    single.material.graph,
  );
  loaded.dispose();
  single.material.dispose();
});

it("converts actual scalar and vector colors, swizzles, joins and alpha nodes into surface graphs", () => {
  for (const label of [
    "float(0.2)",
    "vec2(0.2, 0.3)",
    "vec3(0.2)",
    "color(0x779911)",
    "vec4(uv, 1, uv.x)",
    "sin(1)",
    "normalize(vec3(1))",
    "max(0.1, 0.2)",
    "clamp(0.2, 0, 1)",
    "smoothstep(0, 1, 0.3)",
  ]) {
    const doc = reference(label);
    const { material, nodeUniforms } = parseThreeMaterial(doc);
    expect(material.opacity).toBe(1);
    expect([
      ...material.getUniform(nodeUniforms.get(doc.inputNodes.opacityNode)),
    ]).toEqual([0.75]);
    material.dispose();
  }
  const [first, second] = reference("two uniforms");
  const builder = new NodeMaterialBuilder(),
    one = parseThreeShaderNode(first, builder),
    two = parseThreeShaderNode(second, builder);
  builder.output.color = builder.vec4(one.expression, two.expression, 0, 1);
  const combined = builder.build({
    uniforms: { ...one.uniforms, ...two.uniforms },
  });
  expect(combined.reflection.uniforms).toHaveLength(2);
  combined.dispose();
});

it("rejects malformed and unsupported serialized graphs before creating a native material", () => {
  const source = reference("float(0.5).add(1)"),
    parse = (value) => parseThreeShaderNode(value, new NodeMaterialBuilder());
  for (const value of [
    { ...source, nodes: [...source.nodes, source.nodes[0]] },
    { ...source, op: "&&" },
    {
      ...source,
      inputNodes: { aNode: source.uuid, bNode: source.nodes[0].uuid },
    },
    { ...source, inputNodes: { aNode: "missing", bNode: "missing" } },
    { ...source, nodes: Array(1025).fill(source) },
    { ...source, type: "CodeNode" },
    { ...source, type: "AttributeNode", _attributeName: "custom" },
    { ...source, type: "MathNode", method: "unsupported" },
    { ...source, type: "JoinNode", inputNodes: { nodes: [] } },
    { ...source, type: "ConstNode", valueType: "mat4" },
    { ...source, type: "ConstNode", valueType: "float", value: NaN },
    { ...source, type: "ConstNode", valueType: "vec3", value: [1, 2] },
    { ...source, type: "UniformNode", valueType: "vec2", nodeType: "int" },
  ])
    expect(() => parse(value)).toThrow();
  const material = reference("basic material");
  expect(() =>
    parseThreeMaterial({
      ...material,
      inputNodes: { positionNode: "missing" },
    }),
  ).toThrow(/missing/);
  expect(() => parseThreeMaterial({ ...material, vertexColors: 1 })).toThrow(
    /vertexColors/,
  );
  expect(() => parseThreeMaterial({ ...material, unexpected: true })).toThrow(
    /unexpected/,
  );
});

it("preserves the distinct packed normal color convention across standalone and scene material records", () => {
  const { material, doc } = reference("normal material");
  const standalone = parseThreeMaterial(material).material;
  expect(
    standalone.graph.nodes.some((n) => n.kind === "binary" && n.op === "pow"),
  ).toBe(true);
  const loaded = parseThreeObject(doc);
  expect(loaded.materials.get(material.uuid).material.graph).toEqual(
    standalone.graph,
  );
  loaded.dispose();
  standalone.dispose();
});

it("reconstructs shared uniform normal and opacity overrides in scene and standalone node JSON", () => {
  const { material, doc, colored } = reference("normal and opacity nodes");
  const single = parseThreeMaterial(material);
  const asset = parseThreeObject(doc);
  const imported = asset.materials.get(material.uuid);
  expect(imported.material.graph).toEqual(single.material.graph);
  const key = imported.nodeUniforms.get(uniformUuid(material));
  expect([...imported.material.getUniform(key)]).toEqual([0.5]);
  expect(imported.material.reflection.attributes).not.toContain("normal");
  expect(imported.nodeUniforms.size).toBe(1);
  expect(() => parseThreeMaterial(colored)).toThrow(/colorNode/);
  asset.dispose();
  single.material.dispose();
});

it("imports Lambert and Phong scene and standalone inputs, including shared and inactive uniforms", () => {
  for (const type of ["MeshLambertNodeMaterial", "MeshPhongNodeMaterial"]) {
    // One uniform drives color and opacity (and Phong shininess) in `shared`.
    // It only reaches the ignored opacity of the opaque `inactive`, to which
    // `geometric` adds normal and position nodes.
    const { doc, shared, inactive, geometric } = reference(type);
    const asset = parseThreeObject(doc),
      single = parseThreeMaterial(shared);
    expect(single.material.graph).toEqual(
      asset.materials.get(shared.uuid).material.graph,
    );
    expect(single.nodeUniforms.size).toBe(1);
    asset.dispose();
    single.material.dispose();
    expect(parseThreeMaterial(inactive).nodeUniforms.size).toBe(0);
    const overridden = parseThreeMaterial(geometric).material;
    expect(overridden.graph.positionOffset).toBeDefined();
    expect(overridden.reflection.attributes).not.toContain("normal");
    overridden.dispose();
  }
  expect(() => parseThreeMaterial(reference("vec3 shininess"))).toThrow(
    /shininessNode type/,
  );
});

it("reads scalar and vector constant ShadowNodeMaterial inputs using r187 component conversion", () => {
  for (const [index, [label, expected]] of [
    ["float", [0.5, 0.5, 0.5, 0.5]],
    ["vec2", [0.25, 0.5, 0, 1]],
    ["vec3", [0.25, 0.5, 0.75, 1]],
    ["vec4", [0, 0.25, 0.5, 0.75]],
  ].entries()) {
    const { material } = parseThreeMaterial(reference(`shadow ${label} color`));
    expect([...material.color]).toEqual(expected);
    expect(material.opacity).toBe(0.8);
    material.dispose();
  }

  expect(() => parseThreeMaterial(reference("shadow uniform opacity"))).toThrow(
    /requires a constant/,
  );
  expect(() => parseThreeMaterial(reference("shadow position"))).toThrow(
    /positionNode/,
  );
});

it("imports matcap color expression dimensions and binds only active opacity inputs", () => {
  const types = ["float", "vec2", "vec3", "vec4"];
  for (const type of types) {
    const doc = reference(`matcap ${type} color`);
    const asset = parseThreeMaterial(doc);
    expect(asset.nodeUniforms.has(doc.inputNodes.opacityNode)).toBe(false);
    asset.material.dispose();
  }
  const transparent = reference("transparent matcap");
  const asset = parseThreeMaterial(transparent);
  expect([
    ...asset.material.getUniform(
      asset.nodeUniforms.get(uniformUuid(transparent)),
    ),
  ]).toEqual([0.75]);
  asset.material.dispose();
  for (const type of types) {
    const moved = parseThreeMaterial(reference(`matcap ${type} position`));
    expect(moved.material.graph.positionOffset).toBeDefined();
    moved.material.dispose();
  }

  expect(() => parseThreeMaterial(reference("matcap output"))).toThrow(
    /outputNode/,
  );
});

it("exports shared matcap node identities with current uniform data and repeatable output", () => {
  const input = reference("two matcaps");
  const gainUuid = uniformUuid(input);
  const asset = parseThreeObject(input);
  const a = asset.materials.values().next().value;
  a.material.setUniform(a.nodeUniforms.get(gainUuid), 0.625);
  const output = writeThreeObject(asset.root);
  expect(
    output.nodes.map((n) => n.uuid).sort((a, b) => a.localeCompare(b)),
  ).toEqual(input.nodes.map((n) => n.uuid).sort((a, b) => a.localeCompare(b)));
  expect(output.nodes.find((n) => n.uuid === gainUuid)).toMatchObject({
    uuid: gainUuid,
    value: 0.625,
  });
  expect(output.materials.map((m) => m.inputNodes.colorNode)).toEqual([
    gainUuid,
    gainUuid,
  ]);
  output.nodes.find((n) => n.uuid === gainUuid).value = 0;
  expect(
    writeThreeObject(asset.root).nodes.find((n) => n.uuid === gainUuid).value,
  ).toBe(0.625);
  asset.dispose();
});

it("requires external matcap resource records and respects caller image replacements", () => {
  const input = reference("textured matcap");
  const borrowed = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(22, 33, 44, 255),
  });
  const { textures, images, ...external } = input;
  const asset = parseThreeObject(external, { resolveTexture: () => borrowed });
  expect(() => writeThreeObject(asset.root)).toThrow(/external material/);
  expect(() => writeThreeObject(asset.root, { textures })).toThrow(
    /external material/,
  );
  const result = writeThreeObject(asset.root, { textures, images });
  expect(result.images).toEqual(images);
  expect(result.textures).toEqual(textures);
  asset.dispose();
  borrowed.dispose();
});

it("rejects divergent live values when independently imported graphs reuse one UUID", () => {
  const input = reference("matcap uniform");
  const a = parseThreeObject(input),
    b = parseThreeObject(input);
  const target = b.materials.get(input.materials[0].uuid);
  target.material.setUniform(target.nodeUniforms.get(uniformUuid(input)), 0.5);
  const group = new Group();
  group.add(a.root, b.root);
  expect(() => writeThreeObject(group)).toThrow(/Conflicting Three graph node/);
  a.dispose();
  b.dispose();
});

it("exports a shared embedded capture and graph sampler once with live RGB components", () => {
  const json = reference("shared capture"),
    gainUuid = json.nodes.find(
      (n) => n.type === "UniformNode" && n.valueType === "vec3",
    ).uuid,
    asset = parseThreeObject(json);

  const first = asset.materials.values().next().value;
  first.material.setUniform(
    first.nodeUniforms.get(gainUuid),
    [0.25, 0.75, 0.5],
  );
  json.images[0].url.data[0] = 11;
  const out = writeThreeObject(asset.root);
  expect(out.textures).toHaveLength(1);
  expect(out.images).toHaveLength(1);
  expect(out.images[0].url.data[0]).toBe(220);
  expect(out.nodes.find((n) => n.uuid === gainUuid).value).toEqual([
    0.25, 0.75, 0.5,
  ]);
  out.images[0].url.data[0] = 9;
  expect(writeThreeObject(asset.root).images[0].url.data[0]).toBe(220);
  asset.dispose();
});

it("imports toon node inputs with Three component conversion and ignores overridden surface maps", () => {
  for (const [index, [type, expected]] of [
    ["float", [0.5, 0.5, 0.5]],
    ["vec2", [0.25, 0.5, 0]],
    ["vec4", [0.25, 0.5, 0.75]],
  ].entries()) {
    const a = parseThreeMaterial({
      ...reference(`toon ${type} emissive`),
      map: "overridden",
      emissiveMap: "overridden",
      alphaMap: "overridden",
    });
    expect([...a.material.baseColor]).toEqual([0.25, 0.5, 0.75, 0.375]);
    expect([...a.material.emissive]).toEqual(expected);
    expect(a.material.opacity).toBe(0.25);
    expect(a.material.alphaCutoff).toBe(0);
    a.material.dispose();
  }

  const doc = reference("toon uniform emissive");
  const live = parseThreeMaterial(doc);
  expect(live.nodeUniforms.has(doc.inputNodes.emissiveNode)).toBe(true);
  live.material.dispose();
});

it("exports shared toon uniforms and source textures after live vector edits", () => {
  // A toon material whose nodes all read one vec3 uniform
  const doc = reference("toon ramp");
  const gainUuid = uniformUuid(doc);
  const asset = parseThreeObject(doc);
  const source = asset.materials.get(doc.materials[0].uuid);
  source.material.setUniform(
    source.nodeUniforms.get(gainUuid),
    [0.25, 0.5, 0.75],
  );
  const output = writeThreeObject(asset.root);
  expect(output.materials[0].gradientMap).toBe(doc.textures[0].uuid);
  expect(output.nodes.find((n) => n.uuid === gainUuid).value).toEqual([
    0.25, 0.5, 0.75,
  ]);
  const restored = parseThreeObject(output);
  const round = restored.materials.values().next().value;
  expect([
    ...round.material.getUniform(round.nodeUniforms.get(gainUuid)),
  ]).toEqual([0.25, 0.5, 0.75]);
  expect(output.images).toHaveLength(1);
  restored.dispose();
  asset.dispose();
});

it("retains constant and geometry-based toon normal and position inputs even without surface expressions", () => {
  const normalOnly = parseThreeMaterial(reference("toon normal"));
  expect(normalOnly.material).toBeInstanceOf(NodeMaterial);
  normalOnly.material.dispose();
  const doc = reference("toon normal and position"),
    [{ uuid, inputNodes }] = doc.materials,
    asset = parseThreeObject(doc);
  const output = writeThreeObject(asset.root);
  expect(Object.keys(inputNodes).sort()).toEqual([
    "normalNode",
    "positionNode",
  ]);
  expect(output.materials[0].inputNodes).toEqual(inputNodes);
  const resource = asset.materials.get(uuid);
  expect(resource.material.reflection.attributes).toContain("normal");
  expect(resource.material.graph.positionOffset).toBeDefined();
  asset.dispose();
});

it("resolves a serialized scalar and links it to a material by UUID as r187 NodeMaterialLoader does", () => {
  // A uniform, a material that uses it, and the opacity uniform r187 links
  const { data, json, opacity } = reference("opacity uniform");
  const native = parseThreeShaderNode(data, new NodeMaterialBuilder());
  const key = native.uniformNames.get(data.uuid);
  expect(native.uniforms[key]).toEqual(0.375);
  const asset = parseThreeMaterial(json);
  expect(
    asset.material.getUniform(asset.nodeUniforms.get(opacity.uuid))[0],
  ).toBe(opacity.value);
  asset.material.dispose();
});
