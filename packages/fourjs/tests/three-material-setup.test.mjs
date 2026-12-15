import { Texture } from "@fourjs/render";
import {
  NodeMaterialBuilder,
  shaderMeshNormals,
  createSubsurfaceMaterial,
} from "@fourjs/materials";
import { expect, it } from "vitest";
import * as W from "three/webgpu";
import * as L from "three/tsl";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import { parseThreeMaterial } from "../src/three-material.js";

function builder(material) {
  const geometry = new W.BoxGeometry();
  geometry.setAttribute(
    "color",
    new W.BufferAttribute(new Float32Array(24 * 4), 4),
  );
  const b = new W.GLSLNodeBuilder(new W.Mesh(geometry, material), {
    backend: {},
    debug: { diagnostics: {} },
    hasFeature: () => false,
    hasCompatibility: () => false,
    getMRT: () => null,
    getRenderTarget: () => null,
    depth: true,
    lighting: { enabled: true },
  });
  b.lightsNode = new W.LightsNode();
  b.camera = new W.PerspectiveCamera();
  return b;
}

it("installs node positions, vertex colors and both discard rules before opaque assignment", () => {
  const source = new W.MeshBasicNodeMaterial({
    alphaTest: 0.5,
    alphaHash: true,
    vertexColors: true,
    opacity: 0.6,
  });
  source.positionNode = L.vec3(1, 2, 3);
  source.colorNode = L.vec4(1, 0.25, 0.5, 0.8);
  source.opacityNode = L.float(0.7);
  const b = builder(source);
  b.addStack();
  source.setupPosition(b);
  source.setupDiffuseColor(b);
  const statements = b.removeStack().nodes;
  const tests = statements.filter((n) => n.isConditionalNode || n.condNode);
  const color = statements.find(
    (n) => n.targetNode?.name === "DiffuseColor",
  ).sourceNode;
  const position = statements.find(
    (n) => n.targetNode?.name === "positionLocal",
  ).sourceNode;
  const { material } = parseThreeMaterial(source.toJSON());
  const graph = material.graph;
  const offset = graph.nodes[graph.positionOffset];
  expect(offset.op).toBe("subtract");
  expect(graph.nodes[offset.left].value).toEqual(position.node.value.toArray());
  expect(graph.nodes[offset.right].name).toBe("position");
  expect(color.op).toBe("*");
  expect(color.bNode).toBeInstanceOf(W.VertexColorNode);
  expect(material.reflection.attributes).toContain("color");
  expect(material.opacity).toBe(1);
  expect(
    graph.nodes.some(
      (n) => n.kind === "constant" && n.value[0] === source.opacityNode.value,
    ),
  ).toBe(true);
  expect(graph.alphaDiscard.opaque).toBe(
    statements.at(-1).sourceNode.value === 1,
  );
  expect(graph.alphaDiscard.cutoff).toBe(source[tests[0].condNode.bNode.scope]);
  for (const shader of [
    emitShaderGraphGlsl(graph).fragment,
    emitShaderGraphWgsl(graph).code,
  ]) {
    const cutoff = shader.indexOf(
      "if (alpha " + tests[0].condNode.op + " 0.5)",
    );
    const hash = shader.indexOf(
      "if (alpha " + tests[1].condNode.op + " hashThreshold(",
    );
    expect(cutoff).toBeGreaterThan(-1);
    expect(hash).toBeGreaterThan(cutoff);
  }
  material.dispose();
  source.dispose();
  b.geometry.dispose();
});

it("preserves the opacity input for alpha testing, uses a smooth threshold only with coverage and retains sampled alpha", () => {
  const source = new W.MeshBasicNodeMaterial({
    alphaTest: 0.5,
    alphaToCoverage: true,
    opacity: 0.8,
  });
  source.opacityNode = L.float(0.6);
  const b = builder(source);
  b.addStack();
  source.setupDiffuseColor(b);
  const nodes = b.removeStack().nodes;
  const smooth = nodes.find((n) => n.sourceNode?.method === "smoothstep");
  const { material } = parseThreeMaterial(source.toJSON());
  expect(material.graph.alphaDiscard.smooth).toBe(Boolean(smooth));
  expect(material.graph.alphaDiscard.opaque).toBe(b.isOpaque());
  expect(emitShaderGraphGlsl(material.graph).fragment).toContain(
    "alpha = smoothstep(0.5",
  );
  expect(evaluateScreenGraph(material.graph, {}).at(-1)).toBeCloseTo(
    source.opacityNode.value,
  );
  material.dispose();
  source.dispose();
  b.geometry.dispose();
});

it("keeps base and instance setup on the same unlit graph, with no extra lighting terms", () => {
  const ref = new W.NodeMaterial();
  const instance = new W.NodeMaterialInstance(ref);
  ref.positionNode = L.vec3(0.25, 0, 0);
  ref.colorNode = L.vec4(1, 0.5, 0.25, 0.375);
  const source = new W.MeshBasicNodeMaterial({ transparent: true });
  source.positionNode = ref.positionNode;
  source.colorNode = ref.colorNode;
  const { material } = parseThreeMaterial(source.toJSON());
  const setups = [builder(ref), builder(ref), builder(instance)];
  ref.setup(setups[0]);
  ref.build(setups[1]);
  instance.build(setups[2]);
  for (const b of setups) {
    const position = b.context.position.nodes.at(-1).sourceNode.node;
    const offset = material.graph.nodes[material.graph.positionOffset];
    expect(material.graph.nodes[offset.left].value).toEqual(
      position.value.toArray(),
    );
    const diffuse = b.flowNodes.fragment[0].nodes.find(
      (n) => n.targetNode?.name === "DiffuseColor",
    );
    expect(
      material.graph.nodes.some(
        (n) =>
          n.kind === "constant" &&
          n.value.every(
            (v, i) => v === diffuse.sourceNode.node.value.toArray()[i],
          ),
      ),
    ).toBe(true);
    b.geometry.dispose();
  }
  const b = setups[0];
  b.addStack();
  ref.setupVariants(b);
  expect(b.removeStack().nodes).toEqual([]);
  expect(ref.setupLightingModel(b)).toBeUndefined();
  expect(ref.setupLighting(b).node).toBe(ref.setupOutgoingLight().node);
  expect(material.graph.nodes.some((n) => n.kind === "light")).toBe(false);
  for (const value of [ref, instance, source, material]) value.dispose();
});

it("applies premultiplication to RGB after the pass-through fog stage", () => {
  const source = new W.MeshBasicNodeMaterial({
    transparent: true,
    blending: W.MultiplyBlending,
    premultipliedAlpha: true,
  });
  const input = L.vec4(0.4, 0.8, 0.1, 0.25);
  source.colorNode = input;
  const b = builder(source);
  b.setShaderStage("fragment");
  expect(source.setupFog(b, input)).toBe(input);
  const out = source.setupOutput(b, input);
  const ref = source.setupPremultipliedAlpha(b, input);
  expect(b.flowStagesNode(out, "vec4").result).toBe(
    b.flowStagesNode(ref, "vec4").result,
  );
  expect(
    b.codes.fragment.some((n) =>
      n.code.includes("color.xyz * vec3( color.w )"),
    ),
  ).toBe(true);
  const { material } = parseThreeMaterial(source.toJSON());
  const rgba = evaluateScreenGraph(material.graph, {
    uniforms: { threeMaterialOpacity: material.opacity },
  });
  const { x, y, z, w } = input.value;
  expect(rgba).toEqual([x * w, y * w, z * w, w]);
  material.dispose();
  source.dispose();
  b.geometry.dispose();
});

function collectAssignments(b, setup) {
  b.addStack();
  setup();
  return Object.fromEntries(
    b
      .removeStack()
      .nodes.filter((n) => n.targetNode)
      .map((n) => [n.targetNode.name || n.targetNode.components, n.sourceNode]),
  );
}

it("builds the basic light map and AO product from independent channels without dimming coverage", () => {
  const source = new W.MeshBasicNodeMaterial({
    lightMap: new W.Texture(),
    aoMap: new W.Texture(),
    aoMapIntensity: 0.75,
    lightMapIntensity: 2,
    transparent: true,
  });
  source.colorNode = L.vec4(0.5, 0.25, 1, 0.4);
  const b = builder(source);
  const model = source.setupLightingModel();
  expect(model.constructor.name).toBe("BasicLightingModel");
  const statements = collectAssignments(b, () =>
    source.setupAmbientOcclusion(b),
  );
  const ao = Object.values(statements)[0].setup(b);
  const lights = source.setupMaterialLightings(b);
  const lightMap = source.setupLightMap(b);
  expect(lights.map((n) => n.constructor.name)).toEqual([
    lightMap.constructor.name,
    "AONode",
  ]);
  lightMap.setup(b);
  const factor = b.context.irradianceLightMap.bNode.value;
  const albedo = source.setupOutgoingLight();
  expect(albedo.components).toBe("xyz");
  const baked = new Texture({ width: 1, height: 1 }),
    mask = new Texture({ width: 1, height: 1 });
  const { material } = parseThreeMaterial(source.toJSON(), {
    resolveTexture: (id) => (id === source.aoMap.uuid ? mask : baked),
  });
  expect(material.reflection.textures).toHaveLength(lights.length);
  for (const occlusion of [0, 0.3, 1]) {
    const result = evaluateScreenGraph(material.graph, {
      uv: [0.5, 0.5],
      sample: (name) =>
        material.getTexture(name) === mask
          ? [occlusion, 0, 1, 1]
          : [1, 0.8, 0.6, 0],
    });
    const visibility =
      (occlusion - ao.aNode.aNode.bNode.value) *
        source[ao.aNode.bNode.property] +
      ao.bNode.value;
    const scale = visibility * source.lightMapIntensity * factor;
    [0.5 * scale, 0.2 * scale, 0.6 * scale, 0.4].forEach((v, i) =>
      expect(result[i]).toBeCloseTo(v, 6),
    );
  }
  for (const value of [
    material,
    baked,
    mask,
    source.lightMap,
    source.aoMap,
    source,
    b.geometry,
  ])
    value.dispose();
});

it("passes the configured environment and geometric normals to basic and Lambert lighting", () => {
  const image = new W.CubeTexture();
  image.mapping = W.CubeRefractionMapping;
  const basic = new W.MeshBasicNodeMaterial({
    envMap: image,
    refractionRatio: 0.76,
    reflectivity: 0.6,
  });
  const lambert = new W.MeshLambertNodeMaterial({
    envMap: image,
    refractionRatio: 0.76,
    reflectivity: 0.6,
  });
  const b = builder(basic),
    l = builder(lambert);
  const root = new W.NodeMaterial();
  root.envMap = image;
  const env = root.setupEnvironment(b);
  env.updateReference(b);
  expect(env.getValueFromReference()).toBe(image);
  root.dispose();
  const normal = basic.setupNormal();
  expect(normal.rawInputs[0]).toBe(L.normalViewGeometry);
  const native = new Texture({ width: 1, height: 1, dimension: "cube" });
  for (const [source, reference, factory] of [
    [basic, basic.setupEnvironment(b), b],
    [lambert, lambert.setupEnvironment(l), l],
  ]) {
    expect(reference).toBeInstanceOf(W.BasicEnvironmentNode);
    reference.envNode.updateReference(factory);
    const { material } = parseThreeMaterial(source.toJSON(), {
      resolveTexture: (id) =>
        id === reference.envNode.getValueFromReference().uuid
          ? native
          : undefined,
    });
    expect(material.getTexture("environmentMap")).toBe(native);
    expect(material.getUniform("refractionRatio")[0]).toBeCloseTo(
      source.refractionRatio,
    );
    expect(material.getUniform("reflectivity")[0]).toBeCloseTo(
      source.reflectivity,
    );
    expect(material.reflection.attributes).toContain("normal");
    expect(emitShaderGraphGlsl(material.graph).fragment).toContain("refract(");
    expect(emitShaderGraphWgsl(material.graph).code).toContain("refract(");
    material.dispose();
  }
  for (const value of [image, native, basic, lambert, b.geometry, l.geometry])
    value.dispose();
});

it("selects the Phong lobe, shininess floor and specular input only on the specular family", () => {
  const lambert = new W.MeshLambertNodeMaterial();
  const phong = new W.MeshPhongNodeMaterial({
    shininess: 0,
    specular: 0x123456,
  });
  const b = builder(phong);
  const values = collectAssignments(b, () => phong.setupVariants(b));
  for (const [source, model] of [
    [phong, phong.setupLightingModel()],
    [lambert, lambert.setupLightingModel()],
  ]) {
    const { material } = parseThreeMaterial(source.toJSON());
    expect(
      material.reflection.uniforms.some((u) => u.name === "shininess"),
    ).toBe(model.specular);
    if (model.specular) {
      const floor = values.Shininess.bNode.value;
      expect(
        material.graph.nodes.some(
          (n) =>
            n.kind === "binary" &&
            n.op === values.Shininess.method &&
            material.graph.nodes[n.right].value?.[0] === floor,
        ),
      ).toBe(true);
      expect(material.getUniform("specular")).toEqual(
        new Float32Array(source[values.SpecularColor.scope].toArray()),
      );
    }
    material.dispose();
    source.dispose();
  }
  b.geometry.dispose();
});

it("derives physical dielectric reflectance from IOR and installs clearcoat variants only when active", () => {
  const standard = new W.MeshStandardNodeMaterial({
    roughness: 0.2,
    metalness: 0.4,
  });
  const physical = new W.MeshPhysicalNodeMaterial({
    roughness: 0.5,
    metalness: 0.9,
    ior: 1.6,
    clearcoat: 0.35,
    transmission: 0.4,
  });
  // MeshPhysicalNodeMaterial serializes an authored IOR node, but its plain
  // .ior field is omitted by Material.toJSON in this release.
  physical.iorNode = L.float(physical.ior);
  const s = builder(standard),
    p = builder(physical);
  const std = collectAssignments(s, () => standard.setupSpecular());
  const phys = collectAssignments(p, () => physical.setupSpecular());
  const a = collectAssignments(s, () => standard.setupVariants(s));
  const b = collectAssignments(p, () => physical.setupVariants(p));
  const plain = parseThreeMaterial(standard.toJSON()).material;
  const coated = parseThreeMaterial(physical.toJSON()).material;
  expect(plain.dielectricReflectance).toBe(std.SpecularColor.value.x);
  expect(coated.ior).toBeCloseTo(phys.IOR.node.value);
  expect(coated.dielectricReflectance).toBeCloseTo(
    ((physical.ior - 1) / (physical.ior + 1)) ** 2,
  );
  for (const [source, material, values] of [
    [standard, plain, a],
    [physical, coated, b],
  ]) {
    expect(material.metalness).toBe(source[values.Metalness.scope]);
    expect(material.clearcoat > 0).toBe(Boolean(values.Clearcoat));
    expect(material.transmission > 0).toBe(Boolean(values.Transmission));
  }
  expect(plain.clearcoat > 0).toBe(standard.setupLightingModel().clearcoat);
  expect(coated.clearcoat).toBe(physical[b.Clearcoat.scope]);
  physical.clearcoatNormalNode = L.vec3(0, 1, 0);
  physical.normalNode = L.vec3(0, 0, 1);
  const baseNormal = physical.setupNormal();
  const normal = physical.setupClearcoatNormal();
  physical.setup(p);
  expect(p.context.setupClearcoatNormal().node.node).toBe(normal.node);
  const g = new NodeMaterialBuilder();
  const normals = shaderMeshNormals(g, {
    modelViewNormal: g.uniform("normalMatrix", "mat3"),
    viewMatrix: g.uniform("viewMatrix", "mat4"),
    viewPosition: g.attribute("position"),
    clearcoat: g.constant([0, 1, 0]),
    surface: g.constant([0, 0, 1]),
  });
  g.output.color = g.vec4(normals.clearcoat.add(normals.view), 1);
  expect(g.graph().nodes[normals.view.nodeId].value).toEqual(
    baseNormal.node.value.toArray(),
  );
  expect(g.graph().nodes[normals.clearcoat.nodeId].value).toEqual(
    normal.node.value.toArray(),
  );
  for (const value of [
    plain,
    coated,
    physical,
    standard,
    p.geometry,
    s.geometry,
  ])
    value.dispose();
});

it("matches matcap fallback gradient endpoints and sRGB-packed normal visualization", () => {
  const matcap = new W.MeshMatcapNodeMaterial();
  const normal = new W.MeshNormalNodeMaterial({ opacity: 0.25 });
  const b = builder(matcap);
  const gradient = Object.values(
    collectAssignments(b, () => matcap.setupVariants(b)),
  )[0].bNode.node.node;
  const packed = collectAssignments(b, () =>
    normal.setupDiffuseColor(),
  ).DiffuseColor;
  const grey = parseThreeMaterial(matcap.toJSON()).material;
  const rgb = parseThreeMaterial(normal.toJSON()).material;
  const constants = grey.graph.nodes
    .filter((n) => n.kind === "constant")
    .flatMap((n) => n.value);
  expect(constants).toContain(gradient.aNode.value);
  expect(
    constants.some(
      (n) => Math.abs(n + gradient.aNode.value - gradient.bNode.value) < 1e-7,
    ),
  ).toBe(true);
  expect(rgb.opacity).toBe(normal[packed.colorNode.nodes[1].scope]);
  expect(
    rgb.graph.nodes.some((n) => n.kind === "binary" && n.op === "pow"),
  ).toBe(packed.source === W.SRGBColorSpace);
  for (const value of [b.geometry, matcap, normal, grey, rgb]) value.dispose();
});

it("selects toon ramp, shadow receiver and scattering inputs for the corresponding r187 lighting models", () => {
  const toon = new W.MeshToonNodeMaterial({ gradientMap: new W.Texture() });
  const shadow = new W.ShadowNodeMaterial({ opacity: 0.4 });
  const sss = new W.MeshSSSNodeMaterial();
  sss.thicknessColorNode = L.vec3(1, 0.3, 0.2);
  const ramp = new Texture({ width: 2, height: 1 });
  const toonModel = toon.setupLightingModel();
  const shadowModel = shadow.setupLightingModel();
  const scatterModel = sss.setupLightingModel();
  const cell = parseThreeMaterial(toon.toJSON(), {
    resolveTexture: () => ramp,
  }).material;
  const receiver = parseThreeMaterial(shadow.toJSON()).material;
  const scatter = createSubsurfaceMaterial({
    thicknessColor: sss.thicknessColorNode.value.toArray(),
  });
  expect(toonModel.constructor.name).toBe("ToonLightingModel");
  expect(cell.gradientMap).toBe(ramp);
  expect(receiver.shadowOnly).toBe("shadowNode" in shadowModel);
  expect(receiver.opacity).toBe(shadow.opacity);
  expect(
    scatter.reflection.uniforms.some((u) => u.name === "thicknessColor"),
  ).toBe(scatterModel.useSSS);
  for (const value of [
    toon.gradientMap,
    toon,
    shadow,
    sss,
    cell,
    receiver,
    scatter,
    ramp,
  ])
    value.dispose();
});
