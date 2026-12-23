import type { ShaderExpression, ShaderGraphBuilder } from "@fourjs/materials";

/** Native color with the local values from before and after reassignment. */
export function orderedLocalColor(
  builder: ShaderGraphBuilder,
): ShaderExpression;
