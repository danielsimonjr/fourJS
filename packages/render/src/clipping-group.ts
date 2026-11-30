import type { Matrix4, Plane } from "@fourjs/math";
import { Group, type Node, type NodeOptions } from "@fourjs/scene";
import type { WorldClipDraw } from "./world-clip-registry.js";
import {
  GeometryClipper,
  groupClipping,
  enableWorldClipping,
} from "./world-clipping.js";

type ClipItem = WorldClipDraw & { castShadow: boolean };

/** A group whose world-space planes clip the mesh draws in its subtree. */
export class ClippingGroup extends Group {
  /** Mutable world-space clipping planes. Negative signed distance is clipped. */
  clippingPlanes: Plane[] = [];
  /** Local planes move with this group. The default world space matches Three r187. */
  planeSpace: "world" | "local" = "world";
  /** Disabling clipping leaves the group and its children visible. */
  clippingEnabled = true;
  /** Combine these planes with the intersection planes on enclosing groups. */
  clipIntersection = false;
  /** Apply these planes to the shadow caster geometry as well. */
  clipShadows = false;
  readonly #color = [new GeometryClipper(), new GeometryClipper()];
  readonly #shadow = [new GeometryClipper(), new GeometryClipper()];

  constructor(options: NodeOptions = {}) {
    super(options);
    enableWorldClipping();
    groupClipping.apply = ClippingGroup.#clip;
  }

  static #clip(
    this: void,
    node: Node,
    item: ClipItem,
    poses: WeakMap<Node, { matrix: Matrix4 }> | null,
    _material: unknown,
    groupIndex: number,
  ) {
    let first = node.parent;
    while (first && !(first instanceof ClippingGroup)) first = first.parent;
    if (!(first instanceof ClippingGroup)) return;
    const owner = first;
    const union: Plane[] = [],
      intersection: Plane[] = [];
    const shadowUnion: Plane[] = [],
      shadowIntersection: Plane[] = [];
    let separateCaster = false;
    for (let parent: Node | null = owner; parent; parent = parent.parent) {
      if (
        !(parent instanceof ClippingGroup) ||
        !parent.clippingEnabled ||
        !parent.clippingPlanes.length
      )
        continue;
      const transform =
        parent.planeSpace === "local"
          ? (poses?.get(parent)?.matrix ?? parent.transform.worldMatrix)
          : undefined;
      const planes = transform
        ? parent.clippingPlanes.map((plane) =>
            plane.clone().applyMatrix4(transform),
          )
        : parent.clippingPlanes;
      (parent.clipIntersection ? intersection : union).push(...planes);
      if (parent.clipShadows) {
        (parent.clipIntersection ? shadowIntersection : shadowUnion).push(
          ...planes,
        );
      } else {
        separateCaster = true;
      }
    }
    if (!union.length && !intersection.length) return;
    let caster: ClipItem | undefined;
    if (item.castShadow && separateCaster) {
      caster = { ...item };
      // Even a full caster needs the animated vertices when the shadow pipeline
      // receives a rigid geometry stream instead of morph target attributes.
      const bakeMorph =
        !shadowUnion.length &&
        !shadowIntersection.length &&
        !!caster.morphWeights?.length;
      owner.#shadow[0].apply(
        node,
        caster,
        shadowUnion,
        false,
        bakeMorph,
        groupIndex,
      );
      owner.#shadow[1].apply(
        node,
        caster,
        shadowIntersection,
        true,
        false,
        groupIndex,
      );
    }
    owner.#color[0].apply(node, item, union, false, false, groupIndex);
    owner.#color[1].apply(node, item, intersection, true, false, groupIndex);
    return caster;
  }

  /** Releases the group's generated geometry and clears its planes. */
  dispose(): void {
    for (const clipper of [...this.#color, ...this.#shadow]) clipper.dispose();
    this.clippingPlanes = [];
  }
}
