import { type Node, tryClearGroups } from "./node.js";
import { Group } from "./group.js";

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
  const snapshot = [...parent.children];
  let start = 0;
  while (snapshot.length - start >= 2048) {
    const end = tryClearGroups(parent, snapshot, Group.prototype, start);
    if (end === snapshot.length) return parent;
    // Recheck after the first removal in case it consumed a once listener.
    // Stop trying to batch if consecutive removals have to run individually.
    if (end === start && start !== 0) break;
    parent.remove(snapshot[end]);
    start = end + 1;
  }
  for (let i = start; i < snapshot.length; i++) parent.remove(snapshot[i]);
  return parent;
}
