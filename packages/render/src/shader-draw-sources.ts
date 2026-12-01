import type { Matrix4 } from "@fourjs/math";
import type { Node } from "@fourjs/scene";

let sources: WeakMap<Matrix4, WeakRef<Node>> | undefined;

/** Record the source of a submitted pose once shader callbacks request that information. */
export let recordShaderDrawSource:
  ((matrix: Matrix4, node: Node) => void) | undefined;

/** Enable source tracking for ordinary and interpolated node draw poses. */
export function enableShaderDrawSources(): void {
  if (sources) return;
  const poses = new WeakMap<Matrix4, WeakRef<Node>>();
  sources = poses;
  recordShaderDrawSource = (matrix, node) => {
    if (poses.get(matrix)?.deref() !== node)
      poses.set(matrix, new WeakRef(node));
  };
}

/** Return the scene node associated with a captured pose. Synthetic draws can omit it. */
export function shaderDrawSource(matrix: Matrix4): Node | undefined {
  return sources?.get(matrix)?.deref();
}
