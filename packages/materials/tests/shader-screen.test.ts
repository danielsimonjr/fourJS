import { describe, expect, it } from "vitest";
import { ShaderGraphBuilder } from "../src/node-material-builder.js";
import {
  SHADER_SCREEN_COORDINATE,
  SHADER_SCREEN_SIZE,
  SHADER_SCREEN_UV,
  SHADER_SCREEN_VIEWPORT,
  shaderScreenNode,
} from "../src/shader-screen.js";

/** Behavioral credit: `ScreenNode`, `screenDPR`, `viewportCoordinate`, `viewportSize`, `viewportUV`. */
describe("shaderScreenNode", () => {
  it("maps r187 ScreenNode scopes to native screen builtins", () => {
    for (const scope of [
      SHADER_SCREEN_COORDINATE,
      SHADER_SCREEN_SIZE,
      SHADER_SCREEN_VIEWPORT,
      SHADER_SCREEN_UV,
    ] as const) {
      const row = new ShaderGraphBuilder("screen");
      const value = shaderScreenNode(row, scope);
      row.output.color =
        scope === SHADER_SCREEN_VIEWPORT
          ? value
          : row.vec4(value.swizzle("x"), value.swizzle("y"), 0, 1);
      expect(row.graph().domain).toBe("screen");
    }
    const chained = new ShaderGraphBuilder("screen");
    const uv = chained.viewportUV();
    chained.output.color = chained.vec4(
      uv.swizzle("x"),
      uv.swizzle("y"),
      chained.screenDPR(),
      1,
    );
    expect(chained.graph().nodes.map((node) => node.kind)).toContain(
      "screenDPR",
    );
  });
});
