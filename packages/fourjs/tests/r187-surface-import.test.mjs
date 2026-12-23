import { expect, it } from "vitest";
import {
  NodeMaterial,
  NodeMaterialBuilder,
  UnlitMaterial,
  shaderFunctionNode,
  createSubsurfaceMaterial,
} from "@fourjs/materials";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import { getEnvironmentLight, Texture } from "@fourjs/render";
import { parseThreeMaterial, parseThreeObject } from "../src/index.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

const surfaceTypes = [
  "MeshStandardNodeMaterial",
  "MeshPhysicalNodeMaterial",
  "LineBasicNodeMaterial",
  "LineDashedNodeMaterial",
  "PointsNodeMaterial",
  "SpriteNodeMaterial",
];

function expectColor(actual, color) {
  for (const [i, channel] of color.entries())
    expect(actual[i]).toBeCloseTo(channel, 7);
}

it.each([
  ...surfaceTypes,
  "MeshStandardMaterial",
  "MeshPhysicalMaterial",
  "LineBasicMaterial",
  "LineDashedMaterial",
  "PointsMaterial",
  "SpriteMaterial",
  "MeshBasicMaterial",
  "ShadowMaterial",
  "ShadowNodeMaterial",
  "MeshToonNodeMaterial",
  "MeshToonMaterial",
])("reads %s tint and family-specific state from the r187 producer", (name) => {
  const { json, color, state, lineDash: dash } = reference(`${name} state`);
  const { material, lineDash } = parseThreeMaterial(json);
  try {
    expectColor(material.tint ?? material.color ?? material.baseColor, color);
    for (const [field, value] of Object.entries(state))
      expect(material[field], field).toBe(value);
    expect(lineDash).toEqual(dash);
  } finally {
    material.dispose();
  }
});

it.each(surfaceTypes)(
  "bakes constant %s surface overrides and rejects unsupported graph inputs",
  (name) => {
    // The color and opacity nodes replace the map and alpha map, respectively.
    const source = reference(`${name} nodes`);
    const { material } = parseThreeMaterial(source.constant);
    try {
      expect(material.tint ?? material.color ?? material.baseColor).toEqual(
        source.color,
      );
      expect(material.opacity).toBe(source.opacity);
      if (source.emissive) expect(material.emissive).toEqual(source.emissive);
      expect(() => parseThreeMaterial(source.uniform)).toThrow(/constant/);
      expect(() => parseThreeMaterial(source.position)).toThrow(/positionNode/);
    } finally {
      material.dispose();
    }
  },
);

it("reads shared constants from the scene node table", () => {
  const { json, materials } = reference("shared opacity scene");
  const asset = parseThreeObject(json);
  try {
    for (const uuid of materials)
      expect(asset.materials.get(uuid).material.opacity).toBe(0.6);
  } finally {
    asset.dispose();
  }
});

it("keeps rotated points outside the square point sprite path", () => {
  expect(() => parseThreeMaterial(reference("rotated points"))).toThrow(
    /rotation/,
  );
});

it("preserves Material defaults and render state changes across a JSON import", () => {
  const { defaults, changed, json } = reference("render state");
  const native = new UnlitMaterial();
  for (const [field, value] of Object.entries(defaults))
    expect(native[field], field).toBe(value);
  const { material } = parseThreeMaterial(json);
  for (const [field, value] of Object.entries(changed))
    expect(material[field], field).toBe(value);
  native.dispose();
  material.dispose();
});

it.each([
  "MeshLambertNodeMaterial",
  "MeshPhongNodeMaterial",
  "MeshLambertMaterial",
  "MeshPhongMaterial",
  "MeshMatcapNodeMaterial",
  "MeshMatcapMaterial",
])("matches %s diffuse and specular controls", (name) => {
  const source = reference(`${name} controls`);
  const { material } = parseThreeMaterial(source.json);
  try {
    expectColor(
      material.getUniform(source.matcap ? "tint" : "color"),
      source.color,
    );
    if (source.emissive)
      expectColor(material.getUniform("emissive"), source.emissive);
    if (source.shininess !== undefined)
      expect(material.getUniform("shininess")[0]).toBe(source.shininess);
    // PhongLightingModel.specular of the r187 node materials
    if (source.specular !== undefined)
      expect(
        material.reflection.uniforms.some(({ name }) => name === "shininess"),
      ).toBe(source.specular);
  } finally {
    material.dispose();
  }
});

it("normalizes PhysicalLightingModel feature switches from the r187 producer", () => {
  for (const weight of [0, 0.25]) {
    const { json, model } = reference(`physical weight ${weight}`);
    const { material } = parseThreeMaterial(json);
    try {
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
    }
  }
});

it.each(["MeshNormalNodeMaterial", "MeshNormalMaterial"])(
  "selects geometric or vertex normals and preserves %s opacity",
  (name) => {
    for (const flatShading of [true, false]) {
      const { material } = parseThreeMaterial(
        reference(`${name} flatShading=${flatShading}`),
      );
      expect(material.reflection.attributes.includes("normal")).toBe(
        !flatShading,
      );
      expect(material.opacity).toBe(0.3);
      material.dispose();
    }
  },
);

it("retains MeshBasicNodeMaterial linear albedo when no color graph is supplied", () => {
  const { json, color } = reference("basic color");
  const { material } = parseThreeMaterial(json);
  const albedo = material.graph.nodes.find(
    (n) => n.kind === "constant" && n.type === "vec4",
  );
  expectColor(albedo.value, color);
  material.dispose();
});

it("keeps shared NodeMaterialInstance programs independent of per-instance bindings", () => {
  const b = new NodeMaterialBuilder();
  const nativeGain = b.uniform("gain", "float");
  b.output.color = b.vec4(1, 1, 1, nativeGain);
  const shared = b.graph();
  const materials = [new NodeMaterial(shared), new NodeMaterial(shared)];
  try {
    // Gains read through two r187 NodeMaterialInstances of one base material.
    // Both instances keep the same program cache key.
    for (const [i, value, gains] of [
      [0, 0.25, [0.25]],
      [1, 0.5, [0.25, 0.5]],
      [0, 0.875, [0.875, 0.5]],
    ]) {
      materials[i].setUniform("gain", value);
      for (const [idx, gain] of gains.entries())
        expect(materials[idx].getUniform("gain")[0]).toBe(gain);
      expect(materials[0].graph).toBe(materials[1].graph);
    }
  } finally {
    for (const item of materials) item.dispose();
  }
});

it("matches the thickness parameters of MeshSSSNodeMaterial in the native scattering graph", () => {
  const material = createSubsurfaceMaterial({
    thicknessColor: [0.5, 0.75, 0.25],
  });
  try {
    expect(material.getUniform("thicknessColor")).toEqual(
      new Float32Array([0.5, 0.75, 0.25]),
    );
    // Defaults of the r187 material
    for (const [field, value] of Object.entries({
      thicknessDistortion: 0.1,
      thicknessScale: 10,
      thicknessAttenuation: 0.1,
      thicknessPower: 2,
      thicknessAmbient: 0,
    }))
      expect(material.getUniform(field)[0]).toBeCloseTo(value, 6);
  } finally {
    material.dispose();
  }
});

it("matches GLSLNodeParser function signatures in the typed expression subset", () => {
  const code = "float shade(float a,float b){return a*b;}";
  const fn = shaderFunctionNode(code, [], "glsl");
  // Parsed by the r187 GLSLNodeParser
  expect(fn.name).toBe("shade");
  expect(fn.returnType).toBe("float");
  expect(fn.inputs).toEqual([
    { name: "a", type: "float" },
    { name: "b", type: "float" },
  ]);
});

it("passes a cube texture through BasicEnvironmentNode and CubeMapNode without conversion", () => {
  // The r187 node chain resolves to the authored cube texture.
  const { json, texture } = reference("cube environment");
  const borrowed = new Texture({ dimension: "cube", width: 1, height: 1 });
  const { material } = parseThreeMaterial(json, {
    resolveTexture: (uuid) => (uuid === texture ? borrowed : undefined),
  });
  try {
    expect(material.getTexture("environmentMap")).toBe(borrowed);
  } finally {
    material.dispose();
    expect(borrowed.disposed).toBe(false);
    borrowed.dispose();
  }
});

it("matches BasicLightMapNode scaling, texture selection and alpha preservation on an unlit graph", () => {
  const source = reference("light map");
  const storage = new Map(
    [source.map, source.alphaMap, source.lightMap].map((uuid) => [
      uuid,
      new Texture({ width: 1, height: 1 }),
    ]),
  );
  const texels = new Map([
    [storage.get(source.map), [0.25, 0.5, 1, 0.4]],
    [storage.get(source.alphaMap), [0, 0.8, 0, 0]],
    [storage.get(source.lightMap), [1, 0.5, 0.75, 0]],
  ]);
  for (const intensity of [0, 1, 1.5]) {
    const { material } = parseThreeMaterial(source.json[intensity], {
      resolveTexture: (key) => storage.get(key),
    });
    try {
      const rgba = evaluateScreenGraph(material.graph, {
        uv: [0.5, 0.25],
        sample: (name) => texels.get(material.getTexture(name)),
      });
      // The r187 node multiplies the light map by 1 / PI.
      const scaled = intensity * source.scale;
      [0.25 * scaled, 0.25 * scaled, 0.75 * scaled, 0.4 * 0.8].forEach(
        (channel, i) => expect(rgba[i]).toBeCloseTo(channel, 6),
      );
    } finally {
      material.dispose();
    }
  }
  for (const item of storage.values()) item.dispose();
});

it("resolves one scene environment for both EnvironmentNode radiance and irradiance inputs", () => {
  // The isolated r187 branches multiply radiance by intensity and diffuse
  // irradiance by pi and intensity. Both use the same source image.
  const { json, radiance, irradiance } = reference("scene environment");
  const asset = parseThreeObject(json);
  try {
    const binding = getEnvironmentLight(asset.root);
    expect(binding.texture).toBeDefined();
    for (const uuid of [radiance, irradiance])
      expect(binding.texture).toBe(asset.textureResources.resolveTexture(uuid));
  } finally {
    asset.dispose();
  }
});

it("bakes r187 scalar PBR inputs instead of sampling the replaced maps", () => {
  for (const name of ["MeshPhysicalNodeMaterial", "MeshStandardNodeMaterial"]) {
    const source = reference(`${name} scalars`);
    const { material } = parseThreeMaterial(source.constant);
    try {
      for (const [field, value] of Object.entries(source.values))
        expect(material[field], field).toBeCloseTo(value, 6);
      expect(() => parseThreeMaterial(source.uniform)).toThrow(
        /roughnessNode requires a constant/,
      );
    } finally {
      material.dispose();
    }
  }
});

it("reads constant point size, sprite rotation and line dash inputs on their own producers only", () => {
  const { point, sprite, dashed, vectorSize } = reference(
    "point, sprite and dash inputs",
  );
  const results = [point, sprite, dashed].map((json) =>
    parseThreeMaterial(json),
  );
  try {
    expect(results[0].material.size).toBe(12);
    expect(results[1].material.rotation).toBe(Math.PI / 4);
    expect(results[2].lineDash).toEqual([1.25, 0.75, 2.25]);
    expect(() => parseThreeMaterial(vectorSize)).toThrow(/sizeNode/);
    expect(() =>
      parseThreeMaterial({ ...dashed, type: "LineBasicNodeMaterial" }),
    ).toThrow(/dash/);
  } finally {
    for (const { material } of results) material.dispose();
  }
});
