import type {
  ShaderExpression,
  ShaderGraphBuilder,
} from "./node-material-builder.js";

/**
 * r187 {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/display/FrontFacingNode.js | frontFacing}:
 * whether the fragment belongs to a front-facing primitive, read as 0 or 1.
 * The r187 factory yields a bool; the builder builtin already widens it to a
 * float so the value can feed arithmetic and color outputs directly.
 */
export function shaderFrontFacing(b: ShaderGraphBuilder): ShaderExpression {
  return b.builtin("frontFacing");
}

/**
 * r187 {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/display/ScreenNode.js | screenCoordinate}:
 * the destination pixel center in physical pixels, measured from the top-left
 * corner of the active destination and including any viewport offset.
 */
export function shaderScreenCoordinate(
  b: ShaderGraphBuilder,
): ShaderExpression {
  return b.screenCoordinate();
}

/**
 * r187 `screenSize` factory — the full destination extent in physical pixels,
 * independent of the active viewport rectangle. Normalized screen coordinates
 * remain {@link shaderScreenUv} in `shader-viewport-texture.ts`.
 */
export function shaderScreenSize(b: ShaderGraphBuilder): ShaderExpression {
  return b.screenSize();
}

/**
 * r187 `viewport` factory — the active screen-pass rectangle as physical x, y,
 * width and height. fourJS reports the rectangle's bottom-left origin (§7a);
 * r187 stores the same rectangle with a top-left origin, so a caller that
 * feeds each engine its own convention sees the same drawn region.
 */
export function shaderViewport(b: ShaderGraphBuilder): ShaderExpression {
  return b.viewport();
}
