import type { ShaderExpression, ShaderGraphBuilder } from "@fourjs/materials";

/** Overloaded scalar and vector function calls as an RGBA fragment. */
export function nativeOverloadColor(
  builder: ShaderGraphBuilder,
  conversions: boolean,
): ShaderExpression;

/** Builds native integer overloads preserving high bits in the caller arguments. */
export function nativeIntegerOverload(
  builder: ShaderGraphBuilder,
): ShaderExpression;
