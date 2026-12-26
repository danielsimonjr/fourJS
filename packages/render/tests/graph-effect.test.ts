/**
 * §70's graph effect (§60; RFC 0001): the `GraphEffect` member of the closed
 * `ScreenEffect` union, its §85 validation, and the property the whole design
 * exists for — a graph pass's **full** sample set is visible to
 * `RenderGraph.validate()`, so a graph effect is exactly as checkable as a
 * built-in one and emits no `"opaque"` issue.
 */

import { Matrix4 } from "@fourjs/math";
import { planeGeometry } from "@fourjs/geometry";
import {
  MAX_SHADER_GRAPH_NODES,
  NodeMaterial,
  ShaderGraphBuilder,
  type ShaderGraph,
} from "@fourjs/materials";
import {
  copyCameraProjection,
  PerspectiveCamera,
  Scene,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { describe, expect, it } from "vitest";

import { NATIVE_SSR_UNROLLED_STEPS } from "../../../tests/browser/fixtures/addon-scene-trace-expected.mjs";

import {
  RenderGraph,
  createBloomPasses,
  createDepthOfFieldPass,
  createAmbientOcclusionPass,
  createScreenSpaceReflectionPass,
  screenSpaceReflectionSteps,
  ColorLutEffect,
  RenderTarget,
  Renderable,
  validateEffectRenderPass,
  type EffectRenderPass,
  type GraphEffect,
} from "../src/index.js";

function target(): RenderTarget {
  return new RenderTarget({ width: 8, height: 8 });
}

/** A screen graph sampling `source` (and optionally more), with uniforms. */
function screenGraph(
  extraSampler?: string,
  uniform?: "float" | "vec4",
): ShaderGraph {
  const builder = new ShaderGraphBuilder("screen");
  let texel = builder.sampler("source");
  if (extraSampler !== undefined) {
    texel = texel.add(builder.sampler(extraSampler));
  }
  if (uniform !== undefined) {
    texel = texel.multiply(builder.uniform("gain", uniform));
  }
  builder.output.color = texel;
  return builder.graph();
}

function graphPass(
  effect: GraphEffect,
  source = target(),
  destination?: RenderTarget,
): EffectRenderPass {
  return {
    kind: "effect",
    source: source.colorTexture,
    effect,
    ...(destination === undefined ? {} : { target: destination }),
  };
}

describe("validateEffectRenderPass — the graph arm (§60, §85)", () => {
  it("accepts a well-formed screen graph over source alone", () => {
    expect(() =>
      validateEffectRenderPass(
        graphPass({ kind: "graph", graph: screenGraph() }),
      ),
    ).not.toThrow();
  });

  it("accepts declared extra inputs and well-shaped uniform values", () => {
    const noise = target();
    const effect: GraphEffect = {
      kind: "graph",
      graph: screenGraph("noise", "vec4"),
      textures: { noise: noise.colorTexture },
      uniforms: { gain: [1, 1, 1, 1] },
    };
    expect(() => validateEffectRenderPass(graphPass(effect))).not.toThrow();
  });

  it("refuses a surface-domain graph — a full-screen pass has no mesh", () => {
    const surface: ShaderGraph = {
      domain: "surface",
      nodes: [{ kind: "constant", type: "vec4", value: [1, 1, 1, 1] }],
      color: 0,
    };
    expect(() =>
      validateEffectRenderPass(graphPass({ kind: "graph", graph: surface })),
    ).toThrow(/"screen"-domain/);
  });

  it("propagates the graph's own §60 refusals", () => {
    const broken: ShaderGraph = { domain: "screen", nodes: [], color: 0 };
    expect(() =>
      validateEffectRenderPass(graphPass({ kind: "graph", graph: broken })),
    ).toThrow(RangeError);
  });

  it("refuses a sampler the pass does not declare", () => {
    expect(() =>
      validateEffectRenderPass(
        graphPass({ kind: "graph", graph: screenGraph("noise") }),
      ),
    ).toThrow(/does not declare/);
  });

  it("refuses a declared input that is not a render-target texture", () => {
    const effect: GraphEffect = {
      kind: "graph",
      graph: screenGraph("noise"),
      textures: { noise: {} as never },
    };
    expect(() => validateEffectRenderPass(graphPass(effect))).toThrow(
      /must be a RenderTarget's colorTexture/,
    );
  });

  it("refuses a declared input the graph never samples", () => {
    const effect: GraphEffect = {
      kind: "graph",
      graph: screenGraph(),
      textures: { unused: target().colorTexture },
    };
    expect(() => validateEffectRenderPass(graphPass(effect))).toThrow(
      /never samples/,
    );
  });

  it("refuses uniform values the graph does not declare or that are mis-shaped", () => {
    const base = screenGraph(undefined, "vec4");
    const withUniforms = (
      uniforms: GraphEffect["uniforms"],
      graph: ShaderGraph = base,
    ): EffectRenderPass => graphPass({ kind: "graph", graph, uniforms });

    expect(() =>
      validateEffectRenderPass(withUniforms({ missing: 1 })),
    ).toThrow(/does not \(reachably\) declare/);
    expect(() => validateEffectRenderPass(withUniforms({ gain: 1 }))).toThrow(
      /only fits a float/,
    );
    expect(() =>
      validateEffectRenderPass(withUniforms({ gain: [1, 2] })),
    ).toThrow(/needs 4 components/);
    expect(() =>
      validateEffectRenderPass(withUniforms({ gain: [1, 2, Number.NaN, 4] })),
    ).toThrow(/must be finite/);
    const scalar = screenGraph(undefined, "float");
    expect(() =>
      validateEffectRenderPass(withUniforms({ gain: Number.NaN }, scalar)),
    ).toThrow(/must be finite/);
    expect(() =>
      validateEffectRenderPass(withUniforms({ gain: 2 }, scalar)),
    ).not.toThrow();
  });
});

describe("RenderGraph.validate over graph effects (§63; RFC 0001)", () => {
  it("sees the pass's full sample set — and reports no opaque issue", () => {
    const scene = new Scene();
    const world = target();
    const noise = target();
    const graph = new RenderGraph();
    graph.addPass("world", { root: scene, views: [], target: world });
    graph.addPass("noise", { root: scene, views: [], target: noise });
    graph.addPass("composite", {
      kind: "effect",
      source: world.colorTexture,
      effect: {
        kind: "graph",
        graph: screenGraph("noise"),
        textures: { noise: noise.colorTexture },
      },
    });
    expect(graph.validate()).toEqual([]);
  });

  it("refuses a feedback loop through a *declared extra* input", () => {
    const scene = new Scene();
    const world = target();
    const noise = target();
    const graph = new RenderGraph();
    graph.addPass("world", { root: scene, views: [], target: world });
    graph.addPass("noise", { root: scene, views: [], target: noise });
    graph.addPass("composite", {
      kind: "effect",
      source: world.colorTexture,
      effect: {
        kind: "graph",
        graph: screenGraph("noise"),
        textures: { noise: noise.colorTexture },
      },
      target: noise,
    });
    const issues = graph.validate();
    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe("feedback");
    expect(issues[0].target).toBe(noise);
  });

  it("reports an ordering error when an extra input is written later", () => {
    const scene = new Scene();
    const world = target();
    const noise = target();
    const graph = new RenderGraph();
    graph.addPass("world", { root: scene, views: [], target: world });
    graph.addPass("composite", {
      kind: "effect",
      source: world.colorTexture,
      effect: {
        kind: "graph",
        graph: screenGraph("noise"),
        textures: { noise: noise.colorTexture },
      },
    });
    graph.addPass("noise", { root: scene, views: [], target: noise });
    const issues = graph.validate();
    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe("order");
    expect(issues[0].producer).toBe("noise");
  });

  it("discovers what a scene pass's node materials sample (§60's checkability)", () => {
    const scene = new Scene();
    const sampled = target();
    const builder = new ShaderGraphBuilder("surface");
    builder.output.color = builder.sampler("scene");
    const material = new NodeMaterial(builder.graph());
    material.setTexture("scene", sampled.colorTexture);
    // A second sampler left null exercises the "bound to nothing" read.
    const nullBuilder = new ShaderGraphBuilder("surface");
    nullBuilder.output.color = nullBuilder.sampler("unbound");
    scene.add(
      new Renderable(planeGeometry(), material),
      new Renderable(planeGeometry(), new NodeMaterial(nullBuilder.graph())),
    );
    resolveWorldTransforms(scene);

    const graph = new RenderGraph();
    graph.addPass("world", { root: scene, views: [], target: sampled });
    const issues = graph.validate();
    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe("feedback");
    expect(issues[0].target).toBe(sampled);
  });
});

it("wires the bloom chain, tracks resized texel steps, and rejects feedback", () => {
  const source = target(),
    horizontal = target(),
    vertical = target(),
    dest = target();
  const options = { source, horizontal, vertical, target: dest, radius: 2 };
  const passes = createBloomPasses(options);
  const graph = new RenderGraph();
  graph.addPass("scene", { root: new Scene(), views: [], target: source });
  for (const [i, pass] of passes.entries()) graph.addPass("bloom" + i, pass);
  expect(graph.validate()).toEqual([]);
  expect(passes.map((p) => p.target)).toEqual([horizontal, vertical, dest]);
  const [first, second, last] = passes.map((p) => p.effect as GraphEffect);
  expect(first.uniforms?.offset).toEqual([0.25, 0]);
  horizontal.resize(4, 16);
  expect(second.uniforms?.offset).toEqual([0, 0.125]);
  expect(last.textures?.bloom).toBe(vertical.colorTexture);
  for (const invalid of [
    { horizontal: source },
    { vertical: source },
    { vertical: horizontal },
    { target: source },
    { target: vertical },
    { threshold: -1 },
    { radius: Infinity },
    { strength: NaN },
  ])
    expect(() => createBloomPasses({ ...options, ...invalid })).toThrow(
      RangeError,
    );
  expect(
    createBloomPasses({ source, horizontal, vertical })[2].target,
  ).toBeNull();
  for (const rt of [source, horizontal, vertical, dest]) rt.dispose();
});

it("packs loaded numeric and image LUTs in red-fastest order, validates domains and owns its atlas", () => {
  const size = 3,
    data = Uint8Array.from({ length: 4 * size ** 3 }, (_, i) => i);
  const image = {
    dimension: "3d" as const,
    width: size,
    height: size,
    depth: size,
    data,
  };
  const grade = new ColorLutEffect(image, 0.25);
  expect(grade.intensity).toBe(0.25);
  expect(grade.textures.lut.width).toBe(6);
  const index = 4 * (3 * 6 + 2);
  expect(grade.textures.lut.data!.subarray(index, index + 4)).toEqual(
    data.subarray(4 * (2 * 9 + 2), 4 * (2 * 9 + 2) + 4),
  );
  const pass = graphPass(grade);
  expect(() => validateEffectRenderPass(pass)).not.toThrow();
  const graph = new RenderGraph();
  graph.addPass("grade", pass);
  expect(graph.validate().some((issue) => issue.code === "feedback")).toBe(
    false,
  );
  expect(() => {
    grade.intensity = NaN;
  }).toThrow();
  expect(() => new ColorLutEffect({ ...image, depth: 2 })).toThrow();
  const raw = {
    size: 2,
    domainMin: [-1, 0, 1] as const,
    domainMax: [1, 2, 3] as const,
    rgb: new Float32Array(24).fill(3),
  };
  const numeric = new ColorLutEffect(raw);
  expect(numeric.uniforms.domainScale).toEqual([0.5, 0.5, 0.5]);
  expect(numeric.textures.lut.format).toBe("rgba16float");
  expect(
    () => new ColorLutEffect({ ...raw, domainMax: raw.domainMin }),
  ).toThrow();
  expect(
    () => new ColorLutEffect({ ...raw, rgb: new Float32Array(1) }),
  ).toThrow();
  raw.rgb[14] = NaN;
  expect(() => new ColorLutEffect(raw)).toThrow();
  grade.dispose();
  numeric.dispose();
  expect(grade.textures.lut.disposed).toBe(true);
});

it("updates floating LUT samples in place and leaves texture bytes and version intact after failed edits", () => {
  const source = {
    size: 3,
    rgb: new Float32Array(81),
    domainMin: [0, 0, 0] as const,
    domainMax: [1, 1, 1] as const,
  };
  const grade = new ColorLutEffect(source, 0.75);
  const originalTexture = grade.textures.lut,
    bytes = originalTexture.source.data!,
    version = originalTexture.version;
  const originalGraph = grade.graph;
  const edited = source.rgb.slice();
  // Last blue slice, second green row, third red column.
  edited.set([1, 0.5, 0.25], 3 * (2 + 3 * (1 + 3 * 2)));
  grade.setSamples(edited);
  const texel = 4 * (2 + 6 * 4);
  expect(
    new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2).slice(
      texel,
      texel + 4,
    ),
  ).toEqual(Uint16Array.of(0x3c00, 0x3800, 0x3400, 0x3c00));
  expect(grade.textures.lut).toBe(originalTexture);
  expect(grade.textures.lut.source.data).toBe(bytes);
  expect(grade.graph).toBe(originalGraph);
  expect(grade.intensity).toBe(0.75);
  expect(originalTexture.version).toBe(version + 1);
  const expectedBytes = bytes.slice();
  const invalid = edited.slice();
  invalid[0] = 0.75;
  invalid[invalid.length - 1] = NaN;
  for (const bad of [invalid, edited.subarray(1)]) {
    expect(() => grade.setSamples(bad)).toThrow(RangeError);
    expect(bytes).toEqual(expectedBytes);
    expect(originalTexture.version).toBe(version + 1);
  }
  grade.setSamples(source.rgb);
  expect(originalTexture.version).toBe(version + 2);
  const unaligned = new Uint8Array(new ArrayBuffer(bytes.length + 1), 1);
  originalTexture.source = { ...originalTexture.source, data: unaligned };
  grade.setSamples(edited);
  expect(unaligned).toEqual(expectedBytes);
  const smaller = new Float32Array(24).fill(0.5);
  const previousVersion = originalTexture.version;
  for (const size of [1, 4, 2.5, NaN])
    expect(() => grade.setSamples(smaller, size)).toThrow(RangeError);
  const nonfinite = smaller.slice();
  nonfinite[23] = NaN;
  expect(() => grade.setSamples(nonfinite, 2)).toThrow(RangeError);
  expect(originalTexture.source.data).toBe(unaligned);
  expect(originalTexture.version).toBe(previousVersion);
  grade.setSamples(smaller, 2);
  expect(grade.textures.lut).toBe(originalTexture);
  expect(grade.uniforms.layoutInfo).toEqual([2, 2, 1 / 4, 1 / 2]);
  expect(originalTexture.version).toBe(previousVersion + 1);
  expect(new Uint16Array(originalTexture.source.data!.buffer)[0]).toBe(0x3800);
  originalTexture.source = {
    ...originalTexture.source,
    width: 1,
    height: 1,
    data: new Uint8Array(8),
  };
  expect(() => grade.setSamples(edited)).toThrow(/live/);
  grade.dispose();
  expect(() => grade.setSamples(edited)).toThrow(/live/);
  const image = new ColorLutEffect({
    dimension: "3d",
    width: 2,
    height: 2,
    depth: 2,
    data: new Uint8Array(32),
  });
  expect(() => image.setSamples(new Float32Array(24))).toThrow(/floating/);
  image.dispose();
});

it("updates lens projection and texel size for resized sampleable targets", () => {
  const source = new RenderTarget({ width: 16, height: 8, depthTexture: true }),
    camera = new PerspectiveCamera();
  camera.updateProjectionMatrix();
  const opts = { source, camera, focusDistance: 3 };
  const pass = createDepthOfFieldPass(opts);
  expect(() => validateEffectRenderPass(pass)).not.toThrow();
  const graph = pass.effect as GraphEffect;
  expect(graph.uniforms!.texel).toEqual([1 / 16, 1 / 8]);
  source.resize(32, 16);
  expect(graph.uniforms!.texel).toEqual([1 / 32, 1 / 16]);
  camera.near = 0.25;
  camera.updateProjectionMatrix();
  const e = copyCameraProjection(camera, new Matrix4(), "zero-to-one").elements;
  expect(graph.uniforms!.projection).toEqual([e[10], e[14], e[11], e[15]]);
  for (const bad of [
    { source: target() },
    { target: source },
    { aperture: -1 },
    { maxRadius: NaN },
    { focusDistance: 0 },
  ])
    expect(() => createDepthOfFieldPass({ ...opts, ...bad })).toThrow();
  expect(() =>
    validateEffectRenderPass({ ...pass, source: target().colorTexture }),
  ).toThrow(/sourceDepth/);
  expect(() =>
    validateEffectRenderPass({
      ...pass,
      effect: { ...graph, textures: { sourceDepth: source.colorTexture } },
    }),
  ).toThrow(/sourceDepth/);
});

it("validates occlusion inputs and follows camera projection and target resize", () => {
  const source = new RenderTarget({
      width: 32,
      height: 16,
      depthTexture: true,
    }),
    camera = new PerspectiveCamera();
  const options = { source, camera };
  const pass = createAmbientOcclusionPass(options);
  validateEffectRenderPass(pass);
  const uniforms = (pass.effect as GraphEffect).uniforms!;
  source.resize(64, 32);
  camera.aspect = 2;
  camera.updateProjectionMatrix();
  expect(uniforms.halfPixel).toEqual([0.5 / 64, 0.5 / 32]);
  expect(uniforms.inverseProjection).toEqual(
    Array.from(
      copyCameraProjection(camera, new Matrix4(), "zero-to-one").invert()
        .elements,
    ),
  );
  source.reversedDepthBuffer = true;
  expect(uniforms.clearDepth).toBe(0);
  expect(uniforms.inverseProjection).toEqual(
    Array.from(
      copyCameraProjection(
        camera,
        new Matrix4(),
        "reversed-zero-to-one",
      ).invert().elements,
    ),
  );
  expect(uniforms.scale).toEqual([
    camera.projectionMatrix.elements[0] / 2,
    camera.projectionMatrix.elements[5] / 2,
  ]);
  for (const bad of [
    { source: target() },
    { target: source },
    { radius: NaN },
    { intensity: -1 },
  ])
    expect(() => createAmbientOcclusionPass({ ...options, ...bad })).toThrow();
});

it("validates reflection attachments and updates projection and image-size uniforms after setup", () => {
  const source = new RenderTarget({
      width: 32,
      height: 16,
      depthTexture: true,
    }),
    camera = new PerspectiveCamera(),
    destination = target(),
    options = { source, camera };
  const pass = createScreenSpaceReflectionPass(options);
  validateEffectRenderPass(pass);
  const uniforms = (pass.effect as GraphEffect).uniforms!;
  expect(uniforms.settings).toEqual([4, 0.12, 0.5, 1]);
  expect(uniforms.clearDepth).toBe(1);
  expect(uniforms.orthographic).toBe(0);
  expect(uniforms.maxStep).toBeUndefined();
  source.resize(20, 12);
  source.reversedDepthBuffer = true;
  expect(uniforms.sourceSize).toEqual([20, 12]);
  expect(uniforms.clearDepth).toBe(0);
  const projection = copyCameraProjection(
    camera,
    new Matrix4(),
    "reversed-zero-to-one",
  );
  expect(uniforms.projection).toEqual(Array.from(projection.elements));
  expect(uniforms.inverse).toEqual(Array.from(projection.invert().elements));
  const normalTarget = new RenderTarget({
    width: source.width,
    height: source.height,
  });
  const mappedPass = createScreenSpaceReflectionPass({
    ...options,
    target: destination,
    normals: normalTarget.colorTexture,
  });
  validateEffectRenderPass(mappedPass);
  const mappedUniforms = (mappedPass.effect as GraphEffect).uniforms!;
  expect(mappedUniforms.maxStep).toBeUndefined();
  expect(mappedUniforms.near).toBeUndefined();
  const r187Pass = createScreenSpaceReflectionPass({
    ...options,
    kernel: "r187",
    target: destination,
    normals: normalTarget.colorTexture,
  });
  validateEffectRenderPass(r187Pass);
  const r187Uniforms = (r187Pass.effect as GraphEffect).uniforms!;
  expect(r187Uniforms.near).toBe(camera.near);
  expect(r187Uniforms.maxStep).toBe(Math.ceil(Math.hypot(20, 12)));
  expect(
    (
      createScreenSpaceReflectionPass({
        ...options,
        kernel: "r187",
        target: destination,
        normals: normalTarget.colorTexture,
        maxStep: 7.5,
      }).effect as GraphEffect
    ).uniforms!.maxStep,
  ).toBe(7.5);
  expect((mappedPass.effect as GraphEffect).graph).not.toBe(
    (pass.effect as GraphEffect).graph,
  );
  expect((r187Pass.effect as GraphEffect).graph).not.toBe(
    (mappedPass.effect as GraphEffect).graph,
  );
  expect(() =>
    createScreenSpaceReflectionPass({
      ...options,
      kernel: "screen" as "r187",
    }),
  ).toThrow(RangeError);
  for (const invalid of [
    { source: destination },
    { target: source },
    { target: destination, normals: destination.colorTexture },
    { opacity: -1 },
    { opacity: 2 },
    { maxDistance: NaN },
    { maxDistance: 0 },
    { thickness: 0 },
    { maxStep: 0 },
    { maxStep: NaN },
  ]) {
    expect(() =>
      createScreenSpaceReflectionPass({ ...options, ...invalid }),
    ).toThrow(RangeError);
  }
});

it("tracks r187 reflection viewport size and near-plane changes without rebuilding the pass", () => {
  const source = new RenderTarget({
    width: 20,
    height: 12,
    depthTexture: true,
  });
  const camera = new PerspectiveCamera();
  const options = { source, camera, kernel: "r187" } as const;
  const automatic = createScreenSpaceReflectionPass(options)
    .effect as GraphEffect;
  const fixed = createScreenSpaceReflectionPass({ ...options, maxStep: 8 })
    .effect as GraphEffect;
  source.resize(12, 16);
  camera.near = 0.75;
  camera.updateProjectionMatrix();
  expect(automatic.uniforms!.maxStep).toBe(20);
  expect(fixed.uniforms!.maxStep).toBe(8);
  expect(fixed.uniforms!.near).toBe(0.75);
  source.dispose();
});

it("uses reconstructed normals when r187 reflections have no normal guide", () => {
  const source = new RenderTarget({
    width: 32,
    height: 32,
    depthTexture: true,
  });
  const pass = createScreenSpaceReflectionPass({
    source,
    camera: new PerspectiveCamera(),
    kernel: "r187",
  });
  validateEffectRenderPass(pass);
  const graph = (pass.effect as GraphEffect).graph;
  expect(graph.nodes.length).toBeLessThanOrEqual(MAX_SHADER_GRAPH_NODES);
  expect(graph.nodes.some((node) => "op" in node && node.op === "dFdx")).toBe(
    true,
  );
  source.dispose();
});

it("unrolls the reflection march as far as the shader graph node budget allows", () => {
  for (const mapped of [false, true]) {
    const steps = screenSpaceReflectionSteps(mapped);
    expect(steps).toBeGreaterThan(8);
    expect(steps).toBeLessThanOrEqual(46);
  }
  expect(screenSpaceReflectionSteps(true)).toBe(NATIVE_SSR_UNROLLED_STEPS);
  const source = new RenderTarget({
    width: 32,
    height: 32,
    depthTexture: true,
  });
  const graph = (
    createScreenSpaceReflectionPass({
      source,
      camera: new PerspectiveCamera(),
      kernel: "r187",
      normals: target().colorTexture,
    }).effect as GraphEffect
  ).graph;
  expect(graph.nodes.length).toBeLessThanOrEqual(MAX_SHADER_GRAPH_NODES);
  expect(graph.nodes.length).toBeGreaterThan(MAX_SHADER_GRAPH_NODES - 200);
});
