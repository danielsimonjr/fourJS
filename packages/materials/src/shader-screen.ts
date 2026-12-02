import type {
  ShaderExpression,
  ShaderGraphBuilder,
} from "./node-material-builder.js";

/** r187 `ScreenNode.COORDINATE` — destination pixel center from the top-left corner. */
export const SHADER_SCREEN_COORDINATE = "coordinate" as const;
/** r187 `ScreenNode.VIEWPORT` — active pass rectangle in physical pixels. */
export const SHADER_SCREEN_VIEWPORT = "viewport" as const;
/** r187 `ScreenNode.SIZE` — full destination extent in physical pixels. */
export const SHADER_SCREEN_SIZE = "size" as const;
/** r187 `ScreenNode.UV` — normalized screen coordinates in `[0, 1]`. */
export const SHADER_SCREEN_UV = "uv" as const;

/** Scope labels accepted by {@link shaderScreenNode}. */
export type ShaderScreenScope =
  | typeof SHADER_SCREEN_COORDINATE
  | typeof SHADER_SCREEN_VIEWPORT
  | typeof SHADER_SCREEN_SIZE
  | typeof SHADER_SCREEN_UV;

/**
 * Builds r187 `ScreenNode` output for the selected scope using native screen
 * graph builtins.
 */
export function shaderScreenNode(
  b: ShaderGraphBuilder,
  scope: ShaderScreenScope,
): ShaderExpression {
  switch (scope) {
    case SHADER_SCREEN_COORDINATE:
      return b.screenCoordinate();
    case SHADER_SCREEN_SIZE:
      return b.screenSize();
    case SHADER_SCREEN_VIEWPORT:
      return b.viewport();
    case SHADER_SCREEN_UV:
      return b.screenUV();
    default:
      throw new RangeError("Unknown screen scope: " + String(scope));
  }
}
