import type { ShaderExpression, ShaderGraphBuilder } from "@fourjs/materials";
import type { Node } from "three/webgpu";

export function scopedColor(builder: ShaderGraphBuilder): ShaderExpression;
export function referenceScopedColor(cutoff: Node<"float">): Node<"vec4">;

export function subBuildColor(builder: ShaderGraphBuilder): ShaderExpression;
export function referenceSubBuildColor(cutoff: Node<"float">): Node<"vec4">;
