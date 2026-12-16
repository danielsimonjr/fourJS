import { Scene, resolveWorldTransforms, type Viewport } from "@fourjs/scene";
import { RenderBatcher, type InstancedRun, type RenderBatch } from "./batch.js";
import { buildRenderList, type RenderItem } from "./render-list.js";
import { Mesh } from "./mesh.js";
import { Rectangle } from "./shape.js";
import { Sprite } from "./sprite.js";

/** A root-only draw for the WebGL and WebGPU batching backends. */
export interface StaticBatchScene extends Scene {
  /** Validate the frame before the backend consumes the packed streams. */
  resolveStaticDraw(
    views: readonly Viewport[],
    interpolation: unknown,
    batching: unknown,
  ): StaticBatchScene["staticDraw"];
  readonly staticDraw: {
    readonly items: RenderItem[];
    checkInstances(run: InstancedRun | null): void;
    readonly batch: RenderBatch | null;
    readonly instances: InstancedRun | null;
  };
}

// Dynamic stream hashes are signed 32-bit values. Distinct immutable streams
// need distinct keys even when geometry versions and transforms coincide.
let streamId = 0x80000000;

/**
 * Pack a flat, ordered group of compatible rigid draws once for repeated submission.
 * Use this root with an orthographic view and the built-in batching uploader.
 * The GPU clips the entire batch. The source scene remains available for picking.
 * Geometry and materials remain caller-owned. Recompile after editing the source.
 * Only ambient lighting is supported. No per-object shadows or view sorting.
 */
export function compileStaticBatch(source: Scene): StaticBatchScene {
  if (
    source.parent ||
    source.clip ||
    source.overrideMaterial ||
    source.children.some(
      (node) =>
        !(
          node instanceof Mesh ||
          node instanceof Rectangle ||
          node instanceof Sprite
        ) ||
        node.children.length ||
        node.clip ||
        node.scissor ||
        Array.isArray(node.material) ||
        (node instanceof Mesh && (node.skeleton || node.morphTargetWeights)),
    )
  ) {
    throw new TypeError(
      "Expected a flat scene of rigid meshes, rectangles or sprites",
    );
  }
  resolveWorldTransforms(source);
  const items = buildRenderList(source, []);
  const first = items[0];
  if (
    !first ||
    items.length !== source.children.length ||
    items.some(
      (item) =>
        (item.kind !== "sprite" &&
          item.kind !== "unlit" &&
          item.kind !== "lit") ||
        item.layers !== first.layers ||
        item.renderLayer !== first.renderLayer ||
        item.renderOrder !== first.renderOrder ||
        (item.transparent && item.kind !== "sprite") ||
        item.geometry.positions1 ||
        "itemForView" in item.geometry,
    )
  ) {
    throw new TypeError("Expected visible draws in one static layer and order");
  }
  // This planner is private to the snapshot. No later call can overwrite its staging arrays.
  const planner = new RenderBatcher({ maxVertices: 1 << 20 });
  const batch = planner.next(items, 0);
  const instances = batch ? null : planner.nextInstanced(items, 0);
  if ((batch ?? instances)?.items !== items.length) {
    throw new TypeError("The static scene must form one compatible batch");
  }
  first.worldMatrix = first.worldMatrix.clone();
  first.frustumCulled = false;
  first.castShadow = false;
  const scene = new Scene();
  for (let i = 0; i < 3; i++) scene.ambientLight[i] = source.ambientLight[i];
  const contentVersion = streamId++;
  const staticDraw = {
    items: [first],
    batch: batch && { ...batch, contentVersion },
    instances: instances && { ...instances, contentVersion },
    checkInstances(run: InstancedRun | null) {
      if (batch || !run)
        throw new Error("Static instance pipeline unavailable");
    },
  };
  first.staticBatch = staticDraw.batch;
  first.staticInstances = staticDraw.instances;
  const version = scene.transform.version;
  return Object.assign(scene, {
    staticDraw,
    resolveStaticDraw(
      views: readonly Viewport[],
      interpolation: unknown,
      batching: unknown,
    ) {
      if (
        scene.parent ||
        scene.children.length ||
        scene.overrideMaterial ||
        scene.transform.version !== version ||
        !batching ||
        interpolation ||
        views.some(
          (view) =>
            view.camera.projectionMatrix.elements[15] === 0 ||
            ("sorting" in view && view.sorting),
        )
      ) {
        throw new TypeError(
          "Static batches require batching and unsorted orthographic views without interpolation",
        );
      }
      return scene.visible && scene.enabled
        ? staticDraw
        : { ...staticDraw, items: [] };
    },
  });
}
