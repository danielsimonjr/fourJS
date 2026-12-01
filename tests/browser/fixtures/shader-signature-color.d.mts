import type { ShaderExpression, ShaderGraphBuilder } from "@fourjs/materials";
import type { Node } from "three/webgpu";

export function signatureColor(builder: ShaderGraphBuilder): ShaderExpression;
export function referenceSignatureColor(
  cutoff: Node<"float">,
  gpu: boolean,
): {
  color: Node<"vec4">;
  update: (gain: number) => void;
};
