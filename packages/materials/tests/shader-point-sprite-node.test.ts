import { expect, it } from "vitest";
import type { ShaderExpression } from "@fourjs/materials";
import {
  NodeMaterialBuilder,
  shaderPointSpriteClipPosition,
  shaderPointSpriteNodeClipPosition,
  shaderSpriteNodeClipPosition,
} from "../src/index.js";

interface OverrideSpec {
  /** Replaces the center with `center + (0.25, 0, 0)` when true. */
  offset?: boolean;
  /** The `scaleNode` multiplier, when set. */
  scale?: number;
}

/** One point-sprite graph through the packaged override helper. */
function pointViaHelper(spec: OverrideSpec) {
  const b = new NodeMaterialBuilder();
  const center = b.uniform("center", "vec3");
  const viewport = b.uniform("viewport", "vec4").swizzle("zw");
  b.output.clipPosition = shaderPointSpriteNodeClipPosition(
    b,
    center,
    8,
    viewport,
    {
      positionNode: spec.offset ? center.add([0.25, 0, 0]) : undefined,
      scaleNode: spec.scale,
    },
  );
  b.output.color = b.vec4(1, 1, 1, 1);
  return b.graph();
}

/** The same graph written directly against the plain point-sprite helper. */
function pointDirect(spec: OverrideSpec) {
  const b = new NodeMaterialBuilder();
  const center = b.uniform("center", "vec3");
  const viewport = b.uniform("viewport", "vec4").swizzle("zw");
  const position: ShaderExpression = spec.offset
    ? center.add([0.25, 0, 0])
    : center;
  const size: ShaderExpression | number =
    spec.scale === undefined
      ? 8
      : b.expression(8).multiply(b.expression(spec.scale));
  b.output.clipPosition = shaderPointSpriteClipPosition(
    b,
    position,
    size,
    viewport,
  );
  b.output.color = b.vec4(1, 1, 1, 1);
  return b.graph();
}

it("without overrides builds the plain point-sprite clip position", () => {
  expect(pointViaHelper({})).toEqual(pointDirect({}));
});

it("scaleNode multiplies the point size and positionNode replaces the center", () => {
  expect(pointViaHelper({ scale: 2 })).toEqual(pointDirect({ scale: 2 }));
  expect(pointViaHelper({ scale: 2 })).not.toEqual(pointViaHelper({}));
  expect(pointViaHelper({ offset: true })).not.toEqual(pointViaHelper({}));
});

/** One sprite graph through the packaged override helper. */
function spriteViaHelper(spec: OverrideSpec) {
  const b = new NodeMaterialBuilder();
  const center = b.uniform("center", "vec3");
  b.output.clipPosition = shaderSpriteNodeClipPosition(b, center, {
    positionNode: spec.offset ? center.add([0.25, 0, 0]) : undefined,
    scaleNode: spec.scale,
  });
  b.output.color = b.vec4(1, 1, 1, 1);
  return b.graph();
}

/** The same graph written from the documented world-space form. */
function spriteDirect(spec: OverrideSpec) {
  const b = new NodeMaterialBuilder();
  const center = b.uniform("center", "vec3");
  const corner = b.attribute("position").swizzle("xy");
  const offset =
    spec.scale === undefined
      ? corner
      : corner.multiply(b.expression(spec.scale));
  const world = center.add(b.vec3(offset, 0));
  b.output.clipPosition = b.viewProjection().multiply(b.vec4(world, 1));
  b.output.color = b.vec4(1, 1, 1, 1);
  return b.graph();
}

it("without overrides adds the unscaled quad corner to the center in world space", () => {
  expect(spriteViaHelper({})).toEqual(spriteDirect({}));
});

it("scaleNode multiplies the quad corner and positionNode replaces the center", () => {
  expect(spriteViaHelper({ scale: 2 })).toEqual(spriteDirect({ scale: 2 }));
  expect(spriteViaHelper({ scale: 2 })).not.toEqual(spriteViaHelper({}));
  expect(spriteViaHelper({ offset: true })).not.toEqual(spriteViaHelper({}));
});
