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
  readonly shadowPositionWorld: {
    name?: unknown;
    nodeType?: unknown;
    isPropertyNode?: unknown;
  };
  /** The r187 class exports, reachable only as runtime values. */
  readonly ShadowNode: new (...args: never[]) => object;
  readonly ShadowBaseNode: new (...args: never[]) => object;
  readonly PointShadowNode: new (...args: never[]) => object;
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

/** A graph node as a loosely typed record, for assertions on its fields. */
function fields(node: unknown): Record<string, unknown> {
  return node as Record<string, unknown>;
}

/** The graph node at `id`, as a loosely typed record. */
function nodeFields(
  graph: { nodes: readonly unknown[] },
  id: unknown,
): Record<string, unknown> {
  return fields(graph.nodes[id as number]);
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

  it("stores the arguments in the light-first order, so a swap is observable", () => {
    // The order contract is only meaningful if it is *asymmetric*. Two lights
    // whose shadow records are different objects make a swapped call store the
    // wrong thing, which is exactly the defect the light-first claim guards.
    const first = new T.DirectionalLight();
    const second = new T.DirectionalLight();
    const kept = classes.shadow(first, second.shadow);
    expect(kept.light).toBe(first);
    expect(kept.shadow).toBe(second.shadow);
    // A swapped call is structurally accepted by r187 — neither argument is
    // type-checked at runtime — which is why the host test has to pin it.
    const swapped = classes.shadow(second.shadow, first);
    expect(swapped.light).toBe(second.shadow);
    expect(swapped.shadow).toBe(first);
    // The two call shapes are distinguishable on the same instance pair, and
    // only the light-first shape stores a shadow record on `.shadow`.
    expect(kept.light).not.toBe(swapped.light);
    expect(kept.shadow).not.toBe(swapped.shadow);
    expect(kept.light).toBe(swapped.shadow);
  });

  it("pointShadow(light, shadow) stores an explicit record distinct from the light's own", () => {
    const first = new T.PointLight();
    const second = new T.PointLight();
    const kept = classes.pointShadow(first, second.shadow);
    expect(kept.light).toBe(first);
    expect(kept.shadow).toBe(second.shadow);
    expect(kept.shadow).not.toBe(first.shadow);
    const swapped = classes.pointShadow(second.shadow, first);
    expect(swapped.light).toBe(second.shadow);
    expect(swapped.shadow).toBe(first);
    expect(kept.light).not.toBe(swapped.light);
  });

  it("exposes the shadow classes as constructors, and the factories are instances of them", () => {
    // The ledger credits `ShadowNode`, `ShadowBaseNode` and `PointShadowNode` as
    // classes. The class-chain names above come from constructor names; this
    // pins the same relationship against the exported constructors, so a
    // renamed class that kept its `.name` would still fail.
    const light = new T.DirectionalLight();
    const node = classes.shadow(light);
    expect(node instanceof classes.ShadowNode).toBe(true);
    expect(node instanceof classes.ShadowBaseNode).toBe(true);
    expect(node instanceof classes.PointShadowNode).toBe(false);
    const lamp = new T.PointLight();
    const pointNode = classes.pointShadow(lamp);
    expect(pointNode instanceof classes.PointShadowNode).toBe(true);
    expect(pointNode instanceof classes.ShadowNode).toBe(true);
    expect(pointNode instanceof classes.ShadowBaseNode).toBe(true);
    // The classes are distinct exports, not aliases.
    expect(classes.ShadowNode).not.toBe(classes.ShadowBaseNode);
    expect(classes.PointShadowNode).not.toBe(classes.ShadowNode);
  });

  it("exports shadowPositionWorld as a vec3 property node, not a name-only constant", () => {
    expect(classes.shadowPositionWorld.name).toBe("shadowPositionWorld");
    expect(classes.shadowPositionWorld.nodeType).toBe("vec3");
    expect(classes.shadowPositionWorld.isPropertyNode).toBe(true);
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

  it("stores each explicit operand by identity, not by shape", () => {
    // r187's node stores the caller's shadow record and reads the position
    // operand it was handed; a mirror that re-derived the operand would accept
    // a swapped argument here. Identity is the strongest available assertion
    // without a r187 builder.
    const sun = new DirectionalLight({ color: [1, 1, 1] });
    const builder = new NodeMaterialBuilder();
    const binding = new ShaderLightBindings(builder, sun);
    const position = builder.vec3(0.25, -0.5, 0.75);
    const normal = builder.vec3(0, 0, 1);
    const visibility = shaderShadowNode(builder, binding, { position, normal });
    builder.output.color = builder.vec4(visibility, 0.5, 0.25, 1);
    const graph = builder.graph();
    const node = graph.nodes.find(
      (candidate) => candidate.kind === "lightShadow",
    );
    expect(node).toBeDefined();
    expect(fields(node)["position"]).toBe(position.nodeId);
    expect(fields(node)["normal"]).toBe(normal.nodeId);
  });

  it("builds the default lookup as modelMatrix * vec4(position, 1), not an eye-space or NDC position", () => {
    // r187's default is `positionWorld` — the world-space vertex position. A
    // mirror that defaulted to the clip-space position or the view-space
    // position would still be a vec3 and would still compile.
    const sun = new DirectionalLight({ color: [1, 1, 1] });
    const builder = new NodeMaterialBuilder();
    const binding = new ShaderLightBindings(builder, sun);
    const visibility = shaderShadowNode(builder, binding, {});
    builder.output.color = builder.vec4(visibility, 0.5, 0.25, 1);
    const graph = builder.graph();
    const node = graph.nodes.find(
      (candidate) => candidate.kind === "lightShadow",
    );
    const position = nodeFields(graph, fields(node)["position"]);
    expect(position["kind"]).toBe("swizzle");
    expect(position["pattern"]).toBe("xyz");
    const multiply = nodeFields(graph, position["source"]);
    expect(multiply["kind"]).toBe("binary");
    expect(multiply["op"]).toBe("multiply");
    expect(nodeFields(graph, multiply["left"])["kind"]).toBe("modelMatrix");
    const vec4 = nodeFields(graph, multiply["right"]);
    expect(vec4["kind"]).toBe("compose");
    expect(vec4["type"]).toBe("vec4");
    const parts = (vec4["parts"] as number[]).map((part) =>
      nodeFields(graph, part),
    );
    expect(parts[0]?.["kind"]).toBe("attribute");
    expect(parts[1]?.["kind"]).toBe("constant");
    expect(parts[1]?.["value"]).toEqual([1]);
  });

  it("keeps the world-normal chain: normalize(modelMatrix * vec4(normal, 0))", () => {
    // r187's `normal` operand is `normalWorld`, the transformed shading normal.
    // A mirror that passed the object-space normal would still build.
    const sun = new DirectionalLight({ color: [1, 1, 1] });
    const builder = new NodeMaterialBuilder();
    const binding = new ShaderLightBindings(builder, sun);
    const visibility = shaderShadowNode(builder, binding, {});
    builder.output.color = builder.vec4(visibility, 0.5, 0.25, 1);
    const graph = builder.graph();
    const node = graph.nodes.find(
      (candidate) => candidate.kind === "lightShadow",
    );
    const outer = nodeFields(graph, fields(node)["normal"]);
    expect(outer["kind"]).toBe("unary");
    expect(outer["op"]).toBe("normalize");
    // `transformDirection` already normalizes; the mirror normalizes again, so
    // there are two normalize nodes before the swizzle. Accept exactly that
    // two-deep chain rather than "some normalize exists".
    const inner = nodeFields(graph, outer["source"]);
    expect(inner["kind"]).toBe("unary");
    expect(inner["op"]).toBe("normalize");
    const swizzle = nodeFields(graph, inner["source"]);
    expect(swizzle["kind"]).toBe("swizzle");
    expect(swizzle["pattern"]).toBe("xyz");
    const multiply = nodeFields(graph, swizzle["source"]);
    expect(multiply["op"]).toBe("multiply");
    expect(nodeFields(graph, multiply["left"])["kind"]).toBe("modelMatrix");
    const vec4 = nodeFields(graph, multiply["right"]);
    expect(
      (vec4["parts"] as number[]).map(
        (part) => nodeFields(graph, part)["kind"],
      ),
    ).toEqual(["attribute", "constant"]);
  });

  it("keeps one slot per bound light when two lights share a graph", () => {
    // r187's factory is per-shadow-record; two shadows in one material must not
    // collapse onto one slot uniform.
    const sun = new DirectionalLight({ color: [1, 1, 1] });
    const lamp = new PointLight({ shadow: { mapSize: 16 } });
    const builder = new NodeMaterialBuilder();
    const sunBindings = new ShaderLightBindings(builder, sun);
    const lampBindings = new ShaderLightBindings(builder, lamp);
    const fromSun = shaderShadowNode(builder, sunBindings, {});
    const fromLamp = shaderShadowNode(builder, lampBindings, {});
    builder.output.color = builder.vec4(fromSun, fromLamp, fromSun, 1);
    const names = analyzeShaderGraph(builder.graph()).reflection.uniforms.map(
      (uniform) => uniform.name,
    );
    expect(names).toEqual(["fourLight0_shadowSlot", "fourLight1_shadowSlot"]);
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
