import { SceneOptimizer as NativeSceneOptimizer } from "@fourjs/render";
import type { Object3D } from "../../object3d.js";

/** Options accepted by {@link SceneOptimizer}. */
export interface SceneOptimizerOptions {
  readonly debug?: boolean;
  readonly groupOrder?: "live" | "static";
}

/** Merges compatible rigid meshes into native `BatchedMesh` draws, backed by `@fourjs/render` `SceneOptimizer`. */
export class SceneOptimizer {
  readonly scene: Object3D;
  readonly #native: NativeSceneOptimizer;
  readonly #options: SceneOptimizerOptions;

  constructor(scene: Object3D, options: SceneOptimizerOptions = {}) {
    this.scene = scene;
    this.#native = new NativeSceneOptimizer(scene.native);
    this.#options = options;
  }

  /** Convert compatible static meshes in `scene` into batched draws and return `scene`. */
  toBatchedMesh(): Object3D {
    this.#native.toBatchedMesh({ groupOrder: this.#options.groupOrder });
    return this.scene;
  }

  /** Restore original mesh layers and release generated batches. */
  dispose(): void {
    this.#native.dispose();
  }
}
