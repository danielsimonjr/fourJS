import { RenderBatcher, buildRenderList } from "@fourjs/render";
import { Scene, resolveWorldTransforms } from "@fourjs/scene";

/** Count default CPU batches on the completed labels outside the timed rebuild. */
export function textDraws(nodes) {
  const scene = new Scene();
  for (const node of nodes) scene.add(node);
  resolveWorldTransforms(scene);
  const list = buildRenderList(scene, []);
  const batcher = new RenderBatcher();
  let draws = 0;
  for (let i = 0; i < list.length;) {
    const batch = batcher.next(list, i);
    i += batch?.items ?? 1;
    draws++;
  }
  for (let i = nodes.length - 1; i >= 0; i--) scene.remove(nodes[i]);
  return { drawCallsUnbatched: list.length, drawCallsBatched: draws };
}
