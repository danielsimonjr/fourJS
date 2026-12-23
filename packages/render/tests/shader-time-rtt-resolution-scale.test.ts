import { ShaderGraphBuilder } from "@fourjs/materials";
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

it("renders the same internal target size r187's RTTNode constructor builds", () => {
  const cases: ReadonlyArray<readonly [number, number, number]> = [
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
      const target = new ShaderRenderTexture(effect(), {
        size: [width, height],
        resolutionScale: scale,
        format: "rgba16float",
      });
      try {
        const texture = target.update(renderer, source.colorTexture);
        expect(
          [texture.width, texture.height],
          `scale ${String(scale)} on ${String(width)}x${String(height)}`,
        ).toEqual([width, height]);
      } finally {
        target.dispose();
      }
    }
  } finally {
    source.dispose();
  }
});

it("keeps a setter-scaled explicit size across update, matching r187 setResolutionScale then updateBefore", () => {
  const source = new RenderTarget({ width: 1, height: 1 });
  const renderer = { renderEffect: vi.fn() };
  const target = new ShaderRenderTexture(effect(), {
    size: [2, 1],
    resolutionScale: 1,
    format: "rgba16float",
  });
  try {
    target.resolutionScale = 2;
    const texture = target.update(renderer, source.colorTexture);
    // Size of an r187 RTTNode target after setResolutionScale(2).
    expect([texture.width, texture.height]).toEqual([4, 2]);
  } finally {
    target.dispose();
    source.dispose();
  }
});
