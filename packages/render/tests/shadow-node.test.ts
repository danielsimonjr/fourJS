import { planeGeometry } from "@fourjs/geometry";
import type { ShaderOperand } from "@fourjs/materials";
import { NodeMaterialBuilder, analyzeShaderGraph } from "@fourjs/materials";
import {
  createFullscreenViewport,
  DirectionalLight,
  PerspectiveCamera,
  PointLight,
  Scene,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import * as TSL from "three/tsl";
import { describe, expect, it } from "vitest";
import {
  Mesh,
  NullRenderer,
  ShaderLightBindings,
  beginShaderDrawUpdates,
  buildRenderList,
  setShaderDrawHooks,
  shaderShadowNode,
} from "../src/index.js";

/**
 * The r187 `three/tsl` runtime namespace. The pinned typings publish the shadow
 * factories but omit the class bindings, so the constructor contracts reach
 * them through this structural view of the same runtime exports.
 */
interface TslShadowClasses {
  readonly shadow: (
    light: unknown,
    shadow?: unknown,
  ) => {
    light: unknown;
    shadow: unknown;
  };
  readonly pointShadow: (
    light: unknown,
    shadow?: unknown,
  ) => {
    light: unknown;
    shadow: unknown;
  };
  readonly shadowPositionWorld: { name?: unknown };
}

const classes = TSL as unknown as TslShadowClasses;

/** The constructor names along an instance's prototype chain. */
function classChain(value: object): string[] {
  const names: string[] = [];
  let current: object | null = Object.getPrototypeOf(value);
  while (current !== null) {
    names.push(current.constructor.name);
    current = Object.getPrototypeOf(current);
  }
  return names;
}

/** Builds a bound shadow-visibility graph for one light and returns its parts. */
function boundShadowGraph(
  light: DirectionalLight | PointLight,
  position?: ShaderOperand,
) {
  const builder = new NodeMaterialBuilder();
  const binding = new ShaderLightBindings(builder, light);
  const visibility = shaderShadowNode(builder, binding, { position });
  builder.output.color = builder.vec4(visibility, visibility, visibility, 1);
  const material = builder.build();
  return { builder, binding, visibility, material };
}

/** The graph node kinds, by kind name. */
function graphKinds(builder: NodeMaterialBuilder): Set<string> {
  return new Set(builder.graph().nodes.map((node) => node.kind as string));
}

/**
 * Host-level constructor comparisons: the r187 factories are built through the
 * named `three/tsl` imports and their observable contracts are asserted on the
 * same light objects.
 */
describe("r187 shadow-node constructor contracts", () => {
  it("shadow(light, shadow) is light first and defaults the shadow to the light's own record", () => {
    const light = new T.DirectionalLight();
    // Any record stands in for the second argument: this contract is the
    // constructor's storage, exercised before any shadow map is built.
    const custom = { isLightShadow: true };
    const explicit = classes.shadow(light, custom);
    expect(explicit.light).toBe(light);
    expect(explicit.shadow).toBe(custom);
    expect("isShadowNode" in explicit).toBe(true);
    expect(classChain(explicit).slice(0, 3)).toEqual([
      "ShadowNode",
      "ShadowBaseNode",
      "Node",
    ]);
    const implicit = classes.shadow(light);
    expect(implicit.light).toBe(light);
    expect(implicit.shadow).toBe(light.shadow);
    expect(classChain(implicit).slice(0, 3)).toEqual(
      classChain(explicit).slice(0, 3),
    );
    expect("isShadowBaseNode" in implicit).toBe(true);
    // The shadow lookup's vertex position is the exported `shadowPositionWorld`
    // property node, assigned by `ShadowBaseNode.setupShadowPosition`.
    expect(classes.shadowPositionWorld.name).toBe("shadowPositionWorld");
  });

  it("pointShadow(light, shadow) is light first and stores the point shadow record", () => {
    const light = new T.PointLight();
    const explicit = classes.pointShadow(light, light.shadow);
    expect(explicit.light).toBe(light);
    expect(explicit.shadow).toBe(light.shadow);
    expect("isShadowNode" in explicit).toBe(true);
    expect(classChain(explicit).slice(0, 4)).toEqual([
      "PointShadowNode",
      "ShadowNode",
      "ShadowBaseNode",
      "Node",
    ]);
  });
});

describe("shaderShadowNode", () => {
  it("binds the shadow slot and defaults the lookup to the fragment's world position and normal", () => {
    const sun = new DirectionalLight({ color: [1, 1, 1] });
    sun.position.set(0, 0, 2);
    const { builder, visibility } = boundShadowGraph(sun);
    const uniforms = analyzeShaderGraph(builder.graph()).reflection.uniforms;
    expect(uniforms.map((uniform) => uniform.name)).toContain(
      "fourLight0_shadowSlot",
    );
    const kinds = graphKinds(builder);
    expect(kinds.has("modelMatrix")).toBe(true);
    expect(kinds.has("attribute")).toBe(true);
    expect(builder.typeOf(visibility)).toBe("float");
  });

  it("honors an explicit lookup position instead of the fragment default", () => {
    const sun = new DirectionalLight({ color: [1, 1, 1] });
    const defaultGraph = boundShadowGraph(sun);
    const builder = new NodeMaterialBuilder();
    const binding = new ShaderLightBindings(builder, sun);
    const visibility = shaderShadowNode(builder, binding, {
      position: builder.vec3(0.5, 0, 0),
    });
    builder.output.color = builder.vec4(visibility, visibility, visibility, 1);
    // The explicit position drops the default's world-position and world-normal
    // chains, so the graph is smaller than the default one.
    expect(builder.graph().nodes.length).toBeLessThan(
      defaultGraph.builder.graph().nodes.length,
    );
  });

  it("binds a point light's cube shadow slot through the same call", () => {
    const lamp = new PointLight({ shadow: { mapSize: 16 } });
    lamp.position.set(0, 0, 2);
    const { builder, visibility } = boundShadowGraph(lamp);
    const uniforms = analyzeShaderGraph(builder.graph()).reflection.uniforms;
    expect(uniforms.map((uniform) => uniform.name)).toContain(
      "fourLight0_shadowSlot",
    );
    expect(builder.typeOf(visibility)).toBe("float");
  });

  it("updates the slot uniform per draw, inactive without a shadow registry", () => {
    const sun = new DirectionalLight({ color: [1, 1, 1] });
    sun.position.set(0, 0, 2);
    const { binding, material } = boundShadowGraph(sun);
    const scene = new Scene();
    scene.add(sun, new Mesh(planeGeometry(), material));
    const [item] = buildRenderList(scene, []);
    if (item.kind !== "node") throw new Error("Expected a node material");
    const view = createFullscreenViewport(new PerspectiveCamera());
    setShaderDrawHooks(material, {
      object: (context) => binding.update(context),
    });
    const updates = beginShaderDrawUpdates(new NullRenderer(), scene);
    try {
      updates!.beforeDraw(item, view, 0);
      expect(material.getUniform("fourLight0_shadowSlot")[0]).toBe(-1);
    } finally {
      setShaderDrawHooks(material, null);
      material.dispose();
    }
  });
});
