/**
 * `Scene` (§6, §46, §104) — the root node, plus the indexed lookups of §46.
 *
 * ## Lookups
 *
 * §46 requires lookup by id, name, type, tag, and component. Each `find*`
 * returns the **first match or `null`**, where "first" is the depth-first,
 * insertion-ordered walk of {@link Node.traverse} — the same order everything
 * else in the engine uses, so a query's result is stable and deterministic
 * (§33).
 *
 * Two decisions the specification leaves open:
 *
 * - **The scene node is included in its own search.** A scene has a name, tags,
 *   metadata, and components like any other node, so excluding it would make
 *   `scene.findByName(scene.name)` return `null` — a surprise, and one that
 *   would force callers to special-case the root. Callers that want strictly
 *   descendants can search a child.
 * - **No `findAll*` variants.** §46 shows only the singular form, and a
 *   plural form has an unforced design question attached (allocate an array,
 *   fill a caller-supplied array, or return an iterator — §7b's `out` policy
 *   says the engine-internal answer is the second). It is deferred rather than
 *   guessed; nothing in Phase 1 needs it.
 *
 * The searches are linear walks with early exit. §46's word "indexed" describes
 * the intended end state, not this packet: an id/name/tag index has to be kept
 * live across every `add`/`remove`/`tags.add`, and the last of those is not
 * observable through a plain `Set`. Building the index before anything measures
 * it would be speculative; the walk is correct and allocation-free today.
 *
 * ## Selector syntax
 *
 * Use {@link QueryableScene} for the optional §46 selector syntax.
 */

import type { Component, ComponentType } from "@fourjs/core";

import type { ColorRGB } from "./light.js";
import { Node, type NodeType } from "./node.js";

/**
 * Depth-first, insertion-ordered search with early exit. Module-private so the
 * recursion carries no `this`.
 */
function findFirst(
  root: Node,
  predicate: (node: Node) => boolean,
): Node | null {
  if (predicate(root)) {
    return root;
  }
  const children = root.children;
  for (let i = 0; i < children.length; i += 1) {
    const found = findFirst(children[i], predicate);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

/** A surface reference, extended with the full material API by the rendering package. */
export interface SceneMaterial {
  readonly kind: string;
  readonly id: string;
  allowOverride: boolean;
}

/**
 * The root node of one scene (§45). It holds the scene ambient light, and it
 * finds nodes of the scene by id, name, tag, type or component.
 */
export class Scene extends Node {
  /** Replacement for drawable materials that allow overrides on this render pass. */
  overrideMaterial: SceneMaterial | null = null;

  /**
   * The scene ambient term (§68's "ambient" light, 2026-08-04): straight RGB
   * added to every lit surface's illumination before the directional
   * contribution, uniformly, from every direction. Black by default — an
   * unconfigured scene adds no light, so a `LitMaterial` with no lights
   * renders black rather than secretly unlit.
   *
   * A scene-wide value rather than an `AmbientLight` node — see
   * `light.ts`'s module header for the staging note. The array instance is
   * `readonly` — write *into* it (`scene.ambientLight[0] = 0.2`), as with
   * every color the renderer may hold a reference to. Components are plain
   * 0…1 numbers in §60a's linear-light working space (R-15, 2026-08-08 — this
   * line said "no color space attached (§60a deferral)" until the policy
   * landed) and are not validated: like `Transform`'s math members, per-frame scene state trades
   * write-time checks for the §85 development-build diagnostics to come.
   *
   * Only lit materials see it; unlit rendering ignores lighting entirely
   * (§57).
   */
  readonly ambientLight: ColorRGB = [0, 0, 0];

  /** The node whose {@link Node.id} is `id`, or `null` (§46). */
  findById(id: string): Node | null {
    return findFirst(this, (node) => node.id === id);
  }

  /**
   * The first node named `name`, or `null` (§46). Names are not unique; with
   * duplicates this returns the first in traversal order.
   */
  findByName(name: string): Node | null {
    return findFirst(this, (node) => node.name === name);
  }

  /** The first node carrying `tag`, or `null` (§46). */
  findByTag(tag: string): Node | null {
    return findFirst(this, (node) => node.tags.has(tag));
  }

  /**
   * The first node that is an `instanceof type`, or `null` (§46). Subclasses
   * match their bases, so `findByType(Node)` matches the scene itself.
   */
  findByType<T extends Node>(type: NodeType<T>): T | null {
    return findFirst(this, (node) => node instanceof type) as T | null;
  }

  /**
   * The first node carrying a component of `componentType`, or `null` (§46).
   * Returns the **node**, not the component — §46's example
   * (`scene.findByComponent(RigidBody)`) is a node query; read the component
   * back with `node.getComponent(componentType)`.
   */
  findByComponent<T extends Component>(
    componentType: ComponentType<T>,
  ): Node | null {
    return findFirst(
      this,
      (node) => node.getComponent(componentType) !== undefined,
    );
  }
}

/**
 * Scene with optional §46 selector syntax. Register application type names
 * explicitly so a minifier can rename classes without changing queries.
 *
 * A selector contains an optional type, zero or more dot-prefixed tags,
 * and an optional `[visible=true]` or `[visible=false]` suffix. Type and tag
 * names use ASCII letters, digits, underscores and hyphens and start with
 * a letter or underscore. No whitespace or escape sequences are interpreted.
 * Visibility is local. Layers and ancestor visibility do not filter a search.
 *
 * @example
 * ```ts
 * const scene = new QueryableScene();
 * scene.queryTypes.set("Mesh", Mesh);
 * const first = scene.query("Mesh.dynamic[visible=true]");
 * ```
 */
export class QueryableScene extends Scene {
  /** Maps a selector type to an instanceof check. Unknown types match nothing. */
  readonly queryTypes = new Map<string, NodeType<Node>>([
    ["Node", Node],
    ["Scene", Scene],
  ]);

  /** Return the first match in scene traversal order, including the root, or null. */
  query(selector: string): Node | null {
    return findFirst(this, this.#predicate(selector));
  }

  /** Return a fresh array in traversal order. Subsequent calls observe edits. */
  queryAll(selector: string): Node[] {
    const matches = this.#predicate(selector);
    const result: Node[] = [];
    this.traverse((node) => {
      if (matches(node)) result.push(node);
    });
    return result;
  }

  #predicate(selector: string): (node: Node) => boolean {
    if (typeof selector !== "string" || !selector || selector.length > 1024)
      throw new RangeError("Expected a scene selector of 1 to 1024 characters");
    const match =
      /^([A-Za-z_][\w-]*)?((?:\.[A-Za-z_][\w-]*)*)(?:\[visible=(true|false)\])?$/.exec(
        selector,
      );
    if (!match) throw new RangeError("Invalid scene selector");
    const [, name, suffix, visible] = match;
    const type = name ? this.queryTypes.get(name) : undefined;
    const tags = suffix.split(".").slice(1);
    return (node) =>
      (!name || (type !== undefined && node instanceof type)) &&
      (visible === undefined || node.visible === (visible === "true")) &&
      tags.every((tag) => node.tags.has(tag));
  }
}
