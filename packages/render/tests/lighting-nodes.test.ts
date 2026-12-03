import { planeGeometry } from "@fourjs/geometry";
import { Mesh } from "../src/index.js";
import { NodeMaterialBuilder, analyzeShaderGraph } from "@fourjs/materials";
import {
  createFullscreenViewport,
  DirectionalLight,
  PerspectiveCamera,
  PointLight,
  Scene,
} from "@fourjs/scene";
import { NullRenderer } from "../src/index.js";
import * as T from "three/webgpu";
import * as TSL from "three/tsl";
import { describe, expect, it } from "vitest";
import type { ShaderLightTerm } from "../src/index.js";
import {
  LightsNode,
  ShaderAONode,
  ShaderIrradianceNode,
  ShaderLightBindings,
  ShaderLightingNode,
  beginShaderDrawUpdates,
  buildRenderList,
  lights,
  setShaderDrawHooks,
  shaderLightingContext,
} from "../src/index.js";

/**
 * The r187 `three/tsl` runtime namespace. The pinned typings publish the
 * factories but omit the lighting class bindings, so the constructor contracts
 * reach them through this structural view of the same runtime exports.
 */
interface TslLightingClasses {
  readonly AONode: new (aoNode: unknown) => { aoNode: unknown };
  readonly AnalyticLightNode: new (light?: unknown) => {
    colorNode: { value: { r: number; g: number; b: number } };
    update(): void;
    isAnalyticLightNode: boolean;
    updateType: string;
  };
  readonly IrradianceNode: new (node: unknown) => { node: unknown };
  readonly LightingContextNode: new (
    lightsNode: unknown,
    lightingModel?: unknown,
    materialLightings?: unknown,
    backdropNode?: unknown,
    backdropAlphaNode?: unknown,
  ) => {
    lightingModel: unknown;
    materialLightings: unknown;
    backdropNode: unknown;
    backdropAlphaNode: unknown;
  };
  readonly LightingNode: new () => {
    nodeType: string;
    isLightingNode: boolean;
    isCacheable(): boolean;
  };
  readonly LightsNode: new () => {
    setLights(nodes: readonly unknown[]): object;
    getLights(): readonly unknown[];
    hasLights: boolean;
    global: boolean;
  };
  readonly PointLightNode: new (light?: unknown) => {
    cutoffDistanceNode: { value: number };
    decayExponentNode: { value: number };
    update(): void;
  };
}

const classes = TSL as unknown as TslLightingClasses;

/** Two point lights with distinct positions, ranges and decay exponents. */
function pointLights(): [PointLight, PointLight] {
  const a = new PointLight({
    color: [0.9, 0.5, 0.3],
    intensity: 2,
    range: 5,
    decay: 2,
  });
  a.position.set(0.4, 0.2, 1.4);
  const b = new PointLight({
    color: [0.2, 0.6, 0.9],
    intensity: 3,
    range: 0,
    decay: 1,
  });
  b.position.set(-0.5, -0.3, 1.0);
  return [a, b];
}

describe("LightsNode", () => {
  it("defaults to an empty array, like r187's lights factory", () => {
    const node = lights();
    expect(node.getLights()).toEqual([]);
    expect(node.hasLights).toBe(false);
  });

  it("configures the array chainably and reports membership", () => {
    const [a, b] = pointLights();
    const node = new LightsNode();
    expect(node.setLights([a, b])).toBe(node);
    expect(node.getLights()).toEqual([a, b]);
    expect(node.hasLights).toBe(true);
  });

  it("carries the array order the context evaluates", () => {
    const [a, b] = pointLights();
    const node = lights([a, b]);
    expect(node.getLights()[0]).toBe(a);
    expect(node.getLights()[1]).toBe(b);
  });
});

describe("shaderLightingContext", () => {
  it("binds one light per array entry with its position, color, range and decay", () => {
    const [a, b] = pointLights();
    const builder = new NodeMaterialBuilder();
    const context = shaderLightingContext(builder, lights([a, b]), {
      direct: ({ lightColor, lightDirection, reflectedLight }) => {
        reflectedLight.directDiffuse.add(
          lightColor.multiply(lightDirection.swizzle("z")),
        );
      },
    });
    expect(context.bindings.length).toBe(2);
    builder.output.color = builder.vec4(context.outgoing, 1);
    const uniforms = analyzeShaderGraph(builder.graph()).reflection.uniforms;
    const names = uniforms.map((uniform) => uniform.name);
    for (const member of ["position", "color", "range", "decay"]) {
      expect(names).toContain(`fourLight0_${member}`);
      expect(names).toContain(`fourLight1_${member}`);
    }
    expect(builder.typeOf(context.outgoing)).toBe("vec3");
  });

  it("binds nothing for an empty light array and still authors the graph", () => {
    const builder = new NodeMaterialBuilder();
    const context = shaderLightingContext(builder, lights(), {
      direct: () => undefined,
    });
    expect(context.bindings).toEqual([]);
    builder.output.color = builder.vec4(context.outgoing, 1);
    const uniforms = analyzeShaderGraph(builder.graph()).reflection.uniforms;
    expect(uniforms.map((uniform) => uniform.name)).not.toContain(
      "fourLight0_position",
    );
    expect(builder.typeOf(context.outgoing)).toBe("vec3");
  });

  it("blends the backdrop through an alpha operand", () => {
    const builder = new NodeMaterialBuilder();
    const alpha = builder.uv().swizzle("x");
    const backdrop = builder.vec3(0.6, 0.1, 0.4);
    const context = shaderLightingContext(
      builder,
      lights(),
      null,
      [],
      backdrop,
      alpha,
    );
    expect(builder.typeOf(context.outgoing)).toBe("vec3");
  });

  it("replaces the total diffuse with a backdrop without an alpha operand", () => {
    const builder = new NodeMaterialBuilder();
    const context = shaderLightingContext(
      builder,
      lights(),
      null,
      [],
      builder.vec3(0.6, 0.1, 0.4),
      null,
    );
    expect(builder.typeOf(context.outgoing)).toBe("vec3");
  });

  it("refuses a backdrop that is not a vec3", () => {
    const builder = new NodeMaterialBuilder();
    expect(() =>
      shaderLightingContext(
        builder,
        lights(),
        null,
        [],
        builder.constant(0.5),
        null,
      ),
    ).toThrow(RangeError);
  });

  it("refuses a backdrop alpha that is not a float", () => {
    const builder = new NodeMaterialBuilder();
    expect(() =>
      shaderLightingContext(
        builder,
        lights(),
        null,
        [],
        builder.vec3(0.6, 0.1, 0.4),
        builder.vec3(0.5, 0.5, 0.5),
      ),
    ).toThrow(RangeError);
  });

  it("refuses a directional light, whose mirror has no range or decay", () => {
    const builder = new NodeMaterialBuilder();
    const directional = new DirectionalLight({ color: [1, 1, 1] });
    expect(() =>
      shaderLightingContext(builder, lights([directional]), {
        direct: () => undefined,
      }),
    ).toThrow(RangeError);
  });

  it("applies material lightings before the model runs", () => {
    const builder = new NodeMaterialBuilder();
    const order: string[] = [];
    const context = shaderLightingContext(
      builder,
      lights(pointLights()),
      {
        direct: () => undefined,
        indirect: () => {
          order.push("indirect");
        },
      },
      [
        {
          apply: () => {
            order.push("ao");
          },
        },
        {
          apply: () => {
            order.push("irradiance");
          },
        },
      ],
    );
    expect(order).toEqual(["ao", "irradiance", "indirect"]);
    expect(builder.typeOf(context.outgoing)).toBe("vec3");
  });
});

describe("ShaderAONode and ShaderIrradianceNode", () => {
  it("multiply the ambient occlusion and add to the irradiance through the context", () => {
    const withContributions = new NodeMaterialBuilder();
    const ao = withContributions.uv().swizzle("x");
    const irradiance = withContributions.vec3(0.3, 0.2, 0.1);
    const withContext = shaderLightingContext(
      withContributions,
      lights(),
      null,
      [new ShaderAONode(ao), new ShaderIrradianceNode(irradiance)],
    );
    withContributions.output.color = withContributions.vec4(
      withContext.outgoing,
      1,
    );
    const withoutContributions = new NodeMaterialBuilder();
    const withoutContext = shaderLightingContext(
      withoutContributions,
      lights(),
      null,
      [],
    );
    withoutContributions.output.color = withoutContributions.vec4(
      withoutContext.outgoing,
      1,
    );
    expect(withContributions.graph().nodes.length).not.toBe(
      withoutContributions.graph().nodes.length,
    );
  });

  it("applies nothing on its own, like r187's LightingNode base", () => {
    const builder = new NodeMaterialBuilder();
    const context = shaderLightingContext(builder, lights(), null, [
      new ShaderLightingNode(),
    ]);
    builder.output.color = builder.vec4(context.outgoing, 1);
    const bare = new NodeMaterialBuilder();
    const bareContext = shaderLightingContext(bare, lights(), null, []);
    bare.output.color = bare.vec4(bareContext.outgoing, 1);
    expect(builder.graph().nodes.length).toBe(bare.graph().nodes.length);
  });
});

/**
 * Host-level constructor comparisons: the r187 classes are built through the
 * named `three/tsl` imports and their observable contracts are asserted
 * against the mirror's own behavior on the same light objects.
 */
describe("r187 lighting-node constructor contracts", () => {
  it("AnalyticLightNode updates its color to light color times intensity, which the mirror binding packs", () => {
    const light = new T.PointLight(new T.Color(0.9, 0.5, 0.3), 4 * Math.PI);
    const node = new classes.AnalyticLightNode(light);
    expect(node.isAnalyticLightNode).toBe(true);
    expect(node.updateType).toBe("frame");
    node.update();
    const color = node.colorNode.value ?? node.colorNode;
    expect([color.r, color.g, color.b]).toEqual([
      0.9 * 4 * Math.PI,
      0.5 * 4 * Math.PI,
      0.3 * 4 * Math.PI,
    ]);

    // The mirror binding reads the same properties per draw from a fourJS
    // light whose intensity is r187's over pi, so its packed color times pi is
    // the r187 node's color.
    const four = new PointLight({
      color: [0.9, 0.5, 0.3],
      intensity: 4,
    });
    four.position.set(1, 2, 3);
    const builder = new NodeMaterialBuilder();
    const binding = new ShaderLightBindings(builder, four);
    const boundPosition = binding.read("position");
    const boundColor = binding.read("color");
    builder.output.color = builder.vec4(
      builder.uniform("app", "vec3").add(boundPosition).add(boundColor),
      1,
    );
    const material = builder.build();
    const scene = new Scene();
    scene.add(four, new Mesh(planeGeometry(), material));
    const [item] = buildRenderList(scene, []);
    if (item.kind !== "node") throw new Error("Expected a node material");
    const view = createFullscreenViewport(new PerspectiveCamera());
    setShaderDrawHooks(material, { material: (c) => binding.update(c) });
    const updates = beginShaderDrawUpdates(new NullRenderer(), scene);
    try {
      updates!.beforeDraw(item, view, 0);
      const packed = material.getUniform("fourLight0_color");
      const expectedColor = [0.9 * 4, 0.5 * 4, 0.3 * 4];
      for (let channel = 0; channel < 3; channel += 1)
        expect(packed[channel]).toBeCloseTo(expectedColor[channel], 5);
    } finally {
      setShaderDrawHooks(material, null);
      material.dispose();
    }
  });

  it("PointLightNode reads distance and decay, which the mirror binding reads as range and decay", () => {
    const light = new T.PointLight(new T.Color(1, 1, 1), 1, 7, 1.5);
    const node = new classes.PointLightNode(light);
    node.update();
    expect(node.cutoffDistanceNode.value).toBe(7);
    expect(node.decayExponentNode.value).toBe(1.5);

    // A light that leaves the exponent unset decays with r187's default of 2
    // in the mirror binding.
    const four = new PointLight({ range: 7 });
    const builder = new NodeMaterialBuilder();
    const binding = new ShaderLightBindings(builder, four);
    const range = binding.read("range");
    const decay = binding.read("decay");
    const luminance = builder.uniform("app", "float").add(range).add(decay);
    builder.output.color = builder.vec4(
      builder.vec3(luminance, luminance, luminance),
      1,
    );
    const material = builder.build();
    const scene = new Scene();
    scene.add(four, new Mesh(planeGeometry(), material));
    const [item] = buildRenderList(scene, []);
    if (item.kind !== "node") throw new Error("Expected a node material");
    const view = createFullscreenViewport(new PerspectiveCamera());
    setShaderDrawHooks(material, { material: (c) => binding.update(c) });
    const updates = beginShaderDrawUpdates(new NullRenderer(), scene);
    try {
      updates!.beforeDraw(item, view, 0);
      expect(material.getUniform("fourLight0_range")[0]).toBe(7);
      expect(material.getUniform("fourLight0_decay")[0]).toBe(2);
    } finally {
      setShaderDrawHooks(material, null);
      material.dispose();
    }
  });

  it("LightsNode carries an array through setLights, like the mirror's LightsNode", () => {
    const light = new T.PointLight();
    const node = TSL.lights([light]);
    expect(node.getLights()).toEqual([light]);
    expect(node.hasLights).toBe(true);
    expect(node.global).toBe(true);
    const mirror = lights([new PointLight()]);
    expect(mirror.setLights(mirror.getLights())).toBe(mirror);
    expect(mirror.hasLights).toBe(true);
  });

  it("LightingContextNode defaults its later arguments, like the mirror's optional parameters", () => {
    const node = new classes.LightingContextNode(TSL.lights([]));
    expect(node.lightingModel).toBeNull();
    expect(node.materialLightings).toEqual([]);
    expect(node.backdropNode).toBeNull();
    expect(node.backdropAlphaNode).toBeNull();
  });

  it("AONode and IrradianceNode store their node, and LightingNode contributes nothing", () => {
    const aoNode = TSL.float(0.5);
    const ao = new classes.AONode(aoNode);
    expect(ao.aoNode).toBe(aoNode);
    const irradianceNode = TSL.vec3(0.1, 0.2, 0.3);
    const irradiance = new classes.IrradianceNode(irradianceNode);
    expect(irradiance.node).toBe(irradianceNode);
    const base = new classes.LightingNode();
    expect(base.nodeType).toBe("vec3");
    expect(base.isLightingNode).toBe(true);
    expect(base.isCacheable()).toBe(false);
    // The mirror's base class applies nothing to a context.
    let touched = 0;
    const termBuilder = new NodeMaterialBuilder();
    const term = (): ShaderLightTerm => ({
      value: termBuilder.constant(1),
      add: () => {
        touched += 1;
      },
      multiply: () => {
        touched += 1;
      },
    });
    new ShaderLightingNode().apply({
      irradiance: term(),
      ambientOcclusion: term(),
      reflectedLight: {
        directDiffuse: term(),
        directSpecular: term(),
        indirectDiffuse: term(),
        indirectSpecular: term(),
      },
    });
    expect(touched).toBe(0);
  });
});
