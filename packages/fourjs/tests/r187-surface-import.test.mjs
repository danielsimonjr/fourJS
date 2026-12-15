import { expect, it } from "vitest";
import * as T from "three/webgpu";
import {
  NodeMaterial,
  NodeMaterialBuilder,
  UnlitMaterial,
  shaderFunctionNode,
  createSubsurfaceMaterial,
} from "@fourjs/materials";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import { getEnvironmentLight, Texture } from "@fourjs/render";
import {
  cubeTexture,
  materialReference,
  float,
  uniform,
  vec4,
  vec3,
} from "three/tsl";
import { parseThreeMaterial, parseThreeObject } from "../src/index.ts";

const surfaceTypes = [
  T.MeshStandardNodeMaterial,
  T.MeshPhysicalNodeMaterial,
  T.LineBasicNodeMaterial,
  T.LineDashedNodeMaterial,
  T.PointsNodeMaterial,
  T.SpriteNodeMaterial,
];
const json = (source) => JSON.parse(JSON.stringify(source.toJSON()));

function expectColor(actual, color) {
  for (const [i, channel] of color.toArray().entries())
    expect(actual[i]).toBeCloseTo(channel, 7);
}

it.each(
  [
    ...surfaceTypes,
    T.MeshStandardMaterial,
    T.MeshPhysicalMaterial,
    T.LineBasicMaterial,
    T.LineDashedMaterial,
    T.PointsMaterial,
    T.SpriteMaterial,
    T.MeshBasicMaterial,
    T.ShadowMaterial,
    T.ShadowNodeMaterial,
    T.MeshToonNodeMaterial,
    T.MeshToonMaterial,
  ].map((Type) => [Type.name, Type]),
)(
  "reads %s tint and family-specific state from the r187 producer",
  (_name, Type) => {
    const source = new Type({
      color: 0x427aab,
      opacity: 0.65,
      transparent: true,
    });
    if ("metalness" in source) {
      source.metalness = 0.32;
      source.roughness = 0.81;
    }
    if ("clearcoat" in source) source.clearcoat = 0.4;
    if ("sizeAttenuation" in source) source.sizeAttenuation = false;
    if ("size" in source) source.size = 9;
    else if ("rotation" in source) source.rotation = Math.PI / 3;
    if ("dashSize" in source) {
      source.dashSize = 0.7;
      source.gapSize = 1.3;
      source.scale = 2.5;
    }
    const { material, lineDash } = parseThreeMaterial(json(source));
    try {
      expectColor(
        material.tint ?? material.color ?? material.baseColor,
        source.color,
      );
      expect(material.opacity).toBe(source.opacity);
      for (const field of [
        "metalness",
        "roughness",
        "clearcoat",
        "sizeAttenuation",
        "size",
      ])
        if (field in source) expect(material[field]).toBe(source[field]);
      if ("rotation" in source && !("size" in source))
        expect(material.rotation).toBe(source.rotation);
      if ("dashSize" in source)
        expect(lineDash).toEqual([
          source.dashSize,
          source.gapSize,
          source.scale,
        ]);
      else expect(lineDash).toBeUndefined();
    } finally {
      source.dispose();
      material.dispose();
    }
  },
);

it.each(surfaceTypes.map((Type) => [Type.name, Type]))(
  "bakes constant %s surface overrides and rejects unsupported graph inputs",
  (_name, Type) => {
    const source = new Type({ transparent: true, opacity: 0.8 });
    source.colorNode = vec4(0.5, 0.2, 0.3, 0.9);
    source.opacityNode = float(0.25);
    // The color and opacity nodes replace the map and alpha map, respectively.
    source.map = new T.Texture();
    source.alphaMap = new T.Texture();
    if ("emissive" in source) {
      source.emissiveNode = vec3(0.1, 0.4, 0.7);
      source.emissiveMap = new T.Texture();
    }
    const { material } = parseThreeMaterial(json(source));
    try {
      expect(material.tint ?? material.color ?? material.baseColor).toEqual(
        source.colorNode.value.toArray(),
      );
      expect(material.opacity).toBe(source.opacityNode.value);
      if (source.emissiveNode)
        expect(material.emissive).toEqual(source.emissiveNode.value.toArray());
      source.opacityNode = uniform(0.1);
      expect(() => parseThreeMaterial(json(source))).toThrow(/constant/);
      source.positionNode = vec3(1, 2, 3);
      expect(() => parseThreeMaterial(json(source))).toThrow(/positionNode/);
    } finally {
      source.map.dispose();
      source.alphaMap.dispose();
      source.emissiveMap?.dispose();
      source.dispose();
      material.dispose();
    }
  },
);

it("reads shared constants from the scene node table", () => {
  const surface = new T.MeshStandardNodeMaterial({ transparent: true });
  const sprite = new T.SpriteNodeMaterial();
  surface.opacityNode = sprite.opacityNode = float(0.6);
  const geometry = new T.BoxGeometry();
  const scene = new T.Scene().add(
    new T.Mesh(geometry, surface),
    new T.Sprite(sprite),
  );
  const asset = parseThreeObject(json(scene));
  try {
    for (const source of [surface, sprite])
      expect(asset.materials.get(source.uuid).material.opacity).toBe(
        source.opacityNode.value,
      );
  } finally {
    asset.dispose();
    surface.dispose();
    sprite.dispose();
    geometry.dispose();
  }
});

it("keeps rotated points outside the square point sprite path", () => {
  const source = new T.PointsNodeMaterial({ rotation: 0.5 });
  expect(() => parseThreeMaterial(json(source))).toThrow(/rotation/);
  source.dispose();
});

it("preserves Material defaults and render state changes across a JSON import", () => {
  const defaults = new T.Material(),
    native = new UnlitMaterial();
  const fields = [
    "transparent",
    "opacity",
    "visible",
    "depthTest",
    "depthWrite",
    "colorWrite",
    "allowOverride",
  ];
  const source = new T.MeshBasicMaterial();
  for (const field of fields) {
    expect(native[field]).toBe(defaults[field]);
    source[field] = field === "opacity" ? 0.25 : !defaults[field];
  }
  const { material } = parseThreeMaterial(json(source));
  for (const field of fields) expect(material[field]).toBe(source[field]);
  defaults.dispose();
  native.dispose();
  source.dispose();
  material.dispose();
});

it.each(
  [
    T.MeshLambertNodeMaterial,
    T.MeshPhongNodeMaterial,
    T.MeshLambertMaterial,
    T.MeshPhongMaterial,
    T.MeshMatcapNodeMaterial,
    T.MeshMatcapMaterial,
  ].map((Type) => [Type.name, Type]),
)("matches %s diffuse and specular controls", (_name, Type) => {
  const source = new Type({ color: 0x47a0ff });
  if ("shininess" in source) source.shininess = 51;
  if ("emissive" in source) source.emissive.setHex(0x336611);
  const { material } = parseThreeMaterial(json(source));
  try {
    expectColor(
      material.getUniform("matcap" in source ? "tint" : "color"),
      source.color,
    );
    if ("emissive" in source)
      expectColor(material.getUniform("emissive"), source.emissive);
    if ("shininess" in source)
      expect(material.getUniform("shininess")[0]).toBe(source.shininess);
    if (source.isMeshLambertNodeMaterial || source.isMeshPhongNodeMaterial) {
      const model = source.setupLightingModel();
      expect(model).toBeInstanceOf(T.PhongLightingModel);
      expect(
        material.reflection.uniforms.some(({ name }) => name === "shininess"),
      ).toBe(model.specular);
    }
  } finally {
    source.dispose();
    material.dispose();
  }
});

it("normalizes PhysicalLightingModel feature switches from the r187 producer", () => {
  for (const weight of [0, 0.25]) {
    const source = new T.MeshPhysicalNodeMaterial({
      clearcoat: weight,
      iridescence: weight,
      anisotropy: weight,
      transmission: weight,
      retroreflectivity: weight,
      diffuseRoughness: weight,
    });
    const model = source.setupLightingModel();
    const { material } = parseThreeMaterial(json(source));
    try {
      expect(model).toBeInstanceOf(T.PhysicalLightingModel);
      for (const field of [
        "clearcoat",
        "iridescence",
        "anisotropy",
        "transmission",
        "diffuseRoughness",
      ])
        expect(material[field] > 0).toBe(model[field]);
      expect(material.retroreflectivity > 0).toBe(model.retroreflection);
    } finally {
      material.dispose();
      source.dispose();
    }
  }
});

it.each(
  [T.MeshNormalNodeMaterial, T.MeshNormalMaterial].map((Type) => [
    Type.name,
    Type,
  ]),
)("selects geometric or vertex normals and preserves %s opacity", (_, Type) => {
  for (const flatShading of [true, false]) {
    const source = new Type({ transparent: true, opacity: 0.3, flatShading });
    const { material } = parseThreeMaterial(json(source));
    expect(material.reflection.attributes.includes("normal")).toBe(
      !source.flatShading,
    );
    expect(material.opacity).toBe(source.opacity);
    source.dispose();
    material.dispose();
  }
});

it("retains MeshBasicNodeMaterial linear albedo when no color graph is supplied", () => {
  const source = new T.MeshBasicNodeMaterial({ color: 0xef0022 });
  const { material } = parseThreeMaterial(json(source));
  const albedo = material.graph.nodes.find(
    (n) => n.kind === "constant" && n.type === "vec4",
  );
  expectColor(albedo.value, source.color);
  source.dispose();
  material.dispose();
});

it("keeps shared NodeMaterialInstance programs independent of per-instance bindings", () => {
  const base = new T.MeshBasicNodeMaterial();
  const gain = materialReference("gain", "float");
  base.opacityNode = gain;
  const instances = [
    new T.NodeMaterialInstance(base),
    new T.NodeMaterialInstance(base),
  ];
  const b = new NodeMaterialBuilder();
  const nativeGain = b.uniform("gain", "float");
  b.output.color = b.vec4(1, 1, 1, nativeGain);
  const shared = b.graph();
  const materials = instances.map(() => new NodeMaterial(shared));
  try {
    for (const [i, value] of [
      [0, 0.25],
      [1, 0.5],
      [0, 0.875],
    ]) {
      instances[i].gain = value;
      materials[i].setUniform("gain", value);
      for (const [idx, instance] of instances.entries()) {
        if (instance.gain === undefined) continue;
        gain.updateReference({ material: instance });
        expect(materials[idx].getUniform("gain")[0]).toBe(
          gain.getValueFromReference(),
        );
      }
      expect(instances[0].customProgramCacheKey()).toBe(
        instances[1].customProgramCacheKey(),
      );
      expect(materials[0].graph).toBe(materials[1].graph);
    }
  } finally {
    for (const item of [...materials, ...instances, base]) item.dispose();
  }
});

it("matches the thickness parameters of MeshSSSNodeMaterial in the native scattering graph", () => {
  const source = new T.MeshSSSNodeMaterial();
  source.thicknessColorNode = vec3(0.5, 0.75, 0.25);
  const material = createSubsurfaceMaterial({
    thicknessColor: source.thicknessColorNode.value.toArray(),
  });
  try {
    expect(material.getUniform("thicknessColor")).toEqual(
      new Float32Array(source.thicknessColorNode.value.toArray()),
    );
    for (const field of [
      "thicknessDistortion",
      "thicknessScale",
      "thicknessAttenuation",
      "thicknessPower",
      "thicknessAmbient",
    ])
      expect(material.getUniform(field)[0]).toBeCloseTo(
        source[field + "Node"].value,
        6,
      );
  } finally {
    source.dispose();
    material.dispose();
  }
});

it("matches GLSLNodeParser function signatures in the typed expression subset", () => {
  const code = "float shade(float a,float b){return a*b;}";
  const expected = new T.GLSLNodeParser().parseFunction(code);
  const fn = shaderFunctionNode(code, [], "glsl");
  expect(fn.name).toBe(expected.name);
  expect(fn.returnType).toBe(expected.type);
  expect(fn.inputs).toEqual(
    expected.inputs.map(({ name, type }) => ({ name, type })),
  );
});

it("passes a cube texture through BasicEnvironmentNode and CubeMapNode without conversion", () => {
  const source = new T.MeshPhongNodeMaterial({ envMap: new T.CubeTexture() });
  const builder = { material: source, context: {} };
  const environment = source.setupEnvironment(builder);
  expect(environment).toBeInstanceOf(T.BasicEnvironmentNode);
  environment.setup(builder);
  const node = builder.context.environment.node;
  expect(node).toBeInstanceOf(T.CubeMapNode);
  const ref = node.setup(builder);
  ref.updateReference(builder);
  const borrowed = new Texture({ dimension: "cube", width: 1, height: 1 });
  const { material } = parseThreeMaterial(json(source), {
    resolveTexture: (uuid) =>
      uuid === ref.getValueFromReference().uuid ? borrowed : undefined,
  });
  try {
    expect(material.getTexture("environmentMap")).toBe(borrowed);
  } finally {
    material.dispose();
    expect(borrowed.disposed).toBe(false);
    borrowed.dispose();
    source.envMap.dispose();
    source.dispose();
  }
});

it("matches BasicLightMapNode scaling, texture selection and alpha preservation on an unlit graph", () => {
  const source = new T.MeshBasicNodeMaterial({
    color: 0xffffff,
    transparent: true,
    lightMap: new T.Texture(),
    map: new T.Texture(),
    alphaMap: new T.Texture(),
  });
  const storage = new Map(
    [source.map, source.alphaMap, source.lightMap].map((texture) => [
      texture.uuid,
      new Texture({ width: 1, height: 1 }),
    ]),
  );
  const texels = new Map([
    [storage.get(source.map.uuid), [0.25, 0.5, 1, 0.4]],
    [storage.get(source.alphaMap.uuid), [0, 0.8, 0, 0]],
    [storage.get(source.lightMap.uuid), [1, 0.5, 0.75, 0]],
  ]);
  const builder = { material: source, context: {} };
  const reference = source.setupLightMap(builder);
  expect(reference).toBeInstanceOf(T.BasicLightMapNode);
  reference.setup(builder);
  const scale = builder.context.irradianceLightMap.bNode.value;
  for (const intensity of [0, 1, 1.5]) {
    source.lightMapIntensity = intensity;
    const { material } = parseThreeMaterial(json(source), {
      resolveTexture: (key) => storage.get(key),
    });
    try {
      const rgba = evaluateScreenGraph(material.graph, {
        uv: [0.5, 0.25],
        sample: (name) => texels.get(material.getTexture(name)),
      });
      const scaled = intensity * scale;
      [0.25 * scaled, 0.25 * scaled, 0.75 * scaled, 0.4 * 0.8].forEach(
        (channel, i) => expect(rgba[i]).toBeCloseTo(channel, 6),
      );
    } finally {
      material.dispose();
    }
  }
  for (const item of [
    source,
    source.map,
    source.alphaMap,
    source.lightMap,
    ...storage.values(),
  ])
    item.dispose();
});

it("resolves one scene environment for both EnvironmentNode radiance and irradiance inputs", () => {
  const source = new T.Scene();
  source.environment = new T.CubeTexture(
    Array.from(
      { length: 6 },
      () => new T.DataTexture(new Uint8Array(16), 2, 2),
    ),
  );
  const material = new T.MeshStandardNodeMaterial();
  const context = {
    lightingModel: {},
    radiance: {
      addAssign(x) {
        this.value = x;
      },
    },
    iblIrradiance: {
      addAssign(x) {
        this.value = x;
      },
    },
  };
  const builder = {
    material,
    context,
    renderer: {},
    environmentNode: cubeTexture(source.environment),
  };
  const reference = material.setupEnvironment(builder);
  expect(reference).toBeInstanceOf(T.EnvironmentNode);
  reference.setup(builder);
  // The isolated r187 branches multiply radiance by intensity and diffuse
  // irradiance by pi and intensity. Both should use the same source image.
  const radiance = context.radiance.value.node.aNode.node;
  const irradiance = context.iblIrradiance.value.node.aNode.aNode.node;
  const asset = parseThreeObject(json(source));
  try {
    const binding = getEnvironmentLight(asset.root);
    for (const map of [radiance, irradiance]) {
      expect(binding.texture).toBe(
        asset.textureResources.resolveTexture(map.value.uuid),
      );
    }
  } finally {
    asset.dispose();
    material.dispose();
    source.environment.dispose();
  }
});

it("bakes r187 scalar PBR inputs instead of sampling the replaced maps", () => {
  for (const Type of [T.MeshPhysicalNodeMaterial, T.MeshStandardNodeMaterial]) {
    const source = new Type();
    const map = new T.Texture();
    const fields = ["roughness", "metalness"];
    if (source.isMeshPhysicalNodeMaterial)
      fields.push(
        "clearcoat",
        "clearcoatRoughness",
        "specularIntensity",
        "iridescence",
        "iridescenceIOR",
        "diffuseRoughness",
        "transmission",
        "thickness",
        "ior",
        "dispersion",
        "retroreflectivity",
        "attenuationDistance",
      );
    for (const field of fields) {
      source[field + "Node"] = float(
        ["ior", "iridescenceIOR", "attenuationDistance"].includes(field)
          ? 1.6
          : 0.4,
      );
      if (field + "Map" in source) source[field + "Map"] = map;
    }
    const { material } = parseThreeMaterial(json(source));
    try {
      for (const field of fields)
        expect(material[field]).toBeCloseTo(source[field + "Node"].value, 6);
      source.roughnessNode = uniform(0.5);
      expect(() => parseThreeMaterial(json(source))).toThrow(
        /roughnessNode requires a constant/,
      );
    } finally {
      material.dispose();
      source.dispose();
      map.dispose();
    }
  }
});

it("reads constant point size, sprite rotation and line dash inputs on their own producers only", () => {
  const point = new T.PointsNodeMaterial();
  const sprite = new T.SpriteNodeMaterial();
  const dashed = new T.LineDashedNodeMaterial();
  point.sizeNode = float(12);
  sprite.rotationNode = float(Math.PI / 4);
  dashed.dashSizeNode = float(1.25);
  dashed.gapSizeNode = float(0.75);
  dashed.dashScaleNode = float(2.25);
  const results = [point, sprite, dashed].map((source) =>
    parseThreeMaterial(json(source)),
  );
  try {
    expect(results[0].material.size).toBe(point.sizeNode.value);
    expect(results[1].material.rotation).toBe(sprite.rotationNode.value);
    expect(results[2].lineDash).toEqual([
      dashed.dashSizeNode.value,
      dashed.gapSizeNode.value,
      dashed.dashScaleNode.value,
    ]);
    point.sizeNode = vec3(2, 3, 1);
    expect(() => parseThreeMaterial(json(point))).toThrow(/sizeNode/);
    expect(() =>
      parseThreeMaterial({ ...json(dashed), type: "LineBasicNodeMaterial" }),
    ).toThrow(/dash/);
  } finally {
    for (const { material } of results) material.dispose();
    for (const item of [point, sprite, dashed]) item.dispose();
  }
});
