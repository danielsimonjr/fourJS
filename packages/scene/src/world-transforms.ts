/**
 * World-transform resolution (§7) — the single writer of every
 * `Transform.worldMatrix` and `Transform.worldVersion`.
 *
 * §7 says world matrices "update lazily: they are resolved before each physics
 * synchronization point (once per fixed step, §37), before render-item
 * generation (§64), and on demand for queries". This module is those three
 * entry points: {@link resolveWorldTransforms} for the two per-frame passes and
 * {@link resolveWorldTransform} for the on-demand query.
 *
 * ## What resolution computes
 *
 * For every visited node, `updateLocalMatrix()` first (lazy per `Transform`,
 * so a clean transform costs one comparison), then
 *
 * ```text
 * worldMatrix = parentWorldMatrix · localMatrix     (root: worldMatrix = localMatrix)
 * ```
 *
 * written **into** the node's existing `Matrix4` instance — never a new one — so
 * a renderer, a physics adapter, or a `Float64Array` view that captured
 * `node.transform.worldMatrix` (or its `elements`) at construction stays valid
 * forever. The product is left-multiplied in `Matrix4`'s stated order (`this` is
 * the left operand, so the child's local transform applies first and the
 * parent's second), which is the same ordering §7's composition formula uses.
 *
 * ## Version-based caching
 *
 * A node's world matrix is recomputed only when something it depends on
 * changed. Per transform the resolver remembers three things, and any
 * disagreement forces a recompute:
 *
 * | remembered | catches |
 * |---|---|
 * | the `transform.version` folded in | any local mutation — method call, `markDirty`, `setLocalMatrix` |
 * | the parent node it was folded against | reparenting, which bumps no version at all |
 * | that parent's `worldVersion` | any ancestor recompute, at any depth |
 *
 * The third entry is what propagates a change downwards: an ancestor that
 * recomputes bumps its own `worldVersion`, its children see a stamp they have
 * not folded in yet, recompute, bump theirs, and so on to the leaves. A subtree
 * with no mutation anywhere above or inside it matches on all three and is
 * skipped — {@link WorldTransformStats.recomputed} is the observable proof.
 * Because the rule is stated per node rather than "an ancestor was recomputed
 * *during this pass*", it holds identically for the whole-subtree pass and for
 * a mid-frame single-node query, and the two share their caches.
 *
 * ## Where the bookkeeping lives (decision)
 *
 * In a module-private `WeakMap<Transform, ResolveRecord>` here, **not** in new
 * `Transform` fields: `Transform` (§7) publishes a fixed shape and this is the
 * resolver's private business, exactly as its documentation says ("the resolver
 * defines what it counts"). One record is allocated per transform on its first
 * resolve and mutated in place forever after, so the steady state is one
 * `WeakMap` hit per node per pass and zero allocation. The record holds the
 * parent `Node` reference for identity; a child that is reparented and then
 * never resolved again therefore keeps its former parent reachable until its
 * next resolve, which is a bounded and deliberate trade for exact reparenting
 * detection.
 *
 * `Transform.worldVersion` is the one piece of bookkeeping that is public,
 * because dependent systems cache against it: this module defines it as a
 * **count of recomputes** — bumped by one whenever, and only whenever, this
 * module writes the world matrix. Treat it as opaque and compare it for
 * inequality, exactly like `Transform.version`; it is monotonic and never
 * wraps in any realistic session.
 */

import type { Matrix4 } from "@fourjs/math";

import type { Node } from "./node.js";

let passVisited = 0;
let passRecomputed = 0;

/**
 * What one call to {@link resolveWorldTransforms} did.
 *
 * `visited` counts the nodes examined (every node of the subtree, plus the
 * entry node's ancestors); `recomputed` counts the subset whose world matrix
 * was actually rewritten. `recomputed === 0` on a pass over an unmutated scene
 * is the invariant the caching exists for, and tests assert it directly.
 */
export interface WorldTransformStats {
  /** Nodes whose caches were checked. */
  visited: number;
  /** Nodes whose `worldMatrix` and `worldVersion` were rewritten. */
  recomputed: number;
}

/**
 * Brings one node's world matrix up to date, assuming its ancestors already
 * are. Returns `true` when it recomputed. Allocates nothing.
 */
function resolveNode(node: Node): boolean {
  const transform = node.transform;
  const parent = node.parent;
  if (parent === null) {
    if (transform.isWorldUpToDate(null, 0)) {
      return false;
    }
    transform.worldMatrix.copy(transform.localMatrix);
    transform.markWorldResolved(null, 0);
    return true;
  }
  const pt = parent.transform;
  return (
    transform.resolveFromParent(
      node,
      parent,
      pt.worldMatrix,
      pt.worldVersion,
    ) !== 0
  );
}

/**
 * Resolves `node`'s ancestors, outermost first, then `node` itself, counting
 * into `stats` when one is supplied (the query path passes `null`). Recursion
 * depth is the node's depth in the graph, and nothing is allocated along the
 * way.
 */
function resolveChain(node: Node, trackStats: boolean): void {
  const parent = node.parent;
  if (parent !== null) {
    resolveChain(parent, trackStats);
  }
  const recomputed = resolveNode(node);
  if (trackStats) {
    passVisited += 1;
    if (recomputed) {
      passRecomputed += 1;
    }
  }
}

/** Resolves `node`'s children, depth-first in insertion order (§6). */
function resolveChildren(node: Node): void {
  const children = node.children;
  const len = children.length;
  if (len === 0) return;
  const transform = node.transform;
  const worldMatrix = transform.worldMatrix;
  const worldVersion = transform.worldVersion;
  let visited = 0;
  let recomputed = 0;
  for (let i = 0; i < len; i += 1) {
    const child = children[i];
    visited += 1;
    recomputed += child.transform.resolveFromParent(
      child,
      node,
      worldMatrix,
      worldVersion,
    );
    if (child.children.length > 0) {
      resolveChildren(child);
    }
  }
  passVisited += visited;
  passRecomputed += recomputed;
}

export function resolveWorldTransforms(
  root: Node,
  out?: WorldTransformStats,
): WorldTransformStats {
  const stats = out ?? { visited: 0, recomputed: 0 };
  passVisited = 0;
  passRecomputed = 0;

  const parent = root.parent;
  if (parent !== null) {
    resolveChain(parent, true);
    passVisited += 1;
    const pt = parent.transform;
    passRecomputed += root.transform.resolveFromParent(
      root,
      parent,
      pt.worldMatrix,
      pt.worldVersion,
    );
  } else {
    passVisited += 1;
    const rt = root.transform;
    if (!rt.isWorldUpToDate(null, 0)) {
      rt.worldMatrix.copy(rt.localMatrix);
      rt.markWorldResolved(null, 0);
      passRecomputed += 1;
    }
  }
  resolveChildren(root);

  stats.visited = passVisited;
  stats.recomputed = passRecomputed;
  return stats;
}

export function resolveWorldTransform(node: Node, out?: Matrix4): Matrix4 {
  resolveChain(node, false);

  const world = node.transform.worldMatrix;
  return out === undefined ? world : out.copy(world);
}
