import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  ShaderFunction,
  analyzeShaderGraph,
} from "../src/index.js";

it("tracks directional shadow dependencies across graph functions and drops dead reads", () => {
  const b = new ShaderGraphBuilder("surface"),
    v = b.attribute("position"),
    n = b.attribute("normal"),
    s = b.directionalShadow(v, n, 2);
  b.output.color = b.vec4(s, s, s, 1);
  const fn = new ShaderFunction({
    name: "sunVisibility",
    graph: b.graph(),
    parameters: [],
    result: s.nodeId,
  });
  const receiver = new ShaderGraphBuilder("surface"),
    f = fn.call(receiver);
  receiver.output.color = receiver.vec4(f, f, f, 1);
  const { reflection } = analyzeShaderGraph(receiver.graph());
  expect(reflection.directionalShadow).toBe(true);
  expect(JSON.parse(JSON.stringify(receiver.graph())).nodes).toContainEqual(
    expect.objectContaining({ kind: "directionalShadow", lightIndex: 2 }),
  );
  expect(reflection.attributes).toEqual(["position", "normal"]);
  receiver.output.color = receiver.constant([1, 1, 1, 1]);
  expect(
    analyzeShaderGraph(receiver.graph()).reflection.directionalShadow,
  ).toBeUndefined();
});
it("requires world-space vectors and restricts shadow sampling to surface fragments", () => {
  for (const domain of ["surface", "screen"] as const) {
    const b = new ShaderGraphBuilder(domain),
      s = b.directionalShadow([0, 0, 0], domain === "surface" ? 1 : [0, 1, 0]);
    b.output.color = b.vec4(s, s, s, 1);
    expect(() => b.graph()).toThrow(/directionalShadow/);
  }
  const b = new ShaderGraphBuilder("surface"),
    shadow = b.directionalShadow([0, 0, 0], [0, 1, 0]);
  b.output.positionOffset = b.vec3(shadow, 0, 0);
  b.output.color = b.constant([1, 1, 1, 1]);
  expect(() => b.graph()).toThrow(/fragment-stage/);
});

it.each([-1, 4, 1.5, NaN])(
  "rejects invalid directional ordinal %s",
  (index) => {
    const b = new ShaderGraphBuilder("surface");
    const shadow = b.directionalShadow([0, 0, 0], [0, 1, 0], index);
    b.output.color = b.vec4(shadow, shadow, shadow, 1);
    expect(() => b.graph()).toThrow(/lightIndex/);
  },
);

it("replays positional profile reads with their slot and world position", () => {
  const graph = new ShaderGraphBuilder("surface");
  const profile = graph.lightProfile(
    graph.uniform("slot", "float"),
    graph.attribute("position"),
  );
  graph.output.color = graph.vec4(profile, 1);
  const fn = new ShaderFunction({
    name: "angularRGB",
    graph: graph.graph(),
    parameters: ["slot"],
    result: profile.nodeId,
  });
  const receiver = new ShaderGraphBuilder("surface");
  receiver.output.color = receiver.vec4(
    fn.call(receiver, receiver.uniform("boundSlot", "float")),
    1,
  );
  const { reflection } = analyzeShaderGraph(receiver.graph());
  expect(reflection.lightProfile).toBe(true);
  expect(reflection.directionalShadow).toBeUndefined();
  expect(reflection.lights).toEqual([
    "punctualPosition",
    "punctualDirection",
    "punctualParams",
    "punctualDecay",
  ]);
  receiver.output.color = receiver.constant([1, 1, 1, 1]);
  expect(
    analyzeShaderGraph(receiver.graph()).reflection.lightProfile,
  ).toBeUndefined();
});

it("requires a scalar slot and a world-space position in a surface fragment", () => {
  for (const domain of ["screen", "surface"] as const) {
    const graph = new ShaderGraphBuilder(domain);
    const p = graph.lightProfile(
      domain === "screen" ? 0 : [0, 1, 0],
      [0, 0, 0],
    );
    graph.output.color = graph.vec4(p, 1);
    expect(() => graph.graph()).toThrow(/lightProfile/);
  }
  const graph = new ShaderGraphBuilder("surface");
  graph.output.positionOffset = graph.lightProfile(0, [0, 0, 0]);
  graph.output.color = graph.constant([1, 1, 1, 1]);
  expect(() => graph.graph()).toThrow(/fragment-stage/);
});
