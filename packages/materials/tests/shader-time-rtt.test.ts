import { expect, it } from "vitest";
import {
  SHADER_DELTA_TIME_UNIFORM,
  SHADER_FRAME_ID_UNIFORM,
  SHADER_RTT_TEXTURE,
  ShaderFrameClock,
  ShaderGraphBuilder,
  shaderDeltaTime,
  shaderFrameId,
  shaderRTT,
} from "../src/index.js";
import { analyzeShaderGraph } from "../src/shader-graph.js";

/** Steps a scripted 250 ms-per-read clock by one read, in seconds. */
const STEP = 0.25;

it("mirrors r187 NodeFrame.update: frame ids count from 1 and every delta reads one clock step", () => {
  let ms = 0;
  const reads: number[] = [];
  const clock = new ShaderFrameClock(() => {
    reads.push(ms);
    ms += STEP * 1000;
    return ms;
  });
  expect(clock.frameId).toBe(0);
  clock.update();
  expect(clock.frameId).toBe(1);
  expect(clock.deltaTime).toBe(STEP);
  expect(clock.time).toBeCloseTo(STEP, 15);
  clock.update();
  expect(clock.frameId).toBe(2);
  expect(clock.deltaTime).toBe(STEP);
  expect(clock.time).toBeCloseTo(2 * STEP, 15);
  // Three monotonic reads per update, exactly like r187 NodeFrame.update.
  expect(reads).toEqual([0, 250, 500, 750, 1000]);
});

it("reports a zero delta before the first update", () => {
  const clock = new ShaderFrameClock(() => 0);
  expect(clock.frameId).toBe(0);
  expect(clock.deltaTime).toBe(0);
  expect(clock.time).toBe(0);
});

it("reads performance.now by default, as the browser fixture's stubbed clock does", () => {
  const original = performance.now.bind(performance);
  let ms = 0;
  performance.now = () => {
    ms += 250;
    return ms;
  };
  try {
    const clock = new ShaderFrameClock();
    clock.update();
    expect(clock.deltaTime).toBe(0.25);
    expect(clock.frameId).toBe(1);
    clock.update();
    expect(clock.deltaTime).toBe(0.25);
    expect(clock.frameId).toBe(2);
  } finally {
    performance.now = original;
  }
});

it("declares the r187 clock uniforms with the documented names and float types", () => {
  const b = new ShaderGraphBuilder("surface");
  const delta = shaderDeltaTime(b);
  const frameId = shaderFrameId(b);
  b.output.color = b.vec4(delta, frameId, 0.25, 1);
  const graph = b.graph();
  const names = graph.nodes
    .filter((node) => node.kind === "uniform")
    .map((node) => (node as { name: string }).name);
  expect(names).toContain(SHADER_DELTA_TIME_UNIFORM);
  expect(names).toContain(SHADER_FRAME_ID_UNIFORM);
  const reflection = analyzeShaderGraph(graph).reflection;
  const deltaRow = reflection.uniforms.find(
    (row) => row.name === SHADER_DELTA_TIME_UNIFORM,
  );
  const frameRow = reflection.uniforms.find(
    (row) => row.name === SHADER_FRAME_ID_UNIFORM,
  );
  expect(deltaRow?.type).toBe("float");
  expect(frameRow?.type).toBe("float");
});

it("builds the RTT graph pair with the r187 argument order and defaults", () => {
  const content = new ShaderGraphBuilder("screen");
  const node = content.vec4(0.25, 0.5, 0.75, 1);
  const rtt = shaderRTT(content, node, 1, 1);
  expect(rtt.width).toBe(1);
  expect(rtt.height).toBe(1);
  expect(rtt.autoUpdate).toBe(true);
  expect(rtt.resolutionScale).toBe(1);
  expect(rtt.content.kind).toBe("graph");
  expect(rtt.output.kind).toBe("graph");
  expect(rtt.content.graph.domain).toBe("screen");
  expect(rtt.output.graph.domain).toBe("screen");
  // The output graph samples the "shaderRTT" input at the default center UV.
  const sampled = rtt.output.graph.nodes.find((n) => n.kind === "texture");
  expect(sampled && "name" in sampled && sampled.name).toBe(SHADER_RTT_TEXTURE);
  // Null sizes fall back to 1, matching r187's `width ?? 1`.
  const fallbackBuilder = new ShaderGraphBuilder("screen");
  const fallback = shaderRTT(
    fallbackBuilder,
    fallbackBuilder.vec4(0, 0, 0, 1),
    null,
    null,
  );
  expect(fallback.width).toBe(1);
  expect(fallback.height).toBe(1);
});

it("requires a vec4-valued node", () => {
  const b = new ShaderGraphBuilder("screen");
  expect(() => shaderRTT(b, b.vec3(0.25, 0.5, 0.75), 1, 1)).toThrow(
    /vec4-valued/,
  );
});

it("carries the r187 options object and explicit sample texel", () => {
  const content = new ShaderGraphBuilder("screen");
  const uv = content.uv();
  const node = content.vec4(uv.swizzle("x"), uv.swizzle("y"), 0.25, 1);
  const rtt = shaderRTT(content, node, 2, 1, {
    autoUpdate: false,
    resolutionScale: 2,
    sampleUV: [0.75, 0.25],
  });
  expect(rtt.width).toBe(2);
  expect(rtt.height).toBe(1);
  expect(rtt.autoUpdate).toBe(false);
  expect(rtt.resolutionScale).toBe(2);
  const sampled = rtt.output.graph.nodes.find((n) => n.kind === "texture") as {
    uv: number;
  };
  const uvNode = rtt.output.graph.nodes[sampled.uv] as {
    kind: string;
    value?: readonly number[];
  };
  expect(uvNode.kind).toBe("constant");
  expect(uvNode.value).toEqual([0.75, 0.25]);
});

it("rejects nonpositive sizes and resolution scales", () => {
  const b = new ShaderGraphBuilder("screen");
  expect(() => shaderRTT(b, b.vec4(0, 0, 0, 1), 0, 1)).toThrow(RangeError);
  expect(() => shaderRTT(b, b.vec4(0, 0, 0, 1), 1, 1.5)).toThrow(RangeError);
  expect(() => shaderRTT(b, b.vec4(0), 1, 1, { resolutionScale: 0 })).toThrow(
    /resolutionScale/,
  );
  expect(() =>
    shaderRTT(b, b.vec4(0), 1, 1, { resolutionScale: Number.NaN }),
  ).toThrow(/resolutionScale/);
});
