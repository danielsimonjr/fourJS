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
 * In three r187, `shadow(light, shadow)` and `pointShadow(light, shadow)` take
 * the light first and store both arguments unchecked; the shadow defaults to
 * `light.shadow`. `PointShadowNode` extends `ShadowNode`, which extends
 * `ShadowBaseNode`. Their default lookup position is the vec3 property node
 * `shadowPositionWorld`. `shaderShadowNode` takes a light binding instead, so
 * these tests check its operands and defaults.
 */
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
