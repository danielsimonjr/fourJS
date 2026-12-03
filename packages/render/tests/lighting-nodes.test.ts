import { planeGeometry } from "@fourjs/geometry";
import { Mesh } from "../src/index.js";
import { NodeMaterialBuilder, analyzeShaderGraph } from "@fourjs/materials";
import {
  createFullscreenViewport,
  DirectionalLight,
  PerspectiveCamera,
  PointLight,
  restoreNodeId,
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
interface TslFactories {
  readonly lights: (lights?: readonly unknown[]) => {
    getLights(): readonly unknown[];
    hasLights: boolean;
    global?: boolean;
  };
  readonly lightingContext: (...args: unknown[]) => unknown;
  readonly float: (value: number) => unknown;
  readonly vec3: (x: number, y: number, z: number) => unknown;
}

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

/** The runtime `PointLightNode` class, for the inheritance-chain checks. */
function PointLightNodeCtor(): { prototype: object } {
  return classes.PointLightNode;
}

const tsl = TSL as unknown as TslLightingClasses & TslFactories;
const classes = tsl;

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
    const node = tsl.lights([light]);
    expect(node.getLights()).toEqual([light]);
    expect(node.hasLights).toBe(true);
    expect(node.global).toBe(true);
    const mirror = lights([new PointLight()]);
    expect(mirror.setLights(mirror.getLights())).toBe(mirror);
    expect(mirror.hasLights).toBe(true);
  });

  it("LightingContextNode defaults its later arguments, like the mirror's optional parameters", () => {
    const node = new classes.LightingContextNode(tsl.lights([]));
    expect(node.lightingModel).toBeNull();
    expect(node.materialLightings).toEqual([]);
    expect(node.backdropNode).toBeNull();
    expect(node.backdropAlphaNode).toBeNull();
  });

  it("AONode and IrradianceNode store their node, and LightingNode contributes nothing", () => {
    const aoNode = tsl.float(0.5);
    const ao = new classes.AONode(aoNode);
    expect(ao.aoNode).toBe(aoNode);
    const irradianceNode = tsl.vec3(0.1, 0.2, 0.3);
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

/**
 * Challenger pass over #1380b. These host checks cover the constructor and
 * default contracts a rendered row cannot police — the factory argument shape,
 * r187's `AONode` null default, the material-lighting order `LightsNode.setup`
 * actually applies, and the identity of each class the ledger credits. They use
 * the same structural view of `three/tsl` as the checks above, because the
 * pinned typings publish the factories but not the classes.
 */
describe("challenger: r187 lighting-node defaults and identity", () => {
  it("lights() takes an array and defaults it to an empty one, like r187's factory", () => {
    // r187: `export const lights = ( lights = [] ) => new LightsNode().setLights( lights )`.
    const omitted = tsl.lights() as unknown as {
      getLights(): readonly unknown[];
      hasLights: boolean;
    };
    expect(omitted.getLights()).toEqual([]);
    expect(omitted.hasLights).toBe(false);
    // The mirror's own constructor and setLights default the array the same way,
    // and `lights()` delegates to them rather than wrapping a non-array.
    const node = new LightsNode();
    expect(node.getLights()).toEqual([]);
    expect(node.hasLights).toBe(false);
    expect(lights().getLights()).toEqual([]);
    expect(node.setLights([]).hasLights).toBe(false);
  });

  it("LightingContextNode defaults arguments 2..5, and explicit undefined lands there too", () => {
    // r187's `constructor( lightsNode, lightingModel = null,
    // materialLightings = [], backdropNode = null, backdropAlphaNode = null )`.
    for (const node of [
      new classes.LightingContextNode(tsl.lights([])),
      new classes.LightingContextNode(
        tsl.lights([]),
        undefined,
        undefined,
        undefined,
        undefined,
      ),
    ]) {
      expect(node.lightingModel).toBeNull();
      expect(node.materialLightings).toEqual([]);
      expect(node.backdropNode).toBeNull();
      expect(node.backdropAlphaNode).toBeNull();
    }
    // The mirror accepts the same two-argument form: the remaining parameters
    // default, so the context still builds a vec3 with no bindings.
    const b = new NodeMaterialBuilder();
    const context = shaderLightingContext(b, lights());
    b.output.color = b.vec4(context.outgoing, 1);
    expect(b.typeOf(context.outgoing)).toBe("vec3");
    expect(context.bindings).toEqual([]);
  });

  it("refuses a missing AONode operand instead of multiplying by one", () => {
    // r187's `constructor( aoNode = null )` stores the default and then
    // multiplies the context by it — a build error there, not a silent pass.
    expect(new classes.AONode(undefined).aoNode).toBeNull();
    expect(new classes.AONode(null).aoNode).toBeNull();
    // The mirror constructors refuse a missing operand instead of building a
    // graph that cannot compile (see `packages/render/src/shader-lighting.ts`).
    for (const build of [
      (b: NodeMaterialBuilder) =>
        shaderLightingContext(b, lights(), null, [
          new ShaderAONode(undefined as never),
        ]),
      (b: NodeMaterialBuilder) =>
        shaderLightingContext(b, lights(), null, [
          new ShaderIrradianceNode(undefined as never),
        ]),
    ]) {
      const b = new NodeMaterialBuilder();
      expect(() => {
        b.output.color = b.vec4(build(b).outgoing, 1);
        b.graph();
      }).toThrow();
    }
  });

  it("r187 applies material lightings in node-id order, not the caller's array order", () => {
    // `LightsNode.setupLightsNode` does `sortLights( [ ...materialLightings,
    // ...builtinLights ] )` and `sortLights` sorts by `light.id`. Two nodes
    // created in ascending order and passed in reverse therefore apply in
    // ascending order; the mirror now sorts the same way.
    const first = new classes.LightingNode();
    const second = new classes.LightingNode();
    const lightsNode = new (
      tsl as unknown as { LightsNode: new () => object }
    ).LightsNode();
    const applied = (
      lightsNode as unknown as {
        setupLightsNode(builder: unknown): readonly { id: number }[];
      }
    ).setupLightsNode({
      getDataFromNode: () => ({}),
      context: { materialLightings: [second, first] },
    });
    expect(applied).toHaveLength(2);
    expect(applied[0]).toBe(first);
    expect(applied[1]).toBe(second);
    const order: string[] = [];
    const b = new NodeMaterialBuilder();
    const mirrorFirst = new ShaderLightingNode();
    const mirrorSecond = new ShaderLightingNode();
    shaderLightingContext(b, lights(), null, [
      { id: mirrorSecond.id, apply: () => order.push("second") },
      { id: mirrorFirst.id, apply: () => order.push("first") },
    ]);
    expect(order).toEqual(["first", "second"]);
  });

  it("r187 sorts builtin lights by Object3D.id, not array order, including a later light", () => {
    // `sortLights([ ...materialLightings, ...builtinLights ])` uses each
    // light's Object3D.id. Creating first then second then later, then
    // passing [later, second, first], still yields first, second, later.
    const first = new T.PointLight();
    const second = new T.PointLight();
    const later = new T.PointLight();
    const lightsNode = new (
      tsl as unknown as { LightsNode: new () => object }
    ).LightsNode() as unknown as {
      setLights(list: readonly unknown[]): object;
      setupLightsNode(builder: unknown): readonly {
        light: { id: number };
      }[];
    };
    lightsNode.setLights([later, second, first]);
    const applied = lightsNode.setupLightsNode({
      getDataFromNode: () => ({}),
      context: { materialLightings: [] },
    });
    expect(applied.map((node) => node.light)).toEqual([first, second, later]);
  });

  it("interleaves fourJS lights with material lightings by numeric id, including a later prepended light", () => {
    // r187 concatenates material lightings and builtin lights then sorts.
    // Lights `node-1` and `node-3` with a material at id 2 must run
    // light, material, light — even when the later light is first in the array.
    const order: string[] = [];
    const builder = new NodeMaterialBuilder();
    const first = new PointLight();
    const later = new PointLight();
    restoreNodeId(first, "node-1");
    restoreNodeId(later, "node-3");
    shaderLightingContext(
      builder,
      lights([later, first]),
      {
        direct: () => {
          order.push("light");
        },
      },
      [
        {
          id: 2,
          apply: () => {
            order.push("material");
          },
        },
      ],
    );
    expect(order).toEqual(["light", "material", "light"]);
  });

  it("on an equal numeric id, a material lighting stays ahead of a light", () => {
    // Concat is `[ ...materialLightings, ...builtinLights ]`; a stable sort
    // keeps a LightingNode before a Light that happens to share the same
    // numeric id (Node.id and Object3D.id are separate counters).
    const order: string[] = [];
    const builder = new NodeMaterialBuilder();
    const light = new PointLight();
    restoreNodeId(light, "node-5");
    shaderLightingContext(
      builder,
      lights([light]),
      {
        direct: () => {
          order.push("light");
        },
      },
      [
        {
          id: 5,
          apply: () => {
            order.push("material");
          },
        },
      ],
    );
    expect(order).toEqual(["material", "light"]);
  });

  it("credits r187's own classes and the inheritance chain r187 declares", () => {
    // Every class the ledger credits must be the r187 binding itself.
    for (const name of [
      "AONode",
      "AnalyticLightNode",
      "IrradianceNode",
      "LightingContextNode",
      "LightingNode",
      "LightsNode",
      "PointLightNode",
    ] as const)
      expect(typeof classes[name], name).toBe("function");
    // The factories really construct the class they are named for, so a fixture
    // that only calls a factory still compares the class.
    const context = tsl.lightingContext(tsl.lights([]));
    expect(context).toBeInstanceOf(
      (tsl as unknown as { LightingContextNode: new () => object })
        .LightingContextNode,
    );
    expect(tsl.lights([])).toBeInstanceOf(
      (tsl as unknown as { LightsNode: new () => object }).LightsNode,
    );
    // PointLightNode → AnalyticLightNode → LightingNode, the chain that makes
    // `setupDirect` and the per-frame `update` reach a point light.
    expect(Object.getPrototypeOf(PointLightNodeCtor().prototype)).toBe(
      classes.AnalyticLightNode.prototype,
    );
    expect(Object.getPrototypeOf(classes.AnalyticLightNode.prototype)).toBe(
      classes.LightingNode.prototype,
    );
    // A scene `PointLight` names that class, which is how the fixture's r187
    // lights reach `PointLightNode`.
    expect(
      (new T.PointLight() as unknown as { _lightNode: unknown })._lightNode,
    ).toBe(PointLightNodeCtor());
  });

  it("PointLightNode defaults decay to 2 and keeps an explicit 0, which the mirror binds", () => {
    const defaults = new classes.PointLightNode(new T.PointLight());
    defaults.update();
    expect(defaults.cutoffDistanceNode.value).toBe(0);
    expect(defaults.decayExponentNode.value).toBe(2);
    // A decay of 0 is a real r187 value, not a falsy sentinel: the node carries
    // it through, so the mirror must not treat 0 as "unset".
    const zero = new classes.PointLightNode(
      new T.PointLight(undefined, 1, 0, 0),
    );
    zero.update();
    expect(zero.decayExponentNode.value).toBe(0);

    const fourDefault = new PointLight({ range: 0 });
    const fourZero = new PointLight({ range: 0, decay: 0 });
    expect(fourDefault.decay).toBeUndefined();
    expect(fourZero.decay).toBe(0);
    for (const [light, expectedDecay] of [
      [fourDefault, 2],
      [fourZero, 0],
    ] as const) {
      const b = new NodeMaterialBuilder();
      const binding = new ShaderLightBindings(b, light);
      const decay = binding.read("decay");
      b.output.color = b.vec4(b.vec3(b.constant(0), decay, b.constant(1)), 1);
      const material = b.build();
      const scene = new Scene();
      scene.add(light, new Mesh(planeGeometry(), material));
      const [item] = buildRenderList(scene, []);
      if (item.kind !== "node") throw new Error("Expected a node material");
      const view = createFullscreenViewport(new PerspectiveCamera());
      setShaderDrawHooks(material, { material: (c) => binding.update(c) });
      const updates = beginShaderDrawUpdates(new NullRenderer(), scene);
      try {
        updates!.beforeDraw(item, view, 0);
        expect(material.getUniform("fourLight0_decay")[0]).toBe(expectedDecay);
      } finally {
        setShaderDrawHooks(material, null);
        material.dispose();
      }
    }
  });
});
