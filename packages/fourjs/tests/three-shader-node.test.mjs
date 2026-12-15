import { Group } from "@fourjs/scene";
import { Texture } from "@fourjs/render";
import { NodeMaterial, NodeMaterialBuilder } from "@fourjs/materials";
import { Scene, Mesh, BoxGeometry, DataTexture, Vector3 } from "three";
import {
  MeshBasicNodeMaterial,
  ShadowNodeMaterial,
  MeshNormalNodeMaterial,
  MeshMatcapNodeMaterial,
  MeshToonNodeMaterial,
  NodeObjectLoader,
  NodeLoader,
  NodeMaterialLoader,
  UniformNode,
  MeshLambertNodeMaterial,
  MeshPhongNodeMaterial,
} from "three/webgpu";
import {
  float,
  attribute,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
  uv,
  mix,
  clamp,
  sin,
  normalize,
  max,
  smoothstep,
  color,
} from "three/tsl";
import { expect, it } from "vitest";
import {
  parseThreeShaderNode,
  parseThreeMaterial,
  parseThreeObject,
  writeThreeObject,
} from "../src/index.js";

it("resolves r187 standalone and object graph UUIDs independently of record order and preserves shared uniforms", () => {
  const gain = uniform(0.25),
    colorNode = mix(vec3(0.2, 0.4, 0.8), vec3(0.8, 0.4, 0.2), gain).mul(
      gain.add(1),
    );
  const basic = new MeshBasicNodeMaterial();
  basic.colorNode = colorNode;
  const source = basic.toJSON();
  source.nodes.reverse();
  const single = parseThreeMaterial(source);
  expect(single.material).toBeInstanceOf(NodeMaterial);
  const name = single.nodeUniforms.get(gain.uuid);
  expect([...single.material.getUniform(name)]).toEqual([0.25]);
  expect(
    single.material.graph.nodes.filter((n) => n.kind === "uniform"),
  ).toHaveLength(1);
  single.material.setUniform(name, 0.75);
  expect([...single.material.getUniform(name)]).toEqual([0.75]);
  const scene = new Scene();
  const geometry = new BoxGeometry();
  scene.add(new Mesh(geometry, basic), new Mesh(geometry, basic));
  const second = new MeshBasicNodeMaterial();
  second.colorNode = gain.mul(vec3(0, 1, 1));
  scene.add(new Mesh(geometry, second));
  const loaded = parseThreeObject(scene.toJSON());
  expect(loaded.materials.size).toBe(2);
  const firstNative = loaded.materials.get(basic.uuid),
    otherNative = loaded.materials.get(second.uuid);
  firstNative.material.setUniform(
    firstNative.nodeUniforms.get(gain.uuid),
    0.625,
  );
  expect(
    otherNative.material.getUniform(otherNative.nodeUniforms.get(gain.uuid))[0],
  ).toBe(0.625);
  second.dispose();
  expect(loaded.materials.get(basic.uuid).material.graph).toEqual(
    single.material.graph,
  );
  loaded.dispose();
  single.material.dispose();
  geometry.dispose();
  basic.dispose();
});

it("converts actual scalar and vector colors, swizzles, joins and alpha nodes into surface graphs", () => {
  const fromUv = uv(),
    alpha = uniform(0.75),
    basic = new MeshBasicNodeMaterial({ transparent: true, opacity: 0.25 });
  basic.opacityNode = alpha;
  for (const node of [
    float(0.2),
    vec2(0.2, 0.3),
    vec3(0.2),
    color(0x779911),
    vec4(fromUv, 1, fromUv.x),
    sin(float(1)),
    normalize(vec3(1)),
    max(float(0.1), float(0.2)),
    clamp(float(0.2), 0, 1),
    smoothstep(0, 1, float(0.3)),
  ]) {
    basic.colorNode = node;
    const { material, nodeUniforms } = parseThreeMaterial(basic.toJSON());
    expect(material.opacity).toBe(1);
    expect([...material.getUniform(nodeUniforms.get(alpha.uuid))]).toEqual([
      0.75,
    ]);
    material.dispose();
  }
  const builder = new NodeMaterialBuilder(),
    one = parseThreeShaderNode(alpha.toJSON(), builder),
    two = parseThreeShaderNode(uniform(0.5).toJSON(), builder);
  builder.output.color = builder.vec4(one.expression, two.expression, 0, 1);
  const combined = builder.build({
    uniforms: { ...one.uniforms, ...two.uniforms },
  });
  expect(combined.reflection.uniforms).toHaveLength(2);
  combined.dispose();
  basic.dispose();
});

it("rejects malformed and unsupported serialized graphs before creating a native material", () => {
  const source = float(0.5).add(1).toJSON(),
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
  const basic = new MeshBasicNodeMaterial();
  const material = basic.toJSON();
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
  basic.dispose();
});

it("preserves the distinct packed normal color convention across standalone and scene material records", () => {
  const normal = new MeshNormalNodeMaterial();
  const standalone = parseThreeMaterial(normal.toJSON()).material;
  expect(
    standalone.graph.nodes.some((n) => n.kind === "binary" && n.op === "pow"),
  ).toBe(true);
  const geometry = new BoxGeometry(),
    scene = new Scene().add(new Mesh(geometry, normal));
  const loaded = parseThreeObject(scene.toJSON());
  expect(loaded.materials.get(normal.uuid).material.graph).toEqual(
    standalone.graph,
  );
  loaded.dispose();
  standalone.dispose();
  geometry.dispose();
  normal.dispose();
});

it("reconstructs shared uniform normal and opacity overrides in scene and standalone node JSON", () => {
  const normal = new MeshNormalNodeMaterial({ transparent: true }),
    gain = uniform(0.5);
  normal.normalNode = vec3(0.3, -0.2, 0.4).mul(gain);
  normal.opacityNode = gain.mul(0.6);
  const single = parseThreeMaterial(normal.toJSON());
  const g = new BoxGeometry(),
    source = new Scene().add(new Mesh(g, normal)),
    asset = parseThreeObject(source.toJSON());
  const imported = asset.materials.get(normal.uuid);
  expect(imported.material.graph).toEqual(single.material.graph);
  const key = imported.nodeUniforms.get(gain.uuid);
  expect([...imported.material.getUniform(key)]).toEqual([0.5]);
  expect(imported.material.reflection.attributes).not.toContain("normal");
  expect(imported.nodeUniforms.size).toBe(1);
  normal.colorNode = vec3(1, 0, 0);
  expect(() => parseThreeMaterial(normal.toJSON())).toThrow(/colorNode/);
  asset.dispose();
  single.material.dispose();
  normal.dispose();
  g.dispose();
});

it("imports Lambert and Phong scene and standalone inputs, including shared and inactive uniforms", () => {
  const gain = uniform(0.25),
    geometry = new BoxGeometry();
  for (const Material of [MeshLambertNodeMaterial, MeshPhongNodeMaterial]) {
    const m = new Material({ transparent: true });
    m.colorNode = vec4(0.3, 0.6, 0.8, 0.7).mul(gain);
    m.emissiveNode = vec4(0.3, 0.2, 0.1, 1);
    m.opacityNode = gain;
    if (m.isMeshPhongNodeMaterial) {
      m.specularNode = float(0.5);
      m.shininessNode = gain.mul(8);
    }
    const scene = new Scene().add(new Mesh(geometry, m)),
      asset = parseThreeObject(scene.toJSON()),
      single = parseThreeMaterial(m.toJSON());
    expect(single.material.graph).toEqual(
      asset.materials.get(m.uuid).material.graph,
    );
    expect(single.nodeUniforms.size).toBe(1);
    asset.dispose();
    single.material.dispose();
    m.transparent = false;
    m.colorNode = float(0.6);
    m.emissiveNode = null;
    m.specularNode = null;
    m.shininessNode = null;
    expect(parseThreeMaterial(m.toJSON()).nodeUniforms.size).toBe(0);
    m.normalNode = vec3(1, 0, 0);
    m.positionNode = vec3(0, 1, 0);
    const overridden = parseThreeMaterial(m.toJSON()).material;
    expect(overridden.graph.positionOffset).toBeDefined();
    expect(overridden.reflection.attributes).not.toContain("normal");
    overridden.dispose();
    m.dispose();
  }
  const invalid = new MeshPhongNodeMaterial();
  invalid.shininessNode = vec3(1, 2, 3);
  expect(() => parseThreeMaterial(invalid.toJSON())).toThrow(
    /shininessNode type/,
  );
  geometry.dispose();
  invalid.dispose();
});

it("reads scalar and vector constant ShadowNodeMaterial inputs using r187 component conversion", () => {
  const shadow = new ShadowNodeMaterial({ opacity: 0.8 });
  for (const [input, expected] of [
    [float(0.5), [0.5, 0.5, 0.5, 0.5]],
    [vec2(0.25, 0.5), [0.25, 0.5, 0, 1]],
    [vec3(0.25, 0.5, 0.75), [0.25, 0.5, 0.75, 1]],
    [vec4(0, 0.25, 0.5, 0.75), [0, 0.25, 0.5, 0.75]],
  ]) {
    shadow.colorNode = input;
    const { material } = parseThreeMaterial(shadow.toJSON());
    expect([...material.color]).toEqual(expected);
    expect(material.opacity).toBe(0.8);
    material.dispose();
  }
  shadow.opacityNode = uniform(0.25);
  expect(() => parseThreeMaterial(shadow.toJSON())).toThrow(
    /requires a constant/,
  );
  shadow.opacityNode = null;
  shadow.positionNode = vec3(1);
  expect(() => parseThreeMaterial(shadow.toJSON())).toThrow(/positionNode/);
  shadow.dispose();
});

it("imports matcap color expression dimensions and binds only active opacity inputs", () => {
  const m = new MeshMatcapNodeMaterial();
  const gain = uniform(0.75);
  m.opacityNode = gain;
  for (const node of [
    float(0.5),
    vec2(0.5, 0.1),
    vec3(0.5, 0.2, 0.3),
    vec4(0.8, 0.2, 0.3, 0.75),
  ]) {
    m.colorNode = node;
    const asset = parseThreeMaterial(m.toJSON());
    expect(asset.nodeUniforms.has(gain.uuid)).toBe(false);
    asset.material.dispose();
  }
  m.transparent = true;
  m.opacityNode = vec3(gain, 0.5, 1);
  const asset = parseThreeMaterial(m.toJSON());
  expect([
    ...asset.material.getUniform(asset.nodeUniforms.get(gain.uuid)),
  ]).toEqual([0.75]);
  asset.material.dispose();
  for (const position of [float(1), vec2(1), vec3(1), vec4(1)]) {
    m.positionNode = position;
    const moved = parseThreeMaterial(m.toJSON());
    expect(moved.material.graph.positionOffset).toBeDefined();
    moved.material.dispose();
  }
  m.outputNode = vec3(1);
  expect(() => parseThreeMaterial(m.toJSON())).toThrow(/outputNode/);
  m.dispose();
});

it("exports shared matcap node identities with current uniform data and repeatable output", () => {
  const scene = new Scene(),
    geometry = new BoxGeometry();
  const gain = uniform(0.25);
  for (let i = 0; i < 2; i++) {
    const m = new MeshMatcapNodeMaterial();
    m.colorNode = gain;
    scene.add(new Mesh(geometry, m));
  }
  const input = scene.toJSON();
  const asset = parseThreeObject(input);
  const a = asset.materials.values().next().value;
  a.material.setUniform(a.nodeUniforms.get(gain.uuid), 0.625);
  const output = writeThreeObject(asset.root);
  expect(
    output.nodes.map((n) => n.uuid).sort((a, b) => a.localeCompare(b)),
  ).toEqual(input.nodes.map((n) => n.uuid).sort((a, b) => a.localeCompare(b)));
  expect(output.nodes.find((n) => n.uuid === gain.uuid)).toMatchObject({
    uuid: gain.uuid,
    value: 0.625,
  });
  expect(output.materials.map((m) => m.inputNodes.colorNode)).toEqual([
    gain.uuid,
    gain.uuid,
  ]);
  // The pinned r187 loader also fails on its producer's own nonempty graph.
  const loader = new NodeObjectLoader()
    .setNodes({ UniformNode })
    .setNodeMaterials({ MeshMatcapNodeMaterial });
  expect(() => loader.parse(input)).toThrow(/uuid/);
  expect(() => loader.parse(output)).toThrow(/uuid/);
  output.nodes.find((n) => n.uuid === gain.uuid).value = 0;
  expect(
    writeThreeObject(asset.root).nodes.find((n) => n.uuid === gain.uuid).value,
  ).toBe(0.625);
  asset.dispose();
  geometry.dispose();
  for (const mesh of scene.children) mesh.material.dispose();
});

it("requires external matcap resource records and respects caller image replacements", () => {
  const tex = new DataTexture(Uint8Array.of(10, 20, 30, 255), 1, 1);
  const material = new MeshMatcapNodeMaterial({ matcap: tex });
  const mesh = new Mesh(new BoxGeometry(), material);
  const input = mesh.toJSON();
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
  tex.dispose();
  mesh.geometry.dispose();
  material.dispose();
});

it("rejects divergent live values when independently imported graphs reuse one UUID", () => {
  const gain = uniform(0.25),
    m = new MeshMatcapNodeMaterial();
  m.colorNode = gain;
  const mesh = new Mesh(new BoxGeometry(), m),
    input = mesh.toJSON();
  const a = parseThreeObject(input),
    b = parseThreeObject(input);
  const target = b.materials.get(m.uuid);
  target.material.setUniform(target.nodeUniforms.get(gain.uuid), 0.5);
  const group = new Group();
  group.add(a.root, b.root);
  expect(() => writeThreeObject(group)).toThrow(/Conflicting Three graph node/);
  a.dispose();
  b.dispose();
  mesh.geometry.dispose();
  m.dispose();
});

it("exports a shared embedded capture and graph sampler once with live RGB components", () => {
  const map = new DataTexture(Uint8Array.of(220, 40, 20, 255), 1, 1);
  const gain = uniform(new Vector3(1, 0.5, 0.25));
  const scene = new Scene(),
    g = new BoxGeometry();
  for (let i = 0; i < 2; i++) {
    const m = new MeshMatcapNodeMaterial({ matcap: map });
    m.colorNode = vec4(texture(map).rgb.mul(gain), 0.75);
    scene.add(new Mesh(g, m));
  }
  const json = scene.toJSON(),
    asset = parseThreeObject(json);
  const first = asset.materials.values().next().value;
  first.material.setUniform(
    first.nodeUniforms.get(gain.uuid),
    [0.25, 0.75, 0.5],
  );
  json.images[0].url.data[0] = 11;
  const out = writeThreeObject(asset.root);
  expect(out.textures).toHaveLength(1);
  expect(out.images).toHaveLength(1);
  expect(out.images[0].url.data[0]).toBe(220);
  expect(out.nodes.find((n) => n.uuid === gain.uuid).value).toEqual([
    0.25, 0.75, 0.5,
  ]);
  out.images[0].url.data[0] = 9;
  expect(writeThreeObject(asset.root).images[0].url.data[0]).toBe(220);
  asset.dispose();
  g.dispose();
  map.dispose();
  for (const mesh of scene.children) mesh.material.dispose();
});

it("imports toon node inputs with Three component conversion and ignores overridden surface maps", () => {
  const m = new MeshToonNodeMaterial({ opacity: 0.75 });
  for (const [node, expected] of [
    [float(0.5), [0.5, 0.5, 0.5]],
    [vec2(0.25, 0.5), [0.25, 0.5, 0]],
    [vec4(0.25, 0.5, 0.75, 1), [0.25, 0.5, 0.75]],
  ]) {
    m.emissiveNode = node;
    m.colorNode = vec4(0.25, 0.5, 0.75, 0.375);
    m.opacityNode = float(0.25);
    const a = parseThreeMaterial({
      ...m.toJSON(),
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
  m.emissiveNode = uniform(0.25);
  const live = parseThreeMaterial(m.toJSON());
  expect(live.nodeUniforms.has(m.emissiveNode.uuid)).toBe(true);
  live.material.dispose();
  m.dispose();
});

it("exports shared toon uniforms and source textures after live vector edits", () => {
  const m = new MeshToonNodeMaterial({ transparent: true });
  const gain = uniform(new Vector3(0.2, 0.5, 0.7));
  const ramp = new DataTexture(Uint8Array.of(90, 80, 50, 255), 1, 1);
  m.gradientMap = ramp;
  m.emissiveNode = vec2(gain.x, gain.z);
  m.opacityNode = gain;
  m.colorNode = vec2(gain.y, gain.x);
  const scene = new Scene(),
    geom = new BoxGeometry();
  scene.add(new Mesh(geom, m));
  const asset = parseThreeObject(scene.toJSON());
  const source = asset.materials.get(m.uuid);
  source.material.setUniform(
    source.nodeUniforms.get(gain.uuid),
    [0.25, 0.5, 0.75],
  );
  const output = writeThreeObject(asset.root);
  expect(output.materials[0].gradientMap).toBe(ramp.uuid);
  expect(output.nodes.find((n) => n.uuid === gain.uuid).value).toEqual([
    0.25, 0.5, 0.75,
  ]);
  const restored = parseThreeObject(output);
  const round = restored.materials.values().next().value;
  expect([
    ...round.material.getUniform(round.nodeUniforms.get(gain.uuid)),
  ]).toEqual([0.25, 0.5, 0.75]);
  expect(output.images).toHaveLength(1);
  restored.dispose();
  asset.dispose();
  geom.dispose();
  m.dispose();
  ramp.dispose();
});

it("retains constant and geometry-based toon normal and position inputs even without surface expressions", () => {
  const m = new MeshToonNodeMaterial();
  m.normalNode = vec3(0.25, -0.5, 0.75);
  const normalOnly = parseThreeMaterial(m.toJSON());
  expect(normalOnly.material).toBeInstanceOf(NodeMaterial);
  normalOnly.material.dispose();
  m.positionNode = attribute("position", "vec3").add(
    attribute("normal", "vec3").mul(0.1),
  );
  const mesh = new Mesh(new BoxGeometry(), m),
    asset = parseThreeObject(mesh.toJSON());
  const output = writeThreeObject(asset.root);
  expect(output.materials[0].inputNodes).toEqual({
    normalNode: m.normalNode.uuid,
    positionNode: m.positionNode.uuid,
  });
  const resource = asset.materials.get(m.uuid);
  expect(resource.material.reflection.attributes).toContain("normal");
  expect(resource.material.graph.positionOffset).toBeDefined();
  asset.dispose();
  mesh.geometry.dispose();
  m.dispose();
});

it("resolves a serialized scalar despite r187 NodeLoader's read-only UUID and matches NodeMaterialLoader linkage", () => {
  const alpha = uniform(0.375),
    data = alpha.toJSON();
  const loader = new NodeLoader().setNodes({ UniformNode });
  expect(() => loader.parse(data)).toThrow(/uuid/);
  const native = parseThreeShaderNode(data, new NodeMaterialBuilder());
  const key = native.uniformNames.get(alpha.uuid);
  expect(native.uniforms[key]).toEqual(alpha.value);
  const basic = new MeshBasicNodeMaterial({ transparent: true });
  basic.opacityNode = alpha;
  const json = basic.toJSON();
  const ref = new NodeMaterialLoader()
    .setNodeMaterials({ MeshBasicNodeMaterial })
    .setNodes({ [alpha.uuid]: alpha })
    .parse(json);
  const asset = parseThreeMaterial(json);
  expect(ref.opacityNode).toBe(alpha);
  expect(
    asset.material.getUniform(asset.nodeUniforms.get(ref.opacityNode.uuid))[0],
  ).toBe(ref.opacityNode.value);
  asset.material.dispose();
  ref.dispose();
  basic.dispose();
});
