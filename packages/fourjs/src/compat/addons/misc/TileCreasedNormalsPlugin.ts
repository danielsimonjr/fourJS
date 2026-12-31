import type { Node } from "@fourjs/scene";
import { TileCreasedNormalsPlugin as NativeTileCreasedNormalsPlugin } from "../../../tile-creased-normals.js";
import type { Object3D } from "../../object3d.js";

/** Options accepted by {@link TileCreasedNormalsPlugin}. */
export interface TileCreasedNormalsOptions {
  /** Crease threshold angle in radians (defaults to `Math.PI / 3`). */
  readonly creaseAngle?: number;
}

/** Computes quantized crease normals off-thread via native {@link NativeTileCreasedNormalsPlugin}. */
export class TileCreasedNormalsPlugin {
  readonly #native: NativeTileCreasedNormalsPlugin;

  constructor(options: TileCreasedNormalsOptions = {}) {
    this.#native = new NativeTileCreasedNormalsPlugin(options);
  }

  /** Incident faces whose dihedral angle is below this threshold (radians) are averaged. */
  get creaseAngle(): number {
    return this.#native.creaseAngle;
  }

  set creaseAngle(value: number) {
    this.#native.creaseAngle = value;
  }

  /** Replaces triangle meshes under `root` with non-indexed crease-normal geometries. */
  async processTileModel(root: Object3D | Node): Promise<void> {
    const target = "native" in root ? root.native : root;
    await this.#native.processTileModel(target);
  }

  /** Terminates the backing worker pool and rejects pending jobs. */
  dispose(): void {
    this.#native.dispose();
  }
}
