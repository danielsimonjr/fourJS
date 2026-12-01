import type { ShaderExpression, ShaderGraphBuilder } from "@fourjs/materials";
import type { Node } from "three/webgpu";

/** Native color with the local values from before and after reassignment. */
export function orderedLocalColor(
  builder: ShaderGraphBuilder,
): ShaderExpression;

/** r187 fragment stack using either helper functions or explicit constructors. */
export function referenceLocalColor(
  cutoff: Node<"float">,
  useConstructors: boolean,
): Node<"vec4">;
