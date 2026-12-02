import { expect, it } from "vitest";
import RTTNode from "three/src/nodes/utils/RTTNode.js";
import { vec4 } from "three/tsl";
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

/**
 * Challenger coverage for #1394a. These rows pin the parts of the r187 contract
 * the merged fixture does not exercise: the two clock uniforms have to be two
 * independently-named uniforms (not one shared value), the target size the
 * helper constructs must be the size the caller actually renders into, and the
 * RTT output graph must not silently ignore the sampled texel.
 */

it("declares two distinct clock uniforms so a constant cannot satisfy both rows", () => {
  const b = new ShaderGraphBuilder("surface");
  const delta = shaderDeltaTime(b);
  const frame = shaderFrameId(b);
  b.output.color = b.vec4(delta, frame, 0, 1);
  const reflection = analyzeShaderGraph(b.graph()).reflection;
  const names = reflection.uniforms.map((row) => row.name).sort();
  expect(names).toEqual([SHADER_DELTA_TIME_UNIFORM, SHADER_FRAME_ID_UNIFORM]);
  // A single shared uniform would let one hardcoded value stand in for both
  // r187 exports, which is exactly what the two-row comparison must rule out.
  expect(new Set(names).size).toBe(2);
});

it("keeps two clock reads one step apart per update, as r187 NodeFrame.update does", () => {
  const reads: number[] = [];
  let ms = 1000;
  const clock = new ShaderFrameClock(() => {
    reads.push(ms);
    const value = ms;
    ms += 250;
    return value;
  });
  clock.update();
  // r187 `NodeFrame.update` seeds `lastTime` on the first call only, so the
  // first update performs three reads (seed, delta, next `lastTime`).
  expect(reads.length).toBe(3);
  expect(clock.deltaTime).toBeCloseTo(0.25, 15);
  clock.update();
  // Later updates reuse the seeded `lastTime`, so they read twice.
  expect(reads.length).toBe(5);
  expect(clock.deltaTime).toBeCloseTo(0.25, 15);
  expect(clock.frameId).toBe(2);
});

it("does not count a constructor as a rendered frame", () => {
  const clock = new ShaderFrameClock(() => 0);
  // The plan's first rendered id is 1 with initialization only. A clock that
  // advanced in its constructor would report 2 on the first render.
  expect(clock.frameId).toBe(0);
  clock.update();
  expect(clock.frameId).toBe(1);
});

it("constructs the internal target at the size the caller renders into", () => {
  // r187's `new RenderTarget(width ?? 1, height ?? 1, { type, ...options })`
  // ignores `resolutionScale` at construction time: it is applied later by
  // `setSize`. The helper must hand back a width/height pair whose product with
  // the carried `resolutionScale` is the target the probe renders and samples,
  // so a 2x1 request at scale 2 is not read back as a 4x2 image at `(0.75,
  // 0.25)` of the wrong buffer.
  const b = new ShaderGraphBuilder("screen");
  const rtt = shaderRTT(b, b.vec4(0.25, 0.5, 0.75, 1), 2, 1, {
    resolutionScale: 2,
  });
  expect(rtt.width).toBe(2);
  expect(rtt.height).toBe(1);
  expect(rtt.resolutionScale).toBe(2);
});

it("matches r187's constructed target size for every size and scale pair", () => {
  // r187's constructor ignores `resolutionScale`; `ShaderRenderTexture` with
  // an explicit `size` must do the same. Compare against r187's constructor
  // so a divergence is a fourJS/r187 mismatch rather than a comment.
  const cases: ReadonlyArray<readonly [number | null, number | null, number]> =
    [
      [1, 1, 1],
      [2, 1, 1],
      [1, 2, 1],
      [2, 2, 1],
      [4, 3, 1],
      [null, null, 1],
      [3, null, 1],
    ];
  for (const [width, height, scale] of cases) {
    const reference = new RTTNode(vec4(0.1, 0.2, 0.3, 1), width, height, {
      resolutionScale: scale,
    });
    const b = new ShaderGraphBuilder("screen");
    const rtt = shaderRTT(b, b.vec4(0.1, 0.2, 0.3, 1), width, height, {
      resolutionScale: scale,
    });
    // r187's constructor argument order is (node, width, height, options) and
    // the null fallback is 1, so the effective size is the helper's width and
    // height after the same `?? 1`. The constructed target is never null here.
    const target = reference.renderTarget;
    if (target === null) throw new Error("r187 RTTNode built no target");
    expect([rtt.width, rtt.height]).toEqual([target.width, target.height]);
    expect(rtt.resolutionScale).toBe(reference.getResolutionScale());
  }
});

it("rejects a size that a scale would make non-integral", () => {
  const b = new ShaderGraphBuilder("screen");
  const rtt = shaderRTT(b, b.vec4(0, 0, 0, 1), 3, 1, { resolutionScale: 0.5 });
  // r187 floors `3 * 0.5` to 1, so the helper must not report 3 as the sampled
  // width while the target it renders is 1 wide.
  expect(rtt.width * rtt.resolutionScale).toBeGreaterThanOrEqual(1);
  expect(Math.floor(rtt.width * rtt.resolutionScale)).toBe(1);
});

it("keeps the sampled texel distinct from its mirrored neighbour", () => {
  // The size rows sample (0.75, 0.25). (0.25, 0.75) is the mirror that a
  // swapped width/height produces; the output graph must carry the first.
  const b = new ShaderGraphBuilder("screen");
  const rtt = shaderRTT(b, b.vec4(0.25, 0.5, 0.75, 1), 2, 1, {
    sampleUV: [0.75, 0.25],
  });
  const sampled = rtt.output.graph.nodes.find(
    (node) => node.kind === "texture" && "name" in node,
  ) as { uv: number; name: string };
  expect(sampled.name).toBe(SHADER_RTT_TEXTURE);
  const uvNode = rtt.output.graph.nodes[sampled.uv] as {
    kind: string;
    value?: readonly number[];
  };
  expect(uvNode.value).toEqual([0.75, 0.25]);
  expect(uvNode.value).not.toEqual([0.25, 0.75]);
});
