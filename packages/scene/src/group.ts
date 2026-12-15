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

/**
 * A group whose static draws may be recorded by a supporting backend.
 * Other backends render the children normally. Transform and color uniforms
 * remain live. Assign needsUpdate after editing the drawing structure.
 */
export class BundleGroup extends Group {
  #version = 0;
  #key: object | null = {};

  /** Whether descendants are eligible for command reuse. */
  get static(): boolean {
    return this.#key !== null;
  }
  set static(value: boolean) {
    if (value !== this.static) this.#key = value ? {} : null;
  }
  /** Number of explicit invalidations, as in Three r187. */
  get version(): number {
    return this.#version;
  }
  /** Invalidate recorded commands without changing the scene hierarchy. */
  set needsUpdate(value: boolean) {
    if (value !== true) return;
    this.#version++;
    if (this.static) this.#key = {};
  }
  /** Opaque identity for this revision, with no reference back to the scene. */
  get renderBundleKey(): object | null {
    return this.#key;
  }
}
