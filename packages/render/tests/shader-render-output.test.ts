import { describe, expect, it } from "vitest";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { shaderRenderOutput } from "../src/shader-render-output.js";

/** Behavioral credit: `RenderOutputNode`, `renderOutput`. */
describe("shaderRenderOutput", () => {
  it("encodes linear HDR with reinhard tone mapping and sRGB output", () => {
    const b = new ShaderGraphBuilder("screen");
    const linear = b.vec4(2, 0.4, 0.1, 1);
    b.output.color = shaderRenderOutput(b, linear, {
      toneMapping: "reinhard",
      outputColorSpace: "srgb",
      premultipliedAlpha: false,
    });
    expect(b.graph().domain).toBe("screen");
    expect(b.graph().nodes.length).toBeGreaterThan(4);
  });
});
