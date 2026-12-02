import { ShaderGraphBuilder } from "@fourjs/materials";
import RTTNode from "three/src/nodes/utils/RTTNode.js";
import { expect, it, vi } from "vitest";
import { ShaderRenderTexture, RenderTarget } from "../src/index.js";

/**
 * Challenger coverage for #1394a's RTT wiring: the helper's documented recipe
 * is to feed `rtt.width` / `rtt.height` and `rtt.resolutionScale` into
 * `ShaderRenderTexture`. That recipe must produce the same internal target
 * dimensions r187's `RTTNode(node, width, height, options)` constructs, or the
 * two engines render into differently-sized buffers while the fixture samples
 * one fixed texel.
 */
function effect() {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.vec4(0.25, 0.5, 0.75, 1);
  return { kind: "graph" as const, graph: b.graph() };
}

/** The r187 source node the reference `RTTNode` renders; never draws here. */
function sourceNode() {
  const b = new ShaderGraphBuilder("screen");
  return b.vec4(0.25, 0.5, 0.75, 1);
}

it("renders the same internal target size r187's RTTNode constructor builds", () => {
  const cases: ReadonlyArray<readonly [number | null, number | null, number]> =
    [
      [2, 1, 1],
      [4, 3, 1],
      // r187 applies `resolutionScale` only in `setSize`, which its constructor
      // never calls for an explicit size. The constructed target is therefore
      // exactly `width x height` at every scale, not `floor(width * scale)`.
      [2, 1, 2],
      [4, 2, 3],
    ];
  const source = new RenderTarget({ width: 1, height: 1 });
  const renderer = { renderEffect: vi.fn() };
  try {
    for (const [width, height, scale] of cases) {
      // The node argument is only recorded by the constructor; this row
      // compares the internal target dimensions it builds, never pixels.
      const reference = new RTTNode(sourceNode() as never, width, height, {
        resolutionScale: scale,
      });
      const target = new ShaderRenderTexture(effect(), {
        size: [width ?? 1, height ?? 1],
        resolutionScale: scale,
        format: "rgba16float",
      });
      try {
        const texture = target.update(renderer, source.colorTexture);
        const referenceTarget = reference.renderTarget;
        if (referenceTarget === null)
          throw new Error("r187 RTTNode built no target");
        expect(
          [texture.width, texture.height],
          `scale ${String(scale)} on ${String(width)}x${String(height)}`,
        ).toEqual([referenceTarget.width, referenceTarget.height]);
      } finally {
        target.dispose();
      }
      reference.dispose();
    }
  } finally {
    source.dispose();
  }
});

it("keeps a setter-scaled explicit size across update, matching r187 setResolutionScale then updateBefore", () => {
  const source = new RenderTarget({ width: 1, height: 1 });
  const renderer = { renderEffect: vi.fn() };
  const reference = new RTTNode(sourceNode() as never, 2, 1, {
    resolutionScale: 1,
  });
  const target = new ShaderRenderTexture(effect(), {
    size: [2, 1],
    resolutionScale: 1,
    format: "rgba16float",
  });
  try {
    reference.setResolutionScale(2);
    target.resolutionScale = 2;
    const texture = target.update(renderer, source.colorTexture);
    const referenceTarget = reference.renderTarget;
    if (referenceTarget === null)
      throw new Error("r187 RTTNode built no target");
    expect([texture.width, texture.height]).toEqual([
      referenceTarget.width,
      referenceTarget.height,
    ]);
    expect([texture.width, texture.height]).toEqual([4, 2]);
  } finally {
    target.dispose();
    reference.dispose();
    source.dispose();
  }
});
