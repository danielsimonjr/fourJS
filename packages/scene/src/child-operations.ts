import type { Node } from "./node.js";

/** Appends a child at the end, including a child already in the parent. Emits normal detach and attach events. */
export function appendNodeChild<T extends Node>(parent: T, child: Node): T {
  if (child.parent === parent) {
    parent.remove(child);
    // A removal listener can claim the detached child.
    if (child.parent) return parent;
  }
  return parent.add(child);
}

/** Detaches the children present on entry in insertion order, preserving any new children attached by event handlers. */
export function clearNodeChildren<T extends Node>(parent: T): T {
  for (const child of [...parent.children]) parent.remove(child);
  return parent;
}
