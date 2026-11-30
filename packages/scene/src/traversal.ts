import type { Node } from "./node.js";

/**
 * Iterates a subtree in depth-first insertion order, including the root.
 * With visibleOnly, a hidden node and all its descendants are skipped.
 * The iterator reads live children. Finish iteration before editing the hierarchy.
 */
export function* walkSubtree(root: Node, visibleOnly = false): Generator<Node> {
  const branches: Iterator<Node>[] = [];
  let node: Node | undefined = root;
  while (node) {
    if (!visibleOnly || node.visible) {
      yield node;
      if (node.children.length) branches.push(node.children[Symbol.iterator]());
    }
    node = undefined;
    while (branches.length) {
      const next = branches[branches.length - 1].next();
      if (!next.done) {
        node = next.value;
        break;
      }
      branches.pop();
    }
  }
}

/** Iterates from the immediate parent through the root, in that order. */
export function* walkAncestors(node: Node): Generator<Node> {
  for (let parent = node.parent; parent; parent = parent.parent) yield parent;
}
