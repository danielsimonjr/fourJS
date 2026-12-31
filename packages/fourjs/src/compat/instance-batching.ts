import type { Matrix4 } from "@fourjs/math";
import type { RenderBatcher, RenderItem } from "@fourjs/render";
import type { Node } from "@fourjs/scene";

// Render items borrow the node's world matrix. Keep identity out of the GPU
// streams and avoid retaining the hierarchy from here or from the renderer.
export const instanceOwners = /* @__PURE__ */ new WeakMap<Matrix4, object>();
export const instanceBounds = /* @__PURE__ */ new WeakMap<Node, () => void>();

/** Refresh lazily generated poses before a native subtree bounds query. */
export function refreshInstanceBounds(root: Node): void {
  const pending: (() => void)[] = [];
  root.traverse((node) => {
    const refresh = instanceBounds.get(node);
    if (refresh) pending.push(refresh);
  });
  for (const refresh of pending) refresh();
}

type Planner = Pick<RenderBatcher, "next" | "nextInstanced">;

/** Restrict native batching to consecutive draws of one authored instance set.
 * In particular a nearby ordinary Mesh can use the very same geometry and
 * material without changing how it is drawn. Keep CPU staging windows small. */
export function instanceBatching<T extends Planner>(uploader: T): T {
  const run: RenderItem[] = [];
  function scope<R>(
    plan: (
      items: readonly RenderItem[],
      start: number,
      mask?: number,
    ) => R | null,
    shaded: boolean,
  ) {
    return (items: readonly RenderItem[], start: number, mask?: number) => {
      const first = items[start];
      if (
        !first ||
        (shaded
          ? first.kind !== "standard" && first.kind !== "lit"
          : first.kind !== "unlit")
      )
        return null;
      const owner = instanceOwners.get(first.worldMatrix);
      if (!owner) return null;
      // Unlit runs bake geometry. Cap the index stream separately: a
      // handful of vertices can still have millions of repeated indices.
      const limit = shaded
        ? 1024
        : Math.min(
            1024,
            Math.floor(65536 / first.geometry.vertexCount),
            Math.floor(196608 / first.geometry.drawCount),
          );
      const end = Math.min(items.length, start + limit);
      const reflected = first.worldMatrix.determinantAffine() < 0;
      for (let i = start; i < end; i++) {
        const item = items[i];
        if (
          item.material !== first.material ||
          item.geometry !== first.geometry ||
          item.colorSide !== first.colorSide ||
          item.worldMatrix.determinantAffine() < 0 !== reflected ||
          item.drawCount !== undefined ||
          instanceOwners.get(item.worldMatrix) !== owner
        )
          break;
        run.push(item);
      }
      try {
        return run.length < 2 ? null : plan(run, 0, mask);
      } finally {
        run.length = 0;
      }
    };
  }
  uploader.next = scope(uploader.next.bind(uploader), false);
  uploader.nextInstanced = scope(uploader.nextInstanced.bind(uploader), true);
  return uploader;
}
