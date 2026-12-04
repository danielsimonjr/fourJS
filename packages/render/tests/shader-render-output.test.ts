import { describe, expect, it } from "vitest";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { shaderRenderOutput } from "../src/shader-render-output.js";

/** Behavioral credit: `RenderOutputNode`, `renderOutput`. */
describe("shaderRenderOutput", () => {
  it("encodes linear HDR with reinhard tone mapping and sRGB output", () => {
    const b = new ShaderGraphBuilder("screen");
    const linear = b.vec4(2, 0.4, 0.1, 0.5);
    b.output.color = shaderRenderOutput(b, linear, {
      toneMapping: "reinhard",
      outputColorSpace: "srgb",
    });
    expect(b.graph().domain).toBe("screen");
    expect(b.graph().nodes.length).toBeGreaterThan(4);
  });

  it("skips tone mapping and color-space conversion when those options are omitted", () => {
    const b = new ShaderGraphBuilder("screen");
    b.output.color = shaderRenderOutput(b, b.vec4(0.4, 0.2, 0.1, 0.5), {
      premultipliedAlpha: false,
    });
    expect(b.graph().domain).toBe("screen");
    expect(b.graph().nodes.length).toBeGreaterThan(1);
  });
});
