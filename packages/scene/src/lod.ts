import { FourError } from "@fourjs/core";

import { Group } from "./group.js";
import type { Node } from "./node.js";
import { resolveWorldTransform } from "./world-transforms.js";

/** A subtree and the inclusive world-space distance at which it becomes active. */
export interface LODLevel {
  readonly node: Node;
  readonly distance: number;
  /** Fraction of the entry distance retained when approaching this active level. */
  readonly hysteresis: number;
}

/**
 * Groups alternate representations of an object. Distance is measured between
 * the world-space origins of the camera and this group. The closest level also
 * covers distances below its threshold. Ordinary children remain visible at
 * all distances; registered levels may contain further LOD groups.
 */
export class LOD extends Group {
  #levels: readonly LODLevel[] = Object.freeze([]);

  readonly #active = new WeakMap<Node, string>();
  #last: string | undefined;
  /** Set false to freeze each camera's selection until update(camera) is called. */
  autoUpdate = true;

  /** Initial selection for cameras with no update history, such as a restored frozen LOD. */
  initialLevel: Node | undefined;

  /** Runtime marker read by render and picking without retaining the LOD constructor. */
  readonly isLOD = true;

  /** Registered levels in increasing threshold order. */
  get levels(): readonly LODLevel[] {
    return this.#levels;
  }

  /**
   * The levels {@link LOD.addLevels} is assembling, keyed by node, and the
   * node that last claimed each distance. Null outside that call.
   */
  #staged: { levels: Map<Node, LODLevel>; holders: Map<number, Node> } | null =
    null;

  /**
   * Registers several levels with the result {@link LOD.addLevel} would give
   * called once per entry in order, but sorts once: restoring *n* levels this
   * way costs O(n log n), where *n* separate calls cost O(n²). A level list
   * read from a file should come through here.
   *
   * @throws FourError `INVALID_SCENE_GRAPH` exactly as {@link LOD.addLevel};
   * the entries before the refused one stay registered
   */
  addLevels(
    levels: Iterable<{
      readonly node: Node;
      readonly distance?: number;
      readonly hysteresis?: number;
    }>,
  ): this {
    if (this.#staged !== null) {
      // Re-entered from a listener: join the call already in progress.
      for (const level of levels)
        this.#stage(level.node, level.distance ?? 0, level.hysteresis ?? 0);
      return this;
    }
    const staged = {
      levels: new Map<Node, LODLevel>(),
      holders: new Map<number, Node>(),
    };
    for (const level of this.#levels) {
      staged.levels.set(level.node, level);
      staged.holders.set(level.distance, level.node);
    }
    this.#staged = staged;
    try {
      for (const level of levels)
        this.#stage(level.node, level.distance ?? 0, level.hysteresis ?? 0);
    } finally {
      this.#staged = null;
      this.#levels = Object.freeze(
        [...staged.levels.values()].sort((a, b) => a.distance - b.distance),
      );
    }
    return this;
  }

  /** {@link LOD.addLevel} against the staged maps instead of the sorted list. */
  #stage(node: Node, distance: number, hysteresis: number): void {
    const staged = this.#staged!;
    const holder = staged.holders.get(distance);
    if (
      !Number.isFinite(distance) ||
      distance < 0 ||
      !Number.isFinite(hysteresis) ||
      hysteresis < 0 ||
      hysteresis > 1 ||
      (holder !== undefined &&
        holder !== node &&
        staged.levels.get(holder)?.distance === distance)
    ) {
      throw new FourError(
        "INVALID_SCENE_GRAPH",
        "LOD distances must be finite, nonnegative, and unique within the group. Hysteresis must be in [0, 1].",
      );
    }
    this.add(node);
    if (node.parent !== this) return;
    if (!staged.levels.has(node)) this.#forgetWhenRemoved(node);
    staged.levels.set(node, Object.freeze({ node, distance, hysteresis }));
    staged.holders.set(distance, node);
  }

  /** Drops `node`'s level when it leaves this group. */
  #forgetWhenRemoved(node: Node): void {
    node.once("removed", () => {
      this.#staged?.levels.delete(node);
      this.#levels = Object.freeze(
        this.#levels.filter((level) => level.node !== node),
      );
    });
  }

  /** Attaches a subtree and registers or updates its distance threshold. */
  addLevel(node: Node, distance = 0, hysteresis = 0): this {
    if (this.#staged !== null) {
      this.#stage(node, distance, hysteresis);
      return this;
    }
    if (
      !Number.isFinite(distance) ||
      distance < 0 ||
      !Number.isFinite(hysteresis) ||
      hysteresis < 0 ||
      hysteresis > 1 ||
      this.#levels.some(
        (level) => level.distance === distance && level.node !== node,
      )
    ) {
      throw new FourError(
        "INVALID_SCENE_GRAPH",
        "LOD distances must be finite, nonnegative, and unique within the group. Hysteresis must be in [0, 1].",
      );
    }
    this.add(node);
    if (node.parent !== this) return this;
    if (!this.#levels.some((level) => level.node === node)) {
      this.#forgetWhenRemoved(node);
    }
    const next = this.#levels.filter((level) => level.node !== node);
    next.push(Object.freeze({ node, distance, hysteresis }));
    next.sort((a, b) => a.distance - b.distance);
    this.#levels = Object.freeze(next);
    return this;
  }

  /** Detaches the level with the given threshold. */
  removeLevel(distance: number): boolean {
    const level = this.#levels.find((entry) => entry.distance === distance);
    if (!level) return false;
    this.remove(level.node);
    return true;
  }

  /** Index selected for this camera or, when omitted, for the most recently updated camera. */
  getCurrentLevel(camera?: Node): number {
    const active =
      (camera ? this.#active.get(camera) : this.#last) ??
      (!this.autoUpdate ? this.initialLevel?.id : undefined);
    return Math.max(
      0,
      this.#levels.findIndex((level) => level.node.id === active),
    );
  }

  /** Recomputes one camera's selection, including when automatic switching is frozen. */
  update(camera: Node): Node | undefined {
    const eye = resolveWorldTransform(camera).elements,
      origin = resolveWorldTransform(this).elements;
    return this.selectForView(
      camera,
      Math.hypot(
        eye[12] - origin[12],
        eye[13] - origin[13],
        eye[14] - origin[14],
      ),
      true,
    );
  }

  /** Selects using a camera and a world-space distance, which may come from an interpolated render pose. */
  selectForView(
    camera: Node,
    distance: number,
    force = false,
  ): Node | undefined {
    const previous = this.#active.get(camera);
    if (!this.autoUpdate && !force)
      return (
        this.#levels.find((level) => level.node.id === previous)?.node ??
        this.#levels.find((level) => level.node === this.initialLevel)?.node ??
        this.#levels[0]?.node
      );
    const zoom = (camera as Node & { zoom?: number }).zoom ?? 1;
    const effective = distance / (zoom > 0 && Number.isFinite(zoom) ? zoom : 1);
    const selected = force
      ? this.#objectForDistance(effective)
      : this.#atDistance(effective, previous);
    if (selected) {
      this.#active.set(camera, selected.id);
      this.#last = selected.id;
    }
    return selected;
  }

  /** Finds the registered level containing this direct child, or -1 for an ordinary child. */
  levelIndex(node: Node): number {
    for (let index = 0; index < this.#levels.length; index++) {
      if (this.#levels[index].node === node) return index;
    }
    return -1;
  }

  /** Queries an effective distance without changing the selection. Hysteresis uses the given camera's history or the most recent update. */
  levelAtDistance(distance: number, camera?: Node): Node | undefined {
    const previous =
      (camera ? this.#active.get(camera) : this.#last) ??
      (!this.autoUpdate ? this.initialLevel?.id : undefined);
    return this.#atDistance(distance, previous);
  }

  /** Matches r187 `LOD.getObjectForDistance`: hysteresis follows each level's visibility. */
  #objectForDistance(distance: number): Node | undefined {
    if (!this.#levels.length) return undefined;
    let index = 1;
    for (; index < this.#levels.length; index++) {
      const level = this.#levels[index];
      let threshold = level.distance;
      if (level.node.visible) threshold -= threshold * level.hysteresis;
      if (distance < threshold) break;
    }
    return this.#levels[index - 1]?.node;
  }

  #atDistance(
    distance: number,
    previous: string | undefined,
  ): Node | undefined {
    let index = 0;
    for (let i = 1; i < this.#levels.length; i++) {
      const level = this.#levels[i];
      const threshold =
        level.node.id === previous
          ? level.distance - level.distance * level.hysteresis
          : level.distance;
      if (distance < threshold) break;
      index = i;
    }
    return this.#levels[index]?.node;
  }
}

/** Recognizes an LOD group without requiring its constructor in applications that use ordinary nodes. */
export function isLODGroup(node: Node | null | undefined): node is LOD {
  return (node as LOD | null | undefined)?.isLOD === true;
}

/** Tests every enclosing level against a camera's resolved world position for CPU picking. */
export function isLODVisible(node: Node, camera: Node): boolean {
  let child = node;
  for (
    let parent = child.parent;
    parent != null;
    child = parent, parent = child.parent
  ) {
    if (!isLODGroup(parent) || parent.levelIndex(child) < 0) continue;
    const origin = resolveWorldTransform(parent).elements;
    const eye = resolveWorldTransform(camera).elements;
    const distance = Math.hypot(
      eye[12] - origin[12],
      eye[13] - origin[13],
      eye[14] - origin[14],
    );
    if (parent.selectForView(camera, distance) !== child) return false;
  }
  return true;
}
