import { expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  ShaderGraphBuilder,
  shaderScreenUv,
  shaderFrontFacing,
  shaderScreenCoordinate,
  shaderScreenSize,
  shaderViewport,
} from "../src/index.js";

function graphWith(
  build: (b: ShaderGraphBuilder) => void,
  domain: "surface" | "screen" = "screen",
) {
  const b = new ShaderGraphBuilder(domain);
  build(b);
  return b.graph();
}

it("wraps the r187 screen metric factories onto the shared builder builtins", () => {
  const wrapped = graphWith((b) => {
    b.output.color = b.vec4(
      shaderScreenCoordinate(b).swizzle("x"),
      shaderScreenSize(b).swizzle("y"),
      shaderViewport(b).swizzle("w"),
      1,
    );
  });
  const direct = graphWith((b) => {
    b.output.color = b.vec4(
      b.screenCoordinate().swizzle("x"),
      b.screenSize().swizzle("y"),
      b.viewport().swizzle("w"),
      1,
    );
  });
  expect(wrapped).toEqual(direct);
});

it("keeps screenUV as screenCoordinate over screenSize", () => {
  const wrapped = graphWith((b) => {
    b.output.color = b.vec4(shaderScreenUv(b), 0, 1);
  });
  const composed = graphWith((b) => {
    b.output.color = b.vec4(b.screenCoordinate().divide(b.screenSize()), 0, 1);
  });
  expect(wrapped).toEqual(composed);
});

it("reads frontFacing as a zero-or-one float builtin in a surface graph", () => {
  const b = new NodeMaterialBuilder();
  const facing = shaderFrontFacing(b);
  b.output.color = b.vec4(facing, b.constant(0.5), 0, 1);
  expect(b.typeOf(facing)).toBe("float");
  const direct = graphWith((inner) => {
    inner.output.color = inner.vec4(
      inner.builtin("frontFacing"),
      inner.constant(0.5),
      0,
      1,
    );
  }, "surface");
  expect(b.graph()).toEqual(direct);
});

it("types the screen metrics like the r187 factories", () => {
  const b = new ShaderGraphBuilder("screen");
  expect(b.typeOf(shaderScreenCoordinate(b))).toBe("vec2");
  expect(b.typeOf(shaderScreenSize(b))).toBe("vec2");
  expect(b.typeOf(shaderViewport(b))).toBe("vec4");
  expect(b.typeOf(shaderScreenUv(b))).toBe("vec2");
});
