import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  depthSafeShaderUv,
  interleavedGradientNoise,
  vogelDiskSample,
  rotateShaderUv,
  rotateMaterialXVector,
  shaderCoordinateRandom,
  shaderChecker,
  shaderShapeCircle,
  rotateShaderPosition,
  spherizeShaderUv,
  spriteSheetShaderUv,
  equirectShaderUv,
  equirectShaderDirection,
} from "../src/index.js";

it("builds default UV and frame inputs and serializes atlas and panorama coordinates", () => {
  const b = new ShaderGraphBuilder("surface");
  expect(b.typeOf(shaderCoordinateRandom(b.uv()))).toBe("float");
  const atlas = spriteSheetShaderUv(b, [4, 3]);
  const dir = equirectShaderDirection(b);
  b.output.color = b.vec4(atlas, equirectShaderUv(b, dir));
  expect(JSON.parse(JSON.stringify(b.graph()))).toEqual(b.graph());
  expect(
    b.graph().nodes.some((n) => n.kind === "attribute" && n.name === "uv"),
  ).toBe(true);
});

it("uses default and custom centers for rotation and radial distortion", () => {
  const b = new ShaderGraphBuilder("screen");
  const uv = b.uniform("coord", "vec2"),
    strength = b.uniform("strength", "float");
  expect(b.typeOf(rotateShaderUv(b, uv, strength))).toBe("vec2");
  expect(b.typeOf(spherizeShaderUv(uv, strength, [0, 1]))).toBe("vec2");
});

it("validates plane and Euler rotation dimensions and serializes graph rotations", () => {
  const b = new ShaderGraphBuilder("screen");
  const xy = b.uniform("point", "vec2"),
    xyz = b.vec3(xy, 0.5);
  expect(b.typeOf(rotateShaderPosition(b, xy, 0.5))).toBe("vec2");
  b.output.color = b.vec4(rotateShaderPosition(b, xyz, [1, 2, 3]), 1);
  expect(JSON.parse(JSON.stringify(b.graph()))).toEqual(b.graph());
  expect(() => rotateShaderPosition(b, xy, xyz)).toThrow(/Euler angles/);
  expect(() => rotateShaderPosition(b, xyz, 1)).toThrow(/Euler angles/);
  expect(() => rotateShaderPosition(b, xyz, xyz, "XXY" as "XYZ")).toThrow(
    /order/,
  );
});

it("builds dynamic noise and disk offsets for screen-space samples", () => {
  const b = new ShaderGraphBuilder("screen");
  const noise = interleavedGradientNoise(b.uniform("pixel", "vec2"));
  const offset = vogelDiskSample(
    b,
    b.uniform("sampleIndex", "float"),
    12,
    noise,
  );
  expect(b.typeOf(noise)).toBe("float");
  expect(b.typeOf(offset)).toBe("vec2");
});

it("uses raster depth by default and validates both depths and sampling coordinates", () => {
  const b = new ShaderGraphBuilder("surface");
  const uv = b.uv(),
    refractedUv = uv.add([0.125, 0]);
  const inputs = {
    screenUv: uv,
    refractedUv,
    sampleDepth: (coord: typeof uv) =>
      b.sampler("depthImage", coord).swizzle("x"),
  };
  b.output.color = b.vec4(depthSafeShaderUv(b, inputs), 0, 1);
  expect(b.graph().nodes).toContainEqual({ kind: "fragmentDepth" });
  expect(
    b.typeOf(
      depthSafeShaderUv(b, {
        ...inputs,
        reversedDepth: true,
        surfaceDepth: 0.5,
      }),
    ),
  ).toBe("vec2");
  expect(() =>
    depthSafeShaderUv(b, { ...inputs, screenUv: b.constant(0) }),
  ).toThrow(/coordinates/);
  expect(() =>
    depthSafeShaderUv(b, { ...inputs, refractedUv: b.constant(0) }),
  ).toThrow(/coordinates/);
  expect(() => depthSafeShaderUv(b, { ...inputs, surfaceDepth: uv })).toThrow(
    /scalar depths/,
  );
  expect(() =>
    depthSafeShaderUv(b, { ...inputs, sampleDepth: () => uv }),
  ).toThrow(/scalar depths/);
});

it("restores coordinate overrides after nested builders and errors", () => {
  const b = new ShaderGraphBuilder("surface");
  const previous = b.vec2(0.1, 0.2),
    nested = b.vec2(0.3, 0.4);
  const sources: number[] = [];
  b.withDefaultTextureUv(
    (name) => (name === "first" ? previous : nested),
    () => {
      sources.push(b.sampler("first").nodeId);
      expect(() =>
        b.withDefaultTextureUv(nested, () => {
          sources.push(b.sampler("first").nodeId);
          throw new Error("stop");
        }),
      ).toThrow("stop");
      sources.push(
        b.sampler("first").nodeId,
        b.sampler("second").nodeId,
        b.sampler("first", nested).nodeId,
      );
    },
  );
  sources.push(b.sampler("first").nodeId);
  b.output.color = b.sampler("first");
  const { nodes } = b.graph();
  expect(
    sources.map((id) => {
      const node = nodes[id];
      return node.kind === "texture" ? node.uv : -1;
    }),
  ).toEqual([
    previous.nodeId,
    nested.nodeId,
    previous.nodeId,
    nested.nodeId,
    nested.nodeId,
    b.uv().nodeId,
  ]);
  expect(b.sample((uv) => uv).nodeId).toBe(b.uv().nodeId);
  expect(b.sample((uv) => uv, nested).nodeId).toBe(nested.nodeId);
});

it("uses an authored surface position and view-space shading normal for cube directions", () => {
  const b = new ShaderGraphBuilder("surface");
  const position = b.uniform("displaced", "vec3");
  const normalView = b.uniform("shading", "vec3");
  const ray = b.cubeDirection(0.83, "world", { position, normalView });
  b.output.color = b.vec4(ray, 1);
  const { nodes } = b.graph();
  expect(nodes.some((node) => node.kind === "faceDirection")).toBe(false);
  expect(nodes.some((n) => n.kind === "ternary" && n.op === "refract")).toBe(
    true,
  );
  expect(
    nodes.some(
      (n) =>
        n.kind === "attribute" &&
        (n.name === "normal" || n.name === "position"),
    ),
  ).toBe(false);
});

it("uses surface reflection for unqualified cube lookups and preserves authored directions", () => {
  const b = new ShaderGraphBuilder("surface");
  const explicit = b.constant([0, 0, 1]);
  expect(b.typeOf(b.cubeDirection(0.6, "view"))).toBe("vec3");
  const directions = [
    b.sampler("environment", undefined, "cube"),
    b.sampler("environment", b.cubeDirection(0.6), "cube"),
    b.withDefaultTextureUv(explicit, () =>
      b.sampler("environment", undefined, "cube"),
    ),
  ];
  b.output.color = directions[0].add(directions[1]).add(directions[2]);
  const graph = b.graph();
  const samples = directions.map((d) => graph.nodes[d.nodeId]);
  expect(
    samples.map((n) => n.kind === "texture" && graph.nodes[n.uv].kind),
  ).toEqual(["binary", "ternary", "constant"]);
  expect(samples[2]).toMatchObject({
    kind: "texture",
    dimension: "cube",
    uv: explicit.nodeId,
  });
});

it("serializes the checker and only reads mesh UVs when coordinates are omitted", () => {
  for (const custom of [true, false]) {
    const b = new ShaderGraphBuilder("surface");
    const value = custom
      ? shaderChecker(b, b.uniform("coord", "vec2"))
      : shaderChecker(b);
    expect(b.typeOf(value)).toBe("float");
    b.output.color = b.vec4(value, value, value, 1);
    const graph = b.graph();
    expect(
      graph.nodes.some((n) => n.kind === "attribute" && n.name === "uv"),
    ).toBe(!custom);
    expect(JSON.parse(JSON.stringify(graph))).toEqual(graph);
  }
});

it("uses a derivative only for a multisampled coverage mask", () => {
  for (const [coverage, samples, soft] of [
    [false, 4, false],
    [true, 1, false],
    [true, 4, true],
  ] as const) {
    const graph = new ShaderGraphBuilder("surface");
    const mask = shaderShapeCircle(graph, undefined, {
      alphaToCoverage: coverage,
      samples,
    });
    graph.output.color = graph.vec4(mask, mask, mask, 1);
    expect(graph.typeOf(mask)).toBe("float");
    expect(JSON.stringify(graph.graph()).includes('"fwidth"')).toBe(soft);
  }
  const graph = new ShaderGraphBuilder("surface");
  expect(() => shaderShapeCircle(graph, graph.constant(1))).toThrow(/vec2/);
});

it("validates MaterialX rotation angle and axis ranks", () => {
  const b = new ShaderGraphBuilder("surface"),
    v = b.uniform("point", "vec3");
  expect(b.typeOf(rotateMaterialXVector(b, v))).toBe("vec3");
  expect(b.typeOf(rotateMaterialXVector(b, b.uv()))).toBe("vec2");
  expect(() => rotateMaterialXVector(b, v, v)).toThrow(/scalar/);
  expect(() => rotateMaterialXVector(b, b.uv(), 0, v)).toThrow(/vec2/);
  expect(() => rotateMaterialXVector(b, v, 1, b.uv())).toThrow(/vec3/);
});
