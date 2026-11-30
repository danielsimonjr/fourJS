import { Matrix4 } from "@fourjs/math";
import { viewLayerMask, type Renderer } from "@fourjs/render";
import type { SvgElement, SvgElementFactory } from "./svg-surface.js";

type SceneNode = Parameters<Renderer["render"]>[0];
type View = Parameters<Renderer["render"]>[1][number];

/** Creates one retained SVG element per view for a scene node. */
export type SvgSceneElementFactory = (
  document: SvgElementFactory,
) => SvgElement;

/** Painter ordering controls for a scene element, relative to geometry and other elements. */
export interface SvgSceneElementOptions {
  readonly renderLayer?: number;
  readonly renderOrder?: number;
}

/** A scene node binding shared by all views of the renderer. */
export interface SceneElement extends SvgSceneElementOptions {
  create: SvgSceneElementFactory;
}

/** Screen translation and ordering data for one visible binding in one viewport. */
export interface ProjectedElement {
  binding: SceneElement;
  transform: string;
  depth: number;
  renderLayer: number;
  renderOrder: number;
}

/** Project the visible registered scene origins into one viewport, in scene traversal order. */
export function projectElements(
  root: SceneNode,
  bindings: WeakMap<SceneNode, SceneElement>,
  view: View,
  projection: Matrix4,
  left: number,
  top: number,
  width: number,
  height: number,
  format: (n: number) => string,
): ProjectedElement[] {
  const output: ProjectedElement[] = [];
  const mask = viewLayerMask(view);
  const matrix = new Matrix4();
  const range = view.camera.projectionDepthRange ?? "negative-one-to-one";
  function visit(node: SceneNode): void {
    if (!node.visible || !node.enabled) return;
    const binding = bindings.get(node);
    if (binding && (node.layers & mask) !== 0) {
      const m = matrix
        .copy(projection)
        .multiply(node.transform.worldMatrix).elements;
      const w = m[15],
        depth = m[14] / w;
      if (
        w > 0 &&
        depth >= (range === "negative-one-to-one" ? -1 : 0) &&
        depth <= 1
      ) {
        const x = left + ((m[12] / w + 1) * width) / 2;
        const y = top + ((1 - m[13] / w) * height) / 2;
        output.push({
          binding,
          transform: `translate(${format(x)},${format(y)})`,
          depth: range === "reversed-zero-to-one" ? -depth : depth,
          renderLayer: binding.renderLayer ?? 0,
          renderOrder: binding.renderOrder ?? 0,
        });
      }
    }
    for (const child of node.children) visit(child);
  }
  visit(root);
  return output;
}
