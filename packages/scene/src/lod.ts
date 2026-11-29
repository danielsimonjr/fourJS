import { FourError } from "@fourjs/core";

import { Group } from "./group.js";
import type { Node } from "./node.js";
import { resolveWorldTransform } from "./world-transforms.js";

/** A subtree and the inclusive world-space distance at which it becomes active. */
export interface LODLevel {
  readonly node: Node;
  readonly distance: number;
}

/**
 * Groups alternate representations of an object. Distance is measured between
 * the world-space origins of the camera and this group. The closest level also
 * covers distances below its threshold. Ordinary children remain visible at
 * all distances; registered levels may contain further LOD groups.
 */
export class LOD extends Group {
  #levels: readonly LODLevel[] = Object.freeze([]);

  /** Runtime marker read by render and picking without retaining the LOD constructor. */
  readonly isLOD = true;

  /** Registered levels in increasing threshold order. */
  get levels(): readonly LODLevel[] {
    return this.#levels;
  }

  /** Attaches a subtree and registers or updates its distance threshold. */
  addLevel(node: Node, distance = 0): this {
    if (
      !Number.isFinite(distance) ||
      distance < 0 ||
      this.#levels.some(
        (level) => level.distance === distance && level.node !== node,
      )
    ) {
      throw new FourError(
        "INVALID_SCENE_GRAPH",
        "LOD distances must be finite, nonnegative, and unique within the group.",
      );
    }
    this.add(node);
    if (node.parent !== this) return this;
    if (!this.#levels.some((level) => level.node === node)) {
      node.once("removed", () => {
        this.#levels = Object.freeze(
          this.#levels.filter((level) => level.node !== node),
        );
      });
    }
    const next = this.#levels.filter((level) => level.node !== node);
    next.push(Object.freeze({ node, distance }));
    next.sort((a, b) => a.distance - b.distance);
    this.#levels = Object.freeze(next);
    return this;
  }

  /** Finds the registered level containing this direct child, or -1 for an ordinary child. */
  levelIndex(node: Node): number {
    for (let index = 0; index < this.#levels.length; index++) {
      if (this.#levels[index].node === node) return index;
    }
    return -1;
  }

  /** Returns the active subtree for a distance, or undefined for an empty group. */
  levelAtDistance(distance: number): Node | undefined {
    let index = this.#levels.length - 1;
    while (index > 0 && distance < this.#levels[index].distance) index--;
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
    if (parent.levelAtDistance(distance) !== child) return false;
  }
  return true;
}
