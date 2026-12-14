import type { Component, ComponentType } from "@fourjs/core";
import type { Node, NodeType } from "./node.js";

/**
 * §46 lookup snapshot for a batch of queries. Rebuild after editing the tree,
 * names, components or tags. The snapshot retains the first node for each key,
 * including the root, in the same traversal order as Scene.findByName.
 */
export class SceneIndex {
  readonly #id = new Map<string, Node>();
  readonly #name = new Map<string, Node>();
  readonly #tag = new Map<string, Node>();
  readonly #type = new Map<object, Node>();
  readonly #component = new Map<string, Node>();
  constructor(root: Node) {
    root.traverse((node) => {
      if (!this.#id.has(node.id)) this.#id.set(node.id, node);
      if (!this.#name.has(node.name)) this.#name.set(node.name, node);
      for (const tag of node.tags)
        if (!this.#tag.has(tag)) this.#tag.set(tag, node);
      for (const component of node.components) {
        const key = (component.constructor as ComponentType<Component>)
          .typeName;
        if (!this.#component.has(key)) this.#component.set(key, node);
      }
      let prototype: object | null = Object.getPrototypeOf(node) as object;
      while (prototype && !this.#type.has(prototype)) {
        this.#type.set(prototype, node);
        prototype = Object.getPrototypeOf(prototype) as object | null;
      }
    });
  }
  findById(id: string): Node | null {
    return this.#id.get(id) ?? null;
  }
  findByName(name: string): Node | null {
    return this.#name.get(name) ?? null;
  }
  findByTag(tag: string): Node | null {
    return this.#tag.get(tag) ?? null;
  }
  findByType<T extends Node>(type: NodeType<T>): T | null {
    return (this.#type.get(type.prototype as object) as T | undefined) ?? null;
  }
  findByComponent<T extends Component>(type: ComponentType<T>): Node | null {
    return this.#component.get(type.typeName) ?? null;
  }
}
