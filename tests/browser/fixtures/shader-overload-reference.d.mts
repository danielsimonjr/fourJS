import type { ShaderExpression, ShaderGraphBuilder } from "@fourjs/materials";
import type { Node } from "three/webgpu";

/** r187's overloaded scalar and vector function calls as an RGBA fragment. */
export function referenceOverloadColor(
  gate: Node<"float">,
  conversions: boolean,
): Node<"vec4">;
/** Equivalent native graph with the same typed function signatures. */
export function nativeOverloadColor(
  builder: ShaderGraphBuilder,
  conversions: boolean,
): ShaderExpression;

/** Compares floating and integer overload selection in r187. */
export function referenceIntegerOverload(gate: Node<"float">): Node<"vec4">;
/** Builds native integer overloads preserving high bits in the caller arguments. */
export function nativeIntegerOverload(
  builder: ShaderGraphBuilder,
): ShaderExpression;
