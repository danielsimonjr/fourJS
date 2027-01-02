import type { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import type { Node } from "@fourjs/scene";
import { TileCreasedNormalsPlugin as NativeTileCreasedNormalsPlugin } from "../../../tile-creased-normals.js";
import { BufferGeometry } from "../../geometry.js";
import { Mesh } from "../../mesh.js";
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
    if (!("native" in root)) {
      await this.#native.processTileModel(root);
      return;
    }
    const meshes: Mesh[] = [];
    root.traverse((child) => {
      if (!(child instanceof Mesh)) return;
      child.syncResources();
      meshes.push(child as Mesh);
    });
    const sources = meshes.map((mesh) => mesh.native.geometry);
    await this.#native.processTileModel(root.native);
    // A mesh draws the geometry of its wrapper, so give it the new one.
    const wrappers = new Map<NativeGeometry, BufferGeometry>();
    meshes.forEach((mesh, i) => {
      const next = mesh.native.geometry;
      if (next === sources[i]) return;
      let wrapper = wrappers.get(next);
      if (!wrapper) wrappers.set(next, (wrapper = new BufferGeometry(next)));
      mesh.geometry = wrapper;
    });
  }

  /** Terminates the backing worker pool and rejects pending jobs. */
  dispose(): void {
    this.#native.dispose();
  }
}
