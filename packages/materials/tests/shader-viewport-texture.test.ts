import { describe, expect, it } from "vitest";
import { ShaderGraphBuilder } from "../src/node-material-builder.js";
import {
  SHADER_VIEWPORT_COLOR_SAMPLER,
  SHADER_VIEWPORT_DEPTH_SAMPLER,
  SHADER_VIEWPORT_SHARED_SAMPLER,
  shaderScreenUv,
  shaderViewportDepthTexture,
  shaderViewportMipTexture,
  shaderViewportOpaqueMipTexture,
  shaderViewportSharedTexture,
  shaderViewportTexture,
} from "../src/shader-viewport-texture.js";

describe("shader viewport texture accessors", () => {
  it("uses screenUV coordinates and binds the viewport color sampler", () => {
    const b = new ShaderGraphBuilder("screen");
    b.output.color = shaderViewportTexture(b);
    const nodes = b.graph().nodes;
    expect(nodes.some((n) => n.kind === "screenCoordinate")).toBe(true);
    expect(nodes.some((n) => n.kind === "screenSize")).toBe(true);
    const sample = nodes.find(
      (n) => n.kind === "texture" && n.name === SHADER_VIEWPORT_COLOR_SAMPLER,
    );
    expect(sample).toBeTruthy();
  });

  it("targets distinct sampler names for shared and depth attachments", () => {
    const b = new ShaderGraphBuilder("screen");
    b.output.color = b.vec4(
      shaderViewportSharedTexture(b).swizzle("x"),
      shaderViewportSharedTexture(b).swizzle("y"),
      shaderViewportSharedTexture(b).swizzle("z"),
      shaderViewportDepthTexture(b).swizzle("x"),
    );
    const names = b
      .graph()
      .nodes.filter((n) => n.kind === "texture")
      .map((n) => n.name);
    expect(names).toContain(SHADER_VIEWPORT_SHARED_SAMPLER);
    expect(names).toContain(SHADER_VIEWPORT_DEPTH_SAMPLER);
  });

  it("records an explicit mip level for mip texture helpers", () => {
    const b = new ShaderGraphBuilder("screen");
    const level = b.constant(1);
    b.output.color = shaderViewportMipTexture(b, undefined, level);
    const probe = shaderViewportOpaqueMipTexture(b, shaderScreenUv(b), level);
    expect(b.typeOf(probe)).toBe("vec4");
    expect(
      b
        .graph()
        .nodes.some((n) => n.kind === "texture" && n.level !== undefined),
    ).toBe(true);
  });

  it("rejects viewport helpers on surface graphs", () => {
    const b = new ShaderGraphBuilder("surface");
    b.output.color = shaderViewportTexture(b);
    expect(() => b.graph()).toThrow(/screen graph/);
  });
});
