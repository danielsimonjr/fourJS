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

/**
 * The r187 factories take no arguments (`nodeImmutable(ScreenNode, …)` and
 * `nodeImmutable(FrontFacingNode)`), so the fourJS wrappers must be usable the
 * same way. A wrapper that quietly required a scope, a side or a size would
 * compile at the call sites today only because every call site passes one.
 */
it("takes no arguments beyond the builder, like the r187 factories", () => {
  for (const factory of [
    shaderFrontFacing,
    shaderScreenCoordinate,
    shaderScreenSize,
    shaderViewport,
    shaderScreenUv,
  ]) {
    expect(factory.length, `${factory.name} parameter count`).toBe(1);
  }
});

/**
 * `screenSize` is the *destination* extent and `viewport` the *rectangle*.
 * r187 keeps them in different scopes for that reason; a wrapper that aliased
 * one onto the other would still typecheck and still produce a vec2/vec4, so
 * the node kinds each wrapper emits are asserted directly.
 */
it("routes each wrapper to its own builder builtin", () => {
  const b = new ShaderGraphBuilder("screen");
  const colour = b.vec4(
    shaderScreenCoordinate(b).swizzle("x"),
    shaderScreenSize(b).swizzle("y"),
    shaderViewport(b).swizzle("w"),
    1,
  );
  b.output.color = colour;
  const kinds = b.graph().nodes.map((node) => node.kind);
  expect(kinds).toContain("screenCoordinate");
  expect(kinds).toContain("screenSize");
  expect(kinds).toContain("viewport");
  // Three distinct builtins, not one aliased onto another.
  expect(new Set(kinds).size).toBeGreaterThanOrEqual(3);
});

it("emits the surface face builtin rather than a screen one", () => {
  const surface = new NodeMaterialBuilder();
  const facing = shaderFrontFacing(surface);
  surface.output.color = surface.vec4(facing, surface.constant(0.5), 0, 1);
  const kinds = surface.graph().nodes.map((node) => node.kind);
  expect(kinds).toContain("faceDirection");
});
