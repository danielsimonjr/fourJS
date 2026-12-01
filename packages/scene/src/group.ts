import { Node } from "./node.js";

/** A scene container with a shared transform and an optional subtree draw order. */
export class Group extends Node {
  /** Sorts descendants together within their render layer and transparency pass. Set undefined to inherit an enclosing group's order. */
  groupRenderOrder?: number | undefined = 0;
}

/** Finds the nearest active draw order when rendering or optimizing a subtree. */
export function getGroupRenderOrder(node: Node | null): number {
  for (let current = node; current; current = current.parent) {
    const order = (current as Group).groupRenderOrder;
    if (order !== undefined) return order;
  }
  return 0;
}
