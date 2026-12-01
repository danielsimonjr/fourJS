import { describe, it, expect } from "vitest";
import {
  NodeMaterialBuilder,
  ShaderGraphBuilder,
  analyzeShaderGraph,
  shaderBillboard,
} from "../src/index.js";
describe("billboard clip-space vertex output", () => {
  it("uses model and per-view transforms and only requests the eye for cylindrical rotation", () => {
    for (const options of [
      {},
      { vertical: true },
      { horizontal: false },
      { position: [0.2, 0, -0.7], horizontalRotation: true },
    ]) {
      const b = new NodeMaterialBuilder();
      b.output.color = b.constant([1, 1, 1, 1]);
      expect(b.output.clipPosition).toBe(null);
      const clip = shaderBillboard(b, options);
      b.output.clipPosition = clip;
      const graph = b.graph(),
        analysis = analyzeShaderGraph(graph);
      expect(graph.clipPosition).toBe(clip.nodeId);
      expect(analysis.nodeTypes[clip.nodeId]).toBe("vec4");
      expect(
        graph.nodes.some(
          (n) => n.kind === "light" && n.member === "cameraPosition",
        ),
      ).toBe(!!options.horizontalRotation);
      b.output.clipPosition = null;
      expect(b.graph().clipPosition).toBeUndefined();
    }
  });
  it("rejects conflicting outputs, screen-domain clip positions and non-vec4 values", () => {
    const b = new ShaderGraphBuilder("surface");
    b.output.color = b.constant([1, 1, 1, 1]);
    b.output.clipPosition = b.uv();
    expect(() => b.graph()).toThrow(/clipPosition must be vec4/);
    b.output.positionOffset = b.attribute("position");
    expect(() => b.graph()).toThrow(/choose one/);
    const s = new ShaderGraphBuilder("screen");
    s.output.color = s.constant([1, 1, 1, 1]);
    s.output.clipPosition = s.output.color;
    expect(() => s.graph()).toThrow(/no vertices/);
  });
});
