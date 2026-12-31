import { Matrix3 } from "@fourjs/math";
import { expect, it } from "vitest";
import {
  createSubsurfaceMaterial,
  isToonShaderMaterial,
  createToonShaderMaterial,
  shaderBasicEnvironment,
  analyzeShaderGraph,
  graphForTangentStream,
  createClassicLightingMaterial,
  type ClassicLightingOptions,
  NodeMaterialBuilder,
  ShaderFunction,
  ShaderGraphBuilder,
  SHADER_POSITIONAL_LIGHT_SLOTS,
  type MaterialTexture,
} from "../src/index.js";

it("supports uniform or mapped thickness and an independently mapped albedo", () => {
  const bare = createSubsurfaceMaterial();
  expect(bare.reflection.textures).toEqual([]);
  expect(bare.getUniform("thicknessPower")[0]).toBe(2);
  const map = {} as MaterialTexture,
    thicknessMap = {} as MaterialTexture;
  const mapped = createSubsurfaceMaterial({
    map,
    thicknessMap,
    thicknessPower: 5,
    thicknessDistortion: 0.2,
    color: [0.5, 0, 0],
    specular: [0, 0, 0],
    thicknessColor: [0, 1, 0],
    shininess: 3,
    thicknessAmbient: 0.1,
    thicknessAttenuation: 0.2,
    thicknessScale: 2,
  });
  expect(mapped.getTexture("map")).toBe(map);
  expect(mapped.getTexture("thicknessMap")).toBe(thicknessMap);
  expect(mapped.getUniform("thicknessColor")).toEqual(
    new Float32Array([0, 1, 0]),
  );
  mapped.setUniform("thicknessPower", 10);
  expect(mapped.getUniform("thicknessPower")[0]).toBe(10);
  expect(mapped.reflection.directionalShadow).toBe(true);
});
it("preserves per-draw transforms when a graph function is composed", () => {
  for (const op of [
    "modelMatrix",
    "viewProjection",
    "modelViewProjection",
  ] as const) {
    const surface = new ShaderGraphBuilder("surface");
    surface.output.color = surface[op]().multiply(
      surface.constant([1, 2, 3, 1]),
    );
    const fn = new ShaderFunction({
      name: "transformPoint",
      graph: surface.graph(),
      parameters: [],
    });
    const output = new ShaderGraphBuilder("surface");
    output.output.color = fn.call(output);
    expect(output.graph().nodes).toEqual(surface.graph().nodes);
    const screen = new ShaderGraphBuilder("screen");
    screen.output.color = screen[op]().multiply(screen.constant([0, 0, 0, 1]));
    expect(() => screen.graph()).toThrow(/surface graph/);
  }
});

it("builds classic lighting graphs with independent emissive and specular uniforms", () => {
  const lambert = createClassicLightingMaterial({ model: "lambert" });
  expect(lambert.getUniform("emissive")).toEqual(new Float32Array(3));
  expect(lambert.reflection.uniforms.map((v) => v.name)).not.toContain(
    "specular",
  );
  const map = {} as MaterialTexture;
  expect(() =>
    createClassicLightingMaterial({ model: "lambert", specularMap: map }),
  ).toThrow(/Phong/);
  const phong = createClassicLightingMaterial({
    model: "phong",
    specularMap: map,
    lightMap: map,
    aoMap: map,
    emissiveMap: map,
    vertexColors: true,
  });
  expect(phong.getTexture("specularMap")).toBe(map);
  expect(phong.getTexture("emissiveMap")).toBe(map);
  expect(phong.getUniform("aoMapIntensity")[0]).toBe(1);
  expect(phong.getUniform("lightMapIntensity")[0]).toBe(1);
  expect(phong.getUniform("shininess")[0]).toBe(30);
  expect(phong.reflection.attributes).toContain("color");
});

it("uses raster facing only for double-sided classic materials and only in surface fragments", () => {
  for (const side of ["front", "double", "back"] as const) {
    const material = createClassicLightingMaterial({ model: "phong", side });
    expect(material.graph.nodes.some((n) => n.kind === "faceDirection")).toBe(
      side === "double",
    );
    expect(material.side).toBe(side);
  }
  const surface = new ShaderGraphBuilder("surface");
  const dir = surface.faceDirection();
  surface.output.color = surface.vec4(dir, dir, dir, 1);
  const fn = new ShaderFunction({
    name: "faceTint",
    graph: surface.graph(),
    parameters: [],
  });
  const same = new ShaderGraphBuilder("surface");
  same.output.color = fn.call(same);
  expect(same.graph().nodes).toEqual(surface.graph().nodes);
  surface.output.positionOffset = surface.vec3(dir, dir, dir);
  expect(() => surface.graph()).toThrow(/fragment-stage/);
  const screen = new ShaderGraphBuilder("screen");
  screen.output.color = screen.vec4(screen.faceDirection(), 0, 0, 1);
  expect(() => screen.graph()).toThrow(/surface graph/);
});

it("uses independently scaled tangent normals, object normals or a red-channel height map", () => {
  const map = {} as MaterialTexture;
  const classic = (options: Partial<ClassicLightingOptions>) =>
    createClassicLightingMaterial({ model: "phong", ...options });
  const tangent = classic({ normalMap: map, bumpMap: map });
  expect(tangent.getUniform("normalScale")).toEqual(Float32Array.of(1, 1));
  expect(tangent.reflection.textures.map((t) => t.name)).toEqual(["normalMap"]);
  expect(
    classic({ normalMap: map, normalSpace: "object" }).reflection.uniforms.some(
      (u) => u.name === "normalScale",
    ),
  ).toBe(false);
  expect(classic({ bumpMap: map }).getUniform("bumpScale")[0]).toBe(1);
});

it("shares the compiled tangent variant across meshes while preserving derivative-only draws", () => {
  const material = createClassicLightingMaterial({
    model: "phong",
    normalMap: {} as MaterialTexture,
  });
  const original = material.graph;
  const variant = graphForTangentStream(original, true);
  expect(graphForTangentStream(original, false)).toBe(original);
  expect(graphForTangentStream(original, true)).toBe(variant);
  expect(variant).not.toBe(original);
  for (const [graph, expected] of [
    [original, false],
    [variant, true],
  ] as const) {
    const reachable = analyzeShaderGraph(graph).colorReachable;
    expect(
      graph.nodes.some(
        (n, i) =>
          reachable[i] && n.kind === "attribute" && n.name === "worldBitangent",
      ),
    ).toBe(expected);
  }
});

it("validates graph alpha discard rules and snapshots authored classic cutoffs", () => {
  const g = new NodeMaterialBuilder();
  g.output.color = g.constant([1, 1, 1, 1]);
  for (const invalid of [
    { cutoff: -1 },
    { cutoff: 0.5, discardEqual: 1 },
    { cutoff: Infinity },
    { hash: 2 },
    { opaque: 2 },
    { smooth: 2 },
    {},
  ]) {
    g.alphaDiscard = invalid as NonNullable<typeof g.alphaDiscard>;
    expect(() => g.graph()).toThrow(/alpha discard/);
  }
  const screen = new ShaderGraphBuilder("screen");
  screen.output.color = screen.constant([1, 1, 1, 1]);
  screen.alphaDiscard = { hash: true };
  expect(() => screen.graph()).toThrow(/alpha discard/);
  const source = { cutoff: 0.4, hash: true };
  g.alphaDiscard = source;
  const m = g.build();
  source.cutoff = 0.9;
  expect(m.graph.alphaDiscard).toEqual({ cutoff: 0.4, hash: true });
  expect(Object.isFrozen(m.graph.alphaDiscard)).toBe(true);
  const classic = createClassicLightingMaterial({
    model: "lambert",
    alphaHash: true,
    alphaCutoff: 0.2,
    alphaMap: {} as MaterialTexture,
    alphaToCoverage: true,
  });
  expect(classic.graph.alphaDiscard).toMatchObject({
    hash: true,
    cutoff: 0.2,
    smooth: true,
    opaque: false,
  });
  expect(classic.reflection.textures[0].name).toBe("alphaMap");
});

it("creates unrotated environment graphs with default reflection strength or a refraction ratio", () => {
  const environmentMap = { dimension: "cube" } as MaterialTexture;
  const reflect = createClassicLightingMaterial({
    model: "lambert",
    environmentMap,
  });
  expect(reflect.getUniform("reflectivity")[0]).toBe(1);
  const refract = createClassicLightingMaterial({
    model: "phong",
    environmentMap,
    environmentMode: "refraction",
  });
  expect(refract.getUniform("refractionRatio")[0]).toBeCloseTo(0.98);
});

it("derives flat classic surface normals from triangle positions without a normal stream", () => {
  for (const model of ["lambert", "phong"] as const) {
    const smooth = createClassicLightingMaterial({ model }),
      flat = createClassicLightingMaterial({ model, flatShading: true });
    expect(smooth.reflection.attributes).toContain("normal");
    expect(flat.reflection.attributes).not.toContain("normal");
    expect(flat.reflection.attributes).toContain("position");
  }
});

it("samples one shared toon ramp for direct lights or builds a derivative-filtered fallback", () => {
  const gradientMap = {} as MaterialTexture;
  const mapped = createClassicLightingMaterial(
    { model: "toon", gradientMap },
    (g) => ({
      color: g.uniform("live", "vec4"),
      uniforms: { live: [0.25, 0.5, 0.75, 1] },
    }),
  );
  expect(mapped.getTexture("gradientMap")).toBe(gradientMap);
  expect(mapped.reflection.textures).toEqual([{ name: "gradientMap" }]);
  expect([...mapped.getUniform("live")]).toEqual([0.25, 0.5, 0.75, 1]);
  const fallback = createClassicLightingMaterial({ model: "toon" });
  expect(
    fallback.graph.nodes.some((n) => n.kind === "unary" && n.op === "fwidth"),
  ).toBe(true);
  expect(fallback.reflection.textures).toEqual([]);
  mapped.dispose();
  fallback.dispose();
});

it("uses a view-space toon normal and a vertex-authored position for lighting, without sampling overridden maps", () => {
  const map = {} as MaterialTexture;
  const material = createClassicLightingMaterial(
    { model: "toon", normalMap: map, bumpMap: map },
    (g) => ({
      normal: g.constant([0.3, 0.1, 0.25]),
      position: g.attribute("position").multiply(0.5),
    }),
  );
  expect(material.reflection.textures).toHaveLength(0);
  expect(material.reflection.attributes).not.toContain("normal");
  expect(material.graph.positionOffset).toBeDefined();
  expect(material.graph.nodes.some((n) => n.kind === "viewProjection")).toBe(
    true,
  );
  material.dispose();
});

it("clamps a plain Phong shininess uniform before computing the lighting lobe", () => {
  const material = createClassicLightingMaterial({
    model: "phong",
    shininess: -4,
  });
  const nodes = material.graph.nodes;
  const exponent = nodes.findIndex(
    (n) => n.kind === "uniform" && n.name === "shininess",
  );
  expect(exponent).toBeGreaterThanOrEqual(0);
  expect(
    nodes.some(
      (n) =>
        n.kind === "binary" &&
        n.op === "max" &&
        n.left === exponent &&
        nodes[n.right].kind === "constant",
    ),
  ).toBe(true);
  material.dispose();
});

it("builds scoped indirect lighting only for opaque classic surfaces", () => {
  for (const model of ["lambert", "phong", "toon"] as const) {
    const options: ClassicLightingOptions = {
      model,
      indirectLighting: (g) => ({
        visibility: g.uniform("visibility", "float"),
        irradiance: g.uniform("irradiance", "vec3"),
      }),
    };
    const opaque = createClassicLightingMaterial(options);
    opaque.setUniform("visibility", 0.25);
    opaque.setUniform("irradiance", [0.5, 0.25, 0]);
    expect([...opaque.getUniform("irradiance")]).toEqual([0.5, 0.25, 0]);
    opaque.dispose();
    const transparent = createClassicLightingMaterial({
      ...options,
      transparent: true,
      indirectLighting: () => {
        throw new Error("transparent lighting callback ran");
      },
    });
    expect(transparent.reflection.uniforms.map((u) => u.name)).not.toContain(
      "visibility",
    );
    transparent.dispose();
  }
  const make = (indirectLighting: ClassicLightingOptions["indirectLighting"]) =>
    createClassicLightingMaterial({ model: "lambert", indirectLighting });
  const ao = make((g) => ({ visibility: g.uniform("ao", "float") }));
  expect(ao.getUniform("ao")).toHaveLength(1);
  ao.dispose();
  expect(() => make((g) => ({ visibility: g.vec3(1, 0, 0) }))).toThrow(
    /visibility/,
  );
  expect(() =>
    make((g) => ({ visibility: g.constant(1), irradiance: g.constant(0) })),
  ).toThrow(/irradiance/);
  expect(() =>
    make(() => ({ visibility: new NodeMaterialBuilder().constant(1) })),
  ).toThrow(RangeError);
});

it("validates typed light-shadow inputs and keeps the classic default graph unchanged", () => {
  const build = (invalid: "slot" | "visibility" | "none") =>
    createClassicLightingMaterial({ model: "lambert" }, (g) => ({
      shadow: {
        slot: invalid === "slot" ? g.vec2(0, 1) : g.uniform("bound", "float"),
        visibility:
          invalid === "visibility" ? g.vec4(1, 1, 1, 1) : g.constant(0.5),
      },
    }));
  expect(() => build("slot")).toThrow(/scalar light slot/);
  expect(() => build("visibility")).toThrow(/RGB visibility/);
  const normal = createClassicLightingMaterial({ model: "lambert" }),
    scoped = build("none");
  expect(
    normal.graph.nodes.filter((n) => n.kind === "lightShadow"),
  ).toHaveLength(0);
  expect(
    scoped.graph.nodes.filter((n) => n.kind === "lightShadow"),
  ).toHaveLength(11);
  const b = new NodeMaterialBuilder();
  const p = b.attribute("position"),
    n = b.attribute("normal");
  const shadow = b.lightShadow(b.uniform("slot", "float"), p, n);
  b.output.color = b.vec4(shadow, shadow, shadow, 1);
  const graph = b.graph();
  expect(analyzeShaderGraph(graph).reflection.lights).toEqual([
    "punctualPosition",
    "punctualParams",
  ]);
  const invalid = new NodeMaterialBuilder();
  const q = invalid.attribute("position");
  const value = invalid.lightShadow(q, q, q);
  invalid.output.color = invalid.vec4(value, value, value, 1);
  expect(() => invalid.build()).toThrow(/slot must be a float/);
  normal.dispose();
  scoped.dispose();
});

it("replaces the direct, indirect and finishing responses without retaining unused classic inputs", () => {
  const stages: string[] = [];
  const material = createClassicLightingMaterial(
    { model: "phong", specularMap: {} as MaterialTexture },
    (g) => ({
      lightingModel: {
        direct(_surface, _direction, incident) {
          stages.push("direct");
          return incident;
        },
        indirect(_surface, irradiance) {
          stages.push("indirect");
          return irradiance;
        },
        finish(_surface, outgoing) {
          stages.push("finish");
          return outgoing.multiply(g.uniform("exposure", "float"));
        },
      },
      uniforms: { exposure: 0.5 },
    }),
  );
  expect(stages).toEqual([
    ...Array<string>(12).fill("direct"),
    "indirect",
    "finish",
  ]);
  expect(material.getUniform("exposure")[0]).toBe(0.5);
  expect(material.reflection.textures).toEqual([]);
  expect(material.reflection.uniforms.map((value) => value.name)).not.toContain(
    "color",
  );
  material.dispose();
  const noFinish = createClassicLightingMaterial({ model: "toon" }, () => ({
    lightingModel: {
      direct: (s) => s.color,
      indirect: (_s, irradiance) => irradiance,
    },
  }));
  expect(noFinish.getUniform("color")).toEqual(new Float32Array([1, 1, 1]));
  noFinish.dispose();
  const texel = {} as MaterialTexture;
  const mapped = createClassicLightingMaterial(
    { model: "lambert", map: texel },
    (g) => ({
      lightingModel: {
        direct: (s, _direction, incident) => s.color.multiply(incident),
        indirect: (_s, irradiance) =>
          irradiance
            .multiply(g.uniform("unseeded", "float"))
            .multiply(g.sampler("optionalMap").swizzle("xyz")),
      },
    }),
  );
  expect(mapped.getTexture("map")).toBe(texel);
  expect(mapped.getTexture("optionalMap")).toBeNull();
  expect(mapped.getUniform("unseeded")[0]).toBe(0);
  mapped.dispose();
  for (const fail of ["direct", "indirect", "finish", "foreign", "resource"]) {
    expect(() =>
      createClassicLightingMaterial({ model: "lambert" }, (g) => ({
        lightingModel: {
          direct(s) {
            return fail === "direct" ? g.constant(1) : s.color;
          },
          indirect(s) {
            return fail === "indirect" ? g.uv() : s.color;
          },
          finish(_s, c) {
            if (fail === "foreign")
              return new NodeMaterialBuilder().vec3(0, 0, 0);
            return fail === "finish" ? g.constant(1) : c;
          },
        },
        uniforms: fail === "resource" ? { undeclared: 1 } : undefined,
      })),
    ).toThrow(/linear RGB|different builder|no uniform/);
  }
});

it("exposes a rectangular emitter's world frame and validates its authored response", () => {
  let areaFrames = 0;
  const model = (fail = false) =>
    createClassicLightingMaterial({ model: "lambert" }, (g) => ({
      lightingModel: {
        direct: (s, _direction, incident) => s.color.multiply(incident),
        indirect: (_s, irradiance) => irradiance,
        directRectArea(s, light) {
          areaFrames++;
          if (fail) return g.constant(1);
          const geometry = light.halfWidth
            .cross(light.halfHeight)
            .dot(light.position.subtract(s.position));
          return light.radiance
            .multiply(geometry)
            .multiply(g.uniform("areaGain", "float"));
        },
      },
      uniforms: { areaGain: 2 },
    }));
  const material = model();
  expect(areaFrames).toBe(SHADER_POSITIONAL_LIGHT_SLOTS);
  expect(material.getUniform("areaGain")[0]).toBe(2);
  expect(material.reflection.lights).toEqual(
    expect.arrayContaining([
      "punctualColor",
      "punctualPosition",
      "punctualDirection",
      "punctualParams",
    ]),
  );
  expect(() => model(true)).toThrow(/linear RGB/);
  material.dispose();
});

it("builds masked panoramic and cube environments even without a supplied lighting surface", () => {
  for (const dimension of ["cube", "2d"] as const) {
    const map = {
      id: "environment",
      version: 0,
      width: 1,
      height: 1,
      dimension,
      data: null,
      disposed: false,
    };
    for (const environmentCombine of ["add", "mix", "multiply"] as const) {
      const g = new NodeMaterialBuilder();
      if (dimension === "2d") g.output.positionOffset = g.constant([0.1, 0, 0]);
      const result = shaderBasicEnvironment(
        g,
        g.constant([0.2, 0.4, 0.9]),
        {
          environmentCombine,
          environmentMap: map,
          environmentMode: dimension === "2d" ? "refraction" : "reflection",
          environmentRotation: new Matrix3(),
          side: "double",
        },
        g.constant(0.75),
      );
      g.output.color = g.vec4(result, 1);
      const material = g.build({ textures: { environmentMap: map } });
      expect(material.reflection.attributes).toContain("normal");
      expect(material.getTexture("environmentMap")).toBe(map);
      expect(
        material.reflection.uniforms.some((u) => u.name === "refractionRatio"),
      ).toBe(dimension === "2d");
      const node = material.graph.nodes[result.nodeId];
      expect(node.kind === "binary" ? node.op : node.kind).toBe(
        environmentCombine === "add" ? "add" : "mix",
      );
      material.dispose();
    }
  }
});

it.each(["lambert", "phong"] as const)(
  "adds opt-in hemisphere diffuse uniforms to %s without changing existing graphs",
  (model) => {
    const ordinary = createClassicLightingMaterial({ model });
    const disabled = createClassicLightingMaterial({
      model,
      hemisphereLighting: false,
    });
    const lit = createClassicLightingMaterial({
      model,
      hemisphereLighting: true,
      transparent: true,
    });
    try {
      expect(disabled.graph).toEqual(ordinary.graph);
      for (const name of [
        "hemisphereConstant",
        "hemisphereY",
        "hemisphereZ",
        "hemisphereX",
      ]) {
        expect(
          ordinary.reflection.uniforms.some((entry) => entry.name === name),
        ).toBe(false);
        expect(lit.getUniform(name)).toEqual(new Float32Array(3));
        lit.setUniform(name, [1, 0.5, -0.25]);
        expect([...lit.getUniform(name)]).toEqual([1, 0.5, -0.25]);
      }
    } finally {
      ordinary.dispose();
      disabled.dispose();
      lit.dispose();
    }
  },
);

it("displaces the lit position and rejects conflicting authored positions", () => {
  const options: ClassicLightingOptions = {
    model: "lambert",
    displacementMap: {} as MaterialTexture,
    displacementScale: 2,
    displacementBias: -0.25,
  };
  const lit = createClassicLightingMaterial(options);
  expect(lit.getTexture("displacementMap")).toBe(options.displacementMap);
  expect([...lit.getUniform("displacement")]).toEqual([2, -0.25]);
  expect(lit.reflection.attributes).toContain("uv");
  expect(lit.graph.positionOffset).toBeDefined();
  lit.dispose();
  expect(() =>
    createClassicLightingMaterial(options, (b) => ({
      position: b.attribute("position"),
    })),
  ).toThrow(/authored position/);
});

it("marks built-in toon lighting graphs for outlines and excludes arbitrary light responses", () => {
  const ordinary = createClassicLightingMaterial({ model: "toon" });
  const ramp = createClassicLightingMaterial(
    { model: "toon", gradientMap: {} as MaterialTexture },
    (b) => ({ emissive: b.constant([0, 0, 0]) }),
  );
  const preset = createToonShaderMaterial({ style: "bands" });
  const diffuse = createClassicLightingMaterial({ model: "lambert" });
  const custom = createClassicLightingMaterial({ model: "toon" }, (b) => ({
    lightingModel: {
      direct: () => b.constant([0, 0, 0]),
      indirect: () => b.constant([1, 0, 0]),
    },
  }));
  try {
    for (const material of [ordinary, ramp, preset])
      expect(isToonShaderMaterial(material)).toBe(true);
    for (const material of [diffuse, custom, {}])
      expect(isToonShaderMaterial(material)).toBe(false);
  } finally {
    for (const material of [ordinary, ramp, preset, diffuse, custom])
      material.dispose();
  }
});

it("bounds authored positional light slots and preserves packed directional slots", () => {
  const build = (maxPositionalLights?: number) =>
    createClassicLightingMaterial({ model: "lambert", maxPositionalLights });
  for (const invalid of [-1, 1.5, NaN, SHADER_POSITIONAL_LIGHT_SLOTS + 1])
    expect(() => build(invalid)).toThrow(/positional/);
  const all = build(),
    full = build(SHADER_POSITIONAL_LIGHT_SLOTS);
  expect(all.graph.nodes).toEqual(full.graph.nodes);
  for (const count of [0, 2, SHADER_POSITIONAL_LIGHT_SLOTS]) {
    const material = build(count);
    const members = (name: string) =>
      material.graph.nodes.filter(
        (node) => "member" in node && node.member === name,
      );
    expect(members("punctualPosition")).toHaveLength(count);
    expect(members("punctualDirection")).toHaveLength(count + 3);
    material.dispose();
  }
  all.dispose();
  full.dispose();
});
