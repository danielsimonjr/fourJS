/**
 * The r187 shadow-node constructor mirror: the bound light's shadow-visibility
 * node for a surface graph, mirroring r187's `shadow(light, shadow)` and
 * `pointShadow(light, shadow)` factories. Lights bind through
 * `ShaderLightBindings`, whose `update` attaches to the material's draw hook.
 */

import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "@fourjs/materials";
import { ShaderLightBindings } from "./shader-light.js";

/** Options for the shadow-node mirror. */
export interface ShaderShadowNodeOptions {
  /**
   * World-space lookup position. The default is the fragment's world position,
   * mirroring r187's `shadowPositionWorld` default; r187 replaces it through a
   * material's `receivedShadowPositionNode`.
   */
  position?: ShaderOperand;
  /** World-space shading normal; the default is the transformed vertex normal. */
  normal?: ShaderOperand;
}

/**
 * Mirror of r187's `shadow(light, shadow)` and `pointShadow(light, shadow)`
 * factories at the graph level: the bound light's shadow-visibility node. The
 * binding pairs the light with its shadow record exactly as the r187
 * constructors pair their light-first and shadow-second arguments, and the
 * engine evaluates the visibility from its own shadow map — six cube faces for
 * a point light, the cascade set for a directional. Unlike r187's crisp
 * `radius = 0` compare, the engine's punctual visibility applies its own tile
 * tap filter, so comparisons sample away from shadow edges.
 *
 * @param builder - A surface-domain graph builder.
 * @param binding - The light binding whose shadow slot supplies the visibility.
 * @param options - Explicit lookup position and normal operands.
 */
export function shaderShadowNode(
  builder: ShaderGraphBuilder,
  binding: ShaderLightBindings,
  options: ShaderShadowNodeOptions = {},
): ShaderExpression {
  const position =
    options.position ??
    builder
      .modelMatrix()
      .multiply(builder.vec4(builder.attribute("position"), 1))
      .swizzle("xyz");
  const normal =
    options.normal ??
    builder
      .attribute("normal")
      .transformDirection(builder.modelMatrix())
      .normalize();
  return builder.lightShadow(binding.read("shadowSlot"), position, normal);
}
